import { randomUUID } from 'node:crypto';

import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';

import { Database } from '../database';
import { LoyaltyClock } from '../loyalty/campaign-time';
import { DealSharesService } from '../loyalty/deal-shares.service';
import { AffiliateMarketplace, AffiliateProvider, marketplaceNames, OrderStatus, ReturnPolicy } from './affiliate-provider';

interface OfferSource {
  title: string;
  affiliateUrl: string | null;
  marketplaceId: string;
  expired: boolean;
}

interface AffiliateClick {
  id: string;
  marketplaceId: AffiliateMarketplace;
}

@Injectable()
export class AffiliateService {
  private readonly returnPolicy: ReturnPolicy;

  constructor(
    private readonly db: Database,
    private readonly provider: AffiliateProvider,
    private readonly dealShares: DealSharesService,
    private readonly clock: LoyaltyClock,
  ) {
    const policy = process.env.NOTI_AFFILIATE_RETURN_POLICY ?? 'carry-debt';
    if (policy !== 'carry-debt' && policy !== 'waive-shortfall') {
      throw new Error('NOTI_AFFILIATE_RETURN_POLICY must be carry-debt or waive-shortfall');
    }
    this.returnPolicy = policy;
  }

  async preview(url: unknown, offerId: unknown) {
    const { marketplaceId, productUrl, offerTitle } = await this.resolveSource(url, offerId);
    return { marketplaceId, marketplaceName: marketplaceNames[marketplaceId], productUrl, offerTitle, requestId: randomUUID() };
  }

  async confirm(
    accountId: string,
    requestId: string,
    url: unknown,
    offerId: unknown,
    expectedProductUrl: unknown,
    shareOpenId?: unknown,
  ) {
    const source = await this.resolveSource(url, offerId);
    if (source.productUrl !== expectedProductUrl) {
      throw new ConflictException('Link đã thay đổi. Hãy xem trước lại.');
    }
    const { shareOpenId: validShareOpenId, resolvedOfferId } =
      await this.dealShares.validateClickShareOpen(
        accountId,
        source.offerId,
        source.productUrl,
        shareOpenId,
      );
    const { rows: [click] } = await this.db.query<AffiliateClick>(`
      INSERT INTO affiliate_clicks (
        account_id, request_id, marketplace_id, product_url, offer_id, deal_share_open_id
      )
      VALUES ($1, $2, $3, $4, $5, $6)
      ON CONFLICT (account_id, request_id) DO UPDATE SET request_id = EXCLUDED.request_id
      WHERE affiliate_clicks.marketplace_id = EXCLUDED.marketplace_id
        AND affiliate_clicks.product_url = EXCLUDED.product_url
        AND affiliate_clicks.offer_id IS NOT DISTINCT FROM EXCLUDED.offer_id
        AND affiliate_clicks.deal_share_open_id IS NOT DISTINCT FROM EXCLUDED.deal_share_open_id
      RETURNING id, marketplace_id AS "marketplaceId"
    `, [accountId, requestId, source.marketplaceId, source.productUrl, resolvedOfferId, validShareOpenId]);
    if (!click) throw new ConflictException('Link đã thay đổi. Hãy xem trước lại.');
    return this.describeClick(click);
  }

  async destination(clickId: string) {
    const { rows: [click] } = await this.db.query<AffiliateClick>(`
      SELECT id, marketplace_id AS "marketplaceId" FROM affiliate_clicks WHERE id = $1
    `, [clickId]);
    if (!click) throw new NotFoundException('Không tìm thấy lượt nhấp.');
    return this.describeClick(click);
  }

