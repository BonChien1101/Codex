import { randomBytes } from 'node:crypto';

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PoolClient } from 'pg';

import { AffiliateMarketplace, AffiliateProvider } from '../affiliate/affiliate-provider';
import { Account } from '../auth/auth.service';
import { Database } from '../database';
import { LoyaltyClock, parseExplicitIsoInstant } from '../loyalty/campaign-time';

export type OfferKind = 'deal' | 'voucher';
export type EditorialOfferStatus = 'scheduled' | 'active' | 'expired' | 'hidden';
export type EditorialAction = 'created' | 'scheduled' | 'updated' | 'hidden' | 'unhidden';

interface ShortcutRow {
  id: string;
  name: string;
}

interface OfferRow {
  id: string;
  kind: OfferKind;
  title: string;
  description: string;
  marketplaceId: AffiliateMarketplace;
  marketplaceName: string;
  categoryId: string;
  categoryName: string;
  priceVnd: number | null;
  voucherCode: string | null;
  terms: string | null;
  affiliateUrl: string | null;
  imageAsset: string | null;
  videoAsset: string | null;
  sortOrder: number;
  startsAt: Date;
  expiresAt: Date;
  hideAt: Date | null;
  hidden: boolean;
  updatedAt: Date;
}

interface EditorialLogRow {
  id: string;
  offerId: string;
  offerTitle: string;
  actorId: string;
  actorName: string;
  actorRole: string;
  action: EditorialAction;
  note: string;
  changedFields: string[];
  snapshot: Record<string, unknown>;
  recordedAt: Date;
}

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const voucherCodePattern = /^[A-Za-z0-9_-]{2,40}$/;

const seededOfferIds = [
  'thermos',
  'earbuds',
  'sunscreen',
  'tote',
  'home-20k',
  'tech-50k',
  'fashion-30k',
  'beauty-10k',
  'hidden-deal',
  'scheduled-flash-deal',
] as const;

const offerSelectColumns = `
  o.id,
  o.kind,
  o.title,
  o.description,
  o.marketplace_id AS "marketplaceId",
  m.name AS "marketplaceName",
  o.category_id AS "categoryId",
  c.name AS "categoryName",
  o.price_vnd AS "priceVnd",
  o.voucher_code AS "voucherCode",
  o.terms,
  o.affiliate_url AS "affiliateUrl",
  o.image_asset AS "imageAsset",
  o.video_asset AS "videoAsset",
  o.sort_order AS "sortOrder",
  o.starts_at AS "startsAt",
  o.expires_at AS "expiresAt",
  o.hide_at AS "hideAt",
  o.hidden,
  o.updated_at AS "updatedAt"
`;

function slugifyVietnamese(input: string): string {
  const base = input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[Đđ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/g, '');
  const suffix = randomBytes(3).toString('hex');
  return `${base || 'deal'}-${suffix}`;
}

function parseRequiredText(value: unknown, label: string, maxLength: number): string {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (!trimmed || trimmed.length > maxLength || trimmed.includes('\0')) {
    throw new BadRequestException(`${label} phải có từ 1 đến ${maxLength} ký tự.`);
  }
  return trimmed;
}

function parseOptionalText(value: unknown, label: string, maxLength: number): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') {
    throw new BadRequestException(`${label} không hợp lệ.`);
  }
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > maxLength || trimmed.includes('\0')) {
    throw new BadRequestException(`${label} không được vượt quá ${maxLength} ký tự.`);
  }
  return trimmed;
}

function parseEditorialNote(value: unknown): string {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (!trimmed || trimmed.length > 500 || trimmed.includes('\0')) {
    throw new BadRequestException('Hãy nhập lý do hoặc ghi chú thay đổi nội dung (1–500 ký tự).');
  }
  return trimmed;
}

function parseSortOrder(value: unknown, fallback: number): number {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < -1000 || value > 10000) {
    throw new BadRequestException('Thứ tự hiển thị phải là số nguyên từ -1000 đến 10000.');
  }
  return value;
}

@Injectable()
export class AdminDealsService {
  constructor(
    private readonly db: Database,
    private readonly clock: LoyaltyClock,
    private readonly affiliateProvider: AffiliateProvider,
  ) {}

  private assertEditor(account: Account) {
    if (account.role !== 'editor') {
      throw new ForbiddenException('Tài khoản này không có quyền biên tập deal.');
    }
  }

