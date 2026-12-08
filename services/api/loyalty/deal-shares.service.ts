import { randomBytes } from 'node:crypto';

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Pool, PoolClient } from 'pg';

import { AffiliateMarketplace, marketplaceNames, OrderStatus } from '../affiliate/affiliate-provider';
import type { Account } from '../auth/auth.service';
import { Database } from '../database';
import { PointsWalletService } from '../points-wallet.service';
import {
  campaignCalendar,
  isValidTimeZone,
  LoyaltyClock,
  parseExplicitIsoInstant,
} from './campaign-time';

type Viewer = Pick<Account, 'id' | 'role'>;
type Connection = Pool | PoolClient | Database;

export type DealShareLinkOutcome =
  | 'created'
  | 'already_exists'
  | 'campaign_disabled'
  | 'campaign_expired';

export type DealShareOpenOutcome =
  | 'opened'
  | 'already_opened'
  | 'self_share'
  | 'campaign_disabled'
  | 'campaign_expired'
  | 'offer_expired'
  | 'link_not_found';

export type DealShareOrderState =
  | 'pending'
  | 'qualified'
  | 'insufficient_order'
  | 'rejected'
  | 'expired'
  | 'limit_reached'
  | 'revoked';

export type DealShareOrderOutcome =
  | 'qualified'
  | 'already_qualified'
  | 'pending'
  | 'insufficient_order'
  | 'order_rejected'
  | 'expired'
  | 'limit_reached'
  | 'revoked'
  | 'already_revoked'
  | 'not_shared_order';

const defaultCampaignKey = 'bang-vang-dot-1';
const disabledSampleCampaignKey = 'bang-vang-dot-mau-tat';
const sampleDisabledCode = 'SHARE-TAT-MAU';
const codeAlphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const codePattern = /^[A-Z0-9](?:[A-Z0-9-]{2,22}[A-Z0-9])$/;
const campaignKeyPattern = /^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])$/;
const sharePathExtractPattern = /\/share\/([A-Za-z0-9](?:[A-Za-z0-9-]{2,22}[A-Za-z0-9]))(?=$|[^A-Za-z0-9-])/i;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const maxPointsValue = 1_000_000;
const maxAttributionHours = 24 * 365;
const maxOrdersLimit = 10_000;

interface CampaignRuleRow {
  campaignKey: string;
  title: string;
  description: string;
  enabled: boolean;
  sortOrder: number;
  startsAt: Date;
  endsAt: Date | null;
  ruleId: string;
  ruleVersion: number;
  timeZone: string;
  minOrderPoints: number;
  sharerRewardPoints: number;
  attributionHours: number;
  maxRewardedOrdersPerSharer: number;
}

interface ShareLinkLookupRow {
  id: string;
  linkNumber: string;
  campaignKey: string;
  sharerId: string | null;
  sharerDisplayName: string | null;
  offerId: string | null;
  offerTitle: string | null;
  marketplaceId: AffiliateMarketplace | null;
  offerHidden: boolean | null;
  offerWallExpired: boolean | null;
  offerExpiresAt: Date | null;
  code: string;
  ruleId: string;
  ruleVersion: number;
  createdAt: Date;
}

interface ShareOpenRow {
  id: string;
  openNumber: string;
  campaignKey: string;
  campaignTitle: string;
  linkId: string;
  linkCode: string;
  sharerId: string;
  sharerDisplayName: string;
  openerId: string;
  offerId: string;
  offerTitle: string;
  marketplaceId: AffiliateMarketplace;
  ruleId: string;
  ruleVersion: number;
  timeZone: string;
  minOrderPoints: number;
  sharerRewardPoints: number;
  maxRewardedOrdersPerSharer: number;
  openedAt: Date;
  expiresAt: Date;
}

interface ShareOrderRow {
  id: string;
  shareOrderNumber: string;
  campaignKey: string;
  linkId: string;
  linkCode: string;
  openId: string;
  sharerId: string;
  buyerId: string;
  buyerDisplayName: string;
  offerId: string;
  offerTitle: string;
  clickId: string;
  marketplaceId: AffiliateMarketplace;
  orderNumber: string;
  ruleId: string;
  ruleVersion: number;
  minOrderPoints: number;
  sharerRewardPoints: number;
  approvedPoints: number;
  pendingPoints: number;
  awardedPoints: number;
  state: DealShareOrderState;
  lastNote: string | null;
  createdAt: Date;
  qualifiedAt: Date | null;
  revokedAt: Date | null;
  openExpiresAt: Date;
  maxRewardedOrdersPerSharer: number;
}

interface AffiliateSharedOrderSnapshot {
  clickId: string;
  dealShareOpenId: string | null;
  marketplaceId: AffiliateMarketplace;
  orderNumber: string;
  lineStatus: OrderStatus;
  anyApproved: boolean;
  anyPending: boolean;
  anyReturned: boolean;
  approvedPoints: number;
  pendingPoints: number;
}

export interface DealShareOrderUpdate {
  shareOrderId: string;
  shareOrderCode: string;
  campaignKey: string;
  linkCode: string;
  orderNumber: string;
  outcome: DealShareOrderOutcome;
  state: DealShareOrderState;
  ruleVersion: number;
  minOrderPoints: number;
  approvedPoints: number;
  pendingPoints: number;
  awardedPointsDelta: number;
  netAwardedPoints: number;
  note: string | null;
}

function validateInt(value: unknown, min: number, max: number, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new BadRequestException(`${label} phải là số nguyên từ ${min} đến ${max}.`);
  }
  return value;
}

function validateText(value: unknown, maxLength: number, label: string): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text || text.length > maxLength || /\p{Cc}/u.test(text)) {
    throw new BadRequestException(`${label} không hợp lệ.`);
  }
  return text;
}

function parseCampaignKey(raw: unknown): string {
  const key = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (!campaignKeyPattern.test(key)) {
    throw new BadRequestException('Mã chiến dịch chia sẻ deal không hợp lệ.');
  }
  return key;
}

function parseCustomShareCode(raw: unknown): string {
  const normalized = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  if (!codePattern.test(normalized)) {
    throw new BadRequestException(
      'Mã chia sẻ deal phải gồm 4–24 ký tự chữ, số hoặc dấu gạch ngang (bắt đầu và kết thúc bằng chữ hoặc số).',
    );
  }
  return normalized;
}

export function extractShareCode(raw: unknown): string {
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!text || text.length > 500 || /\p{Cc}/u.test(text)) {
    throw new BadRequestException('Mã hoặc đường dẫn chia sẻ deal không hợp lệ.');
  }
  const fromPath = sharePathExtractPattern.exec(text);
  if (fromPath) {
    return fromPath[1].toUpperCase();
  }
  const candidate = text.toUpperCase();
  if (!codePattern.test(candidate)) {
    throw new BadRequestException('Mã hoặc đường dẫn chia sẻ deal không hợp lệ.');
  }
  return candidate;
}

function generateShareCode(): string {
  const bytes = randomBytes(6);
  let suffix = '';
  for (let index = 0; index < 6; index += 1) {
    suffix += codeAlphabet[bytes[index] % codeAlphabet.length];
  }
  return `DEAL-${suffix}`;
}

function buildShareUrl(code: string): string {
  return `http://127.0.0.1:8080/#/share/${code}`;
}

function validateRuleConfig(raw: unknown) {
  if (!raw || typeof raw !== 'object') {
    throw new BadRequestException('Cấu hình thể lệ chia sẻ deal không hợp lệ.');
  }
  const input = raw as Record<string, unknown>;
  const timeZone = typeof input.timeZone === 'string' ? input.timeZone.trim() : 'Asia/Ho_Chi_Minh';
  if (!isValidTimeZone(timeZone)) {
    throw new BadRequestException('Múi giờ chiến dịch không hợp lệ.');
  }
  const minOrderPoints = validateInt(
    input.minOrderPoints ?? 100,
    1,
    maxPointsValue,
    'Ngưỡng điểm đơn đủ điều kiện tối thiểu',
  );
  const sharerRewardPoints = validateInt(
    input.sharerRewardPoints ?? 40,
    1,
    maxPointsValue,
    'Điểm thưởng người chia sẻ mỗi đơn',
  );
  const attributionHours = validateInt(
    input.attributionHours ?? 72,
    1,
    maxAttributionHours,
    'Thời hạn ghi nhận đơn (giờ)',
  );
  const maxRewardedOrdersPerSharer = validateInt(
    input.maxRewardedOrdersPerSharer ?? 50,
    1,
    maxOrdersLimit,
    'Giới hạn đơn nhận thưởng mỗi người chia sẻ',
  );
  return {
    timeZone,
    minOrderPoints,
    sharerRewardPoints,
    attributionHours,
    maxRewardedOrdersPerSharer,
  };
}

const campaignRuleColumns = `
  c.key AS "campaignKey",
  c.title,
  c.description,
  c.enabled,
  c.sort_order AS "sortOrder",
  c.starts_at AS "startsAt",
  c.ends_at AS "endsAt",
  r.id AS "ruleId",
  r.version AS "ruleVersion",
  r.time_zone AS "timeZone",
  r.min_order_points AS "minOrderPoints",
  r.sharer_reward_points AS "sharerRewardPoints",
  r.attribution_hours AS "attributionHours",
  r.max_rewarded_orders_per_sharer AS "maxRewardedOrdersPerSharer"
`;

