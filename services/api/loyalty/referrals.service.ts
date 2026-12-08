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

export type ReferralApplyOutcome =
  | 'applied'
  | 'already_applied'
  | 'already_referred'
  | 'self_referral'
  | 'code_not_found'
  | 'code_expired'
  | 'campaign_expired'
  | 'inviter_limit_reached';

export type ReferralOrderOutcome =
  | 'completed'
  | 'progressed'
  | 'duplicate_event'
  | 'already_completed'
  | 'expired'
  | 'not_referred'
  | 'order_before_referral'
  | 'order_not_approved'
  | 'insufficient_order';

const campaignKey = 'friend-referrals';
const sampleExpiredCode = 'NOTI-HET-HAN';
const codeAlphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const codePattern = /^[A-Z0-9](?:[A-Z0-9-]{2,18}[A-Z0-9])$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const maxPointsValue = 1_000_000;
const maxTargetOrders = 20;
const maxCompletionHours = 24 * 365;
const maxReferralsLimit = 10_000;

interface ReferralRuleRow {
  id: string;
  campaignKey: string;
  version: number;
  title: string;
  timeZone: string;
  targetOrders: number;
  minOrderPoints: number;
  completionHours: number;
  inviterRewardPoints: number;
  inviteeRewardPoints: number;
  maxReferralsPerInviter: number;
  endsAt: Date | null;
}

interface ReferralCodeRow {
  id: string;
  ownerId: string | null;
  code: string;
  ruleId: string;
  ruleVersion: number;
  startsAt: Date;
  expiresAt: Date | null;
}

interface ReferralRow {
  id: string;
  referralNumber: string;
  codeId: string;
  code: string;
  inviterId: string;
  inviterDisplayName: string;
  inviteeId: string;
  inviteeDisplayName: string;
  ruleId: string;
  ruleVersion: number;
  timeZone: string;
  targetOrders: number;
  minOrderPoints: number;
  inviterRewardPoints: number;
  inviteeRewardPoints: number;
  progressCount: number;
  state: 'in_progress' | 'completed' | 'expired';
  lastNote: string | null;
  attributedAt: Date;
  expiresAt: Date;
  createdWallAt: Date;
  completedAt: Date | null;
  expiredAt: Date | null;
  recordedOrders: string[];
  inviterRewardPointsAwarded: number | null;
  inviterLedgerEntryId: string | null;
  inviteeRewardPointsAwarded: number | null;
  inviteeLedgerEntryId: string | null;
}

interface OrderCandidate {
  marketplaceId: AffiliateMarketplace;
  orderNumber: string;
  lineStatus: OrderStatus;
  clickCreatedAt: Date;
  anyApproved: boolean;
  approvedPoints: number;
  pendingPoints: number;
}

export interface ReferralProgressUpdate {
  referralId: string;
  referralCode: string;
  code: string;
  outcome: ReferralOrderOutcome;
  state: 'in_progress' | 'completed' | 'expired';
  progressCount: number;
  targetOrders: number;
  minOrderPoints: number;
  ruleVersion: number;
  inviterAwardedPoints: number;
  inviteeAwardedPoints: number;
  inviterLedgerEntryId: string | null;
  inviteeLedgerEntryId: string | null;
  note: string | null;
}

const referralSelectFields = `
  r.id,
  r.referral_number::text AS "referralNumber",
  r.code_id AS "codeId",
  r.code,
  r.inviter_id AS "inviterId",
  inviter.display_name AS "inviterDisplayName",
  r.invitee_id AS "inviteeId",
  invitee.display_name AS "inviteeDisplayName",
  r.rule_id AS "ruleId",
  r.rule_version AS "ruleVersion",
  r.time_zone AS "timeZone",
  r.target_orders AS "targetOrders",
  r.min_order_points AS "minOrderPoints",
  r.inviter_reward_points AS "inviterRewardPoints",
  r.invitee_reward_points AS "inviteeRewardPoints",
  r.progress_count AS "progressCount",
  r.state,
  r.last_note AS "lastNote",
  r.attributed_at AS "attributedAt",
  r.expires_at AS "expiresAt",
  r.created_wall_at AS "createdWallAt",
  r.completed_at AS "completedAt",
  r.expired_at AS "expiredAt",
  COALESCE((
    SELECT array_agg(ev.event_label ORDER BY ev.recorded_at ASC, ev.id ASC)
    FROM loyalty_referral_events ev
    WHERE ev.referral_id = r.id
  ), ARRAY[]::text[]) AS "recordedOrders",
  inviter_rw.points AS "inviterRewardPointsAwarded",
  inviter_le.id AS "inviterLedgerEntryId",
  invitee_rw.points AS "inviteeRewardPointsAwarded",
  invitee_le.id AS "inviteeLedgerEntryId"
`;

const referralFromClause = `
  FROM loyalty_referrals r
  JOIN accounts inviter ON inviter.id = r.inviter_id
  JOIN accounts invitee ON invitee.id = r.invitee_id
  LEFT JOIN loyalty_referral_rewards inviter_rw
    ON inviter_rw.referral_id = r.id AND inviter_rw.recipient_role = 'inviter'
  LEFT JOIN point_ledger_entries inviter_le
    ON inviter_le.referral_reward_id = inviter_rw.id
  LEFT JOIN loyalty_referral_rewards invitee_rw
    ON invitee_rw.referral_id = r.id AND invitee_rw.recipient_role = 'invitee'
  LEFT JOIN point_ledger_entries invitee_le
    ON invitee_le.referral_reward_id = invitee_rw.id
`;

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