  private describeOffer(row: OfferRow, now: Date) {
    const nowMs = now.getTime();
    const startsMs = row.startsAt.getTime();
    const expiresMs = row.expiresAt.getTime();
    const hideMs = row.hideAt ? row.hideAt.getTime() : null;
    const autoHidden = hideMs !== null && nowMs >= hideMs;
    const effectivelyHidden = row.hidden || autoHidden;
    const hiddenReason: 'manual' | 'scheduled_hide' | null = row.hidden
      ? 'manual'
      : autoHidden
        ? 'scheduled_hide'
        : null;
    const scheduled = !effectivelyHidden && nowMs < startsMs;
    const expired = nowMs >= expiresMs;
    const status: EditorialOfferStatus = effectivelyHidden
      ? 'hidden'
      : scheduled
        ? 'scheduled'
        : expired
          ? 'expired'
          : 'active';

    return {
      id: row.id,
      kind: row.kind,
      title: row.title,
      description: row.description,
      marketplaceId: row.marketplaceId,
      marketplaceName: row.marketplaceName,
      categoryId: row.categoryId,
      categoryName: row.categoryName,
      priceVnd: row.priceVnd,
      voucherCode: row.voucherCode,
      terms: row.terms,
      affiliateUrl: row.affiliateUrl,
      imageAsset: row.imageAsset,
      videoAsset: row.videoAsset,
      sortOrder: row.sortOrder,
      startsAt: row.startsAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
      hideAt: row.hideAt ? row.hideAt.toISOString() : null,
      hidden: row.hidden,
      updatedAt: row.updatedAt.toISOString(),
      status,
      hiddenReason,
      publicVisible: !effectivelyHidden && !scheduled,
      expired,
    };
  }

  private describeLog(row: EditorialLogRow) {
    return {
      id: Number(row.id),
      offerId: row.offerId,
      offerTitle: row.offerTitle,
      actorId: row.actorId,
      actorName: row.actorName,
      actorRole: row.actorRole,
      action: row.action,
      note: row.note,
      changedFields: row.changedFields,
      snapshot: row.snapshot,
      recordedAt: row.recordedAt.toISOString(),
    };
  }

  private buildSnapshot(row: OfferRow): Record<string, unknown> {
    return {
      id: row.id,
      kind: row.kind,
      title: row.title,
      description: row.description,
      marketplaceId: row.marketplaceId,
      categoryId: row.categoryId,
      priceVnd: row.priceVnd,
      voucherCode: row.voucherCode,
      terms: row.terms,
      affiliateUrl: row.affiliateUrl,
      sortOrder: row.sortOrder,
      startsAt: row.startsAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
      hideAt: row.hideAt ? row.hideAt.toISOString() : null,
      hidden: row.hidden,
    };
  }

  private validateAffiliateUrl(raw: unknown, marketplaceId: string): string | null {
    if (raw === undefined || raw === null) return null;
    if (typeof raw !== 'string') {
      throw new BadRequestException('Liên kết mua hàng không hợp lệ.');
    }
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const parsed = /^https?:\/\//i.test(trimmed) && !/[\s\\]/.test(trimmed) && URL.canParse(trimmed)
      ? new URL(trimmed)
      : null;
    if (!parsed || parsed.username || parsed.password || parsed.port) {
      throw new BadRequestException('Liên kết mua hàng phải là đường dẫn http hoặc https đầy đủ.');
    }
    const detected = this.affiliateProvider.marketplace(parsed);
    if (!detected) {
      throw new BadRequestException(
        'Liên kết mua hàng chưa đúng định dạng sản phẩm Shopee, Lazada hoặc TikTok Shop.',
      );
    }
    if (detected !== marketplaceId) {
      throw new BadRequestException('Liên kết mua hàng không khớp với sàn của ưu đãi.');
    }
    return parsed.href;
  }

  private async ensureTaxonomy(client: PoolClient, marketplaceId: string, categoryId: string) {
    const [{ rowCount: marketOk }, { rowCount: catOk }] = await Promise.all([
      client.query('SELECT 1 FROM marketplaces WHERE id = $1', [marketplaceId]),
      client.query('SELECT 1 FROM categories WHERE id = $1', [categoryId]),
    ]);
    if (!marketOk) {
      throw new BadRequestException('Sàn áp dụng không tồn tại.');
    }
    if (!catOk) {
      throw new BadRequestException('Danh mục ưu đãi không tồn tại.');
    }
  }