const openSelectColumns = `
  o.id,
  o.open_number::text AS "openNumber",
  o.campaign_key AS "campaignKey",
  c.title AS "campaignTitle",
  o.link_id AS "linkId",
  l.code AS "linkCode",
  o.sharer_id AS "sharerId",
  sharer.display_name AS "sharerDisplayName",
  o.opener_id AS "openerId",
  o.offer_id AS "offerId",
  off.title AS "offerTitle",
  off.marketplace_id AS "marketplaceId",
  o.rule_id AS "ruleId",
  o.rule_version AS "ruleVersion",
  o.time_zone AS "timeZone",
  o.min_order_points AS "minOrderPoints",
  o.sharer_reward_points AS "sharerRewardPoints",
  o.max_rewarded_orders_per_sharer AS "maxRewardedOrdersPerSharer",
  o.opened_at AS "openedAt",
  o.expires_at AS "expiresAt"
`;

const shareOrderSelectColumns = `
  dso.id,
  dso.share_order_number::text AS "shareOrderNumber",
  dso.campaign_key AS "campaignKey",
  dso.link_id AS "linkId",
  l.code AS "linkCode",
  dso.open_id AS "openId",
  dso.sharer_id AS "sharerId",
  dso.buyer_id AS "buyerId",
  buyer.display_name AS "buyerDisplayName",
  dso.offer_id AS "offerId",
  off.title AS "offerTitle",
  dso.click_id AS "clickId",
  dso.marketplace_id AS "marketplaceId",
  dso.order_number AS "orderNumber",
  dso.rule_id AS "ruleId",
  dso.rule_version AS "ruleVersion",
  dso.min_order_points AS "minOrderPoints",
  dso.sharer_reward_points AS "sharerRewardPoints",
  dso.approved_points AS "approvedPoints",
  dso.pending_points AS "pendingPoints",
  dso.awarded_points AS "awardedPoints",
  dso.state,
  dso.last_note AS "lastNote",
  dso.created_at AS "createdAt",
  dso.qualified_at AS "qualifiedAt",
  dso.revoked_at AS "revokedAt",
  o.expires_at AS "openExpiresAt",
  o.max_rewarded_orders_per_sharer AS "maxRewardedOrdersPerSharer"
`;

@Injectable()
export class DealSharesService {
  constructor(
    private readonly db: Database,
    private readonly wallet: PointsWalletService,
    private readonly clock: LoyaltyClock,
  ) {}

  status(accountId: string, requestedCampaignKey?: string) {
    const campaignKey = requestedCampaignKey !== undefined && requestedCampaignKey.trim() !== ''
      ? parseCampaignKey(requestedCampaignKey)
      : defaultCampaignKey;

    return this.wallet.withWalletLock(accountId, async (client) => {
      const now = this.clock.now();
      const selected = await this.loadCampaignRule(client, campaignKey);
      await this.expireOverdueSharedOrders(client, selected.campaignKey, now);
      return this.buildState(client, accountId, selected, now);
    });
  }

  async createLink(accountId: string, body: unknown) {
    const raw = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    const campaignKey = raw.campaignKey === undefined || raw.campaignKey === null
      ? defaultCampaignKey
      : parseCampaignKey(raw.campaignKey);
    const offerId = typeof raw.offerId === 'string' && raw.offerId.trim() && !raw.offerId.includes('\0')
      ? raw.offerId.trim()
      : null;
    if (!offerId) {
      throw new BadRequestException('Hãy chọn một deal hợp lệ để tạo liên kết chia sẻ.');
    }
    const customCode = raw.code !== undefined && raw.code !== null
      ? parseCustomShareCode(raw.code)
      : null;

    return this.wallet.withWalletLock(accountId, async (client) => {
      const now = this.clock.now();
      const campaign = await this.loadCampaignRule(client, campaignKey, true);
      await this.expireOverdueSharedOrders(client, campaign.campaignKey, now);

      const existing = await this.findLinkBySharerAndOffer(client, campaign.campaignKey, accountId, offerId);
      if (existing) {
        if (customCode && customCode !== existing.code) {
          throw new ConflictException('Bạn đã có liên kết chia sẻ khác cho deal này trong chiến dịch.');
        }
        const state = await this.buildState(client, accountId, campaign, now);
        const link = state.myLinks.find((item) => item.id === existing.id) ?? null;
        return {
          outcome: 'already_exists' as DealShareLinkOutcome,
          reason: `Đã có sẵn liên kết chia sẻ ${existing.code} cho deal này.`,
          link,
          ...state,
        };
      }

      if (!campaign.enabled) {
        const state = await this.buildState(client, accountId, campaign, now);
        return {
          outcome: 'campaign_disabled' as DealShareLinkOutcome,
          reason: 'Chiến dịch chia sẻ deal này hiện đang tắt, chưa thể tạo liên kết mới.',
          link: null,
          ...state,
        };
      }

      if (campaign.endsAt && now.getTime() >= campaign.endsAt.getTime()) {
        const state = await this.buildState(client, accountId, campaign, now);
        return {
          outcome: 'campaign_expired' as DealShareLinkOutcome,
          reason: 'Chiến dịch chia sẻ deal này đã kết thúc.',
          link: null,
          ...state,
        };
      }

      const { rows: [offer] } = await client.query<{
        id: string;
        title: string;
        affiliateUrl: string | null;
        wallExpired: boolean;
        expiresAt: Date;
      }>(`
        SELECT id, title, affiliate_url AS "affiliateUrl",
          expires_at <= CURRENT_TIMESTAMP AS "wallExpired",
          expires_at AS "expiresAt"
        FROM offers
        WHERE id = $1 AND kind = 'deal'
          AND NOT hidden
          AND starts_at <= $2::timestamptz
          AND (hide_at IS NULL OR hide_at > $2::timestamptz)
      `, [offerId, now.toISOString()]);

      if (!offer) {
        throw new NotFoundException('Không tìm thấy deal hợp lệ để chia sẻ.');
      }
      if (offer.wallExpired || now.getTime() >= offer.expiresAt.getTime()) {
        throw new ConflictException('Deal đã hết hạn nên không thể tạo liên kết chia sẻ.');
      }
      if (!offer.affiliateUrl) {
        throw new ConflictException('Deal chưa có liên kết mua tích điểm.');
      }

      let insertedId: string | null = null;
      if (customCode) {
        const { rows: [row] } = await client.query<{ id: string }>(`
          INSERT INTO loyalty_deal_share_links (
            campaign_key, sharer_id, offer_id, code, rule_id, rule_version
          )
          VALUES ($1, $2, $3, $4, $5, $6)
          ON CONFLICT (code) DO NOTHING
          RETURNING id
        `, [campaign.campaignKey, accountId, offer.id, customCode, campaign.ruleId, campaign.ruleVersion]);
        if (!row) {
          throw new ConflictException('Mã chia sẻ này đã được sử dụng. Hãy chọn mã khác.');
        }
        insertedId = row.id;
      } else {
        for (let attempt = 0; attempt < 12 && !insertedId; attempt += 1) {
          const candidate = generateShareCode();
          const { rows: [row] } = await client.query<{ id: string }>(`
            INSERT INTO loyalty_deal_share_links (
              campaign_key, sharer_id, offer_id, code, rule_id, rule_version
            )
            VALUES ($1, $2, $3, $4, $5, $6)
            ON CONFLICT (code) DO NOTHING
            RETURNING id
          `, [campaign.campaignKey, accountId, offer.id, candidate, campaign.ruleId, campaign.ruleVersion]);
          if (row) insertedId = row.id;
        }
        if (!insertedId) {
          throw new ConflictException('Không thể cấp mã chia sẻ tự động lúc này. Hãy thử lại.');
        }
      }

      const state = await this.buildState(client, accountId, campaign, now);
      const link = state.myLinks.find((item) => item.id === insertedId) ?? null;
      return {
        outcome: 'created' as DealShareLinkOutcome,
        reason: `Đã tạo liên kết chia sẻ cho ${offer.title}.`,
        link,
        ...state,
      };
    });
  }