function parseReferralCode(raw: unknown): string {
  const normalized = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  if (!codePattern.test(normalized)) {
    throw new BadRequestException(
      'Mã giới thiệu phải gồm 4–20 ký tự chữ, số hoặc dấu gạch ngang (bắt đầu và kết thúc bằng chữ hoặc số).',
    );
  }
  return normalized;
}

function generateCodeCandidate(): string {
  const bytes = randomBytes(6);
  let suffix = '';
  for (let index = 0; index < 6; index += 1) {
    suffix += codeAlphabet[bytes[index] % codeAlphabet.length];
  }
  return `NOTI-${suffix}`;
}

function formatCompletionNote(inviterPts: number, inviteePts: number, ruleVersion: number): string {
  if (inviterPts > 0 && inviteePts > 0) {
    return `Đã hoàn thành lượt giới thiệu: cộng +${inviterPts} điểm cho người giới thiệu và +${inviteePts} điểm cho người được giới thiệu (thể lệ v${ruleVersion}).`;
  }
  if (inviterPts > 0) {
    return `Đã hoàn thành lượt giới thiệu: cộng +${inviterPts} điểm cho người giới thiệu (người được giới thiệu 0 điểm theo thể lệ v${ruleVersion}).`;
  }
  return `Đã hoàn thành lượt giới thiệu: cộng +${inviteePts} điểm cho người được giới thiệu (người giới thiệu 0 điểm theo thể lệ v${ruleVersion}).`;
}

function validateReferralRuleInput(input: unknown) {
  if (!input || typeof input !== 'object') {
    throw new BadRequestException('Cấu hình thể lệ giới thiệu không hợp lệ.');
  }
  const raw = input as Record<string, unknown>;
  const title = raw.title === undefined
    ? 'Giới thiệu bạn bè Noti'
    : validateText(raw.title, 100, 'Tên thể lệ giới thiệu');
  const timeZone = typeof raw.timeZone === 'string' ? raw.timeZone.trim() : '';
  if (!isValidTimeZone(timeZone)) {
    throw new BadRequestException('Múi giờ chiến dịch không hợp lệ.');
  }
  const targetOrders = validateInt(
    raw.targetOrders ?? 1,
    1,
    maxTargetOrders,
    'Số đơn hợp lệ mục tiêu',
  );
  const minOrderPoints = validateInt(
    raw.minOrderPoints,
    1,
    maxPointsValue,
    'Ngưỡng điểm đơn hợp lệ tối thiểu',
  );
  const completionHours = validateInt(
    raw.completionHours ?? 168,
    1,
    maxCompletionHours,
    'Thời hạn hoàn thành (giờ)',
  );
  const inviterRewardPoints = validateInt(
    raw.inviterRewardPoints,
    0,
    maxPointsValue,
    'Điểm thưởng người giới thiệu',
  );
  const inviteeRewardPoints = validateInt(
    raw.inviteeRewardPoints,
    0,
    maxPointsValue,
    'Điểm thưởng người được giới thiệu',
  );
  if (inviterRewardPoints === 0 && inviteeRewardPoints === 0) {
    throw new BadRequestException('Ít nhất một bên phải có mức điểm thưởng lớn hơn 0.');
  }
  const maxReferralsPerInviter = validateInt(
    raw.maxReferralsPerInviter ?? 50,
    1,
    maxReferralsLimit,
    'Giới hạn lượt giới thiệu mỗi tài khoản',
  );
  const endsAt = raw.endsAt === undefined || raw.endsAt === null
    ? null
    : parseExplicitIsoInstant(raw.endsAt, 'Thời điểm kết thúc chiến dịch');

  return {
    title,
    timeZone,
    targetOrders,
    minOrderPoints,
    completionHours,
    inviterRewardPoints,
    inviteeRewardPoints,
    maxReferralsPerInviter,
    endsAt,
  };
}

@Injectable()
export class ReferralsService {
  constructor(
    private readonly db: Database,
    private readonly wallet: PointsWalletService,
    private readonly clock: LoyaltyClock,
  ) {}

  status(accountId: string) {
    return this.wallet.withWalletLock(accountId, async (client) => {
      const now = this.clock.now();
      await this.expireOverdueReferrals(client, accountId, now);
      const rule = await this.loadActiveRule(client);
      return this.buildState(client, accountId, rule, now);
    });
  }