  async simulateOrder(accountId: string, clickId: string, scenario: unknown) {
    if (scenario !== 'matched' && scenario !== 'unmatched' && scenario !== 'matched-multi-line') {
      throw new BadRequestException('Hãy chọn đơn khớp, không khớp hoặc đơn khớp hai dòng.');
    }
    const { rows: [click] } = await this.db.query<AffiliateClick & { offerTitle: string | null }>(`
      SELECT click.id, click.marketplace_id AS "marketplaceId", offer.title AS "offerTitle"
      FROM affiliate_clicks click LEFT JOIN offers offer ON offer.id = click.offer_id
      WHERE click.id = $1 AND click.account_id = $2
    `, [clickId, accountId]);
    if (!click) throw new NotFoundException('Không tìm thấy lượt nhấp.');

    const order = this.provider.mockOrder(click.marketplaceId, click.id, scenario);
    const lines = order.lines.map((line, index) => ({
      ...line,
      productName: index === 0 ? click.offerTitle ?? line.productName : line.productName,
    }));
    const { rows: [result] } = await this.db.query<{ matched: boolean; status: OrderStatus | null }>(`
      WITH fixtures AS (
        SELECT * FROM jsonb_to_recordset($5::jsonb) AS fixture("sourceLineId" text, "productName" text, points integer)
      ), recorded_lines AS (
        INSERT INTO affiliate_order_lines (
          marketplace_id, order_number, source_line_id, product_name, reported_click_id, click_id, return_policy
        )
        SELECT origin.marketplace_id, $3, fixture."sourceLineId", fixture."productName", $4::uuid, attributed.id, $6
        FROM affiliate_clicks origin
        LEFT JOIN affiliate_clicks attributed
          ON attributed.id = $4::uuid AND attributed.marketplace_id = origin.marketplace_id
        CROSS JOIN fixtures fixture
        WHERE origin.id = $1 AND origin.account_id = $2
        ORDER BY fixture."sourceLineId"
        ON CONFLICT ON CONSTRAINT affiliate_order_lines_source_key DO UPDATE SET order_number = EXCLUDED.order_number
        RETURNING id, source_line_id, click_id, status
      ), pending_credit AS (
        INSERT INTO point_ledger_entries (account_id, order_line_id, source_key, balance, points)
        SELECT attributed.account_id, line.id, 'affiliate-pending:' || line.id, 'pending', fixture.points
        FROM recorded_lines line JOIN affiliate_clicks attributed ON attributed.id = line.click_id
        JOIN fixtures fixture ON fixture."sourceLineId" = line.source_line_id
        ON CONFLICT (source_key) DO NOTHING
      )
      SELECT click_id IS NOT NULL AS matched,
        CASE WHEN click_id IS NOT NULL THEN status END AS status
      FROM recorded_lines WHERE source_line_id = '1'
    `, [click.id, accountId, order.orderNumber, order.reportedClickId, JSON.stringify(lines), this.returnPolicy]);
    if (!result) throw new NotFoundException('Không tìm thấy lượt nhấp.');
    if (result.matched) {
      await this.dealShares.onOrderMatched(accountId, click.id, order.orderNumber);
    }
    return { orderNumber: order.orderNumber, ...result };
  }

  private describeClick(click: AffiliateClick) {
    return {
      id: click.id,
      marketplaceName: marketplaceNames[click.marketplaceId],
      ...this.provider.destinations(click.id),
    };
  }

  private async resolveSource(url: unknown, offerId: unknown) {
    if (offerId === undefined) {
      const product = this.resolveProduct(url);
      return { ...product, offerId: null, offerTitle: null };
    }
    if (url !== undefined || typeof offerId !== 'string' || !offerId || offerId.includes('\0')) {
      throw new BadRequestException('Hãy chọn một deal hoặc dán một link sản phẩm.');
    }

    const nowIso = this.clock.now().toISOString();
    const { rows: [offer] } = await this.db.query<OfferSource>(`
      SELECT title, affiliate_url AS "affiliateUrl", marketplace_id AS "marketplaceId",
        expires_at <= $2::timestamptz AS expired
      FROM offers
      WHERE id = $1 AND kind = 'deal'
        AND NOT hidden
        AND starts_at <= $2::timestamptz
        AND (hide_at IS NULL OR hide_at > $2::timestamptz)
    `, [offerId, nowIso]);
    if (!offer) throw new NotFoundException('Không tìm thấy deal này.');
    if (offer.expired) throw new ConflictException('Deal đã hết hạn.');
    if (!offer.affiliateUrl) throw new NotFoundException('Deal chưa có link mua hàng.');

    const product = this.resolveProduct(offer.affiliateUrl);
    if (product.marketplaceId !== offer.marketplaceId) {
      throw new ConflictException('Link mua hàng không khớp với sàn của deal.');
    }
    return { ...product, offerId, offerTitle: offer.title };
  }

  private resolveProduct(input: unknown) {
    const value = typeof input === 'string' ? input.trim() : '';
    const url = /^https?:\/\//i.test(value) && !/[\s\\]/.test(value) && URL.canParse(value)
      ? new URL(value)
      : null;
    if (!url || url.username || url.password || url.port) {
      throw new BadRequestException('Link không hợp lệ. Hãy dán một link http hoặc https đầy đủ.');
    }
    const marketplaceId = this.provider.marketplace(url);
    if (!marketplaceId) {
      throw new BadRequestException('Link chưa được hỗ trợ. Hãy dùng link sản phẩm Shopee, Lazada hoặc TikTok Shop.');
    }
    return { marketplaceId, productUrl: url.href };
  }
}