  async openLink(accountId: string, body: unknown) {
    const raw = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    const code = extractShareCode(raw.codeOrUrl ?? raw.code);
    const requestId = raw.requestId === undefined || raw.requestId === null
      ? null
      : (typeof raw.requestId === 'string' && uuidPattern.test(raw.requestId.trim())
        ? raw.requestId.trim().toLowerCase()
        : (() => { throw new BadRequestException('Mã yêu cầu mở liên kết không hợp lệ.'); })());

    return this.wallet.withWalletLock(accountId, async (client) => {
      const now = this.clock.now();
      const { rows: [linkRow] } = await client.query<ShareLinkLookupRow>(`
        SELECT
          l.id,
          l.link_number::text AS "linkNumber",
          l.campaign_key AS "campaignKey",
          l.sharer_id AS "sharerId",
          sharer.display_name AS "sharerDisplayName",
          l.offer_id AS "offerId",
          off.title AS "offerTitle",
          off.marketplace_id AS "marketplaceId",
          (off.hidden OR off.starts_at > $2::timestamptz OR (off.hide_at IS NOT NULL AND off.hide_at <= $2::timestamptz)) AS "offerHidden",
          off.expires_at <= CURRENT_TIMESTAMP AS "offerWallExpired",
          off.expires_at AS "offerExpiresAt",
          l.code,
          l.rule_id AS "ruleId",
          l.rule_version AS "ruleVersion",
          l.created_at AS "createdAt"
        FROM loyalty_deal_share_links l
        LEFT JOIN accounts sharer ON sharer.id = l.sharer_id
        LEFT JOIN offers off ON off.id = l.offer_id
        WHERE l.code = $1
      `, [code, now.toISOString()]);

      if (!linkRow) {
        const fallbackCampaign = await this.loadCampaignRule(client, defaultCampaignKey);
        await this.expireOverdueSharedOrders(client, fallbackCampaign.campaignKey, now);
        const state = await this.buildState(client, accountId, fallbackCampaign, now);
        return {
          outcome: 'link_not_found' as DealShareOpenOutcome,
          eligible: false,
          reason: 'Liên kết chia sẻ không tồn tại. Hãy kiểm tra lại mã hoặc đường dẫn.',
          open: null,
          ...state,
        };
      }

      const campaign = await this.loadCampaignRule(client, linkRow.campaignKey, true);
      await this.expireOverdueSharedOrders(client, campaign.campaignKey, now);

      if (!campaign.enabled) {
        const state = await this.buildState(client, accountId, campaign, now);
        return {
          outcome: 'campaign_disabled' as DealShareOpenOutcome,
          eligible: false,
          reason: 'Chiến dịch chia sẻ deal này hiện đang tắt nên không ghi nhận lượt mở tính thưởng.',
          open: null,
          ...state,
        };
      }

      if (campaign.endsAt && now.getTime() >= campaign.endsAt.getTime()) {
        const state = await this.buildState(client, accountId, campaign, now);
        return {
          outcome: 'campaign_expired' as DealShareOpenOutcome,
          eligible: false,
          reason: 'Chiến dịch chia sẻ deal này đã kết thúc.',
          open: null,
          ...state,
        };
      }

      if (!linkRow.sharerId) {
        const state = await this.buildState(client, accountId, campaign, now);
        return {
          outcome: 'campaign_disabled' as DealShareOpenOutcome,
          eligible: false,
          reason: 'Liên kết chia sẻ mẫu này không gắn với người chia sẻ đang hoạt động.',
          open: null,
          ...state,
        };
      }

      if (linkRow.sharerId === accountId) {
        const state = await this.buildState(client, accountId, campaign, now);
        return {
          outcome: 'self_share' as DealShareOpenOutcome,
          eligible: false,
          reason: 'Không tính thưởng khi bạn tự mở liên kết chia sẻ của chính mình.',
          open: null,
          ...state,
        };
      }

      if (
        !linkRow.offerId
        || linkRow.offerHidden
        || linkRow.offerWallExpired
        || (linkRow.offerExpiresAt && now.getTime() >= linkRow.offerExpiresAt.getTime())
      ) {
        const state = await this.buildState(client, accountId, campaign, now);
        return {
          outcome: 'offer_expired' as DealShareOpenOutcome,
          eligible: false,
          reason: 'Deal trong liên kết chia sẻ đã hết hạn ưu đãi.',
          open: null,
          ...state,
        };
      }

      if (requestId) {
        const existingOpen = await this.findOpenByRequest(client, accountId, requestId);
        if (existingOpen) {
          const state = await this.buildState(client, accountId, campaign, now);
          return {
            outcome: 'already_opened' as DealShareOpenOutcome,
            eligible: true,
            reason: `Đã ghi nhận lượt mở liên kết chia sẻ ${existingOpen.offerTitle} từ ${existingOpen.sharerDisplayName}.`,
            open: this.serializeOpen(existingOpen),
            ...state,
          };
        }
      }

      const expiresAt = new Date(now.getTime() + campaign.attributionHours * 3_600_000);
      const { rows: [inserted] } = await client.query<{ id: string }>(`
        INSERT INTO loyalty_deal_share_opens (
          campaign_key, link_id, sharer_id, opener_id, offer_id, request_id,
          rule_id, rule_version, time_zone,
          min_order_points, sharer_reward_points, max_rewarded_orders_per_sharer,
          opened_at, expires_at, created_wall_at
        )
        VALUES (
          $1, $2, $3, $4, $5, $6::uuid,
          $7, $8, $9,
          $10, $11, $12,
          $13::timestamptz, $14::timestamptz, statement_timestamp()
        )
        ON CONFLICT (opener_id, request_id) WHERE request_id IS NOT NULL DO NOTHING
        RETURNING id
      `, [
        campaign.campaignKey,
        linkRow.id,
        linkRow.sharerId,
        accountId,
        linkRow.offerId,
        requestId,
        campaign.ruleId,
        campaign.ruleVersion,
        campaign.timeZone,
        campaign.minOrderPoints,
        campaign.sharerRewardPoints,
        campaign.maxRewardedOrdersPerSharer,
        now.toISOString(),
        expiresAt.toISOString(),
      ]);

      const openRow = inserted
        ? await this.findOpenById(client, inserted.id)
        : (requestId ? await this.findOpenByRequest(client, accountId, requestId) : null);

      if (!openRow) {
        throw new ConflictException('Không thể ghi nhận lượt mở liên kết chia sẻ lúc này.');
      }

      const state = await this.buildState(client, accountId, campaign, now);
      return {
        outcome: (inserted ? 'opened' : 'already_opened') as DealShareOpenOutcome,
        eligible: true,
        reason: `Đã mở liên kết chia sẻ deal ${openRow.offerTitle} từ ${openRow.sharerDisplayName} (chưa tính đơn cho đến khi mua và được sàn đối soát duyệt từ ${openRow.minOrderPoints} điểm).`,
        open: this.serializeOpen(openRow),
        ...state,
      };
    });
  }

  async validateClickShareOpen(
    accountId: string,
    offerId: string | null,
    productUrl: string,
    rawShareOpenId: unknown,
  ): Promise<{ shareOpenId: string | null; resolvedOfferId: string | null }> {
    if (rawShareOpenId === undefined || rawShareOpenId === null) {
      return { shareOpenId: null, resolvedOfferId: offerId };
    }
    if (typeof rawShareOpenId !== 'string' || !uuidPattern.test(rawShareOpenId.trim())) {
      throw new BadRequestException('Mã lượt mở liên kết chia sẻ không hợp lệ.');
    }
    const shareOpenId = rawShareOpenId.trim().toLowerCase();
    const { rows: [openRow] } = await this.db.query<{
      id: string;
      offerId: string;
      affiliateUrl: string | null;
    }>(`
      SELECT o.id, o.offer_id AS "offerId", off.affiliate_url AS "affiliateUrl"
      FROM loyalty_deal_share_opens o
      JOIN offers off ON off.id = o.offer_id
      WHERE o.id = $1 AND o.opener_id = $2
    `, [shareOpenId, accountId]);

    if (!openRow) {
      throw new NotFoundException('Không tìm thấy lượt mở liên kết chia sẻ.');
    }
    if (offerId !== null && offerId !== openRow.offerId) {
      throw new ConflictException('Deal đã chọn không khớp với lượt mở liên kết chia sẻ.');
    }
    if (offerId === null && openRow.affiliateUrl !== productUrl) {
      throw new ConflictException('Link sản phẩm không khớp với deal của liên kết chia sẻ.');
    }
    return { shareOpenId: openRow.id, resolvedOfferId: openRow.offerId };
  }

  async onOrderMatched(buyerId: string, clickId: string, orderNumber: string) {
    const now = this.clock.now();
    await this.wallet.withWalletLock(buyerId, async (client) => {
      const { rows: [clickRow] } = await client.query<{
        clickId: string;
        marketplaceId: AffiliateMarketplace;
        openId: string | null;
        campaignKey: string;
        linkId: string;
        sharerId: string;
        offerId: string;
        ruleId: string;
        ruleVersion: number;
        minOrderPoints: number;
        sharerRewardPoints: number;
        expiresAt: Date;
      }>(`
        SELECT
          click.id AS "clickId",
          click.marketplace_id AS "marketplaceId",
          click.deal_share_open_id AS "openId",
          o.campaign_key AS "campaignKey",
          o.link_id AS "linkId",
          o.sharer_id AS "sharerId",
          o.offer_id AS "offerId",
          o.rule_id AS "ruleId",
          o.rule_version AS "ruleVersion",
          o.min_order_points AS "minOrderPoints",
          o.sharer_reward_points AS "sharerRewardPoints",
          o.expires_at AS "expiresAt"
        FROM affiliate_clicks click
        JOIN loyalty_deal_share_opens o ON o.id = click.deal_share_open_id
        WHERE click.id = $1 AND click.account_id = $2
      `, [clickId, buyerId]);

      if (!clickRow?.openId) return;

      const { rows: [summary] } = await client.query<{ pendingPoints: number }>(`
        SELECT COALESCE(SUM(credit.points) FILTER (WHERE line.status = 'pending'), 0)::int AS "pendingPoints"
        FROM affiliate_order_lines line
        JOIN point_ledger_entries credit ON credit.source_key = 'affiliate-pending:' || line.id
        WHERE line.click_id = $1 AND line.marketplace_id = $2 AND line.order_number = $3
      `, [clickRow.clickId, clickRow.marketplaceId, orderNumber]);

      const expired = now.getTime() >= clickRow.expiresAt.getTime();
      const initialState: DealShareOrderState = expired ? 'expired' : 'pending';
      const note = expired
        ? `Đơn ${orderNumber} phát sinh quá thời hạn ghi nhận của lượt mở link chia sẻ (0 điểm).`
        : `Đơn ${orderNumber} đã khớp lượt nhấp chia sẻ, đang chờ sàn đối soát duyệt từ ${clickRow.minOrderPoints} điểm.`;

      await client.query(`
        INSERT INTO loyalty_deal_share_orders (
          campaign_key, link_id, open_id, sharer_id, buyer_id, offer_id, click_id,
          marketplace_id, order_number, rule_id, rule_version,
          min_order_points, sharer_reward_points,
          approved_points, pending_points, awarded_points, state, last_note, created_at
        )
        VALUES (
          $1, $2, $3, $4, $5, $6, $7,
          $8, $9, $10, $11,
          $12, $13,
          0, $14, 0, $15, $16, $17::timestamptz
        )
        ON CONFLICT (marketplace_id, order_number) DO NOTHING
      `, [
        clickRow.campaignKey,
        clickRow.linkId,
        clickRow.openId,
        clickRow.sharerId,
        buyerId,
        clickRow.offerId,
        clickRow.clickId,
        clickRow.marketplaceId,
        orderNumber,
        clickRow.ruleId,
        clickRow.ruleVersion,
        clickRow.minOrderPoints,
        clickRow.sharerRewardPoints,
        expired ? 0 : summary.pendingPoints,
        initialState,
        note,
        now.toISOString(),
      ]);
    });
  }