  async createCode(accountId: string, body: unknown) {
    const raw = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    const hasCustomCode = raw.code !== undefined && raw.code !== null;
    const customCode = hasCustomCode ? parseReferralCode(raw.code) : null;
    const requestedExpiresAt = raw.expiresAt === undefined || raw.expiresAt === null
      ? null
      : parseExplicitIsoInstant(raw.expiresAt, 'Thời điểm hết hạn mã giới thiệu');

    return this.wallet.withWalletLock(accountId, async (client) => {
      const now = this.clock.now();
      await this.expireOverdueReferrals(client, accountId, now);
      const rule = await this.loadActiveRule(client, true);

      const existing = await this.findCodeByOwner(client, accountId);
      if (existing) {
        if (customCode && customCode !== existing.code) {
          throw new ConflictException('Tài khoản đã có mã giới thiệu trong chiến dịch này.');
        }
        const state = await this.buildState(client, accountId, rule, now);
        return { outcome: 'already_exists' as const, ...state };
      }

      if (rule.endsAt && now.getTime() >= rule.endsAt.getTime()) {
        throw new ConflictException('Chiến dịch giới thiệu hiện tại đã hết hạn tạo mã mới.');
      }
      if (requestedExpiresAt && requestedExpiresAt.getTime() <= now.getTime()) {
        throw new BadRequestException('Thời điểm hết hạn mã giới thiệu phải lớn hơn thời điểm hiện tại.');
      }

      const effectiveExpiresAt = requestedExpiresAt && rule.endsAt
        ? new Date(Math.min(requestedExpiresAt.getTime(), rule.endsAt.getTime()))
        : (requestedExpiresAt ?? rule.endsAt);

      if (customCode) {
        const { rows: [inserted] } = await client.query<{ id: string }>(`
          INSERT INTO loyalty_referral_codes (
            campaign_key, owner_id, code, rule_id, rule_version, starts_at, expires_at
          )
          VALUES ($1, $2, $3, $4, $5, $6::timestamptz, $7::timestamptz)
          ON CONFLICT (campaign_key, code) DO NOTHING
          RETURNING id
        `, [
          campaignKey,
          accountId,
          customCode,
          rule.id,
          rule.version,
          now.toISOString(),
          effectiveExpiresAt ? effectiveExpiresAt.toISOString() : null,
        ]);
        if (!inserted) {
          throw new ConflictException('Mã giới thiệu này đã được sử dụng. Hãy chọn mã khác.');
        }
      } else {
        let created = false;
        for (let attempt = 0; attempt < 12 && !created; attempt += 1) {
          const candidate = generateCodeCandidate();
          const { rowCount } = await client.query(`
            INSERT INTO loyalty_referral_codes (
              campaign_key, owner_id, code, rule_id, rule_version, starts_at, expires_at
            )
            VALUES ($1, $2, $3, $4, $5, $6::timestamptz, $7::timestamptz)
            ON CONFLICT (campaign_key, code) DO NOTHING
          `, [
            campaignKey,
            accountId,
            candidate,
            rule.id,
            rule.version,
            now.toISOString(),
            effectiveExpiresAt ? effectiveExpiresAt.toISOString() : null,
          ]);
          created = Boolean(rowCount);
        }
        if (!created) {
          throw new ConflictException('Không thể cấp mã tự động lúc này. Hãy thử lại.');
        }
      }

      const state = await this.buildState(client, accountId, rule, now);
      return { outcome: 'created' as const, ...state };
    });
  }

  async applyCode(accountId: string, body: unknown) {
    const raw = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    const code = parseReferralCode(raw.code);

    return this.wallet.withWalletLock(accountId, async (client) => {
      const now = this.clock.now();
      await this.expireOverdueReferrals(client, accountId, now);
      const rule = await this.loadActiveRule(client, true);

      const existing = await this.findInviteeReferral(client, accountId);
      if (existing) {
        const state = await this.buildState(client, accountId, rule, now);
        if (existing.code === code) {
          return {
            outcome: 'already_applied' as ReferralApplyOutcome,
            reason: 'Mã giới thiệu này đã được ghi nhận cho tài khoản của bạn.',
            referral: state.invitedBy,
            ...state,
          };
        }
        return {
          outcome: 'already_referred' as ReferralApplyOutcome,
          reason: 'Mỗi tài khoản chỉ được nhập một mã giới thiệu trong chiến dịch này.',
          referral: state.invitedBy,
          ...state,
        };
      }

      const { rows: [codeRow] } = await client.query<ReferralCodeRow>(`
        SELECT id, owner_id AS "ownerId", code, rule_id AS "ruleId",
          rule_version AS "ruleVersion", starts_at AS "startsAt", expires_at AS "expiresAt"
        FROM loyalty_referral_codes
        WHERE campaign_key = $1 AND code = $2
        FOR UPDATE
      `, [campaignKey, code]);

      if (!codeRow) {
        const state = await this.buildState(client, accountId, rule, now);
        return {
          outcome: 'code_not_found' as ReferralApplyOutcome,
          reason: 'Mã giới thiệu không tồn tại. Hãy kiểm tra lại mã.',
          referral: null,
          ...state,
        };
      }

      if (codeRow.ownerId === accountId) {
        const state = await this.buildState(client, accountId, rule, now);
        return {
          outcome: 'self_referral' as ReferralApplyOutcome,
          reason: 'Không thể nhập mã giới thiệu của chính bạn.',
          referral: null,
          ...state,
        };
      }

      if (codeRow.expiresAt && now.getTime() >= codeRow.expiresAt.getTime()) {
        const state = await this.buildState(client, accountId, rule, now);
        return {
          outcome: 'code_expired' as ReferralApplyOutcome,
          reason: 'Mã giới thiệu này đã hết hạn áp dụng.',
          referral: null,
          ...state,
        };
      }

      if (rule.endsAt && now.getTime() >= rule.endsAt.getTime()) {
        const state = await this.buildState(client, accountId, rule, now);
        return {
          outcome: 'campaign_expired' as ReferralApplyOutcome,
          reason: 'Chiến dịch giới thiệu hiện tại đã hết hạn nhập mã.',
          referral: null,
          ...state,
        };
      }

      if (!codeRow.ownerId) {
        const state = await this.buildState(client, accountId, rule, now);
        return {
          outcome: 'code_expired' as ReferralApplyOutcome,
          reason: 'Mã giới thiệu mẫu này không còn hiệu lực.',
          referral: null,
          ...state,
        };
      }

      await this.expireOverdueReferrals(client, codeRow.ownerId, now);
      const { rows: [{ usedCount }] } = await client.query<{ usedCount: number }>(`
        SELECT COUNT(*)::int AS "usedCount"
        FROM loyalty_referrals
        WHERE campaign_key = $1 AND inviter_id = $2
      `, [campaignKey, codeRow.ownerId]);

      if (usedCount >= rule.maxReferralsPerInviter) {
        const state = await this.buildState(client, accountId, rule, now);
        return {
          outcome: 'inviter_limit_reached' as ReferralApplyOutcome,
          reason: 'Mã giới thiệu này đã đạt giới hạn lượt nhận trong chiến dịch.',
          referral: null,
          ...state,
        };
      }

      const expiresAt = new Date(now.getTime() + rule.completionHours * 3_600_000);
      await client.query(`
        INSERT INTO loyalty_referrals (
          campaign_key, code_id, code, inviter_id, invitee_id,
          rule_id, rule_version, time_zone,
          target_orders, min_order_points, inviter_reward_points, invitee_reward_points,
          progress_count, state, attributed_at, expires_at, created_wall_at
        )
        VALUES (
          $1, $2, $3, $4, $5,
          $6, $7, $8,
          $9, $10, $11, $12,
          0, 'in_progress', $13::timestamptz, $14::timestamptz, statement_timestamp()
        )
      `, [
        campaignKey,
        codeRow.id,
        codeRow.code,
        codeRow.ownerId,
        accountId,
        rule.id,
        rule.version,
        rule.timeZone,
        rule.targetOrders,
        rule.minOrderPoints,
        rule.inviterRewardPoints,
        rule.inviteeRewardPoints,
        now.toISOString(),
        expiresAt.toISOString(),
      ]);

      const state = await this.buildState(client, accountId, rule, now);
      return {
        outcome: 'applied' as ReferralApplyOutcome,
        reason: 'Đã ghi nhận mã giới thiệu. Hoàn thành đơn hợp lệ đúng hạn để nhận thưởng.',
        referral: state.invitedBy,
        ...state,
      };
    });
  }