  private async loadOfferById(client: PoolClient, id: string): Promise<OfferRow | null> {
    const { rows: [row] } = await client.query<OfferRow>(`
      SELECT ${offerSelectColumns}
      FROM offers o
      JOIN marketplaces m ON m.id = o.marketplace_id
      JOIN categories c ON c.id = o.category_id
      WHERE o.id = $1
    `, [id]);
    return row ?? null;
  }

  private async recordAuditLog(
    client: PoolClient,
    account: Account,
    offer: OfferRow,
    action: EditorialAction,
    note: string,
    changedFields: string[],
    now: Date,
  ) {
    const snapshot = this.buildSnapshot(offer);
    const { rows: [logRow] } = await client.query<EditorialLogRow>(`
      INSERT INTO offer_editorial_logs (
        offer_id, actor_id, actor_name, actor_role, action, note, changed_fields, snapshot, recorded_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7::text[], $8::jsonb, $9::timestamptz)
      RETURNING
        id::text AS id,
        offer_id AS "offerId",
        $10::text AS "offerTitle",
        actor_id AS "actorId",
        actor_name AS "actorName",
        actor_role AS "actorRole",
        action,
        note,
        changed_fields AS "changedFields",
        snapshot,
        recorded_at AS "recordedAt"
    `, [
      offer.id,
      account.id,
      account.displayName,
      account.role,
      action,
      note,
      changedFields,
      JSON.stringify(snapshot),
      now.toISOString(),
      offer.title,
    ]);
    return this.describeLog(logRow);
  }

  async listOffers(account: Account) {
    this.assertEditor(account);
    const now = this.clock.now();
    const [{ rows: marketplaces }, { rows: categories }, { rows: offerRows }] = await Promise.all([
      this.db.query<ShortcutRow>('SELECT id, name FROM marketplaces ORDER BY sort_order, id'),
      this.db.query<ShortcutRow>('SELECT id, name FROM categories ORDER BY sort_order, id'),
      this.db.query<OfferRow>(`
        SELECT ${offerSelectColumns}
        FROM offers o
        JOIN marketplaces m ON m.id = o.marketplace_id
        JOIN categories c ON c.id = o.category_id
        ORDER BY o.sort_order ASC, o.id ASC
      `),
    ]);
    return {
      now: now.toISOString(),
      mockClockAt: this.clock.mockedIso(),
      marketplaces,
      categories,
      offers: offerRows.map((row) => this.describeOffer(row, now)),
    };
  }

  async listHistory(account: Account, offerId?: string) {
    this.assertEditor(account);
    const filterOfferId = offerId !== undefined ? offerId.trim() : null;
    if (filterOfferId !== null && (!filterOfferId || filterOfferId.length > 80 || filterOfferId.includes('\0'))) {
      throw new BadRequestException('Mã ưu đãi lọc nhật ký không hợp lệ.');
    }
    const { rows } = await this.db.query<EditorialLogRow>(`
      SELECT
        l.id::text AS id,
        l.offer_id AS "offerId",
        COALESCE(o.title, l.snapshot->>'title', l.offer_id) AS "offerTitle",
        l.actor_id AS "actorId",
        l.actor_name AS "actorName",
        l.actor_role AS "actorRole",
        l.action,
        l.note,
        l.changed_fields AS "changedFields",
        l.snapshot,
        l.recorded_at AS "recordedAt"
      FROM offer_editorial_logs l
      LEFT JOIN offers o ON o.id = l.offer_id
      WHERE ($1::text IS NULL OR l.offer_id = $1)
      ORDER BY l.recorded_at DESC, l.id DESC
      LIMIT 100
    `, [filterOfferId]);

    return { logs: rows.map((row) => this.describeLog(row)) };
  }