  async recordOrderEvent(buyerId: string, body: unknown) {
    const raw = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    const orderLineId = typeof raw.orderLineId === 'string' && uuidPattern.test(raw.orderLineId.trim())
      ? raw.orderLineId.trim().toLowerCase()
      : null;
    if (!orderLineId) {
      throw new BadRequestException('Mã dòng đơn không hợp lệ.');
    }

    return this.wallet.withWalletLock(buyerId, async (client) => {
      const now = this.clock.now();
      const snapshot = await this.inspectOrderLine(client, buyerId, orderLineId);
      if (!snapshot) {
        throw new NotFoundException('Không tìm thấy dòng đơn tích điểm.');
      }

      if (!snapshot.dealShareOpenId) {
        const campaign = await this.loadCampaignRule(client, defaultCampaignKey);
        await this.expireOverdueSharedOrders(client, campaign.campaignKey, now);
        const state = await this.buildState(client, buyerId, campaign, now);
        return {
          outcome: 'not_shared_order' as DealShareOrderOutcome,
          update: null as DealShareOrderUpdate | null,
          ...state,
        };
      }

      const update = await this.evaluateSharedOrder(client, buyerId, snapshot, now);
      const campaign = await this.loadCampaignRule(client, update.campaignKey);
      await this.expireOverdueSharedOrders(client, campaign.campaignKey, now);
      const state = await this.buildState(client, buyerId, campaign, now);
      return {
        outcome: update.outcome,
        update,
        ...state,
      };
    });
  }

  async onOrderReconciled(client: PoolClient, buyerId: string, orderLineId: string) {
    const snapshot = await this.inspectOrderLine(client, buyerId, orderLineId);
    if (!snapshot?.dealShareOpenId) return;
    await this.evaluateSharedOrder(client, buyerId, snapshot, this.clock.now());
  }