  async recordOrderEvent(accountId: string, body: unknown) {
    const raw = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    const orderLineId = typeof raw.orderLineId === 'string' && uuidPattern.test(raw.orderLineId.trim())
      ? raw.orderLineId.trim().toLowerCase()
      : null;
    if (!orderLineId) {
      throw new BadRequestException('Mã dòng đơn không hợp lệ.');
    }

    return this.wallet.withWalletLock(accountId, async (client) => {
      const now = this.clock.now();
      await this.expireOverdueReferrals(client, accountId, now);
      const order = await this.inspectOrder(client, accountId, orderLineId);
      if (!order) {
        throw new NotFoundException('Không tìm thấy dòng đơn tích điểm.');
      }

      const rule = await this.loadActiveRule(client);
      const locked = await this.lockInviteeReferral(client, accountId);
      if (!locked) {
        const state = await this.buildState(client, accountId, rule, now);
        return {
          outcome: 'not_referred' as ReferralOrderOutcome,
          update: null as ReferralProgressUpdate | null,
          ...state,
        };
      }

      const update = await this.evaluateOrderForReferral(client, locked, order, orderLineId, now);
      const state = await this.buildState(client, accountId, rule, now);
      return {
        outcome: update.outcome,
        update,
        ...state,
      };
    });
  }

  async onOrderReconciled(client: PoolClient, accountId: string, orderLineId: string) {
    const now = this.clock.now();
    await this.expireOverdueReferrals(client, accountId, now);
    const locked = await this.lockInviteeReferral(client, accountId);
    if (!locked) return;

    const order = await this.inspectOrder(client, accountId, orderLineId);
    if (!order) return;

    await this.evaluateOrderForReferral(client, locked, order, orderLineId, now);
  }

  async configureMockRule(viewer: Viewer, body: unknown) {
    if (viewer.role !== 'support') throw new ForbiddenException();
    const isReset = Boolean(
      body && typeof body === 'object' && (body as Record<string, unknown>).reset === true,
    );
    const parsed = isReset ? null : validateReferralRuleInput(body);

    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        'SELECT id FROM loyalty_referral_rules WHERE campaign_key = $1 FOR UPDATE',
        [campaignKey],
      );

      if (isReset) {
        const { rowCount } = await client.query(
          'SELECT 1 FROM loyalty_referral_rules WHERE campaign_key = $1 AND version = 1',
          [campaignKey],
        );
        if (!rowCount) throw new NotFoundException('Không tìm thấy thể lệ giới thiệu mặc định.');
        await client.query(
          'UPDATE loyalty_referral_rules SET active = false WHERE campaign_key = $1 AND active',
          [campaignKey],
        );
        await client.query(
          'UPDATE loyalty_referral_rules SET active = true WHERE campaign_key = $1 AND version = 1',
          [campaignKey],
        );
      } else if (parsed) {
        const { rows: [{ nextVersion }] } = await client.query<{ nextVersion: number }>(`
          SELECT COALESCE(MAX(version), 0)::int + 1 AS "nextVersion"
          FROM loyalty_referral_rules WHERE campaign_key = $1
        `, [campaignKey]);
        await client.query(
          'UPDATE loyalty_referral_rules SET active = false WHERE campaign_key = $1 AND active',
          [campaignKey],
        );
        await client.query(`
          INSERT INTO loyalty_referral_rules (
            campaign_key, version, title, time_zone,
            target_orders, min_order_points, completion_hours,
            inviter_reward_points, invitee_reward_points, max_referrals_per_inviter,
            ends_at, active
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, true)
        `, [
          campaignKey,
          nextVersion,
          parsed.title,
          parsed.timeZone,
          parsed.targetOrders,
          parsed.minOrderPoints,
          parsed.completionHours,
          parsed.inviterRewardPoints,
          parsed.inviteeRewardPoints,
          parsed.maxReferralsPerInviter,
          parsed.endsAt ? parsed.endsAt.toISOString() : null,
        ]);
      }