  async createOffer(account: Account, body: unknown) {
    this.assertEditor(account);
    const raw = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    const now = this.clock.now();

    const kind: OfferKind = raw.kind === undefined ? 'deal' : (
      raw.kind === 'deal' || raw.kind === 'voucher'
        ? raw.kind
        : (() => { throw new BadRequestException('Loại ưu đãi phải là deal hoặc voucher.'); })()
    );
    const title = parseRequiredText(raw.title, 'Tiêu đề ưu đãi', 160);
    const description = parseRequiredText(raw.description, 'Mô tả ưu đãi', 500);
    const marketplaceId = parseRequiredText(raw.marketplaceId, 'Sàn áp dụng', 40);
    const categoryId = parseRequiredText(raw.categoryId, 'Danh mục ưu đãi', 40);
    const terms = parseOptionalText(raw.terms, 'Điều kiện áp dụng', 1000);
    const sortOrder = parseSortOrder(raw.sortOrder, 0);
    const note = parseEditorialNote(raw.note);

    let id: string;
    if (raw.id === undefined || raw.id === null || (typeof raw.id === 'string' && raw.id.trim() === '')) {
      id = slugifyVietnamese(title);
    } else if (typeof raw.id === 'string') {
      const candidate = raw.id.trim().toLowerCase();
      if (candidate.length < 2 || candidate.length > 80 || !slugPattern.test(candidate)) {
        throw new BadRequestException(
          'Mã định danh ưu đãi phải gồm 2–80 ký tự chữ thường, số và dấu gạch ngang.',
        );
      }
      id = candidate;
    } else {
      throw new BadRequestException('Mã định danh ưu đãi không hợp lệ.');
    }

    let priceVnd: number | null = null;
    let voucherCode: string | null = null;
    let affiliateUrl: string | null = null;

    if (kind === 'deal') {
      if (
        typeof raw.priceVnd !== 'number'
        || !Number.isInteger(raw.priceVnd)
        || raw.priceVnd < 0
        || raw.priceVnd > 1_000_000_000
      ) {
        throw new BadRequestException('Giá ưu đãi của deal phải là số nguyên từ 0 đến 1.000.000.000 ₫.');
      }
      if (raw.voucherCode !== undefined && raw.voucherCode !== null && raw.voucherCode !== '') {
        throw new BadRequestException('Deal sản phẩm không dùng trường mã voucher.');
      }
      priceVnd = raw.priceVnd;
      affiliateUrl = this.validateAffiliateUrl(raw.affiliateUrl, marketplaceId);
    } else {
      const code = typeof raw.voucherCode === 'string' ? raw.voucherCode.trim().toUpperCase() : '';
      if (!voucherCodePattern.test(code)) {
        throw new BadRequestException('Mã voucher phải gồm 2–40 ký tự chữ, số, gạch ngang hoặc gạch dưới.');
      }
      if (raw.priceVnd !== undefined && raw.priceVnd !== null) {
        throw new BadRequestException('Ưu đãi loại voucher không dùng trường giá sản phẩm.');
      }
      voucherCode = code;
    }

    const startsAt = raw.startsAt === undefined || raw.startsAt === null || raw.startsAt === ''
      ? now
      : parseExplicitIsoInstant(raw.startsAt, 'Thời điểm mở ưu đãi');
    const expiresAt = parseExplicitIsoInstant(raw.expiresAt, 'Thời điểm hết hạn ưu đãi');
    if (expiresAt.getTime() <= startsAt.getTime()) {
      throw new BadRequestException('Thời điểm hết hạn phải sau thời điểm mở ưu đãi.');
    }
    const hideAt = raw.hideAt === undefined || raw.hideAt === null || raw.hideAt === ''
      ? null
      : parseExplicitIsoInstant(raw.hideAt, 'Thời điểm tự động ẩn');
    if (hideAt && hideAt.getTime() <= startsAt.getTime()) {
      throw new BadRequestException('Thời điểm tự động ẩn phải sau thời điểm mở ưu đãi.');
    }
    if (raw.hidden !== undefined && typeof raw.hidden !== 'boolean') {
      throw new BadRequestException('Trạng thái ẩn phải là giá trị boolean.');
    }
    const hidden = raw.hidden === true;

    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      await this.ensureTaxonomy(client, marketplaceId, categoryId);

      const { rows: [inserted] } = await client.query<{ id: string }>(`
        INSERT INTO offers (
          id, kind, title, description, marketplace_id, category_id,
          price_vnd, voucher_code, terms, affiliate_url,
          starts_at, expires_at, hide_at, hidden, sort_order, updated_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
        ON CONFLICT (id) DO NOTHING
        RETURNING id
      `, [
        id,
        kind,
        title,
        description,
        marketplaceId,
        categoryId,
        priceVnd,
        voucherCode,
        terms,
        affiliateUrl,
        startsAt.toISOString(),
        expiresAt.toISOString(),
        hideAt ? hideAt.toISOString() : null,
        hidden,
        sortOrder,
        now.toISOString(),
      ]);

      if (!inserted) {
        throw new ConflictException('Mã định danh ưu đãi này đã tồn tại.');
      }

      const offer = await this.loadOfferById(client, id);
      if (!offer) {
        throw new NotFoundException('Không tìm thấy ưu đãi vừa tạo.');
      }

      const action: EditorialAction = hidden
        ? 'hidden'
        : startsAt.getTime() > now.getTime()
          ? 'scheduled'
          : 'created';
      const changedFields = [
        'kind',
        'title',
        'description',
        'marketplaceId',
        'categoryId',
        ...(kind === 'deal' ? ['priceVnd'] : ['voucherCode']),
        ...(terms ? ['terms'] : []),
        ...(affiliateUrl ? ['affiliateUrl'] : []),
        'startsAt',
        'expiresAt',
        ...(hideAt ? ['hideAt'] : []),
        ...(hidden ? ['hidden'] : []),
        'sortOrder',
      ];
      const log = await this.recordAuditLog(client, account, offer, action, note, changedFields, now);
      await client.query('COMMIT');

      return { offer: this.describeOffer(offer, now), log };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async updateOffer(account: Account, id: string, body: unknown) {
    this.assertEditor(account);
    const offerId = id.trim();
    if (!offerId || offerId.length > 80 || offerId.includes('\0')) {
      throw new BadRequestException('Mã ưu đãi không hợp lệ.');
    }
    const raw = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    const note = parseEditorialNote(raw.note);
    const now = this.clock.now();

    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      const { rowCount } = await client.query('SELECT 1 FROM offers WHERE id = $1 FOR UPDATE', [offerId]);
      if (!rowCount) {
        throw new NotFoundException('Không tìm thấy ưu đãi cần cập nhật.');
      }
      const current = await this.loadOfferById(client, offerId);
      if (!current) {
        throw new NotFoundException('Không tìm thấy ưu đãi cần cập nhật.');
      }

      const kind: OfferKind = raw.kind === undefined
        ? current.kind
        : raw.kind === 'deal' || raw.kind === 'voucher'
          ? raw.kind
          : (() => { throw new BadRequestException('Loại ưu đãi phải là deal hoặc voucher.'); })();
      const title = raw.title === undefined
        ? current.title
        : parseRequiredText(raw.title, 'Tiêu đề ưu đãi', 160);
      const description = raw.description === undefined
        ? current.description
        : parseRequiredText(raw.description, 'Mô tả ưu đãi', 500);
      const marketplaceId = raw.marketplaceId === undefined
        ? current.marketplaceId
        : parseRequiredText(raw.marketplaceId, 'Sàn áp dụng', 40);
      const categoryId = raw.categoryId === undefined
        ? current.categoryId
        : parseRequiredText(raw.categoryId, 'Danh mục ưu đãi', 40);
      await this.ensureTaxonomy(client, marketplaceId, categoryId);

      const terms = raw.terms === undefined
        ? current.terms
        : parseOptionalText(raw.terms, 'Điều kiện áp dụng', 1000);
      const sortOrder = parseSortOrder(raw.sortOrder, current.sortOrder);

      let priceVnd: number | null = null;
      let voucherCode: string | null = null;
      let affiliateUrl: string | null = null;

      if (kind === 'deal') {
        const candidatePrice = raw.priceVnd === undefined ? current.priceVnd : raw.priceVnd;
        if (
          typeof candidatePrice !== 'number'
          || !Number.isInteger(candidatePrice)
          || candidatePrice < 0
          || candidatePrice > 1_000_000_000
        ) {
          throw new BadRequestException('Giá ưu đãi của deal phải là số nguyên từ 0 đến 1.000.000.000 ₫.');
        }
        priceVnd = candidatePrice;
        affiliateUrl = raw.affiliateUrl === undefined
          ? (current.affiliateUrl ? this.validateAffiliateUrl(current.affiliateUrl, marketplaceId) : null)
          : this.validateAffiliateUrl(raw.affiliateUrl, marketplaceId);
      } else {
        const rawCode = raw.voucherCode === undefined ? current.voucherCode : raw.voucherCode;
        const code = typeof rawCode === 'string' ? rawCode.trim().toUpperCase() : '';
        if (!voucherCodePattern.test(code)) {
          throw new BadRequestException('Mã voucher phải gồm 2–40 ký tự chữ, số, gạch ngang hoặc gạch dưới.');
        }
        voucherCode = code;
      }

      const startsAt = raw.startsAt === undefined
        ? current.startsAt
        : parseExplicitIsoInstant(raw.startsAt, 'Thời điểm mở ưu đãi');
      const expiresAt = raw.expiresAt === undefined
        ? current.expiresAt
        : parseExplicitIsoInstant(raw.expiresAt, 'Thời điểm hết hạn ưu đãi');
      if (expiresAt.getTime() <= startsAt.getTime()) {
        throw new BadRequestException('Thời điểm hết hạn phải sau thời điểm mở ưu đãi.');
      }

      const hideAt = raw.hideAt === undefined
        ? current.hideAt
        : (raw.hideAt === null || raw.hideAt === ''
          ? null
          : parseExplicitIsoInstant(raw.hideAt, 'Thời điểm tự động ẩn'));
      if (hideAt && hideAt.getTime() <= startsAt.getTime()) {
        throw new BadRequestException('Thời điểm tự động ẩn phải sau thời điểm mở ưu đãi.');
      }

      if (raw.hidden !== undefined && typeof raw.hidden !== 'boolean') {
        throw new BadRequestException('Trạng thái ẩn phải là giá trị boolean.');
      }
      const hidden = raw.hidden === undefined ? current.hidden : raw.hidden;

      const changedFields: string[] = [];
      if (current.kind !== kind) changedFields.push('kind');
      if (current.title !== title) changedFields.push('title');
      if (current.description !== description) changedFields.push('description');
      if (current.marketplaceId !== marketplaceId) changedFields.push('marketplaceId');
      if (current.categoryId !== categoryId) changedFields.push('categoryId');
      if (current.priceVnd !== priceVnd) changedFields.push('priceVnd');
      if (current.voucherCode !== voucherCode) changedFields.push('voucherCode');
      if (current.terms !== terms) changedFields.push('terms');
      if (current.affiliateUrl !== affiliateUrl) changedFields.push('affiliateUrl');
      if (current.sortOrder !== sortOrder) changedFields.push('sortOrder');
      if (current.startsAt.getTime() !== startsAt.getTime()) changedFields.push('startsAt');
      if (current.expiresAt.getTime() !== expiresAt.getTime()) changedFields.push('expiresAt');
      if ((current.hideAt?.getTime() ?? null) !== (hideAt?.getTime() ?? null)) changedFields.push('hideAt');
      if (current.hidden !== hidden) changedFields.push('hidden');

      await client.query(`
        UPDATE offers
        SET kind = $2,
            title = $3,
            description = $4,
            marketplace_id = $5,
            category_id = $6,
            price_vnd = $7,
            voucher_code = $8,
            terms = $9,
            affiliate_url = $10,
            sort_order = $11,
            starts_at = $12::timestamptz,
            expires_at = $13::timestamptz,
            hide_at = $14::timestamptz,
            hidden = $15,
            updated_at = $16::timestamptz
        WHERE id = $1
      `, [
        offerId,
        kind,
        title,
        description,
        marketplaceId,
        categoryId,
        priceVnd,
        voucherCode,
        terms,
        affiliateUrl,
        sortOrder,
        startsAt.toISOString(),
        expiresAt.toISOString(),
        hideAt ? hideAt.toISOString() : null,
        hidden,
        now.toISOString(),
      ]);

      const updated = await this.loadOfferById(client, offerId);
      if (!updated) {
        throw new NotFoundException('Không tìm thấy ưu đãi sau khi cập nhật.');
      }

      const scheduleOnly = changedFields.length > 0
        && changedFields.every((field) => field === 'startsAt' || field === 'hideAt' || field === 'expiresAt');
      const action: EditorialAction = !current.hidden && hidden
        ? 'hidden'
        : current.hidden && !hidden
          ? 'unhidden'
          : (scheduleOnly && (startsAt.getTime() > now.getTime() || hideAt !== null))
            ? 'scheduled'
            : 'updated';

      const log = await this.recordAuditLog(client, account, updated, action, note, changedFields, now);
      await client.query('COMMIT');

      return { offer: this.describeOffer(updated, now), log };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async setVisibility(account: Account, id: string, body: unknown) {
    this.assertEditor(account);
    const offerId = id.trim();
    if (!offerId || offerId.length > 80 || offerId.includes('\0')) {
      throw new BadRequestException('Mã ưu đãi không hợp lệ.');
    }
    const raw = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    if (typeof raw.hidden !== 'boolean') {
      throw new BadRequestException('Hãy chỉ định trạng thái ẩn hợp lệ (hidden: true hoặc false).');
    }
    const hidden = raw.hidden;
    const note = parseEditorialNote(raw.note);
    const now = this.clock.now();

    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      const { rowCount } = await client.query('SELECT 1 FROM offers WHERE id = $1 FOR UPDATE', [offerId]);
      if (!rowCount) {
        throw new NotFoundException('Không tìm thấy ưu đãi cần thay đổi hiển thị.');
      }
      const current = await this.loadOfferById(client, offerId);
      if (!current) {
        throw new NotFoundException('Không tìm thấy ưu đãi cần thay đổi hiển thị.');
      }

      const clearPassedHideAt = !hidden
        && current.hideAt !== null
        && (raw.clearHideAt !== false && current.hideAt.getTime() <= now.getTime());
      const nextHideAt = clearPassedHideAt ? null : current.hideAt;

      const changedFields: string[] = [];
      if (current.hidden !== hidden) changedFields.push('hidden');
      if ((current.hideAt?.getTime() ?? null) !== (nextHideAt?.getTime() ?? null)) {
        changedFields.push('hideAt');
      }

      await client.query(`
        UPDATE offers
        SET hidden = $2,
            hide_at = $3::timestamptz,
            updated_at = $4::timestamptz
        WHERE id = $1
      `, [offerId, hidden, nextHideAt ? nextHideAt.toISOString() : null, now.toISOString()]);

      const updated = await this.loadOfferById(client, offerId);
      if (!updated) {
        throw new NotFoundException('Không tìm thấy ưu đãi sau khi cập nhật hiển thị.');
      }

      const action: EditorialAction = hidden ? 'hidden' : 'unhidden';
      const log = await this.recordAuditLog(client, account, updated, action, note, changedFields, now);
      await client.query('COMMIT');

      return { offer: this.describeOffer(updated, now), log };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  configureMockClock(account: Account, at: unknown) {
    this.assertEditor(account);
    const mockedAt = this.clock.set(at);
    return {
      mockedAt,
      now: this.clock.now().toISOString(),
    };
  }

  async resetMockState(account: Account, body: unknown) {
    this.assertEditor(account);
    const raw = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    if (raw.reset !== true) {
      throw new BadRequestException('Hãy truyền {"reset": true} để khôi phục dữ liệu ưu đãi mẫu.');
    }

    this.clock.set(null);
    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM offer_editorial_logs');
      await client.query('DELETE FROM offers WHERE NOT (id = ANY($1::text[]))', [seededOfferIds]);
      await client.query(`
        INSERT INTO offers (
          id, kind, title, description, marketplace_id, category_id,
          price_vnd, voucher_code, terms, image_asset, video_asset, affiliate_url,
          starts_at, expires_at, hide_at, hidden, sort_order, updated_at
        ) VALUES
          ('thermos', 'deal', 'Bình giữ nhiệt', 'Bình inox 500 ml', 'shopee', 'home',
            159000, NULL, 'Áp dụng cho bình inox 500 ml tại gian hàng Shopee tham gia.',
            'assets/offers/thermos.jpg', 'assets/offers/thermos.mp4', 'https://shopee.vn/product/1001/2001',
            CURRENT_TIMESTAMP - INTERVAL '90 days', CURRENT_TIMESTAMP + INTERVAL '90 days', NULL, false, 1, CURRENT_TIMESTAMP),
          ('earbuds', 'deal', 'Tai nghe Bluetooth', 'Hộp sạc USB-C kèm tai nghe', 'lazada', 'tech',
            299000, NULL, 'Áp dụng cho bộ tai nghe kèm hộp sạc USB-C.',
            NULL, NULL, 'https://www.lazada.vn/products/noti-tai-nghe-i2002.html',
            CURRENT_TIMESTAMP - INTERVAL '90 days', CURRENT_TIMESTAMP + INTERVAL '90 days', NULL, false, 2, CURRENT_TIMESTAMP),
          ('sunscreen', 'deal', 'Kem chống nắng SPF 50', 'Tuýp 50 ml', 'tiktok-shop', 'beauty',
            129000, NULL, 'Áp dụng cho tuýp 50 ml tại gian hàng TikTok Shop tham gia.',
            NULL, NULL, 'https://www.tiktok.com/shop/pdp/noti-kem-chong-nang/2003',
            CURRENT_TIMESTAMP - INTERVAL '90 days', CURRENT_TIMESTAMP + INTERVAL '90 days', NULL, false, 3, CURRENT_TIMESTAMP),
          ('tote', 'deal', 'Túi tote canvas', 'Túi vải có ngăn trong', 'shopee', 'fashion',
            89000, NULL, 'Áp dụng cho túi tote canvas có ngăn trong.',
            NULL, NULL, 'https://shopee.vn/product/1001/2004',
            CURRENT_TIMESTAMP - INTERVAL '97 days', CURRENT_TIMESTAMP - INTERVAL '7 days', NULL, false, 4, CURRENT_TIMESTAMP),
          ('home-20k', 'voucher', 'Giảm 20.000 ₫ đồ gia dụng', 'Đơn từ 199.000 ₫', 'shopee', 'home',
            NULL, 'NOTI20K', 'Áp dụng cho đơn đồ gia dụng từ 199.000 ₫, mỗi tài khoản dùng một lần.',
            NULL, NULL, NULL,
            CURRENT_TIMESTAMP - INTERVAL '90 days', CURRENT_TIMESTAMP + INTERVAL '90 days', NULL, false, 5, CURRENT_TIMESTAMP),
          ('tech-50k', 'voucher', 'Giảm 50.000 ₫ phụ kiện', 'Đơn từ 399.000 ₫', 'lazada', 'tech',
            NULL, 'NOTI50K', 'Áp dụng cho đơn phụ kiện từ 399.000 ₫, mỗi tài khoản dùng một lần.',
            NULL, NULL, NULL,
            CURRENT_TIMESTAMP - INTERVAL '90 days', CURRENT_TIMESTAMP + INTERVAL '90 days', NULL, false, 6, CURRENT_TIMESTAMP),
          ('fashion-30k', 'voucher', 'Giảm 30.000 ₫ thời trang', 'Đơn từ 249.000 ₫', 'tiktok-shop', 'fashion',
            NULL, 'NOTI30K', 'Áp dụng cho đơn thời trang từ 249.000 ₫, mỗi tài khoản dùng một lần.',
            NULL, NULL, NULL,
            CURRENT_TIMESTAMP - INTERVAL '90 days', CURRENT_TIMESTAMP + INTERVAL '90 days', NULL, false, 7, CURRENT_TIMESTAMP),
          ('beauty-10k', 'voucher', 'Giảm 10.000 ₫ mỹ phẩm', 'Đơn từ 99.000 ₫', 'tiktok-shop', 'beauty',
            NULL, 'NOTI10K', 'Áp dụng cho đơn mỹ phẩm từ 99.000 ₫, mỗi tài khoản dùng một lần.',
            NULL, NULL, NULL,
            CURRENT_TIMESTAMP - INTERVAL '92 days', CURRENT_TIMESTAMP - INTERVAL '2 days', NULL, false, 8, CURRENT_TIMESTAMP),
          ('hidden-deal', 'deal', 'Deal mẫu đã ẩn', 'Ưu đãi không còn được công khai', 'shopee', 'home',
            99000, NULL, NULL,
            NULL, NULL, 'https://shopee.vn/product/1001/2005',
            CURRENT_TIMESTAMP - INTERVAL '90 days', CURRENT_TIMESTAMP + INTERVAL '90 days', NULL, true, 0, CURRENT_TIMESTAMP),
          ('scheduled-flash-deal', 'deal', 'Đèn bàn học chống cận mẫu',
            'Đèn LED 3 chế độ ánh sáng hẹn giờ mở khung sale mẫu', 'shopee', 'home',
            179000, NULL, 'Áp dụng cho đèn LED chống cận tại gian hàng Shopee tham gia khi tới lịch mở.',
            NULL, NULL, 'https://shopee.vn/product/1001/2006',
            CURRENT_TIMESTAMP + INTERVAL '14 days', CURRENT_TIMESTAMP + INTERVAL '104 days', NULL, false, 10, CURRENT_TIMESTAMP)
        ON CONFLICT (id) DO UPDATE SET
          kind = EXCLUDED.kind,
          title = EXCLUDED.title,
          description = EXCLUDED.description,
          marketplace_id = EXCLUDED.marketplace_id,
          category_id = EXCLUDED.category_id,
          price_vnd = EXCLUDED.price_vnd,
          voucher_code = EXCLUDED.voucher_code,
          terms = EXCLUDED.terms,
          image_asset = EXCLUDED.image_asset,
          video_asset = EXCLUDED.video_asset,
          affiliate_url = EXCLUDED.affiliate_url,
          starts_at = EXCLUDED.starts_at,
          expires_at = EXCLUDED.expires_at,
          hide_at = EXCLUDED.hide_at,
          hidden = EXCLUDED.hidden,
          sort_order = EXCLUDED.sort_order,
          updated_at = EXCLUDED.updated_at
      `);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }

    return this.listOffers(account);
  }
}