  async configureMockCampaign(viewer: Viewer, body: unknown) {
    if (viewer.role !== 'support') throw new ForbiddenException();
    const raw = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    const isReset = raw.reset === true;

    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT key FROM loyalty_deal_share_campaigns FOR UPDATE');

      if (isReset) {
        await client.query(`
          DELETE FROM point_ledger_entries
          WHERE deal_share_order_id IN (
            SELECT id FROM loyalty_deal_share_orders
            WHERE campaign_key NOT IN ($1, $2)
          )
        `, [defaultCampaignKey, disabledSampleCampaignKey]);
        await client.query(
          'DELETE FROM loyalty_deal_share_campaigns WHERE key NOT IN ($1, $2)',
          [defaultCampaignKey, disabledSampleCampaignKey],
        );
        await client.query(`
          UPDATE loyalty_deal_share_campaigns
          SET enabled = CASE WHEN key = $1 THEN true ELSE false END,
              title = CASE
                WHEN key = $1 THEN 'Bảng vàng chia sẻ deal Đợt 1'
                ELSE 'Chiến dịch chia sẻ Flash Sale mẫu'
              END,
              description = CASE
                WHEN key = $1 THEN 'Chia sẻ liên kết deal còn hạn cho bạn bè đặt đơn hợp lệ để nhận điểm khả dụng và đua thứ hạng Bảng vàng.'
                ELSE 'Chiến dịch mẫu ở trạng thái đang tắt để kiểm thử điều kiện bật/tắt chiến dịch chia sẻ deal.'
              END,
              ends_at = NULL
          WHERE key IN ($1, $2)
        `, [defaultCampaignKey, disabledSampleCampaignKey]);
        await client.query(
          'UPDATE loyalty_deal_share_rules SET active = (version = 1) WHERE campaign_key IN ($1, $2)',
          [defaultCampaignKey, disabledSampleCampaignKey],
        );

        const restored = await this.loadCampaignRule(client, defaultCampaignKey);
        await client.query('COMMIT');
        return {
          campaign: this.serializeCampaign(restored, this.clock.now()),
        };
      }

      const targetKey = raw.campaignKey === undefined
        ? defaultCampaignKey
        : parseCampaignKey(raw.campaignKey);

      const { rows: [existingCampaign] } = await client.query<{
        key: string;
        title: string;
        description: string;
        enabled: boolean;
        endsAt: Date | null;
      }>(`
        SELECT key, title, description, enabled, ends_at AS "endsAt"
        FROM loyalty_deal_share_campaigns
        WHERE key = $1
      `, [targetKey]);

      const hasRuleInput = raw.rule !== undefined && raw.rule !== null;
      const parsedRule = hasRuleInput ? validateRuleConfig(raw.rule) : null;

      if (!existingCampaign) {
        if (!parsedRule) {
          throw new NotFoundException('Không tìm thấy chiến dịch chia sẻ deal cần cập nhật.');
        }
        const title = raw.title === undefined
          ? `Chiến dịch chia sẻ ${targetKey}`
          : validateText(raw.title, 120, 'Tên chiến dịch chia sẻ deal');
        const description = raw.description === undefined
          ? 'Chiến dịch chia sẻ deal cấu hình thử nghiệm trên máy local.'
          : validateText(raw.description, 300, 'Mô tả chiến dịch chia sẻ deal');
        const enabled = raw.enabled === undefined ? true : Boolean(raw.enabled);
        if (raw.enabled !== undefined && typeof raw.enabled !== 'boolean') {
          throw new BadRequestException('Trạng thái bật/tắt chiến dịch phải là boolean.');
        }
        const endsAt = raw.endsAt === undefined || raw.endsAt === null
          ? null
          : parseExplicitIsoInstant(raw.endsAt, 'Thời điểm kết thúc chiến dịch');

        const { rows: [{ nextSort }] } = await client.query<{ nextSort: number }>(`
          SELECT COALESCE(MAX(sort_order), 0)::int + 1 AS "nextSort"
          FROM loyalty_deal_share_campaigns
        `);
        await client.query(`
          INSERT INTO loyalty_deal_share_campaigns (
            key, title, description, enabled, sort_order, ends_at
          )
          VALUES ($1, $2, $3, $4, $5, $6::timestamptz)
        `, [targetKey, title, description, enabled, nextSort, endsAt ? endsAt.toISOString() : null]);

        await client.query(`
          INSERT INTO loyalty_deal_share_rules (
            campaign_key, version, time_zone,
            min_order_points, sharer_reward_points, attribution_hours, max_rewarded_orders_per_sharer, active
          )
          VALUES ($1, 1, $2, $3, $4, $5, $6, true)
        `, [
          targetKey,
          parsedRule.timeZone,
          parsedRule.minOrderPoints,
          parsedRule.sharerRewardPoints,
          parsedRule.attributionHours,
          parsedRule.maxRewardedOrdersPerSharer,
        ]);
      } else {
        if (raw.enabled !== undefined && typeof raw.enabled !== 'boolean') {
          throw new BadRequestException('Trạng thái bật/tắt chiến dịch phải là boolean.');
        }
        const nextEnabled = raw.enabled === undefined ? existingCampaign.enabled : raw.enabled;
        const nextTitle = raw.title === undefined
          ? existingCampaign.title
          : validateText(raw.title, 120, 'Tên chiến dịch chia sẻ deal');
        const nextDescription = raw.description === undefined
          ? existingCampaign.description
          : validateText(raw.description, 300, 'Mô tả chiến dịch chia sẻ deal');
        const nextEndsAt = raw.endsAt === undefined
          ? existingCampaign.endsAt
          : (raw.endsAt === null
            ? null
            : parseExplicitIsoInstant(raw.endsAt, 'Thời điểm kết thúc chiến dịch'));

        await client.query(`
          UPDATE loyalty_deal_share_campaigns
          SET enabled = $2,
              title = $3,
              description = $4,
              ends_at = $5::timestamptz
          WHERE key = $1
        `, [
          targetKey,
          nextEnabled,
          nextTitle,
          nextDescription,
          nextEndsAt ? nextEndsAt.toISOString() : null,
        ]);

        if (parsedRule) {
          const { rows: [{ nextVersion }] } = await client.query<{ nextVersion: number }>(`
            SELECT COALESCE(MAX(version), 0)::int + 1 AS "nextVersion"
            FROM loyalty_deal_share_rules
            WHERE campaign_key = $1
          `, [targetKey]);
          await client.query(
            'UPDATE loyalty_deal_share_rules SET active = false WHERE campaign_key = $1 AND active',
            [targetKey],
          );
          await client.query(`
            INSERT INTO loyalty_deal_share_rules (
              campaign_key, version, time_zone,
              min_order_points, sharer_reward_points, attribution_hours, max_rewarded_orders_per_sharer, active
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, true)
          `, [
            targetKey,
            nextVersion,
            parsedRule.timeZone,
            parsedRule.minOrderPoints,
            parsedRule.sharerRewardPoints,
            parsedRule.attributionHours,
            parsedRule.maxRewardedOrdersPerSharer,
          ]);
        }
      }

      const updated = await this.loadCampaignRule(client, targetKey);
      await client.query('COMMIT');
      return {
        campaign: this.serializeCampaign(updated, this.clock.now()),
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  private async loadCampaignRule(
    connection: Connection,
    campaignKey: string,
    lock = false,
  ): Promise<CampaignRuleRow> {
    const lockClause = lock ? 'FOR SHARE OF c, r' : '';
    const { rows: [row] } = await connection.query<CampaignRuleRow>(`
      SELECT ${campaignRuleColumns}
      FROM loyalty_deal_share_campaigns c
      JOIN loyalty_deal_share_rules r ON r.campaign_key = c.key AND r.active
      WHERE c.key = $1
      ${lockClause}
    `, [campaignKey]);

    if (!row) {
      throw new NotFoundException('Không tìm thấy chiến dịch chia sẻ deal.');
    }
    return row;
  }

  private async expireOverdueSharedOrders(connection: Connection, campaignKey: string, now: Date) {
    await connection.query(`
      UPDATE loyalty_deal_share_orders dso
      SET state = 'expired',
          pending_points = 0,
          last_note = 'Đơn ' || dso.order_number || ' đã quá thời hạn ghi nhận của lượt mở link chia sẻ (0 điểm).',
          updated_at = statement_timestamp()
      FROM loyalty_deal_share_opens o
      WHERE dso.open_id = o.id
        AND dso.campaign_key = $1
        AND dso.state = 'pending'
        AND o.expires_at <= $2::timestamptz
    `, [campaignKey, now.toISOString()]);
  }

  private async findLinkBySharerAndOffer(
    connection: Connection,
    campaignKey: string,
    sharerId: string,
    offerId: string,
  ) {
    const { rows: [row] } = await connection.query<{ id: string; code: string }>(`
      SELECT id, code
      FROM loyalty_deal_share_links
      WHERE campaign_key = $1 AND sharer_id = $2 AND offer_id = $3
    `, [campaignKey, sharerId, offerId]);
    return row ?? null;
  }

  private async findOpenById(connection: Connection, openId: string): Promise<ShareOpenRow | null> {
    const { rows: [row] } = await connection.query<ShareOpenRow>(`
      SELECT ${openSelectColumns}
      FROM loyalty_deal_share_opens o
      JOIN loyalty_deal_share_campaigns c ON c.key = o.campaign_key
      JOIN loyalty_deal_share_links l ON l.id = o.link_id
      JOIN accounts sharer ON sharer.id = o.sharer_id
      JOIN offers off ON off.id = o.offer_id
      WHERE o.id = $1
    `, [openId]);
    return row ?? null;
  }

  private async findOpenByRequest(
    connection: Connection,
    openerId: string,
    requestId: string,
  ): Promise<ShareOpenRow | null> {
    const { rows: [row] } = await connection.query<ShareOpenRow>(`
      SELECT ${openSelectColumns}
      FROM loyalty_deal_share_opens o
      JOIN loyalty_deal_share_campaigns c ON c.key = o.campaign_key
      JOIN loyalty_deal_share_links l ON l.id = o.link_id
      JOIN accounts sharer ON sharer.id = o.sharer_id
      JOIN offers off ON off.id = o.offer_id
      WHERE o.opener_id = $1 AND o.request_id = $2::uuid
    `, [openerId, requestId]);
    return row ?? null;
  }

  private async inspectOrderLine(
    client: PoolClient,
    buyerId: string,
    orderLineId: string,
  ): Promise<AffiliateSharedOrderSnapshot | null> {
    const { rows: [target] } = await client.query<{
      clickId: string;
      dealShareOpenId: string | null;
      marketplaceId: AffiliateMarketplace;
      orderNumber: string;
      lineStatus: OrderStatus;
    }>(`
      SELECT
        click.id AS "clickId",
        click.deal_share_open_id AS "dealShareOpenId",
        line.marketplace_id AS "marketplaceId",
        line.order_number AS "orderNumber",
        line.status AS "lineStatus"
      FROM affiliate_order_lines line
      JOIN affiliate_clicks click ON click.id = line.click_id
      WHERE line.id = $1 AND click.account_id = $2
    `, [orderLineId, buyerId]);

    if (!target) return null;

    const { rows: [summary] } = await client.query<{
      anyApproved: boolean;
      anyPending: boolean;
      anyReturned: boolean;
      approvedPoints: number;
      pendingPoints: number;
    }>(`
      SELECT
        COALESCE(BOOL_OR(sibling.status = 'approved'), false) AS "anyApproved",
        COALESCE(BOOL_OR(sibling.status = 'pending'), false) AS "anyPending",
        COALESCE(BOOL_OR(sibling.status = 'returned'), false) AS "anyReturned",
        COALESCE(SUM(credit.points) FILTER (WHERE sibling.status = 'approved'), 0)::int AS "approvedPoints",
        COALESCE(SUM(credit.points) FILTER (WHERE sibling.status = 'pending'), 0)::int AS "pendingPoints"
      FROM affiliate_order_lines sibling
      JOIN affiliate_clicks click ON click.id = sibling.click_id
      JOIN point_ledger_entries credit ON credit.source_key = 'affiliate-pending:' || sibling.id
      WHERE click.account_id = $1
        AND sibling.marketplace_id = $2
        AND sibling.order_number = $3
    `, [buyerId, target.marketplaceId, target.orderNumber]);

    return {
      ...target,
      ...summary,
    };
  }

  private async ensureAndLockShareOrder(
    client: PoolClient,
    buyerId: string,
    snapshot: AffiliateSharedOrderSnapshot,
    now: Date,
  ): Promise<ShareOrderRow | null> {
    if (!snapshot.dealShareOpenId) return null;

    const { rows: [openMeta] } = await client.query<{
      openId: string;
      campaignKey: string;
      linkId: string;
      sharerId: string;
      offerId: string;
      ruleId: string;
      ruleVersion: number;
      minOrderPoints: number;
      sharerRewardPoints: number;
    }>(`
      SELECT
        o.id AS "openId",
        o.campaign_key AS "campaignKey",
        o.link_id AS "linkId",
        o.sharer_id AS "sharerId",
        o.offer_id AS "offerId",
        o.rule_id AS "ruleId",
        o.rule_version AS "ruleVersion",
        o.min_order_points AS "minOrderPoints",
        o.sharer_reward_points AS "sharerRewardPoints"
      FROM loyalty_deal_share_opens o
      WHERE o.id = $1 AND o.opener_id = $2
    `, [snapshot.dealShareOpenId, buyerId]);

    if (!openMeta) return null;

    await client.query(`
      INSERT INTO loyalty_deal_share_orders (
        campaign_key, link_id, open_id, sharer_id, buyer_id, offer_id, click_id,
        marketplace_id, order_number, rule_id, rule_version,
        min_order_points, sharer_reward_points,
        approved_points, pending_points, awarded_points, state, last_note, created_at
      )
      VALUES (
        $1, $2, $3, $4, $5, $6, $7,
        $8, $9, $10, $11,
        $12, $13,
        0, $14, 0, 'pending', $15, $16::timestamptz
      )
      ON CONFLICT (marketplace_id, order_number) DO NOTHING
    `, [
      openMeta.campaignKey,
      openMeta.linkId,
      openMeta.openId,
      openMeta.sharerId,
      buyerId,
      openMeta.offerId,
      snapshot.clickId,
      snapshot.marketplaceId,
      snapshot.orderNumber,
      openMeta.ruleId,
      openMeta.ruleVersion,
      openMeta.minOrderPoints,
      openMeta.sharerRewardPoints,
      snapshot.pendingPoints,
      `Đơn ${snapshot.orderNumber} đang chờ sàn đối soát duyệt điểm.`,
      now.toISOString(),
    ]);

    const { rows: [locked] } = await client.query<{ id: string }>(`
      SELECT id
      FROM loyalty_deal_share_orders
      WHERE marketplace_id = $1 AND order_number = $2
      FOR UPDATE
    `, [snapshot.marketplaceId, snapshot.orderNumber]);
    if (!locked) return null;

    const { rows: [row] } = await client.query<ShareOrderRow>(`
      SELECT ${shareOrderSelectColumns}
      FROM loyalty_deal_share_orders dso
      JOIN loyalty_deal_share_links l ON l.id = dso.link_id
      JOIN loyalty_deal_share_opens o ON o.id = dso.open_id
      JOIN accounts buyer ON buyer.id = dso.buyer_id
      JOIN offers off ON off.id = dso.offer_id
      WHERE dso.id = $1
    `, [locked.id]);

    return row ?? null;
  }

  private async evaluateSharedOrder(
    client: PoolClient,
    buyerId: string,
    snapshot: AffiliateSharedOrderSnapshot,
    now: Date,
  ): Promise<DealShareOrderUpdate> {
    const shareOrder = await this.ensureAndLockShareOrder(client, buyerId, snapshot, now);
    if (!shareOrder) {
      throw new NotFoundException('Không tìm thấy đơn chia sẻ deal tương ứng.');
    }

    if (shareOrder.state === 'revoked') {
      return this.toOrderUpdate(shareOrder, 'already_revoked', 0);
    }

    if (shareOrder.state === 'qualified') {
      if (snapshot.approvedPoints >= shareOrder.minOrderPoints) {
        if (
          shareOrder.approvedPoints !== snapshot.approvedPoints
          || shareOrder.pendingPoints !== snapshot.pendingPoints
        ) {
          await client.query(`
            UPDATE loyalty_deal_share_orders
            SET approved_points = $2,
                pending_points = $3,
                updated_at = statement_timestamp()
            WHERE id = $1
          `, [shareOrder.id, snapshot.approvedPoints, snapshot.pendingPoints]);
          shareOrder.approvedPoints = snapshot.approvedPoints;
          shareOrder.pendingPoints = snapshot.pendingPoints;
        }
        return this.toOrderUpdate(shareOrder, 'already_qualified', 0);
      }

      // Reconciliation returned items and dropped approved points below locked minOrderPoints -> revoke once!
      const revokeNote =
        `Đơn ${shareOrder.orderNumber} đã hoàn hàng sau đối soát (còn ${snapshot.approvedPoints}/${shareOrder.minOrderPoints} điểm duyệt) — `
        + `đã thu hồi -${shareOrder.sharerRewardPoints} điểm thưởng chia sẻ.`;

      await client.query(`
        UPDATE loyalty_deal_share_orders
        SET state = 'revoked',
            approved_points = $2,
            pending_points = $3,
            awarded_points = 0,
            revoked_at = $4::timestamptz,
            last_note = $5,
            updated_at = statement_timestamp()
        WHERE id = $1
      `, [
        shareOrder.id,
        snapshot.approvedPoints,
        snapshot.pendingPoints,
        now.toISOString(),
        revokeNote,
      ]);

      const revokeReason =
        `Thu hồi thưởng chia sẻ deal ${shareOrder.offerTitle} (mã ${shareOrder.linkCode}) `
        + `do đơn ${shareOrder.orderNumber} hoàn hàng dưới ngưỡng ${shareOrder.minOrderPoints} điểm (thể lệ v${shareOrder.ruleVersion}).`;
      const { rowCount: revokedLedgerCount } = await client.query(`
        INSERT INTO point_ledger_entries (
          account_id, deal_share_order_id, source_key, balance, points, reason, created_at
        )
        VALUES ($1, $2, $3, 'available', $4, $5, statement_timestamp())
        ON CONFLICT (source_key) DO NOTHING
      `, [
        shareOrder.sharerId,
        shareOrder.id,
        `loyalty-deal-share-revoke:${shareOrder.id}`,
        -shareOrder.sharerRewardPoints,
        revokeReason,
      ]);

      shareOrder.state = 'revoked';
      shareOrder.approvedPoints = snapshot.approvedPoints;
      shareOrder.pendingPoints = snapshot.pendingPoints;
      shareOrder.awardedPoints = 0;
      shareOrder.revokedAt = now;
      shareOrder.lastNote = revokeNote;

      return this.toOrderUpdate(
        shareOrder,
        'revoked',
        revokedLedgerCount ? -shareOrder.sharerRewardPoints : 0,
      );
    }

    if (shareOrder.state === 'expired' || now.getTime() >= shareOrder.openExpiresAt.getTime()) {
      const expiredNote = `Đơn ${shareOrder.orderNumber} quá thời hạn ghi nhận của lượt mở link chia sẻ (0 điểm).`;
      if (shareOrder.state !== 'expired' || shareOrder.lastNote !== expiredNote) {
        await client.query(`
          UPDATE loyalty_deal_share_orders
          SET state = 'expired',
              approved_points = $2,
              pending_points = 0,
              last_note = $3,
              updated_at = statement_timestamp()
          WHERE id = $1
        `, [shareOrder.id, snapshot.approvedPoints, expiredNote]);
        shareOrder.state = 'expired';
        shareOrder.approvedPoints = snapshot.approvedPoints;
        shareOrder.pendingPoints = 0;
        shareOrder.lastNote = expiredNote;
      }
      return this.toOrderUpdate(shareOrder, 'expired', 0);
    }

    if (shareOrder.state === 'limit_reached') {
      return this.toOrderUpdate(shareOrder, 'limit_reached', 0);
    }

    if (shareOrder.state === 'rejected') {
      return this.toOrderUpdate(shareOrder, 'order_rejected', 0);
    }

    // State is 'pending' or 'insufficient_order' within valid attribution window
    if (snapshot.approvedPoints >= shareOrder.minOrderPoints) {
      await client.query(`
        SELECT id
        FROM loyalty_deal_share_links
        WHERE campaign_key = $1 AND sharer_id = $2
        ORDER BY id ASC
        FOR UPDATE
      `, [shareOrder.campaignKey, shareOrder.sharerId]);

      const { rows: [{ qualifiedCount }] } = await client.query<{ qualifiedCount: number }>(`
        SELECT COUNT(*)::int AS "qualifiedCount"
        FROM loyalty_deal_share_orders
        WHERE campaign_key = $1 AND sharer_id = $2 AND state = 'qualified'
      `, [shareOrder.campaignKey, shareOrder.sharerId]);

      if (qualifiedCount >= shareOrder.maxRewardedOrdersPerSharer) {
        const limitNote = 'Người chia sẻ đã đạt giới hạn số đơn nhận thưởng trong chiến dịch này.';
        await client.query(`
          UPDATE loyalty_deal_share_orders
          SET state = 'limit_reached',
              approved_points = $2,
              pending_points = $3,
              last_note = $4,
              updated_at = statement_timestamp()
          WHERE id = $1
        `, [shareOrder.id, snapshot.approvedPoints, snapshot.pendingPoints, limitNote]);
        shareOrder.state = 'limit_reached';
        shareOrder.approvedPoints = snapshot.approvedPoints;
        shareOrder.pendingPoints = snapshot.pendingPoints;
        shareOrder.lastNote = limitNote;
        return this.toOrderUpdate(shareOrder, 'limit_reached', 0);
      }

      const marketplaceName = marketplaceNames[shareOrder.marketplaceId];
      const qualifiedNote =
        `Đơn ${shareOrder.orderNumber} (${marketplaceName} · ${snapshot.approvedPoints} điểm duyệt) `
        + `đủ điều kiện: cộng +${shareOrder.sharerRewardPoints} điểm khả dụng cho người chia sẻ (thể lệ v${shareOrder.ruleVersion}).`;

      await client.query(`
        UPDATE loyalty_deal_share_orders
        SET state = 'qualified',
            approved_points = $2,
            pending_points = $3,
            awarded_points = $4,
            qualified_at = $5::timestamptz,
            last_note = $6,
            updated_at = statement_timestamp()
        WHERE id = $1
      `, [
        shareOrder.id,
        snapshot.approvedPoints,
        snapshot.pendingPoints,
        shareOrder.sharerRewardPoints,
        now.toISOString(),
        qualifiedNote,
      ]);

      const rewardReason =
        `Thưởng chia sẻ deal ${shareOrder.offerTitle} (mã ${shareOrder.linkCode}) khi ${shareOrder.buyerDisplayName} `
        + `hoàn thành đơn ${shareOrder.orderNumber} đạt ${snapshot.approvedPoints} điểm duyệt (thể lệ v${shareOrder.ruleVersion}).`;
      const { rowCount: creditedCount } = await client.query(`
        INSERT INTO point_ledger_entries (
          account_id, deal_share_order_id, source_key, balance, points, reason, created_at
        )
        VALUES ($1, $2, $3, 'available', $4, $5, statement_timestamp())
        ON CONFLICT (source_key) DO NOTHING
      `, [
        shareOrder.sharerId,
        shareOrder.id,
        `loyalty-deal-share-credit:${shareOrder.id}`,
        shareOrder.sharerRewardPoints,
        rewardReason,
      ]);

      shareOrder.state = 'qualified';
      shareOrder.approvedPoints = snapshot.approvedPoints;
      shareOrder.pendingPoints = snapshot.pendingPoints;
      shareOrder.awardedPoints = shareOrder.sharerRewardPoints;
      shareOrder.qualifiedAt = now;
      shareOrder.lastNote = qualifiedNote;

      return this.toOrderUpdate(
        shareOrder,
        creditedCount ? 'qualified' : 'already_qualified',
        creditedCount ? shareOrder.sharerRewardPoints : 0,
      );
    }

    if (snapshot.anyPending) {
      const pendingNote = snapshot.approvedPoints > 0
        ? `Đơn ${shareOrder.orderNumber} hiện đạt ${snapshot.approvedPoints}/${shareOrder.minOrderPoints} điểm duyệt, đang chờ đối soát dòng còn lại.`
        : `Đơn ${shareOrder.orderNumber} đang chờ sàn đối soát duyệt từ ${shareOrder.minOrderPoints} điểm.`;
      await client.query(`
        UPDATE loyalty_deal_share_orders
        SET state = 'pending',
            approved_points = $2,
            pending_points = $3,
            last_note = $4,
            updated_at = statement_timestamp()
        WHERE id = $1
      `, [shareOrder.id, snapshot.approvedPoints, snapshot.pendingPoints, pendingNote]);
      shareOrder.state = 'pending';
      shareOrder.approvedPoints = snapshot.approvedPoints;
      shareOrder.pendingPoints = snapshot.pendingPoints;
      shareOrder.lastNote = pendingNote;
      return this.toOrderUpdate(shareOrder, 'pending', 0);
    }

    if (snapshot.anyApproved) {
      const insufficientNote =
        `Đơn ${shareOrder.orderNumber} đạt ${snapshot.approvedPoints}/${shareOrder.minOrderPoints} điểm duyệt — `
        + `chưa đạt ngưỡng đơn đủ điều kiện của thể lệ v${shareOrder.ruleVersion}.`;
      await client.query(`
        UPDATE loyalty_deal_share_orders
        SET state = 'insufficient_order',
            approved_points = $2,
            pending_points = 0,
            last_note = $3,
            updated_at = statement_timestamp()
        WHERE id = $1
      `, [shareOrder.id, snapshot.approvedPoints, insufficientNote]);
      shareOrder.state = 'insufficient_order';
      shareOrder.approvedPoints = snapshot.approvedPoints;
      shareOrder.pendingPoints = 0;
      shareOrder.lastNote = insufficientNote;
      return this.toOrderUpdate(shareOrder, 'insufficient_order', 0);
    }

    const rejectedNote = snapshot.anyReturned
      ? `Đơn ${shareOrder.orderNumber} đã hoàn hàng, không đủ điều kiện nhận thưởng chia sẻ.`
      : `Đơn ${shareOrder.orderNumber} đã bị sàn từ chối điểm, không đủ điều kiện nhận thưởng chia sẻ.`;
    await client.query(`
      UPDATE loyalty_deal_share_orders
      SET state = 'rejected',
          approved_points = 0,
          pending_points = 0,
          last_note = $2,
          updated_at = statement_timestamp()
      WHERE id = $1
    `, [shareOrder.id, rejectedNote]);
    shareOrder.state = 'rejected';
    shareOrder.approvedPoints = 0;
    shareOrder.pendingPoints = 0;
    shareOrder.lastNote = rejectedNote;
    return this.toOrderUpdate(shareOrder, 'order_rejected', 0);
  }

  private toOrderUpdate(
    order: ShareOrderRow,
    outcome: DealShareOrderOutcome,
    awardedPointsDelta: number,
  ): DealShareOrderUpdate {
    return {
      shareOrderId: order.id,
      shareOrderCode: `CSDL-${order.shareOrderNumber}`,
      campaignKey: order.campaignKey,
      linkCode: order.linkCode,
      orderNumber: order.orderNumber,
      outcome,
      state: order.state,
      ruleVersion: order.ruleVersion,
      minOrderPoints: order.minOrderPoints,
      approvedPoints: order.approvedPoints,
      pendingPoints: order.pendingPoints,
      awardedPointsDelta,
      netAwardedPoints: order.awardedPoints,
      note: order.lastNote,
    };
  }

  private serializeCampaign(row: CampaignRuleRow, now: Date) {
    const calendar = campaignCalendar(now, row.timeZone);
    return {
      key: row.campaignKey,
      title: row.title,
      description: row.description,
      enabled: row.enabled,
      ruleId: row.ruleId,
      ruleVersion: row.ruleVersion,
      timeZone: row.timeZone,
      minOrderPoints: row.minOrderPoints,
      sharerRewardPoints: row.sharerRewardPoints,
      attributionHours: row.attributionHours,
      maxRewardedOrdersPerSharer: row.maxRewardedOrdersPerSharer,
      startsAt: row.startsAt.toISOString(),
      endsAt: row.endsAt ? row.endsAt.toISOString() : null,
      expired: row.endsAt !== null && now.getTime() >= row.endsAt.getTime(),
      sampleDisabledCode: row.campaignKey === disabledSampleCampaignKey ? sampleDisabledCode : null,
      ...calendar,
    };
  }

  private serializeOpen(row: ShareOpenRow) {
    return {
      id: row.id,
      openCode: `LMCS-${row.openNumber}`,
      campaignKey: row.campaignKey,
      campaignTitle: row.campaignTitle,
      linkId: row.linkId,
      linkCode: row.linkCode,
      sharerDisplayName: row.sharerDisplayName,
      offerId: row.offerId,
      offerTitle: row.offerTitle,
      marketplaceId: row.marketplaceId,
      marketplaceName: marketplaceNames[row.marketplaceId],
      ruleVersion: row.ruleVersion,
      ruleLocked: true,
      timeZone: row.timeZone,
      minOrderPoints: row.minOrderPoints,
      sharerRewardPoints: row.sharerRewardPoints,
      openedAt: row.openedAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
    };
  }

  private async buildState(
    client: PoolClient,
    accountId: string,
    selected: CampaignRuleRow,
    now: Date,
  ) {
    const rawAvailable = await this.wallet.availablePoints(client, accountId);
    const availablePoints = Math.max(0, rawAvailable);

    const { rows: campaignRows } = await client.query<CampaignRuleRow>(`
      SELECT ${campaignRuleColumns}
      FROM loyalty_deal_share_campaigns c
      JOIN loyalty_deal_share_rules r ON r.campaign_key = c.key AND r.active
      ORDER BY c.sort_order ASC, c.created_at ASC, c.key ASC
    `);

    const { rows: shareableDealRows } = await client.query<{
      id: string;
      title: string;
      marketplaceId: AffiliateMarketplace;
      marketplaceName: string;
      priceVnd: number;
      expiresAt: Date;
    }>(`
      SELECT
        o.id,
        o.title,
        o.marketplace_id AS "marketplaceId",
        m.name AS "marketplaceName",
        o.price_vnd AS "priceVnd",
        o.expires_at AS "expiresAt"
      FROM offers o
      JOIN marketplaces m ON m.id = o.marketplace_id
      WHERE o.kind = 'deal'
        AND NOT o.hidden
        AND o.starts_at <= $1::timestamptz
        AND (o.hide_at IS NULL OR o.hide_at > $1::timestamptz)
        AND o.affiliate_url IS NOT NULL
        AND o.expires_at > CURRENT_TIMESTAMP
        AND o.expires_at > $1::timestamptz
      ORDER BY o.sort_order ASC, o.id ASC
    `, [now.toISOString()]);

    const { rows: myLinkRows } = await client.query<{
      id: string;
      linkNumber: string;
      code: string;
      offerId: string;
      offerTitle: string;
      marketplaceId: AffiliateMarketplace;
      offerExpired: boolean;
      ruleVersion: number;
      createdAt: Date;
      openCount: number;
      uniqueOpeners: number;
      pendingOrders: number;
      qualifyingOrders: number;
      ineligibleOrders: number;
      earnedPoints: number;
    }>(`
      SELECT
        l.id,
        l.link_number::text AS "linkNumber",
        l.code,
        l.offer_id AS "offerId",
        off.title AS "offerTitle",
        off.marketplace_id AS "marketplaceId",
        (off.expires_at <= CURRENT_TIMESTAMP OR off.expires_at <= $3::timestamptz) AS "offerExpired",
        l.rule_version AS "ruleVersion",
        l.created_at AS "createdAt",
        COALESCE(op.open_count, 0)::int AS "openCount",
        COALESCE(op.unique_openers, 0)::int AS "uniqueOpeners",
        COALESCE(ord.pending_orders, 0)::int AS "pendingOrders",
        COALESCE(ord.qualifying_orders, 0)::int AS "qualifyingOrders",
        COALESCE(ord.ineligible_orders, 0)::int AS "ineligibleOrders",
        COALESCE(ord.earned_points, 0)::int AS "earnedPoints"
      FROM loyalty_deal_share_links l
      JOIN offers off ON off.id = l.offer_id
      LEFT JOIN LATERAL (
        SELECT
          COUNT(*)::int AS open_count,
          COUNT(DISTINCT o.opener_id)::int AS unique_openers
        FROM loyalty_deal_share_opens o
        WHERE o.link_id = l.id
      ) op ON true
      LEFT JOIN LATERAL (
        SELECT
          COUNT(*) FILTER (WHERE dso.state = 'pending')::int AS pending_orders,
          COUNT(*) FILTER (WHERE dso.state = 'qualified')::int AS qualifying_orders,
          COUNT(*) FILTER (WHERE dso.state NOT IN ('pending', 'qualified'))::int AS ineligible_orders,
          COALESCE(SUM(dso.awarded_points) FILTER (WHERE dso.state = 'qualified'), 0)::int AS earned_points
        FROM loyalty_deal_share_orders dso
        WHERE dso.link_id = l.id
      ) ord ON true
      WHERE l.campaign_key = $1 AND l.sharer_id = $2
      ORDER BY l.created_at DESC, l.link_number DESC
    `, [selected.campaignKey, accountId, now.toISOString()]);

    const { rows: mySharedOrderRows } = await client.query<ShareOrderRow>(`
      SELECT ${shareOrderSelectColumns}
      FROM loyalty_deal_share_orders dso
      JOIN loyalty_deal_share_links l ON l.id = dso.link_id
      JOIN loyalty_deal_share_opens o ON o.id = dso.open_id
      JOIN accounts buyer ON buyer.id = dso.buyer_id
      JOIN offers off ON off.id = dso.offer_id
      WHERE dso.campaign_key = $1 AND dso.sharer_id = $2
      ORDER BY dso.created_at DESC, dso.share_order_number DESC
    `, [selected.campaignKey, accountId]);

    const { rows: openedRows } = await client.query<ShareOpenRow & {
      expired: boolean;
      orderCount: number;
      qualifiedOrderCount: number;
    }>(`
      SELECT DISTINCT ON (o.link_id)
        ${openSelectColumns},
        (o.expires_at <= $3::timestamptz) AS expired,
        COALESCE(ord.order_count, 0)::int AS "orderCount",
        COALESCE(ord.qualified_count, 0)::int AS "qualifiedOrderCount"
      FROM loyalty_deal_share_opens o
      JOIN loyalty_deal_share_campaigns c ON c.key = o.campaign_key
      JOIN loyalty_deal_share_links l ON l.id = o.link_id
      JOIN accounts sharer ON sharer.id = o.sharer_id
      JOIN offers off ON off.id = o.offer_id
      LEFT JOIN LATERAL (
        SELECT
          COUNT(*)::int AS order_count,
          COUNT(*) FILTER (WHERE dso.state = 'qualified')::int AS qualified_count
        FROM loyalty_deal_share_orders dso
        WHERE dso.open_id = o.id
      ) ord ON true
      WHERE o.campaign_key = $1 AND o.opener_id = $2
      ORDER BY o.link_id, o.opened_at DESC, o.open_number DESC
    `, [selected.campaignKey, accountId, now.toISOString()]);

    openedRows.sort((first, second) => second.openedAt.getTime() - first.openedAt.getTime());

    const { rows: leaderboardRaw } = await client.query<{
      accountId: string;
      displayName: string;
      linkCount: number;
      openCount: number;
      uniqueOpeners: number;
      pendingOrders: number;
      qualifyingOrders: number;
      ineligibleOrders: number;
      earnedPoints: number;
      earliestQualifiedAt: Date | null;
      earliestLinkAt: Date;
    }>(`
      WITH participants AS (
        SELECT
          l.sharer_id AS account_id,
          COUNT(*)::int AS link_count,
          MIN(l.created_at) AS earliest_link_at
        FROM loyalty_deal_share_links l
        WHERE l.campaign_key = $1 AND l.sharer_id IS NOT NULL
        GROUP BY l.sharer_id
      ),
      open_stats AS (
        SELECT
          o.sharer_id AS account_id,
          COUNT(*)::int AS open_count,
          COUNT(DISTINCT o.opener_id)::int AS unique_openers
        FROM loyalty_deal_share_opens o
        WHERE o.campaign_key = $1
        GROUP BY o.sharer_id
      ),
      order_stats AS (
        SELECT
          dso.sharer_id AS account_id,
          COUNT(*) FILTER (WHERE dso.state = 'pending')::int AS pending_orders,
          COUNT(*) FILTER (WHERE dso.state = 'qualified')::int AS qualifying_orders,
          COUNT(*) FILTER (WHERE dso.state NOT IN ('pending', 'qualified'))::int AS ineligible_orders,
          COALESCE(SUM(dso.awarded_points) FILTER (WHERE dso.state = 'qualified'), 0)::int AS earned_points,
          MIN(dso.qualified_at) FILTER (WHERE dso.state = 'qualified') AS earliest_qualified_at
        FROM loyalty_deal_share_orders dso
        WHERE dso.campaign_key = $1
        GROUP BY dso.sharer_id
      )
      SELECT
        p.account_id AS "accountId",
        acc.display_name AS "displayName",
        p.link_count AS "linkCount",
        COALESCE(op.open_count, 0)::int AS "openCount",
        COALESCE(op.unique_openers, 0)::int AS "uniqueOpeners",
        COALESCE(ord.pending_orders, 0)::int AS "pendingOrders",
        COALESCE(ord.qualifying_orders, 0)::int AS "qualifyingOrders",
        COALESCE(ord.ineligible_orders, 0)::int AS "ineligibleOrders",
        COALESCE(ord.earned_points, 0)::int AS "earnedPoints",
        ord.earliest_qualified_at AS "earliestQualifiedAt",
        p.earliest_link_at AS "earliestLinkAt"
      FROM participants p
      JOIN accounts acc ON acc.id = p.account_id
      LEFT JOIN open_stats op ON op.account_id = p.account_id
      LEFT JOIN order_stats ord ON ord.account_id = p.account_id
      ORDER BY
        COALESCE(ord.qualifying_orders, 0) DESC,
        COALESCE(ord.earned_points, 0) DESC,
        COALESCE(ord.pending_orders, 0) DESC,
        ord.earliest_qualified_at ASC NULLS LAST,
        COALESCE(op.open_count, 0) DESC,
        p.earliest_link_at ASC,
        p.account_id ASC
    `, [selected.campaignKey]);

    const leaderboard = leaderboardRaw.map((row, index) => ({
      rank: index + 1,
      displayName: row.displayName,
      isCurrentUser: row.accountId === accountId,
      linkCount: row.linkCount,
      openCount: row.openCount,
      uniqueOpeners: row.uniqueOpeners,
      pendingOrders: row.pendingOrders,
      qualifyingOrders: row.qualifyingOrders,
      ineligibleOrders: row.ineligibleOrders,
      earnedPoints: row.earnedPoints,
      lastQualifiedAt: row.earliestQualifiedAt ? row.earliestQualifiedAt.toISOString() : null,
    }));

    const meOnBoard = leaderboard.find((entry) => entry.isCurrentUser) ?? null;
    const totalOpens = myLinkRows.reduce((sum, item) => sum + item.openCount, 0);
    const { rows: [{ distinctOpeners }] } = await client.query<{ distinctOpeners: number }>(`
      SELECT COUNT(DISTINCT opener_id)::int AS "distinctOpeners"
      FROM loyalty_deal_share_opens
      WHERE campaign_key = $1 AND sharer_id = $2
    `, [selected.campaignKey, accountId]);
    const pendingOrders = myLinkRows.reduce((sum, item) => sum + item.pendingOrders, 0);
    const qualifyingOrders = myLinkRows.reduce((sum, item) => sum + item.qualifyingOrders, 0);
    const ineligibleOrders = myLinkRows.reduce((sum, item) => sum + item.ineligibleOrders, 0);
    const earnedPoints = myLinkRows.reduce((sum, item) => sum + item.earnedPoints, 0);

    return {
      campaigns: campaignRows.map((row) => this.serializeCampaign(row, now)),
      campaign: this.serializeCampaign(selected, now),
      availablePoints,
      shareableDeals: shareableDealRows.map((deal) => ({
        id: deal.id,
        title: deal.title,
        marketplaceId: deal.marketplaceId,
        marketplaceName: deal.marketplaceName,
        priceVnd: deal.priceVnd,
        expiresAt: deal.expiresAt.toISOString(),
      })),
      mySummary: {
        rank: meOnBoard?.rank ?? null,
        linkCount: myLinkRows.length,
        openCount: totalOpens,
        uniqueOpeners: distinctOpeners,
        pendingOrders,
        qualifyingOrders,
        ineligibleOrders,
        earnedPoints,
        maxRewardedOrders: selected.maxRewardedOrdersPerSharer,
        remainingRewardSlots: Math.max(0, selected.maxRewardedOrdersPerSharer - qualifyingOrders),
      },
      myLinks: myLinkRows.map((link) => {
        const shareUrl = buildShareUrl(link.code);
        return {
          id: link.id,
          code: link.code,
          shareUrl,
          shareText: `Săn deal ${link.offerTitle} trên Noti qua liên kết chia sẻ: ${shareUrl}`,
          offerId: link.offerId,
          offerTitle: link.offerTitle,
          marketplaceId: link.marketplaceId,
          marketplaceName: marketplaceNames[link.marketplaceId],
          offerExpired: link.offerExpired,
          ruleVersion: link.ruleVersion,
          createdAt: link.createdAt.toISOString(),
          openCount: link.openCount,
          uniqueOpeners: link.uniqueOpeners,
          pendingOrders: link.pendingOrders,
          qualifyingOrders: link.qualifyingOrders,
          ineligibleOrders: link.ineligibleOrders,
          earnedPoints: link.earnedPoints,
        };
      }),
      mySharedOrders: mySharedOrderRows.map((order) => ({
        id: order.id,
        shareOrderCode: `CSDL-${order.shareOrderNumber}`,
        linkCode: order.linkCode,
        offerId: order.offerId,
        offerTitle: order.offerTitle,
        buyerDisplayName: order.buyerDisplayName,
        marketplaceId: order.marketplaceId,
        marketplaceName: marketplaceNames[order.marketplaceId],
        orderNumber: order.orderNumber,
        ruleVersion: order.ruleVersion,
        minOrderPoints: order.minOrderPoints,
        sharerRewardPoints: order.sharerRewardPoints,
        approvedPoints: order.approvedPoints,
        pendingPoints: order.pendingPoints,
        awardedPoints: order.awardedPoints,
        state: order.state,
        lastNote: order.lastNote,
        createdAt: order.createdAt.toISOString(),
        qualifiedAt: order.qualifiedAt ? order.qualifiedAt.toISOString() : null,
        revokedAt: order.revokedAt ? order.revokedAt.toISOString() : null,
      })),
      openedShares: openedRows.map((open) => ({
        ...this.serializeOpen(open),
        expired: open.expired,
        orderCount: open.orderCount,
        qualifiedOrderCount: open.qualifiedOrderCount,
      })),
      leaderboard,
    };
  }
}