      const rule = await this.loadActiveRule(client);
      await client.query('COMMIT');
      const now = this.clock.now();
      const calendar = campaignCalendar(now, rule.timeZone);
      return {
        rule: {
          id: rule.id,
          key: rule.campaignKey,
          version: rule.version,
          title: rule.title,
          timeZone: rule.timeZone,
          targetOrders: rule.targetOrders,
          minOrderPoints: rule.minOrderPoints,
          completionHours: rule.completionHours,
          inviterRewardPoints: rule.inviterRewardPoints,
          inviteeRewardPoints: rule.inviteeRewardPoints,
          maxReferralsPerInviter: rule.maxReferralsPerInviter,
          endsAt: rule.endsAt ? rule.endsAt.toISOString() : null,
        },
        campaign: this.serializeCampaign(rule, calendar, now),
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  private async expireOverdueReferrals(connection: Connection, accountId: string, now: Date) {
    await connection.query(`
      UPDATE loyalty_referrals
      SET state = 'expired',
          expired_at = COALESCE(expired_at, $3::timestamptz),
          last_note = 'Lượt giới thiệu đã quá thời hạn hoàn thành đơn hợp lệ.'
      WHERE campaign_key = $2
        AND (inviter_id = $1 OR invitee_id = $1)
        AND state = 'in_progress'
        AND expires_at <= $3::timestamptz
    `, [accountId, campaignKey, now.toISOString()]);
  }

  private async loadActiveRule(connection: Connection, lock = false): Promise<ReferralRuleRow> {
    const lockClause = lock ? 'FOR SHARE' : '';
    const { rows: [rule] } = await connection.query<ReferralRuleRow>(`
      SELECT id, campaign_key AS "campaignKey", version, title,
        time_zone AS "timeZone",
        target_orders AS "targetOrders",
        min_order_points AS "minOrderPoints",
        completion_hours AS "completionHours",
        inviter_reward_points AS "inviterRewardPoints",
        invitee_reward_points AS "inviteeRewardPoints",
        max_referrals_per_inviter AS "maxReferralsPerInviter",
        ends_at AS "endsAt"
      FROM loyalty_referral_rules
      WHERE campaign_key = $1 AND active
      ${lockClause}
    `, [campaignKey]);
    if (!rule) {
      throw new NotFoundException('Chưa có thể lệ giới thiệu bạn bè đang hoạt động.');
    }
    return rule;
  }

  private async findCodeByOwner(connection: Connection, ownerId: string): Promise<ReferralCodeRow | null> {
    const { rows: [row] } = await connection.query<ReferralCodeRow>(`
      SELECT id, owner_id AS "ownerId", code, rule_id AS "ruleId",
        rule_version AS "ruleVersion", starts_at AS "startsAt", expires_at AS "expiresAt"
      FROM loyalty_referral_codes
      WHERE campaign_key = $1 AND owner_id = $2
    `, [campaignKey, ownerId]);
    return row ?? null;
  }

  private async findInviteeReferral(connection: Connection, inviteeId: string): Promise<ReferralRow | null> {
    const { rows: [row] } = await connection.query<ReferralRow>(`
      SELECT ${referralSelectFields}
      ${referralFromClause}
      WHERE r.campaign_key = $1 AND r.invitee_id = $2
    `, [campaignKey, inviteeId]);
    return row ?? null;
  }

  private async lockInviteeReferral(client: PoolClient, inviteeId: string): Promise<ReferralRow | null> {
    const { rows: [locked] } = await client.query<{ id: string }>(`
      SELECT id
      FROM loyalty_referrals
      WHERE campaign_key = $1 AND invitee_id = $2
      FOR UPDATE
    `, [campaignKey, inviteeId]);
    if (!locked) return null;

    const { rows: [row] } = await client.query<ReferralRow>(`
      SELECT ${referralSelectFields}
      ${referralFromClause}
      WHERE r.id = $1
    `, [locked.id]);
    return row ?? null;
  }

  private async inspectOrder(client: PoolClient, accountId: string, orderLineId: string) {
    const { rows: [target] } = await client.query<{
      marketplaceId: AffiliateMarketplace;
      orderNumber: string;
      lineStatus: OrderStatus;
      clickCreatedAt: Date;
    }>(`
      SELECT line.marketplace_id AS "marketplaceId",
        line.order_number AS "orderNumber",
        line.status AS "lineStatus",
        click.created_at AS "clickCreatedAt"
      FROM affiliate_order_lines line
      JOIN affiliate_clicks click ON click.id = line.click_id
      WHERE line.id = $1 AND click.account_id = $2
    `, [orderLineId, accountId]);
    if (!target) return null;

    const { rows: [summary] } = await client.query<{
      anyApproved: boolean;
      approvedPoints: number;
      pendingPoints: number;
    }>(`
      SELECT
        COALESCE(BOOL_OR(sibling.status = 'approved'), false) AS "anyApproved",
        COALESCE(SUM(credit.points) FILTER (WHERE sibling.status = 'approved'), 0)::int AS "approvedPoints",
        COALESCE(SUM(credit.points) FILTER (WHERE sibling.status = 'pending'), 0)::int AS "pendingPoints"
      FROM affiliate_order_lines sibling
      JOIN affiliate_clicks click ON click.id = sibling.click_id
      JOIN point_ledger_entries credit ON credit.source_key = 'affiliate-pending:' || sibling.id
      WHERE click.account_id = $1
        AND sibling.marketplace_id = $2
        AND sibling.order_number = $3
    `, [accountId, target.marketplaceId, target.orderNumber]);

    return {
      ...target,
      anyApproved: summary.anyApproved,
      approvedPoints: summary.approvedPoints,
      pendingPoints: summary.pendingPoints,
    } satisfies OrderCandidate;
  }

  private async hasRecordedEvent(client: PoolClient, referralId: string, eventKey: string) {
    const { rowCount } = await client.query(
      'SELECT 1 FROM loyalty_referral_events WHERE referral_id = $1 AND event_key = $2',
      [referralId, eventKey],
    );
    return Boolean(rowCount);
  }

  private async updateNote(client: PoolClient, referralId: string, note: string | null) {
    await client.query(
      'UPDATE loyalty_referrals SET last_note = $2 WHERE id = $1',
      [referralId, note],
    );
  }

  private async evaluateOrderForReferral(
    client: PoolClient,
    referral: ReferralRow,
    order: OrderCandidate,
    orderLineId: string,
    now: Date,
  ): Promise<ReferralProgressUpdate> {
    const eventKey = `order:${order.marketplaceId}:${order.orderNumber}`;
    if (referral.state === 'expired' || now.getTime() >= referral.expiresAt.getTime()) {
      if (referral.state === 'in_progress') {
        await client.query(`
          UPDATE loyalty_referrals
          SET state = 'expired',
              expired_at = COALESCE(expired_at, $2::timestamptz),
              last_note = 'Lượt giới thiệu đã quá thời hạn hoàn thành đơn hợp lệ.'
          WHERE id = $1
        `, [referral.id, now.toISOString()]);
        referral.state = 'expired';
        referral.expiredAt = now;
        referral.lastNote = 'Lượt giới thiệu đã quá thời hạn hoàn thành đơn hợp lệ.';
      }
      return this.toUpdate(referral, 'expired', 0, 0);
    }

    if (referral.state === 'completed') {
      const duplicate = await this.hasRecordedEvent(client, referral.id, eventKey);
      return this.toUpdate(referral, duplicate ? 'duplicate_event' : 'already_completed', 0, 0);
    }

    if (await this.hasRecordedEvent(client, referral.id, eventKey)) {
      const note = `Đơn ${order.orderNumber} đã được tính cho lượt giới thiệu này, không cộng trùng tiến độ.`;
      await this.updateNote(client, referral.id, note);
      referral.lastNote = note;
      return this.toUpdate(referral, 'duplicate_event', 0, 0);
    }

    if (order.clickCreatedAt.getTime() < referral.createdWallAt.getTime()) {
      const note = `Đơn ${order.orderNumber} phát sinh trước thời điểm nhập mã giới thiệu nên không đạt điều kiện.`;
      await this.updateNote(client, referral.id, note);
      referral.lastNote = note;
      return this.toUpdate(referral, 'order_before_referral', 0, 0);
    }

    if (!order.anyApproved) {
      const statusReason = order.lineStatus === 'pending'
        ? 'đang chờ sàn đối soát duyệt điểm'
        : order.lineStatus === 'rejected'
          ? 'đã bị từ chối điểm'
          : 'đã hoàn hàng';
      const note = `Đơn ${order.orderNumber} ${statusReason}, chưa đạt điều kiện nhận thưởng giới thiệu.`;
      await this.updateNote(client, referral.id, note);
      referral.lastNote = note;
      return this.toUpdate(referral, 'order_not_approved', 0, 0);
    }

    if (order.approvedPoints < referral.minOrderPoints) {
      const note = `Đơn ${order.orderNumber} đạt ${order.approvedPoints}/${referral.minOrderPoints} điểm duyệt — chưa đạt điều kiện đơn hợp lệ của thể lệ v${referral.ruleVersion}.`;
      await this.updateNote(client, referral.id, note);
      referral.lastNote = note;
      return this.toUpdate(referral, 'insufficient_order', 0, 0);
    }

    const marketplaceName = marketplaceNames[order.marketplaceId];
    const eventLabel = `${order.orderNumber} (${marketplaceName} · ${order.approvedPoints} điểm duyệt)`;
    const { rowCount } = await client.query(`
      INSERT INTO loyalty_referral_events (
        referral_id, event_key, event_label, order_line_id, recorded_at
      )
      VALUES ($1, $2, $3, $4, $5::timestamptz)
      ON CONFLICT (referral_id, event_key) DO NOTHING
    `, [referral.id, eventKey, eventLabel, orderLineId, now.toISOString()]);

    if (!rowCount) {
      const note = `Đơn ${order.orderNumber} đã được tính trước đó, không cộng trùng tiến độ.`;
      await this.updateNote(client, referral.id, note);
      referral.lastNote = note;
      return this.toUpdate(referral, 'duplicate_event', 0, 0);
    }

    const nextProgress = referral.progressCount + 1;
    const completed = nextProgress >= referral.targetOrders;
    const note = completed
      ? formatCompletionNote(
          referral.inviterRewardPoints,
          referral.inviteeRewardPoints,
          referral.ruleVersion,
        )
      : `Đã ghi nhận ${nextProgress}/${referral.targetOrders} đơn hợp lệ.`;

    await client.query(`
      UPDATE loyalty_referrals
      SET progress_count = $2,
          state = $3,
          completed_at = $4::timestamptz,
          last_note = $5
      WHERE id = $1
    `, [
      referral.id,
      nextProgress,
      completed ? 'completed' : 'in_progress',
      completed ? now.toISOString() : null,
      note,
    ]);

    let inviterAwardedPoints = 0;
    let inviteeAwardedPoints = 0;
    if (completed) {
      if (referral.inviterRewardPoints > 0) {
        const inviterReason = `Thưởng người giới thiệu mã ${referral.code} khi ${referral.inviteeDisplayName} hoàn thành ${referral.targetOrders}/${referral.targetOrders} đơn hợp lệ (thể lệ v${referral.ruleVersion}).`;
        const inviterCredit = await this.creditReferralSide(
          client,
          referral.id,
          referral.inviterId,
          'inviter',
          referral.ruleVersion,
          referral.inviterRewardPoints,
          inviterReason,
        );
        if (inviterCredit) {
          referral.inviterRewardPointsAwarded = referral.inviterRewardPoints;
          referral.inviterLedgerEntryId = inviterCredit.ledgerEntryId;
          inviterAwardedPoints = inviterCredit.awardedPoints;
        }
      }

      if (referral.inviteeRewardPoints > 0) {
        const inviteeReason = `Thưởng người được giới thiệu nhập mã ${referral.code} và hoàn thành ${referral.targetOrders}/${referral.targetOrders} đơn hợp lệ (thể lệ v${referral.ruleVersion}).`;
        const inviteeCredit = await this.creditReferralSide(
          client,
          referral.id,
          referral.inviteeId,
          'invitee',
          referral.ruleVersion,
          referral.inviteeRewardPoints,
          inviteeReason,
        );
        if (inviteeCredit) {
          referral.inviteeRewardPointsAwarded = referral.inviteeRewardPoints;
          referral.inviteeLedgerEntryId = inviteeCredit.ledgerEntryId;
          inviteeAwardedPoints = inviteeCredit.awardedPoints;
        }
      }
    }

    referral.progressCount = nextProgress;
    referral.state = completed ? 'completed' : 'in_progress';
    referral.completedAt = completed ? now : null;
    referral.lastNote = note;
    referral.recordedOrders = [...referral.recordedOrders, eventLabel];

    return this.toUpdate(
      referral,
      completed ? 'completed' : 'progressed',
      inviterAwardedPoints,
      inviteeAwardedPoints,
    );
  }

  private async creditReferralSide(
    client: PoolClient,
    referralId: string,
    recipientAccountId: string,
    role: 'inviter' | 'invitee',
    ruleVersion: number,
    points: number,
    reason: string,
  ): Promise<{ ledgerEntryId: string; awardedPoints: number } | null> {
    const { rows: [rewardRow] } = await client.query<{ id: string }>(`
      INSERT INTO loyalty_referral_rewards (
        referral_id, account_id, recipient_role, rule_version, points, created_at
      )
      VALUES ($1, $2, $3, $4, $5, statement_timestamp())
      ON CONFLICT (referral_id, recipient_role) DO NOTHING
      RETURNING id
    `, [referralId, recipientAccountId, role, ruleVersion, points]);

    if (!rewardRow) {
      return null;
    }

    const { rows: [ledger] } = await client.query<{ id: string }>(`
      INSERT INTO point_ledger_entries (
        account_id, referral_reward_id, source_key, balance, points, reason, created_at
      )
      VALUES ($1, $2, $3, 'available', $4, $5, statement_timestamp())
      ON CONFLICT (source_key) DO NOTHING
      RETURNING id
    `, [
      recipientAccountId,
      rewardRow.id,
      `loyalty-referral:${referralId}:${role}`,
      points,
      reason,
    ]);

    if (!ledger) {
      return null;
    }
    return { ledgerEntryId: ledger.id, awardedPoints: points };
  }

  private toUpdate(
    referral: ReferralRow,
    outcome: ReferralOrderOutcome,
    inviterAwardedPoints: number,
    inviteeAwardedPoints: number,
  ): ReferralProgressUpdate {
    return {
      referralId: referral.id,
      referralCode: `GTBB-${referral.referralNumber}`,
      code: referral.code,
      outcome,
      state: referral.state,
      progressCount: referral.progressCount,
      targetOrders: referral.targetOrders,
      minOrderPoints: referral.minOrderPoints,
      ruleVersion: referral.ruleVersion,
      inviterAwardedPoints,
      inviteeAwardedPoints,
      inviterLedgerEntryId: referral.inviterLedgerEntryId,
      inviteeLedgerEntryId: referral.inviteeLedgerEntryId,
      note: referral.lastNote,
    };
  }

  private serializeCampaign(
    rule: ReferralRuleRow,
    calendar: ReturnType<typeof campaignCalendar>,
    now: Date,
  ) {
    return {
      key: rule.campaignKey,
      ruleId: rule.id,
      ruleVersion: rule.version,
      title: rule.title,
      timeZone: rule.timeZone,
      targetOrders: rule.targetOrders,
      minOrderPoints: rule.minOrderPoints,
      completionHours: rule.completionHours,
      inviterRewardPoints: rule.inviterRewardPoints,
      inviteeRewardPoints: rule.inviteeRewardPoints,
      maxReferralsPerInviter: rule.maxReferralsPerInviter,
      endsAt: rule.endsAt ? rule.endsAt.toISOString() : null,
      expired: rule.endsAt !== null && now.getTime() >= rule.endsAt.getTime(),
      sampleExpiredCode,
      ...calendar,
    };
  }

  private async buildState(
    client: PoolClient,
    accountId: string,
    rule: ReferralRuleRow,
    now: Date,
  ) {
    const calendar = campaignCalendar(now, rule.timeZone);
    const rawAvailable = await this.wallet.availablePoints(client, accountId);
    const availablePoints = Math.max(0, rawAvailable);

    const codeRow = await this.findCodeByOwner(client, accountId);
    const inviteeRow = await this.findInviteeReferral(client, accountId);
    const { rows: invitedRows } = await client.query<ReferralRow>(`
      SELECT ${referralSelectFields}
      ${referralFromClause}
      WHERE r.campaign_key = $1 AND r.inviter_id = $2
      ORDER BY r.attributed_at DESC, r.referral_number DESC
    `, [campaignKey, accountId]);

    const completedReferrals = invitedRows.filter((row) => row.state === 'completed').length;
    const inProgressReferrals = invitedRows.filter((row) => row.state === 'in_progress').length;
    const expiredReferrals = invitedRows.filter((row) => row.state === 'expired').length;
    const totalEarnedPoints = invitedRows.reduce(
      (sum, row) => sum + (row.inviterRewardPointsAwarded ?? 0),
      0,
    );

    const myCode = codeRow
      ? {
          id: codeRow.id,
          code: codeRow.code,
          shareText: `Nhập mã giới thiệu ${codeRow.code} trên Noti để hoàn thành đơn hợp lệ và nhận thưởng theo thể lệ hiện hành.`,
          ruleVersion: codeRow.ruleVersion,
          startsAt: codeRow.startsAt.toISOString(),
          expiresAt: codeRow.expiresAt ? codeRow.expiresAt.toISOString() : null,
          expired:
            (codeRow.expiresAt !== null && now.getTime() >= codeRow.expiresAt.getTime())
            || (rule.endsAt !== null && now.getTime() >= rule.endsAt.getTime()),
          totalReferrals: invitedRows.length,
          completedReferrals,
          inProgressReferrals,
          expiredReferrals,
          maxReferrals: rule.maxReferralsPerInviter,
          remainingSlots: Math.max(0, rule.maxReferralsPerInviter - invitedRows.length),
          totalEarnedPoints,
        }
      : null;

    const invitedBy = inviteeRow
      ? {
          id: inviteeRow.id,
          referralCode: `GTBB-${inviteeRow.referralNumber}`,
          code: inviteeRow.code,
          inviterDisplayName: inviteeRow.inviterDisplayName,
          ruleVersion: inviteeRow.ruleVersion,
          ruleLocked: true,
          timeZone: inviteeRow.timeZone,
          targetOrders: inviteeRow.targetOrders,
          minOrderPoints: inviteeRow.minOrderPoints,
          inviterRewardPoints: inviteeRow.inviterRewardPoints,
          inviteeRewardPoints: inviteeRow.inviteeRewardPoints,
          progressCount: inviteeRow.progressCount,
          remainingOrders: Math.max(0, inviteeRow.targetOrders - inviteeRow.progressCount),
          state: inviteeRow.state,
          lastNote: inviteeRow.lastNote,
          attributedAt: inviteeRow.attributedAt.toISOString(),
          expiresAt: inviteeRow.expiresAt.toISOString(),
          completedAt: inviteeRow.completedAt ? inviteeRow.completedAt.toISOString() : null,
          expiredAt: inviteeRow.expiredAt ? inviteeRow.expiredAt.toISOString() : null,
          recordedOrders: inviteeRow.recordedOrders,
          inviteeReward:
            inviteeRow.inviteeRewardPointsAwarded !== null && inviteeRow.inviteeLedgerEntryId !== null
              ? {
                  points: inviteeRow.inviteeRewardPointsAwarded,
                  ledgerEntryId: inviteeRow.inviteeLedgerEntryId,
                }
              : null,
          inviterRewarded: inviteeRow.inviterLedgerEntryId !== null,
        }
      : null;

    const invitedReferrals = invitedRows.map((row) => ({
      id: row.id,
      referralCode: `GTBB-${row.referralNumber}`,
      code: row.code,
      inviteeDisplayName: row.inviteeDisplayName,
      ruleVersion: row.ruleVersion,
      ruleLocked: true,
      timeZone: row.timeZone,
      targetOrders: row.targetOrders,
      minOrderPoints: row.minOrderPoints,
      inviterRewardPoints: row.inviterRewardPoints,
      inviteeRewardPoints: row.inviteeRewardPoints,
      progressCount: row.progressCount,
      remainingOrders: Math.max(0, row.targetOrders - row.progressCount),
      state: row.state,
      statusSummary:
        row.state === 'completed'
          ? row.inviterRewardPointsAwarded !== null
            ? `Người được giới thiệu đã hoàn thành ${row.targetOrders}/${row.targetOrders} đơn hợp lệ (+${row.inviterRewardPointsAwarded} điểm khả dụng).`
            : `Người được giới thiệu đã hoàn thành ${row.targetOrders}/${row.targetOrders} đơn hợp lệ (0 điểm người giới thiệu theo thể lệ v${row.ruleVersion}).`
          : row.state === 'expired'
            ? 'Đã quá hạn hoàn thành đơn hợp lệ (0 điểm).'
            : `Đang chờ hoàn thành ${row.progressCount}/${row.targetOrders} đơn duyệt từ ${row.minOrderPoints} điểm.`,
      attributedAt: row.attributedAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
      completedAt: row.completedAt ? row.completedAt.toISOString() : null,
      expiredAt: row.expiredAt ? row.expiredAt.toISOString() : null,
      inviterReward:
        row.inviterRewardPointsAwarded !== null && row.inviterLedgerEntryId !== null
          ? {
              points: row.inviterRewardPointsAwarded,
              ledgerEntryId: row.inviterLedgerEntryId,
            }
          : null,
      inviteeRewarded: row.inviteeLedgerEntryId !== null,
    }));

    return {
      campaign: this.serializeCampaign(rule, calendar, now),
      availablePoints,
      myCode,
      invitedBy,
      invitedReferrals,
    };
  }
}

