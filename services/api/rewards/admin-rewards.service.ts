import { randomBytes } from 'node:crypto';

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PoolClient } from 'pg';

import { Account } from '../auth/auth.service';
import { Database } from '../database';
import { LoyaltyClock, parseExplicitIsoInstant } from '../loyalty/campaign-time';
import { MockDeliveryStatus, MockSupplierOutcome, RewardKind } from './mock-supplier';

export type AdminRewardStatus = 'active' | 'out_of_stock' | 'expired' | 'hidden';
export type RewardInventoryAction = 'created' | 'updated' | 'stock_adjusted' | 'hidden' | 'unhidden';

interface RewardInventoryRow {
  id: string;
  kind: RewardKind;
  title: string;
  terms: string;
  pointsCost: number;
  availableStock: number;
  reservedStock: number;
  issuedCount: number;
  failedCount: number;
  expiresAt: Date;
  hidden: boolean;
  updatedAt: Date;
}

interface RewardLogRow {
  id: string;
  rewardId: string;
  rewardTitle: string;
  actorId: string;
  actorName: string;
  actorRole: string;
  action: RewardInventoryAction;
  note: string;
  changedFields: string[];
  previousTotalStock: number | null;
  newTotalStock: number;
  reservedStock: number;
  previousAvailableStock: number | null;
  newAvailableStock: number;
  previousPointsCost: number | null;
  newPointsCost: number;
  snapshot: Record<string, unknown>;
  recordedAt: Date;
}

interface AdminRedemptionRow {
  id: string;
  rewardId: string;
  kind: RewardKind;
  ownerId: string;
  ownerName: string;
  status: 'pending' | MockSupplierOutcome;
  hasCode: boolean;
  deliveryStatus: MockDeliveryStatus | null;
  title: string;
  terms: string;
  pointsCost: number;
  expiresAt: Date;
  createdAt: Date;
  currentTitle: string | null;
  currentTerms: string | null;
  currentPointsCost: number | null;
  currentExpiresAt: Date | null;
  currentHidden: boolean | null;
}

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const validKinds = new Set<RewardKind>(['voucher', 'phone_card', 'physical']);
const validStatuses = new Set<AdminRewardStatus>(['active', 'out_of_stock', 'expired', 'hidden']);
const validRedemptionStatuses = new Set(['pending', 'unknown', 'issued', 'failed', 'holding']);

const seededRewardIds = [
  'demo-voucher-20k',
  'demo-voucher-50k',
  'demo-voucher-100k',
  'demo-phone-card-20k',
  'demo-physical-gift',
] as const;

