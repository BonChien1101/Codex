import {
  BadRequestException,
  Controller,
  Get,
  NotFoundException,
  Param,
  Query,
  Redirect,
} from '@nestjs/common';

import { Database } from './database';
import { LoyaltyClock } from './loyalty/campaign-time';

interface Shortcut {
  id: string;
  name: string;
}

interface HomeOffer {
  id: string;
  kind: 'deal' | 'voucher';
  title: string;
  description: string;
  marketplaceId: string;
  categoryId: string;
  priceVnd: number | null;
  voucherCode: string | null;
  startsAt: string;
  expiresAt: string;
  expired: boolean;
}

interface HomeCatalog {
  marketplaces: Shortcut[];
  categories: Shortcut[];
  offers: HomeOffer[];
}

interface OfferDetails extends HomeOffer {
  marketplaceName: string;
  categoryName: string;
  terms: string | null;
  imageAsset: string | null;
  videoAsset: string | null;
  hasAffiliateLink: boolean;
}

const dealPageSize = 2;
const offerOrder = 'ORDER BY sort_order, id';

function offerColumns(nowParam: string) {
  return `
    o.id, o.kind, o.title, o.description, o.marketplace_id AS "marketplaceId",
    o.category_id AS "categoryId", o.price_vnd AS "priceVnd", o.voucher_code AS "voucherCode",
    o.starts_at AS "startsAt", o.expires_at AS "expiresAt",
    o.expires_at <= ${nowParam}::timestamptz AS expired
  `;
}

function publicOfferPredicate(nowParam: string) {
  return `NOT o.hidden AND o.starts_at <= ${nowParam}::timestamptz AND (o.hide_at IS NULL OR o.hide_at > ${nowParam}::timestamptz)`;
}

function foldDealTitle(value: string) {
  // Đ and đ do not decompose into a base letter and a combining mark.
  return `lower(translate(regexp_replace(normalize(${value}, NFD), U&'[\\0300-\\036F]', '', 'g'), 'Đđ', 'Dd'))`;
}

@Controller()
export class HomeController {
  constructor(
    private readonly db: Database,
    private readonly clock: LoyaltyClock,
  ) {}

  @Get()
  @Redirect('/app/', 302)
  rootRedirect() {
    return { url: '/app/' };
  }

  @Get('home')
  getHome() {
    return this.readCatalog('$1', offerOrder, [this.clock.now().toISOString()]);
  }

  @Get('offers/:id')
  async getOffer(@Param('id') id: string): Promise<OfferDetails> {
    const nowIso = this.clock.now().toISOString();
    const { rows: [offer] } = await this.db.query<OfferDetails>(`
      SELECT ${offerColumns('$2')}, m.name AS "marketplaceName", c.name AS "categoryName",
        o.terms, o.image_asset AS "imageAsset", o.video_asset AS "videoAsset",
        o.affiliate_url IS NOT NULL AS "hasAffiliateLink"
      FROM offers o
      JOIN marketplaces m ON m.id = o.marketplace_id
      JOIN categories c ON c.id = o.category_id
      WHERE o.id = $1 AND ${publicOfferPredicate('$2')}
    `, [id, nowIso]);

    if (!offer) throw new NotFoundException('Offer not found.');
    return offer;
  }

  @Get('deals')
  async getDeals(
    @Query('marketplace') marketplace?: string,
    @Query('category') category?: string,
    @Query('cursor') cursor?: string,
    @Query('q') query?: string,
  ) {
    if ([marketplace, category, cursor].some(
      (value) => value !== undefined && (typeof value !== 'string' || value.length === 0),
    )) {
      throw new BadRequestException('Supply a single non-empty value per filter or cursor.');
    }
    if (query !== undefined && typeof query !== 'string') {
      throw new BadRequestException('Supply a single search query.');
    }

    const nowIso = this.clock.now().toISOString();
    const matchesQuery = `(
      (o.kind = 'deal' AND (
        $4::text IS NULL OR strpos(${foldDealTitle('o.title')}, NULLIF(${foldDealTitle('$4::text')}, '')) > 0
      ))
      OR (o.kind = 'voucher' AND strpos(lower(o.voucher_code), lower($4::text)) > 0)
    )`;
    const { offers, ...shortcuts } = await this.readCatalog('$6', `
      AND ${matchesQuery}
        AND ($1::text IS NULL OR o.marketplace_id = $1)
        AND ($2::text IS NULL OR o.category_id = $2)
        AND ($3::text IS NULL OR (o.sort_order, o.id) > (
          SELECT o.sort_order, o.id FROM offers o WHERE o.id = $3 AND ${publicOfferPredicate('$6')} AND ${matchesQuery}
        ))
      ${offerOrder}
      LIMIT $5
    `, [
      marketplace ?? null,
      category ?? null,
      cursor ?? null,
      query?.trim() || null,
      dealPageSize + 1,
      nowIso,
    ]);

    const page = offers.slice(0, dealPageSize);
    return {
      ...shortcuts,
      offers: page,
      nextCursor: offers.length > dealPageSize ? page[page.length - 1].id : null,
    };
  }

  private async readCatalog(nowParam: string, filters: string, values: (string | number | null)[]) {
    const { rows } = await this.db.query<HomeCatalog>(`
      SELECT
        ARRAY(SELECT row_to_json(m) FROM (
          SELECT id, name FROM marketplaces ORDER BY sort_order, id
        ) m) AS marketplaces,
        ARRAY(SELECT row_to_json(c) FROM (
          SELECT id, name FROM categories ORDER BY sort_order, id
        ) c) AS categories,
        ARRAY(SELECT row_to_json(offer) FROM (
          SELECT ${offerColumns(nowParam)}
          FROM offers o
          WHERE ${publicOfferPredicate(nowParam)} ${filters}
        ) offer) AS offers
    `, values);
    return rows[0];
  }
}