const rewardInventorySelect = `
  SELECT
    r.id,
    r.kind,
    r.title,
    r.terms,
    r.points_cost AS "pointsCost",
    r.stock AS "availableStock",
    COALESCE(counts.reserved_stock, 0)::int AS "reservedStock",
    COALESCE(counts.issued_count, 0)::int AS "issuedCount",
    COALESCE(counts.failed_count, 0)::int AS "failedCount",
    r.expires_at AS "expiresAt",
    r.hidden,
    r.updated_at AS "updatedAt"
  FROM voucher_rewards r
  LEFT JOIN (
    SELECT
      reward_id,
      COUNT(*) FILTER (WHERE status IN ('pending', 'unknown'))::int AS reserved_stock,
      COUNT(*) FILTER (WHERE status = 'issued')::int AS issued_count,
      COUNT(*) FILTER (WHERE status = 'failed')::int AS failed_count
    FROM voucher_redemptions
    GROUP BY reward_id
  ) counts ON counts.reward_id = r.id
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
  return `${base || 'reward'}-${suffix}`;
}

function parseRequiredText(value: unknown, label: string, maxLength: number): string {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (!trimmed || trimmed.length > maxLength || trimmed.includes('\0')) {
    throw new BadRequestException(`${label} phải có từ 1 đến ${maxLength} ký tự.`);
  }
  return trimmed;
}

function parseInventoryNote(value: unknown): string {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (!trimmed || trimmed.length > 500 || trimmed.includes('\0')) {
    throw new BadRequestException('Hãy nhập lý do hoặc ghi chú nhật ký kho quà (1–500 ký tự).');
  }
  return trimmed;
}

function parseRewardKind(value: unknown, fallback?: RewardKind): RewardKind {
  if (value === undefined && fallback !== undefined) return fallback;
  if (typeof value !== 'string' || !validKinds.has(value as RewardKind)) {
    throw new BadRequestException('Loại quà phải là voucher, phone_card hoặc physical.');
  }
  return value as RewardKind;
}

function parsePointsCost(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 1_000_000) {
    throw new BadRequestException('Số điểm cần đổi phải là số nguyên từ 1 đến 1.000.000.');
  }
  return value;
}

function parseNonNegativeStock(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 1_000_000) {
    throw new BadRequestException(`${label} phải là số nguyên từ 0 đến 1.000.000.`);
  }
  return value;
}

function parseStockDelta(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < -1_000_000 || value > 1_000_000) {
    throw new BadRequestException('Mức điều chỉnh tồn kho phải là số nguyên hợp lệ.');
  }
  return value;
}

@Injectable()
export class AdminRewardsService {
  constructor(
    private readonly db: Database,
    private readonly clock: LoyaltyClock,
  ) {}

  private assertOperator(account: Account) {
    if (account.role !== 'operator') {
      throw new ForbiddenException('Tài khoản này không có quyền quản lý quà và tồn kho.');
    }
  }

  private describeItem(row: RewardInventoryRow, now: Date) {
    const expired = row.expiresAt.getTime() <= now.getTime();
    const totalStock = row.availableStock + row.reservedStock;
    const status: AdminRewardStatus = row.hidden
      ? 'hidden'
      : expired
        ? 'expired'
        : row.availableStock === 0
          ? 'out_of_stock'
          : 'active';
    const visible = !row.hidden;
    const unavailableReason = row.hidden
      ? 'Đang tạm ẩn khỏi cửa hàng.'
      : expired
        ? 'Quà đã hết hạn.'
        : row.availableStock === 0
          ? 'Quà đã hết hàng.'
          : null;

    return {
      id: row.id,
      kind: row.kind,
      title: row.title,
      terms: row.terms,
      pointsCost: row.pointsCost,
      totalStock,
      reservedStock: row.reservedStock,
      availableStock: row.availableStock,
      issuedCount: row.issuedCount,
      failedCount: row.failedCount,
      expiresAt: row.expiresAt.toISOString(),
      hidden: row.hidden,
      expired,
      status,
      updatedAt: row.updatedAt.toISOString(),
      storeView: {
        visible,
        redeemable: visible && !expired && row.availableStock > 0,
        displayedStock: row.availableStock,
        unavailableReason,
      },
    };
  }

  private buildSnapshot(row: RewardInventoryRow): Record<string, unknown> {
    return {
      id: row.id,
      kind: row.kind,
      title: row.title,
      terms: row.terms,
      pointsCost: row.pointsCost,
      totalStock: row.availableStock + row.reservedStock,
      reservedStock: row.reservedStock,
      availableStock: row.availableStock,
      issuedCount: row.issuedCount,
      failedCount: row.failedCount,
      expiresAt: row.expiresAt.toISOString(),
      hidden: row.hidden,
    };
  }

  private describeLog(row: RewardLogRow) {
    return {
      id: Number(row.id),
      rewardId: row.rewardId,
      rewardTitle: row.rewardTitle,
      actorId: row.actorId,
      actorName: row.actorName,
      actorRole: row.actorRole,
      action: row.action,
      note: row.note,
      changedFields: row.changedFields,
      previousTotalStock: row.previousTotalStock,
      newTotalStock: row.newTotalStock,
      reservedStock: row.reservedStock,
      previousAvailableStock: row.previousAvailableStock,
      newAvailableStock: row.newAvailableStock,
      previousPointsCost: row.previousPointsCost,
      newPointsCost: row.newPointsCost,
      snapshot: row.snapshot,
      recordedAt: row.recordedAt.toISOString(),
    };
  }

  private async loadItemById(client: PoolClient, id: string): Promise<RewardInventoryRow | null> {
    const { rows: [row] } = await client.query<RewardInventoryRow>(
      `${rewardInventorySelect} WHERE r.id = $1`,
      [id],
    );
    return row ?? null;
  }

  private async recordAuditLog(
    client: PoolClient,
    account: Account,
    item: RewardInventoryRow,
    params: {
      action: RewardInventoryAction;
      note: string;
      changedFields: string[];
      previousTotalStock: number | null;
      previousAvailableStock: number | null;
      previousPointsCost: number | null;
      now: Date;
    },
  ) {
    const snapshot = this.buildSnapshot(item);
    const newTotalStock = item.availableStock + item.reservedStock;
    const { rows: [logRow] } = await client.query<RewardLogRow>(`
      INSERT INTO reward_inventory_logs (
        reward_id, actor_id, actor_name, actor_role, action, note, changed_fields,
        previous_total_stock, new_total_stock, reserved_stock,
        previous_available_stock, new_available_stock,
        previous_points_cost, new_points_cost,
        snapshot, recorded_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7::text[], $8, $9, $10, $11, $12, $13, $14, $15::jsonb, $16::timestamptz)
      RETURNING
        id::text AS id,
        reward_id AS "rewardId",
        $17::text AS "rewardTitle",
        actor_id AS "actorId",
        actor_name AS "actorName",
        actor_role AS "actorRole",
        action,
        note,
        changed_fields AS "changedFields",
        previous_total_stock AS "previousTotalStock",
        new_total_stock AS "newTotalStock",
        reserved_stock AS "reservedStock",
        previous_available_stock AS "previousAvailableStock",
        new_available_stock AS "newAvailableStock",
        previous_points_cost AS "previousPointsCost",
        new_points_cost AS "newPointsCost",
        snapshot,
        recorded_at AS "recordedAt"
    `, [
      item.id,
      account.id,
      account.displayName,
      account.role,
      params.action,
      params.note,
      params.changedFields,
      params.previousTotalStock,
      newTotalStock,
      item.reservedStock,
      params.previousAvailableStock,
      item.availableStock,
      params.previousPointsCost,
      item.pointsCost,
      JSON.stringify(snapshot),
      params.now.toISOString(),
      item.title,
    ]);
    return this.describeLog(logRow);
  }

  async listItems(
    account: Account,
    filters: { q?: string; kind?: string; status?: string } = {},
  ) {
    this.assertOperator(account);
    const queryText = filters.q?.trim().toLowerCase() ?? '';
    if (queryText.length > 120 || queryText.includes('\0')) {
      throw new BadRequestException('Từ khóa tìm quà không hợp lệ.');
    }
    const kindFilter = filters.kind && filters.kind !== 'all' ? filters.kind.trim() : null;
    if (kindFilter !== null && !validKinds.has(kindFilter as RewardKind)) {
      throw new BadRequestException('Bộ lọc loại quà không hợp lệ.');
    }
    const statusFilter = filters.status && filters.status !== 'all' ? filters.status.trim() : null;
    if (statusFilter !== null && !validStatuses.has(statusFilter as AdminRewardStatus)) {
      throw new BadRequestException('Bộ lọc trạng thái quà không hợp lệ.');
    }

    const now = this.clock.now();
    const { rows } = await this.db.query<RewardInventoryRow>(
      `${rewardInventorySelect} ORDER BY r.points_cost ASC, r.id ASC`,
    );
    const allItems = rows.map((row) => this.describeItem(row, now));

    const summary = allItems.reduce(
      (acc, item) => {
        acc.itemCount += 1;
        if (item.storeView.redeemable) acc.publicActiveCount += 1;
        acc.totalStock += item.totalStock;
        acc.reservedStock += item.reservedStock;
        acc.availableStock += item.availableStock;
        acc.issuedCount += item.issuedCount;
        return acc;
      },
      {
        itemCount: 0,
        publicActiveCount: 0,
        totalStock: 0,
        reservedStock: 0,
        availableStock: 0,
        issuedCount: 0,
      },
    );

    const items = allItems.filter((item) => {
      if (kindFilter && item.kind !== kindFilter) return false;
      if (statusFilter && item.status !== statusFilter) return false;
      if (queryText) {
        const haystack = `${item.id} ${item.title} ${item.terms}`.toLowerCase();
        if (!haystack.includes(queryText)) return false;
      }
      return true;
    });

    return {
      now: now.toISOString(),
      summary,
      items,
    };
  }

  async createItem(account: Account, body: unknown) {
    this.assertOperator(account);
    const raw = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    const now = this.clock.now();

    const kind = parseRewardKind(raw.kind, 'voucher');
    const title = parseRequiredText(raw.title, 'Tên quà', 160);
    const terms = parseRequiredText(raw.terms, 'Điều kiện áp dụng', 1000);
    const pointsCost = parsePointsCost(raw.pointsCost);
    const rawStock = raw.totalStock !== undefined ? raw.totalStock : raw.stock;
    const totalStock = parseNonNegativeStock(rawStock, 'Tổng tồn kho');
    const expiresAt = parseExplicitIsoInstant(raw.expiresAt, 'Hạn sử dụng quà');
    if (raw.hidden !== undefined && typeof raw.hidden !== 'boolean') {
      throw new BadRequestException('Trạng thái tạm ẩn phải là giá trị boolean.');
    }
    const hidden = raw.hidden === true;
    const note = parseInventoryNote(raw.note);

    let id: string;
    if (raw.id === undefined || raw.id === null || (typeof raw.id === 'string' && raw.id.trim() === '')) {
      id = slugifyVietnamese(title);
    } else if (typeof raw.id === 'string') {
      const candidate = raw.id.trim().toLowerCase();
      if (candidate.length < 2 || candidate.length > 80 || !slugPattern.test(candidate)) {
        throw new BadRequestException(
          'Mã định danh quà phải gồm 2–80 ký tự chữ thường, số và dấu gạch ngang.',
        );
      }
      id = candidate;
    } else {
      throw new BadRequestException('Mã định danh quà không hợp lệ.');
    }

    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      const { rows: [inserted] } = await client.query<{ id: string }>(`
        INSERT INTO voucher_rewards (
          id, kind, title, terms, points_cost, stock, expires_at, hidden, updated_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7::timestamptz, $8, $9::timestamptz)
        ON CONFLICT (id) DO NOTHING
        RETURNING id
      `, [
        id,
        kind,
        title,
        terms,
        pointsCost,
        totalStock,
        expiresAt.toISOString(),
        hidden,
        now.toISOString(),
      ]);

      if (!inserted) {
        throw new ConflictException('Mã định danh quà này đã tồn tại.');
      }

      const item = await this.loadItemById(client, id);
      if (!item) {
        throw new NotFoundException('Không tìm thấy quà vừa tạo.');
      }

      const action: RewardInventoryAction = hidden ? 'hidden' : 'created';
      const changedFields = [
        'kind',
        'title',
        'terms',
        'pointsCost',
        'totalStock',
        'expiresAt',
        ...(hidden ? ['hidden'] : []),
      ];
      const log = await this.recordAuditLog(client, account, item, {
        action,
        note,
        changedFields,
        previousTotalStock: null,
        previousAvailableStock: null,
        previousPointsCost: null,
        now,
      });
      await client.query('COMMIT');

      return { item: this.describeItem(item, now), log };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async updateItem(account: Account, id: string, body: unknown) {
    this.assertOperator(account);
    const rewardId = id.trim();
    if (!rewardId || rewardId.length > 80 || rewardId.includes('\0')) {
      throw new BadRequestException('Mã quà không hợp lệ.');
    }
    const raw = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    if (raw.totalStock !== undefined && raw.stockDelta !== undefined) {
      throw new BadRequestException('Chỉ truyền một trong hai trường totalStock hoặc stockDelta.');
    }
    const note = parseInventoryNote(raw.note);
    const now = this.clock.now();

    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      const { rows: [locked] } = await client.query<{
        id: string;
        kind: RewardKind;
        title: string;
        terms: string;
        pointsCost: number;
        stock: number;
        expiresAt: Date;
        hidden: boolean;
      }>(`
        SELECT
          id, kind, title, terms,
          points_cost AS "pointsCost",
          stock,
          expires_at AS "expiresAt",
          hidden
        FROM voucher_rewards
        WHERE id = $1
        FOR NO KEY UPDATE
      `, [rewardId]);

      if (!locked) {
        throw new NotFoundException('Không tìm thấy quà cần cập nhật.');
      }

      const { rows: [counts] } = await client.query<{
        reservedStock: number;
        totalRedemptions: number;
      }>(`
        SELECT
          COUNT(*) FILTER (WHERE status IN ('pending', 'unknown'))::int AS "reservedStock",
          COUNT(*)::int AS "totalRedemptions"
        FROM voucher_redemptions
        WHERE reward_id = $1
      `, [rewardId]);

      const reservedStock = counts?.reservedStock ?? 0;
      const totalRedemptions = counts?.totalRedemptions ?? 0;
      const previousAvailableStock = locked.stock;
      const previousTotalStock = previousAvailableStock + reservedStock;

      const kind = parseRewardKind(raw.kind, locked.kind);
      if (kind !== locked.kind && totalRedemptions > 0) {
        throw new ConflictException('Không thể đổi loại quà khi đã phát sinh đơn đổi.');
      }
      const title = raw.title === undefined
        ? locked.title
        : parseRequiredText(raw.title, 'Tên quà', 160);
      const terms = raw.terms === undefined
        ? locked.terms
        : parseRequiredText(raw.terms, 'Điều kiện áp dụng', 1000);
      const pointsCost = raw.pointsCost === undefined
        ? locked.pointsCost
        : parsePointsCost(raw.pointsCost);
      const expiresAt = raw.expiresAt === undefined
        ? locked.expiresAt
        : parseExplicitIsoInstant(raw.expiresAt, 'Hạn sử dụng quà');
      if (raw.hidden !== undefined && typeof raw.hidden !== 'boolean') {
        throw new BadRequestException('Trạng thái tạm ẩn phải là giá trị boolean.');
      }
      const hidden = raw.hidden === undefined ? locked.hidden : raw.hidden;

      let nextTotalStock = previousTotalStock;
      if (raw.stockDelta !== undefined) {
        const delta = parseStockDelta(raw.stockDelta);
        nextTotalStock = previousTotalStock + delta;
      } else if (raw.totalStock !== undefined) {
        nextTotalStock = parseNonNegativeStock(raw.totalStock, 'Tổng tồn kho');
      }

      if (nextTotalStock < 0 || nextTotalStock > 1_000_000) {
        throw new BadRequestException('Tổng tồn kho sau điều chỉnh phải nằm trong khoảng 0 đến 1.000.000.');
      }
      if (nextTotalStock < reservedStock) {
        throw new ConflictException({
          code: 'below_reserved_stock',
          message: `Tổng tồn kho không được nhỏ hơn số suất đang giữ (${reservedStock} suất).`,
        });
      }
      const nextAvailableStock = nextTotalStock - reservedStock;

      const changedFields: string[] = [];
      if (locked.kind !== kind) changedFields.push('kind');
      if (locked.title !== title) changedFields.push('title');
      if (locked.terms !== terms) changedFields.push('terms');
      if (locked.pointsCost !== pointsCost) changedFields.push('pointsCost');
      if (previousTotalStock !== nextTotalStock) changedFields.push('totalStock');
      if (locked.expiresAt.getTime() !== expiresAt.getTime()) changedFields.push('expiresAt');
      if (locked.hidden !== hidden) changedFields.push('hidden');

      await client.query(`
        UPDATE voucher_rewards
        SET kind = $2,
            title = $3,
            terms = $4,
            points_cost = $5,
            stock = $6,
            expires_at = $7::timestamptz,
            hidden = $8,
            updated_at = $9::timestamptz
        WHERE id = $1
      `, [
        rewardId,
        kind,
        title,
        terms,
        pointsCost,
        nextAvailableStock,
        expiresAt.toISOString(),
        hidden,
        now.toISOString(),
      ]);

      const updated = await this.loadItemById(client, rewardId);
      if (!updated) {
        throw new NotFoundException('Không tìm thấy quà sau khi cập nhật.');
      }

      const onlyHiddenChanged = changedFields.length === 1 && changedFields[0] === 'hidden';
      const onlyStockChanged = changedFields.length === 1 && changedFields[0] === 'totalStock';
      const action: RewardInventoryAction = onlyHiddenChanged
        ? (hidden ? 'hidden' : 'unhidden')
        : onlyStockChanged
          ? 'stock_adjusted'
          : 'updated';

      const log = await this.recordAuditLog(client, account, updated, {
        action,
        note,
        changedFields,
        previousTotalStock,
        previousAvailableStock,
        previousPointsCost: locked.pointsCost,
        now,
      });
      await client.query('COMMIT');

      return { item: this.describeItem(updated, now), log };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async setVisibility(account: Account, id: string, body: unknown) {
    this.assertOperator(account);
    const rewardId = id.trim();
    if (!rewardId || rewardId.length > 80 || rewardId.includes('\0')) {
      throw new BadRequestException('Mã quà không hợp lệ.');
    }
    const raw = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    if (typeof raw.hidden !== 'boolean') {
      throw new BadRequestException('Hãy chỉ định trạng thái tạm ẩn hợp lệ (hidden: true hoặc false).');
    }
    const hidden = raw.hidden;
    const note = parseInventoryNote(raw.note);
    const now = this.clock.now();

    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      const { rows: [locked] } = await client.query<{
        stock: number;
        pointsCost: number;
        hidden: boolean;
      }>(`
        SELECT stock, points_cost AS "pointsCost", hidden
        FROM voucher_rewards
        WHERE id = $1
        FOR NO KEY UPDATE
      `, [rewardId]);
      if (!locked) {
        throw new NotFoundException('Không tìm thấy quà cần thay đổi hiển thị.');
      }

      const { rows: [counts] } = await client.query<{ reservedStock: number }>(`
        SELECT COUNT(*) FILTER (WHERE status IN ('pending', 'unknown'))::int AS "reservedStock"
        FROM voucher_redemptions
        WHERE reward_id = $1
      `, [rewardId]);
      const reservedStock = counts?.reservedStock ?? 0;
      const previousTotalStock = locked.stock + reservedStock;

      const changedFields: string[] = [];
      if (locked.hidden !== hidden) changedFields.push('hidden');

      await client.query(`
        UPDATE voucher_rewards
        SET hidden = $2,
            updated_at = $3::timestamptz
        WHERE id = $1
      `, [rewardId, hidden, now.toISOString()]);

      const updated = await this.loadItemById(client, rewardId);
      if (!updated) {
        throw new NotFoundException('Không tìm thấy quà sau khi cập nhật hiển thị.');
      }

      const action: RewardInventoryAction = hidden ? 'hidden' : 'unhidden';
      const log = await this.recordAuditLog(client, account, updated, {
        action,
        note,
        changedFields,
        previousTotalStock,
        previousAvailableStock: locked.stock,
        previousPointsCost: locked.pointsCost,
        now,
      });
      await client.query('COMMIT');

      return { item: this.describeItem(updated, now), log };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async listRedemptions(
    account: Account,
    filters: { rewardId?: string; status?: string; q?: string } = {},
  ) {
    this.assertOperator(account);
    const filterRewardId = filters.rewardId !== undefined && filters.rewardId.trim() !== ''
      ? filters.rewardId.trim()
      : null;
    if (filterRewardId !== null && (filterRewardId.length > 80 || filterRewardId.includes('\0'))) {
      throw new BadRequestException('Mã quà lọc đơn đổi không hợp lệ.');
    }
    const statusFilter = filters.status && filters.status !== 'all' ? filters.status.trim() : null;
    if (statusFilter !== null && !validRedemptionStatuses.has(statusFilter)) {
      throw new BadRequestException('Trạng thái lọc đơn đổi không hợp lệ.');
    }
    const queryText = filters.q?.trim() ?? '';
    if (queryText.length > 120 || queryText.includes('\0')) {
      throw new BadRequestException('Từ khóa lọc đơn đổi không hợp lệ.');
    }

    const { rows } = await this.db.query<AdminRedemptionRow>(`
      SELECT
        g.id,
        g.reward_id AS "rewardId",
        g.kind,
        g.account_id AS "ownerId",
        a.display_name AS "ownerName",
        g.status,
        (g.code IS NOT NULL) AS "hasCode",
        g.delivery_status AS "deliveryStatus",
        g.title,
        g.terms,
        g.points_cost AS "pointsCost",
        g.expires_at AS "expiresAt",
        g.created_at AS "createdAt",
        r.title AS "currentTitle",
        r.terms AS "currentTerms",
        r.points_cost AS "currentPointsCost",
        r.expires_at AS "currentExpiresAt",
        r.hidden AS "currentHidden"
      FROM voucher_redemptions g
      JOIN accounts a ON a.id = g.account_id
      LEFT JOIN voucher_rewards r ON r.id = g.reward_id
      WHERE ($1::text IS NULL OR g.reward_id = $1)
        AND (
          $2::text IS NULL
          OR ($2 = 'holding' AND g.status IN ('pending', 'unknown'))
          OR ($2 <> 'holding' AND g.status = $2)
        )
        AND (
          $3::text = ''
          OR g.reward_id ILIKE '%' || $3 || '%'
          OR g.title ILIKE '%' || $3 || '%'
          OR g.terms ILIKE '%' || $3 || '%'
          OR a.display_name ILIKE '%' || $3 || '%'
          OR g.id::text ILIKE '%' || $3 || '%'
        )
      ORDER BY g.created_at DESC, g.id DESC
      LIMIT 100
    `, [filterRewardId, statusFilter, queryText]);

    return {
      redemptions: rows.map((row) => {
        const snapshotDiffers = row.currentPointsCost !== null && (
          row.pointsCost !== row.currentPointsCost
          || row.terms !== row.currentTerms
          || row.title !== row.currentTitle
          || row.expiresAt.getTime() !== (row.currentExpiresAt?.getTime() ?? row.expiresAt.getTime())
        );
        return {
          id: row.id,
          rewardId: row.rewardId,
          kind: row.kind,
          ownerId: row.ownerId,
          ownerName: row.ownerName,
          status: row.status,
          isHoldingStock: row.status === 'pending' || row.status === 'unknown',
          hasCode: row.hasCode,
          deliveryStatus: row.deliveryStatus,
          title: row.title,
          terms: row.terms,
          pointsCost: row.pointsCost,
          expiresAt: row.expiresAt.toISOString(),
          createdAt: row.createdAt.toISOString(),
          currentTitle: row.currentTitle,
          currentTerms: row.currentTerms,
          currentPointsCost: row.currentPointsCost,
          currentExpiresAt: row.currentExpiresAt ? row.currentExpiresAt.toISOString() : null,
          currentHidden: row.currentHidden,
          snapshotDiffers,
        };
      }),
    };
  }

  async listHistory(
    account: Account,
    filters: { rewardId?: string; q?: string } = {},
  ) {
    this.assertOperator(account);
    const filterRewardId = filters.rewardId !== undefined && filters.rewardId.trim() !== ''
      ? filters.rewardId.trim()
      : null;
    if (filterRewardId !== null && (filterRewardId.length > 80 || filterRewardId.includes('\0'))) {
      throw new BadRequestException('Mã quà lọc nhật ký không hợp lệ.');
    }
    const queryText = filters.q?.trim() ?? '';
    if (queryText.length > 120 || queryText.includes('\0')) {
      throw new BadRequestException('Từ khóa lọc nhật ký không hợp lệ.');
    }

    const { rows } = await this.db.query<RewardLogRow>(`
      SELECT
        l.id::text AS id,
        l.reward_id AS "rewardId",
        COALESCE(r.title, l.snapshot->>'title', l.reward_id) AS "rewardTitle",
        l.actor_id AS "actorId",
        l.actor_name AS "actorName",
        l.actor_role AS "actorRole",
        l.action,
        l.note,
        l.changed_fields AS "changedFields",
        l.previous_total_stock AS "previousTotalStock",
        l.new_total_stock AS "newTotalStock",
        l.reserved_stock AS "reservedStock",
        l.previous_available_stock AS "previousAvailableStock",
        l.new_available_stock AS "newAvailableStock",
        l.previous_points_cost AS "previousPointsCost",
        l.new_points_cost AS "newPointsCost",
        l.snapshot,
        l.recorded_at AS "recordedAt"
      FROM reward_inventory_logs l
      LEFT JOIN voucher_rewards r ON r.id = l.reward_id
      WHERE ($1::text IS NULL OR l.reward_id = $1)
        AND (
          $2::text = ''
          OR l.reward_id ILIKE '%' || $2 || '%'
          OR COALESCE(r.title, l.snapshot->>'title', '') ILIKE '%' || $2 || '%'
          OR l.actor_name ILIKE '%' || $2 || '%'
          OR l.note ILIKE '%' || $2 || '%'
        )
      ORDER BY l.recorded_at DESC, l.id DESC
      LIMIT 100
    `, [filterRewardId, queryText]);

    return { logs: rows.map((row) => this.describeLog(row)) };
  }

  async resetMockState(account: Account, body: unknown) {
    this.assertOperator(account);
    const raw = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    if (raw.reset !== true) {
      throw new BadRequestException('Hãy truyền {"reset": true} để khôi phục dữ liệu kho quà mẫu.');
    }
    const clearRedemptions = raw.clearRedemptions === true;

    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM reward_inventory_logs');

      if (clearRedemptions) {
        await client.query('DELETE FROM order_complaints WHERE gift_id IS NOT NULL');
        await client.query('DELETE FROM voucher_redemptions');
      } else {
        await client.query(`
          DELETE FROM order_complaints
          WHERE gift_id IN (
            SELECT id FROM voucher_redemptions WHERE NOT (reward_id = ANY($1::text[]))
          )
        `, [seededRewardIds]);
        await client.query(
          'DELETE FROM voucher_redemptions WHERE NOT (reward_id = ANY($1::text[]))',
          [seededRewardIds],
        );
      }

      await client.query(
        'DELETE FROM voucher_rewards WHERE NOT (id = ANY($1::text[]))',
        [seededRewardIds],
      );

      await client.query(`
        INSERT INTO voucher_rewards (
          id, kind, title, terms, points_cost, stock, expires_at, hidden, updated_at
        ) VALUES
          ('demo-voucher-20k', 'voucher', 'Voucher mẫu 20.000 ₫',
            'Dùng một lần cho đơn mẫu từ 99.000 ₫.', 60, 1,
            CURRENT_TIMESTAMP + INTERVAL '90 days', false, CURRENT_TIMESTAMP),
          ('demo-voucher-50k', 'voucher', 'Voucher mẫu 50.000 ₫',
            'Dùng một lần cho đơn mẫu từ 249.000 ₫.', 100, 0,
            CURRENT_TIMESTAMP + INTERVAL '90 days', false, CURRENT_TIMESTAMP),
          ('demo-voucher-100k', 'voucher', 'Voucher mẫu 100.000 ₫',
            'Dùng một lần cho đơn mẫu từ 499.000 ₫.', 500, 3,
            CURRENT_TIMESTAMP + INTERVAL '90 days', false, CURRENT_TIMESTAMP),
          ('demo-phone-card-20k', 'phone_card', 'Thẻ điện thoại mẫu 20.000 ₫',
            'Nhận mã thẻ và hướng dẫn nạp minh họa.', 40, 10,
            CURRENT_TIMESTAMP + INTERVAL '90 days', false, CURRENT_TIMESTAMP),
          ('demo-physical-gift', 'physical', 'Túi vải Noti mẫu',
            'Giao giả lập đến địa chỉ kiểm thử có sẵn.', 70, 10,
            CURRENT_TIMESTAMP + INTERVAL '90 days', false, CURRENT_TIMESTAMP)
        ON CONFLICT (id) DO UPDATE SET
          kind = EXCLUDED.kind,
          title = EXCLUDED.title,
          terms = EXCLUDED.terms,
          points_cost = EXCLUDED.points_cost,
          stock = EXCLUDED.stock,
          expires_at = EXCLUDED.expires_at,
          hidden = EXCLUDED.hidden,
          updated_at = EXCLUDED.updated_at
      `);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }

    return this.listItems(account);
  }
}

