import {
  BadRequestException,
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
  campaignDayEndUtc,
  isValidTimeZone,
  LoyaltyClock,
  parseExplicitIsoInstant,
} from './campaign-time';

type Viewer = Pick<Account, 'id' | 'role'>;
type Connection = Pool | PoolClient | Database;

export type MissionEventKind = 'deal_view' | 'qualifying_order';
export type MissionState = 'not_started' | 'in_progress' | 'completed' | 'expired';
export type MissionEventOutcome =
  | 'completed'
  | 'progressed'
  | 'duplicate_event'
  | 'already_completed'
  | 'expired'
  | 'not_joined'
  | 'offer_expired'
  | 'not_a_deal'
  | 'order_not_approved'
  | 'insufficient_order';

const campaignKey = 'daily-missions';
const maxPointsValue = 1_000_000;
const maxTargetCount = 100;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const missionKeyPattern = /^[a-z0-9_-]{1,50}$/;

interface MissionRuleRow {
  id: string;
  campaignKey: string;
  version: number;
  title: string;
  timeZone: string;
  endsAt: Date | null;
}

interface MissionDefinitionRow {
  missionKey: string;
  sortOrder: number;
  title: string;
  description: string;
  eventKind: MissionEventKind;
  targetCount: number;
  minOrderPoints: number;
  rewardPoints: number;
}

interface ParticipationRow {
  id: string;
  missionKey: string;
  missionDate: string;
  periodKey: string;
  ruleId: string;
  ruleVersion: number;
  timeZone: string;
  sortOrder: number;
  title: string;
  description: string;
  eventKind: MissionEventKind;
  targetCount: number;
  minOrderPoints: number;
  rewardPoints: number;
  progressCount: number;
  state: 'in_progress' | 'completed' | 'expired';
  lastNote: string | null;
  startedAt: Date;
  expiresAt: Date;
  completedAt: Date | null;
  expiredAt: Date | null;
  ledgerEntryId: string | null;
  recordedEvents: string[];
}

interface OfferCandidate {
  id: string;
  kind: 'deal' | 'voucher';
  title: string;
  expiresAt: Date;
}

interface OrderCandidate {
  marketplaceId: AffiliateMarketplace;
  orderNumber: string;
  lineStatus: OrderStatus;
  anyApproved: boolean;
  approvedPoints: number;
  pendingPoints: number;
}

export interface MissionProgressUpdate {
  participationId: string;
  missionKey: string;
  title: string;
  outcome: MissionEventOutcome;
  state: 'in_progress' | 'completed' | 'expired';
  progressCount: number;
  targetCount: number;
  rewardPoints: number;
  awardedPoints: number;
  ruleVersion: number;
  ledgerEntryId: string | null;
  note: string | null;
}

const participationFields = `
  p.id,
  p.mission_key AS "missionKey",
  to_char(p.mission_date, 'YYYY-MM-DD') AS "missionDate",
  p.period_key AS "periodKey",
  p.rule_id AS "ruleId",
  p.rule_version AS "ruleVersion",
  p.time_zone AS "timeZone",
  p.sort_order AS "sortOrder",
  p.title,
  p.description,
  p.event_kind AS "eventKind",
  p.target_count AS "targetCount",
  p.min_order_points AS "minOrderPoints",
  p.reward_points AS "rewardPoints",
  p.progress_count AS "progressCount",
  p.state,
  p.last_note AS "lastNote",
  p.started_at AS "startedAt",
  p.expires_at AS "expiresAt",
  p.completed_at AS "completedAt",
  p.expired_at AS "expiredAt",
  entry.id AS "ledgerEntryId",
  COALESCE((
    SELECT array_agg(ev.event_label ORDER BY ev.recorded_at ASC, ev.id ASC)
    FROM loyalty_mission_events ev
    WHERE ev.participation_id = p.id
  ), ARRAY[]::text[]) AS "recordedEvents"
`;

function missionRewardReason(title: string, targetCount: number, ruleVersion: number) {
  return `Hoàn thành nhiệm vụ ${title} (${targetCount}/${targetCount}, thể lệ v${ruleVersion}).`;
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

function parseOptionalUuid(value: unknown, label: string): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || !uuidPattern.test(value.trim())) {
    throw new BadRequestException(`${label} không hợp lệ.`);
  }
  return value.trim().toLowerCase();
}

function validateMissionRuleInput(input: unknown) {
  if (!input || typeof input !== 'object') {
    throw new BadRequestException('Cấu hình thể lệ nhiệm vụ không hợp lệ.');
  }
  const raw = input as Record<string, unknown>;
  const title = raw.title === undefined
    ? 'Nhiệm vụ hằng ngày Noti'
    : validateText(raw.title, 100, 'Tên thể lệ nhiệm vụ');
  const timeZone = typeof raw.timeZone === 'string' ? raw.timeZone.trim() : '';
  if (!isValidTimeZone(timeZone)) {
    throw new BadRequestException('Múi giờ chiến dịch không hợp lệ.');
  }
  const endsAt = raw.endsAt === undefined || raw.endsAt === null
    ? null
    : parseExplicitIsoInstant(raw.endsAt, 'Thời điểm kết thúc chiến dịch');

  if (!Array.isArray(raw.missions) || raw.missions.length === 0 || raw.missions.length > 10) {
    throw new BadRequestException('Cần cấu hình từ 1 đến 10 nhiệm vụ hằng ngày.');
  }
  const seenKeys = new Set<string>();
  const missions: MissionDefinitionRow[] = raw.missions.map((item, index) => {
    if (!item || typeof item !== 'object') {
      throw new BadRequestException('Cấu hình nhiệm vụ không hợp lệ.');
    }
    const mission = item as Record<string, unknown>;
    const missionKey = typeof mission.key === 'string' ? mission.key.trim().toLowerCase() : '';
    if (!missionKeyPattern.test(missionKey)) {
      throw new BadRequestException('Mã nhiệm vụ không hợp lệ.');
    }
    if (seenKeys.has(missionKey)) {
      throw new BadRequestException('Mã nhiệm vụ bị trùng trong cùng thể lệ.');
    }
    seenKeys.add(missionKey);

    const missionTitle = validateText(mission.title, 100, 'Tên nhiệm vụ');
    const description = validateText(mission.description, 280, `Mô tả nhiệm vụ ${missionTitle}`);
    const eventKind = mission.eventKind;
    if (eventKind !== 'deal_view' && eventKind !== 'qualifying_order') {
      throw new BadRequestException('Loại sự kiện nhiệm vụ phải là deal_view hoặc qualifying_order.');
    }
    const targetCount = validateInt(
      mission.targetCount,
      1,
      maxTargetCount,
      `Mục tiêu nhiệm vụ ${missionTitle}`,
    );
    const minOrderPoints = eventKind === 'deal_view'
      ? validateInt(mission.minOrderPoints ?? 0, 0, 0, `Ngưỡng điểm đơn của ${missionTitle}`)
      : validateInt(
          mission.minOrderPoints,
          1,
          maxPointsValue,
          `Ngưỡng điểm đơn tối thiểu của ${missionTitle}`,
        );
    const rewardPoints = validateInt(
      mission.rewardPoints,
      1,
      maxPointsValue,
      `Điểm thưởng nhiệm vụ ${missionTitle}`,
    );

    return {
      missionKey,
      sortOrder: index + 1,
      title: missionTitle,
      description,
      eventKind,
      targetCount,
      minOrderPoints,
      rewardPoints,
    };
  });

  return { title, timeZone, endsAt, missions };
}

@Injectable()
export class DailyMissionsService {
  constructor(
    private readonly db: Database,
    private readonly wallet: PointsWalletService,
    private readonly clock: LoyaltyClock,
  ) {}

  async status(accountId: string) {
    return this.wallet.withWalletLock(accountId, async (client) => {
      const now = this.clock.now();
      await this.expireOverdueParticipations(client, accountId, now);
      const { rule, definitions } = await this.loadActiveRule(client);
      return this.buildState(client, accountId, rule, definitions, now);
    });
  }

  async join(accountId: string, rawKey: string) {
    const missionKey = typeof rawKey === 'string' ? rawKey.trim().toLowerCase() : '';
    if (!missionKeyPattern.test(missionKey)) {
      throw new BadRequestException('Mã nhiệm vụ không hợp lệ.');
    }

    return this.wallet.withWalletLock(accountId, async (client) => {
      const now = this.clock.now();
      await this.expireOverdueParticipations(client, accountId, now);
      const { rule, definitions } = await this.loadActiveRule(client, true);
      const calendar = campaignCalendar(now, rule.timeZone);

      const existing = await this.findParticipationForTodayOrActive(
        client,
        accountId,
        missionKey,
        calendar.today,
        now,
      );
      if (existing) {
        const state = await this.buildState(client, accountId, rule, definitions, now);
        const outcome = existing.state === 'expired' ? ('expired' as const) : ('already_joined' as const);
        return { outcome, participation: this.serializeParticipation(existing), ...state };
      }

      const definition = definitions.find((item) => item.missionKey === missionKey);
      if (!definition) {
        throw new NotFoundException('Không tìm thấy nhiệm vụ này trong thể lệ hiện hành.');
      }

      const expiresAt = this.effectiveDeadline(calendar.today, rule.timeZone, rule.endsAt);
      if (now.getTime() >= expiresAt.getTime()) {
        const state = await this.buildState(client, accountId, rule, definitions, now);
        return { outcome: 'expired' as const, participation: null, ...state };
      }

      const { rows: [inserted] } = await client.query<{ id: string }>(`
        INSERT INTO loyalty_mission_participations (
          account_id, campaign_key, mission_key, mission_date, period_key,
          rule_id, rule_version, time_zone, sort_order, title, description,
          event_kind, target_count, min_order_points, reward_points,
          progress_count, state, started_at, expires_at
        )
        VALUES (
          $1, $2, $3, $4, $5,
          $6, $7, $8, $9, $10, $11,
          $12, $13, $14, $15,
          0, 'in_progress', $16::timestamptz, $17::timestamptz
        )
        RETURNING id
      `, [
        accountId,
        campaignKey,
        definition.missionKey,
        calendar.today,
        calendar.periodKey,
        rule.id,
        rule.version,
        rule.timeZone,
        definition.sortOrder,
        definition.title,
        definition.description,
        definition.eventKind,
        definition.targetCount,
        definition.minOrderPoints,
        definition.rewardPoints,
        now.toISOString(),
        expiresAt.toISOString(),
      ]);

      const participation = await this.loadParticipationById(client, accountId, inserted.id);
      const state = await this.buildState(client, accountId, rule, definitions, now);
      return {
        outcome: 'joined' as const,
        participation: participation ? this.serializeParticipation(participation) : null,
        ...state,
      };
    });
  }

  async recordDealView(accountId: string, body: unknown) {
    const raw = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    const offerId = typeof raw.offerId === 'string' ? raw.offerId.trim() : '';
    if (!offerId || offerId.length > 100 || offerId.includes('\0')) {
      throw new BadRequestException('Mã ưu đãi không hợp lệ.');
    }
    const participationId = parseOptionalUuid(raw.participationId, 'Mã lượt tham gia');

    const nowSnapshot = this.clock.now().toISOString();
    const { rows: [offer] } = await this.db.query<OfferCandidate>(`
      SELECT id, kind, title, expires_at AS "expiresAt"
      FROM offers
      WHERE id = $1
        AND NOT hidden
        AND starts_at <= $2::timestamptz
        AND (hide_at IS NULL OR hide_at > $2::timestamptz)
    `, [offerId, nowSnapshot]);
    if (!offer) {
      throw new NotFoundException('Không tìm thấy ưu đãi này.');
    }

    return this.wallet.withWalletLock(accountId, async (client) => {
      const now = this.clock.now();
      await this.expireOverdueParticipations(client, accountId, now);
      const { rule, definitions } = await this.loadActiveRule(client);
      const calendar = campaignCalendar(now, rule.timeZone);
      const participations = await this.loadTargetParticipations(
        client,
        accountId,
        'deal_view',
        calendar.today,
        now,
        participationId,
      );

      if (participations.length === 0) {
        const state = await this.buildState(client, accountId, rule, definitions, now);
        return {
          outcome: 'not_joined' as MissionEventOutcome,
          hasDealMissionToday: false,
          updates: [] as MissionProgressUpdate[],
          ...state,
        };
      }

      const updates: MissionProgressUpdate[] = [];
      for (const participation of participations) {
        if (participation.state === 'expired') {
          updates.push(this.toUpdate(participation, 'expired', 0));
          continue;
        }
        if (participation.state === 'completed') {
          const duplicate = await this.hasRecordedEvent(client, participation.id, `offer:${offer.id}`);
          updates.push(this.toUpdate(participation, duplicate ? 'duplicate_event' : 'already_completed', 0));
          continue;
        }
        if (offer.kind !== 'deal') {
          const note = `Ưu đãi "${offer.title}" là mã voucher nên không tính lượt xem deal.`;
          await this.updateNote(client, participation.id, note);
          participation.lastNote = note;
          updates.push(this.toUpdate(participation, 'not_a_deal', 0));
          continue;
        }
        if (offer.expiresAt.getTime() <= now.getTime()) {
          const note = `Deal "${offer.title}" đã hết hạn nên không tính tiến độ nhiệm vụ.`;
          await this.updateNote(client, participation.id, note);
          participation.lastNote = note;
          updates.push(this.toUpdate(participation, 'offer_expired', 0));
          continue;
        }

        const applied = await this.applyQualifyingEvent(
          client,
          accountId,
          participation,
          `offer:${offer.id}`,
          offer.title,
          now,
        );
        updates.push(applied);
      }

      const state = await this.buildState(client, accountId, rule, definitions, now);
      return {
        outcome: this.primaryOutcome(updates),
        hasDealMissionToday: true,
        updates,
        ...state,
      };
    });
  }

  async recordOrderEvent(accountId: string, body: unknown) {
    const raw = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    const orderLineId = parseOptionalUuid(raw.orderLineId, 'Mã dòng đơn');
    if (!orderLineId) {
      throw new BadRequestException('Mã dòng đơn không hợp lệ.');
    }
    const participationId = parseOptionalUuid(raw.participationId, 'Mã lượt tham gia');

    return this.wallet.withWalletLock(accountId, async (client) => {
      const now = this.clock.now();
      await this.expireOverdueParticipations(client, accountId, now);
      const order = await this.inspectOrder(client, accountId, orderLineId);
      if (!order) {
        throw new NotFoundException('Không tìm thấy dòng đơn tích điểm.');
      }

      const { rule, definitions } = await this.loadActiveRule(client);
      const calendar = campaignCalendar(now, rule.timeZone);
      const participations = await this.loadTargetParticipations(
        client,
        accountId,
        'qualifying_order',
        calendar.today,
        now,
        participationId,
      );

      if (participations.length === 0) {
        const state = await this.buildState(client, accountId, rule, definitions, now);
        return {
          outcome: 'not_joined' as MissionEventOutcome,
          updates: [] as MissionProgressUpdate[],
          ...state,
        };
      }

      const updates: MissionProgressUpdate[] = [];
      for (const participation of participations) {
        updates.push(await this.evaluateOrderForParticipation(client, accountId, participation, order, now));
      }

      const state = await this.buildState(client, accountId, rule, definitions, now);
      return {
        outcome: this.primaryOutcome(updates),
        updates,
        ...state,
      };
    });
  }

  async onOrderApproved(client: PoolClient, accountId: string, orderLineId: string) {
    const now = this.clock.now();
    await this.expireOverdueParticipations(client, accountId, now);

    const { rows: ids } = await client.query<{ id: string }>(`
      SELECT id
      FROM loyalty_mission_participations
      WHERE account_id = $1
        AND campaign_key = $2
        AND event_kind = 'qualifying_order'
        AND state = 'in_progress'
        AND started_at <= $3::timestamptz
        AND expires_at > $3::timestamptz
      ORDER BY sort_order ASC, started_at ASC
      FOR UPDATE
    `, [accountId, campaignKey, now.toISOString()]);
    if (ids.length === 0) return;

    const order = await this.inspectOrder(client, accountId, orderLineId);
    if (!order) return;

    for (const { id } of ids) {
      const participation = await this.loadParticipationById(client, accountId, id);
      if (participation) {
        await this.evaluateOrderForParticipation(client, accountId, participation, order, now);
      }
    }
  }

  async configureMockRule(viewer: Viewer, body: unknown) {
    if (viewer.role !== 'support') throw new ForbiddenException();
    const isReset = Boolean(
      body && typeof body === 'object' && (body as Record<string, unknown>).reset === true,
    );
    const parsed = isReset ? null : validateMissionRuleInput(body);

    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        'SELECT id FROM loyalty_mission_rules WHERE campaign_key = $1 FOR UPDATE',
        [campaignKey],
      );
      if (isReset) {
        const { rowCount } = await client.query(
          'SELECT 1 FROM loyalty_mission_rules WHERE campaign_key = $1 AND version = 1',
          [campaignKey],
        );
        if (!rowCount) throw new NotFoundException('Không tìm thấy thể lệ nhiệm vụ mặc định.');
        await client.query(
          'UPDATE loyalty_mission_rules SET active = false WHERE campaign_key = $1 AND active',
          [campaignKey],
        );
        await client.query(
          'UPDATE loyalty_mission_rules SET active = true WHERE campaign_key = $1 AND version = 1',
          [campaignKey],
        );
      } else if (parsed) {
        const { rows: [{ nextVersion }] } = await client.query<{ nextVersion: number }>(`
          SELECT COALESCE(MAX(version), 0)::int + 1 AS "nextVersion"
          FROM loyalty_mission_rules WHERE campaign_key = $1
        `, [campaignKey]);
        await client.query(
          'UPDATE loyalty_mission_rules SET active = false WHERE campaign_key = $1 AND active',
          [campaignKey],
        );
        const { rows: [{ id: ruleId }] } = await client.query<{ id: string }>(`
          INSERT INTO loyalty_mission_rules (
            campaign_key, version, title, time_zone, ends_at, active
          )
          VALUES ($1, $2, $3, $4, $5, true)
          RETURNING id
        `, [
          campaignKey,
          nextVersion,
          parsed.title,
          parsed.timeZone,
          parsed.endsAt ? parsed.endsAt.toISOString() : null,
        ]);

        for (const mission of parsed.missions) {
          await client.query(`
            INSERT INTO loyalty_mission_definitions (
              rule_id, mission_key, sort_order, title, description,
              event_kind, target_count, min_order_points, reward_points
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
          `, [
            ruleId,
            mission.missionKey,
            mission.sortOrder,
            mission.title,
            mission.description,
            mission.eventKind,
            mission.targetCount,
            mission.minOrderPoints,
            mission.rewardPoints,
          ]);
        }
      }

      const { rule, definitions } = await this.loadActiveRule(client);
      await client.query('COMMIT');
      const now = this.clock.now();
      const calendar = campaignCalendar(now, rule.timeZone);
      const expiresAt = this.effectiveDeadline(calendar.today, rule.timeZone, rule.endsAt);
      return {
        rule: {
          id: rule.id,
          key: rule.campaignKey,
          version: rule.version,
          title: rule.title,
          timeZone: rule.timeZone,
          endsAt: rule.endsAt ? rule.endsAt.toISOString() : null,
          missions: definitions.map((item) => ({
            key: item.missionKey,
            title: item.title,
            description: item.description,
            eventKind: item.eventKind,
            targetCount: item.targetCount,
            minOrderPoints: item.minOrderPoints,
            rewardPoints: item.rewardPoints,
          })),
        },
        campaign: {
          key: rule.campaignKey,
          ruleId: rule.id,
          ruleVersion: rule.version,
          title: rule.title,
          timeZone: rule.timeZone,
          endsAt: rule.endsAt ? rule.endsAt.toISOString() : null,
          todayExpiresAt: expiresAt.toISOString(),
          ...calendar,
        },
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  private effectiveDeadline(today: string, timeZone: string, ruleEndsAt: Date | null): Date {
    const dayEnd = campaignDayEndUtc(today, timeZone);
    if (ruleEndsAt && ruleEndsAt.getTime() < dayEnd.getTime()) {
      return new Date(ruleEndsAt.getTime());
    }
    return dayEnd;
  }

  private async expireOverdueParticipations(connection: Connection, accountId: string, now: Date) {
    await connection.query(`
      UPDATE loyalty_mission_participations
      SET state = 'expired',
          expired_at = COALESCE(expired_at, $3::timestamptz),
          last_note = COALESCE(last_note, 'Đã hết thời hạn nhiệm vụ khi chưa đạt đủ mục tiêu.')
      WHERE account_id = $1
        AND campaign_key = $2
        AND state = 'in_progress'
        AND expires_at <= $3::timestamptz
    `, [accountId, campaignKey, now.toISOString()]);
  }

  private async loadActiveRule(connection: Connection, lock = false) {
    const lockClause = lock ? 'FOR SHARE' : '';
    const { rows: [rule] } = await connection.query<MissionRuleRow>(`
      SELECT id, campaign_key AS "campaignKey", version, title,
        time_zone AS "timeZone", ends_at AS "endsAt"
      FROM loyalty_mission_rules
      WHERE campaign_key = $1 AND active
      ${lockClause}
    `, [campaignKey]);
    if (!rule) throw new NotFoundException('Chưa có thể lệ nhiệm vụ đang hoạt động.');

    const { rows: definitions } = await connection.query<MissionDefinitionRow>(`
      SELECT mission_key AS "missionKey", sort_order AS "sortOrder", title, description,
        event_kind AS "eventKind", target_count AS "targetCount",
        min_order_points AS "minOrderPoints", reward_points AS "rewardPoints"
      FROM loyalty_mission_definitions
      WHERE rule_id = $1
      ORDER BY sort_order ASC, mission_key ASC
    `, [rule.id]);
    if (definitions.length === 0) {
      throw new NotFoundException('Thể lệ nhiệm vụ chưa có danh mục nhiệm vụ.');
    }
    return { rule, definitions };
  }

  private async findParticipationForTodayOrActive(
    client: PoolClient,
    accountId: string,
    missionKey: string,
    today: string,
    now: Date,
  ) {
    const { rows: [row] } = await client.query<ParticipationRow>(`
      SELECT ${participationFields}
      FROM loyalty_mission_participations p
      LEFT JOIN point_ledger_entries entry ON entry.mission_participation_id = p.id
      WHERE p.account_id = $1
        AND p.campaign_key = $2
        AND p.mission_key = $3
        AND (
          p.mission_date = $4::date
          OR (p.state = 'in_progress' AND p.started_at <= $5::timestamptz AND p.expires_at > $5::timestamptz)
        )
      ORDER BY (p.state = 'in_progress') DESC, p.started_at DESC
      LIMIT 1
    `, [accountId, campaignKey, missionKey, today, now.toISOString()]);
    return row ?? null;
  }

  private async loadParticipationById(connection: Connection, accountId: string, id: string) {
    const { rows: [row] } = await connection.query<ParticipationRow>(`
      SELECT ${participationFields}
      FROM loyalty_mission_participations p
      LEFT JOIN point_ledger_entries entry ON entry.mission_participation_id = p.id
      WHERE p.account_id = $1 AND p.id = $2
    `, [accountId, id]);
    return row ?? null;
  }

  private async loadTargetParticipations(
    client: PoolClient,
    accountId: string,
    eventKind: MissionEventKind,
    today: string,
    now: Date,
    participationId: string | null,
  ) {
    if (participationId) {
      const specific = await this.loadParticipationById(client, accountId, participationId);
      if (!specific || specific.eventKind !== eventKind) {
        throw new NotFoundException('Không tìm thấy lượt tham gia nhiệm vụ phù hợp.');
      }
      return [specific];
    }

    const { rows } = await client.query<ParticipationRow>(`
      SELECT ${participationFields}
      FROM loyalty_mission_participations p
      LEFT JOIN point_ledger_entries entry ON entry.mission_participation_id = p.id
      WHERE p.account_id = $1
        AND p.campaign_key = $2
        AND p.event_kind = $3
        AND (
          p.mission_date = $4::date
          OR (p.state = 'in_progress' AND p.started_at <= $5::timestamptz AND p.expires_at > $5::timestamptz)
        )
      ORDER BY p.sort_order ASC, p.started_at ASC
    `, [accountId, campaignKey, eventKind, today, now.toISOString()]);
    return rows;
  }

  private async inspectOrder(client: PoolClient, accountId: string, orderLineId: string) {
    const { rows: [target] } = await client.query<{
      marketplaceId: AffiliateMarketplace;
      orderNumber: string;
      lineStatus: OrderStatus;
    }>(`
      SELECT line.marketplace_id AS "marketplaceId",
        line.order_number AS "orderNumber",
        line.status AS "lineStatus"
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

  private async evaluateOrderForParticipation(
    client: PoolClient,
    accountId: string,
    participation: ParticipationRow,
    order: OrderCandidate,
    now: Date,
  ): Promise<MissionProgressUpdate> {
    const eventKey = `order:${order.marketplaceId}:${order.orderNumber}`;
    if (participation.state === 'expired') {
      return this.toUpdate(participation, 'expired', 0);
    }
    if (participation.state === 'completed') {
      const duplicate = await this.hasRecordedEvent(client, participation.id, eventKey);
      return this.toUpdate(participation, duplicate ? 'duplicate_event' : 'already_completed', 0);
    }

    if (await this.hasRecordedEvent(client, participation.id, eventKey)) {
      const note = `Đơn ${order.orderNumber} đã được ghi nhận trong nhiệm vụ này, không cộng trùng tiến độ.`;
      await this.updateNote(client, participation.id, note);
      participation.lastNote = note;
      return this.toUpdate(participation, 'duplicate_event', 0);
    }

    if (!order.anyApproved) {
      const statusLabel = order.lineStatus === 'pending'
        ? 'đang chờ đối soát duyệt điểm'
        : order.lineStatus === 'rejected'
          ? 'đã bị từ chối điểm'
          : 'đã hoàn hàng';
      const note = `Đơn ${order.orderNumber} ${statusLabel}, chưa đủ điều kiện ghi nhận nhiệm vụ.`;
      await this.updateNote(client, participation.id, note);
      participation.lastNote = note;
      return this.toUpdate(participation, 'order_not_approved', 0);
    }

    if (order.approvedPoints < participation.minOrderPoints) {
      const note = `Đơn ${order.orderNumber} đạt ${order.approvedPoints}/${participation.minOrderPoints} điểm duyệt — chưa đủ chuẩn nhiệm vụ.`;
      await this.updateNote(client, participation.id, note);
      participation.lastNote = note;
      return this.toUpdate(participation, 'insufficient_order', 0);
    }

    const marketplaceName = marketplaceNames[order.marketplaceId];
    const eventLabel = `${order.orderNumber} (${marketplaceName} · ${order.approvedPoints} điểm duyệt)`;
    return this.applyQualifyingEvent(client, accountId, participation, eventKey, eventLabel, now);
  }

  private async hasRecordedEvent(client: PoolClient, participationId: string, eventKey: string) {
    const { rowCount } = await client.query(
      'SELECT 1 FROM loyalty_mission_events WHERE participation_id = $1 AND event_key = $2',
      [participationId, eventKey],
    );
    return Boolean(rowCount);
  }

  private async updateNote(client: PoolClient, participationId: string, note: string | null) {
    await client.query(
      'UPDATE loyalty_mission_participations SET last_note = $2 WHERE id = $1',
      [participationId, note],
    );
  }

  private async applyQualifyingEvent(
    client: PoolClient,
    accountId: string,
    participation: ParticipationRow,
    eventKey: string,
    eventLabel: string,
    now: Date,
  ): Promise<MissionProgressUpdate> {
    const { rowCount } = await client.query(`
      INSERT INTO loyalty_mission_events (participation_id, event_key, event_label, recorded_at)
      VALUES ($1, $2, $3, $4::timestamptz)
      ON CONFLICT (participation_id, event_key) DO NOTHING
    `, [participation.id, eventKey, eventLabel, now.toISOString()]);

    if (!rowCount) {
      const note = 'Sự kiện đã được ghi nhận trước đó, không cộng trùng tiến độ.';
      await this.updateNote(client, participation.id, note);
      participation.lastNote = note;
      return this.toUpdate(participation, 'duplicate_event', 0);
    }

    const nextProgress = participation.progressCount + 1;
    const completed = nextProgress >= participation.targetCount;
    const note = completed
      ? `Đã hoàn thành nhiệm vụ và cộng +${participation.rewardPoints} điểm khả dụng.`
      : `Đã ghi nhận ${nextProgress}/${participation.targetCount} mục tiêu.`;

    await client.query(`
      UPDATE loyalty_mission_participations
      SET progress_count = $2,
          state = $3,
          completed_at = $4::timestamptz,
          last_note = $5
      WHERE id = $1
    `, [
      participation.id,
      nextProgress,
      completed ? 'completed' : 'in_progress',
      completed ? now.toISOString() : null,
      note,
    ]);

    let ledgerEntryId = participation.ledgerEntryId;
    let awardedPoints = 0;
    if (completed) {
      const reason = missionRewardReason(
        participation.title,
        participation.targetCount,
        participation.ruleVersion,
      );
      const { rows: [ledger] } = await client.query<{ id: string }>(`
        INSERT INTO point_ledger_entries (
          account_id, mission_participation_id, source_key, balance, points, reason, created_at
        )
        VALUES ($1, $2, $3, 'available', $4, $5, statement_timestamp())
        ON CONFLICT (source_key) DO NOTHING
        RETURNING id
      `, [
        accountId,
        participation.id,
        `loyalty-mission:${participation.id}`,
        participation.rewardPoints,
        reason,
      ]);
      if (ledger) {
        ledgerEntryId = ledger.id;
        awardedPoints = participation.rewardPoints;
      }
    }

    participation.progressCount = nextProgress;
    participation.state = completed ? 'completed' : 'in_progress';
    participation.completedAt = completed ? now : null;
    participation.lastNote = note;
    participation.ledgerEntryId = ledgerEntryId;
    participation.recordedEvents = [...participation.recordedEvents, eventLabel];

    return this.toUpdate(participation, completed ? 'completed' : 'progressed', awardedPoints);
  }

  private toUpdate(
    participation: ParticipationRow,
    outcome: MissionEventOutcome,
    awardedPoints: number,
  ): MissionProgressUpdate {
    return {
      participationId: participation.id,
      missionKey: participation.missionKey,
      title: participation.title,
      outcome,
      state: participation.state,
      progressCount: participation.progressCount,
      targetCount: participation.targetCount,
      rewardPoints: participation.rewardPoints,
      awardedPoints,
      ruleVersion: participation.ruleVersion,
      ledgerEntryId: participation.ledgerEntryId,
      note: participation.lastNote,
    };
  }

  private primaryOutcome(updates: MissionProgressUpdate[]): MissionEventOutcome {
    const priority: MissionEventOutcome[] = [
      'completed',
      'progressed',
      'insufficient_order',
      'order_not_approved',
      'offer_expired',
      'not_a_deal',
      'duplicate_event',
      'already_completed',
      'expired',
    ];
    for (const candidate of priority) {
      if (updates.some((update) => update.outcome === candidate)) return candidate;
    }
    return updates[0]?.outcome ?? 'not_joined';
  }

  private serializeParticipation(row: ParticipationRow) {
    return {
      id: row.id,
      missionKey: row.missionKey,
      missionDate: row.missionDate,
      periodKey: row.periodKey,
      ruleVersion: row.ruleVersion,
      timeZone: row.timeZone,
      title: row.title,
      description: row.description,
      eventKind: row.eventKind,
      targetCount: row.targetCount,
      minOrderPoints: row.minOrderPoints,
      rewardPoints: row.rewardPoints,
      progressCount: row.progressCount,
      remainingCount: Math.max(0, row.targetCount - row.progressCount),
      state: row.state,
      note: row.lastNote,
      startedAt: row.startedAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
      completedAt: row.completedAt ? row.completedAt.toISOString() : null,
      expiredAt: row.expiredAt ? row.expiredAt.toISOString() : null,
      ledgerEntryId: row.ledgerEntryId,
      recordedEvents: row.recordedEvents,
    };
  }

  private async buildState(
    connection: Connection,
    accountId: string,
    rule: MissionRuleRow,
    definitions: MissionDefinitionRow[],
    now: Date,
  ) {
    const calendar = campaignCalendar(now, rule.timeZone);
    const defaultExpiresAt = this.effectiveDeadline(calendar.today, rule.timeZone, rule.endsAt);
    const ruleWindowExpired = now.getTime() >= defaultExpiresAt.getTime();
    const rawAvailable = await this.wallet.availablePoints(connection as Pool | PoolClient, accountId);
    const availablePoints = Math.max(0, rawAvailable);

    const { rows: allParticipations } = await connection.query<ParticipationRow>(`
      SELECT ${participationFields}
      FROM loyalty_mission_participations p
      LEFT JOIN point_ledger_entries entry ON entry.mission_participation_id = p.id
      WHERE p.account_id = $1 AND p.campaign_key = $2
      ORDER BY p.started_at DESC, p.sort_order ASC, p.id DESC
    `, [accountId, campaignKey]);

    const { rows: [pendingOrderSummary] } = await connection.query<{
      pendingOrders: number;
      maxPendingPoints: number;
    }>(`
      SELECT
        COUNT(DISTINCT (line.marketplace_id, line.order_number))::int AS "pendingOrders",
        COALESCE(MAX(totals.points), 0)::int AS "maxPendingPoints"
      FROM affiliate_order_lines line
      JOIN affiliate_clicks click ON click.id = line.click_id
      JOIN (
        SELECT sibling.marketplace_id, sibling.order_number, SUM(credit.points)::int AS points
        FROM affiliate_order_lines sibling
        JOIN affiliate_clicks sc ON sc.id = sibling.click_id
        JOIN point_ledger_entries credit ON credit.source_key = 'affiliate-pending:' || sibling.id
        WHERE sc.account_id = $1 AND sibling.status = 'pending'
        GROUP BY sibling.marketplace_id, sibling.order_number
      ) totals
        ON totals.marketplace_id = line.marketplace_id
        AND totals.order_number = line.order_number
      WHERE click.account_id = $1 AND line.status = 'pending'
    `, [accountId]);

    const currentByKey = new Map<string, ParticipationRow>();
    const includedIds = new Set<string>();
    for (const row of allParticipations) {
      const activeAcrossZoneChange =
        row.state === 'in_progress' &&
        row.startedAt.getTime() <= now.getTime() &&
        row.expiresAt.getTime() > now.getTime();
      if ((row.missionDate === calendar.today || activeAcrossZoneChange) && !currentByKey.has(row.missionKey)) {
        currentByKey.set(row.missionKey, row);
        includedIds.add(row.id);
      }
    }

    const orderedKeys: string[] = [];
    for (const def of definitions) {
      orderedKeys.push(def.missionKey);
    }
    for (const key of currentByKey.keys()) {
      if (!orderedKeys.includes(key)) orderedKeys.push(key);
    }

    const defByKey = new Map(definitions.map((def) => [def.missionKey, def]));
    const missions = orderedKeys.map((key) => {
      const started = currentByKey.get(key);
      if (started) {
        let hint = started.lastNote;
        if (
          !hint &&
          started.state === 'in_progress' &&
          started.eventKind === 'qualifying_order' &&
          pendingOrderSummary.pendingOrders > 0
        ) {
          hint = `Đang có ${pendingOrderSummary.pendingOrders} đơn chờ duyệt (tối đa ${pendingOrderSummary.maxPendingPoints} điểm dự kiến) — hãy đối soát duyệt đơn từ ${started.minOrderPoints} điểm trong Ví điểm.`;
        }
        return {
          missionKey: started.missionKey,
          participationId: started.id,
          missionDate: started.missionDate,
          title: started.title,
          description: started.description,
          eventKind: started.eventKind,
          targetCount: started.targetCount,
          minOrderPoints: started.minOrderPoints,
          rewardPoints: started.rewardPoints,
          progressCount: started.progressCount,
          remainingCount: Math.max(0, started.targetCount - started.progressCount),
          state: started.state as MissionState,
          ruleVersion: started.ruleVersion,
          ruleLocked: true,
          timeZone: started.timeZone,
          startedAt: started.startedAt.toISOString(),
          expiresAt: started.expiresAt.toISOString(),
          completedAt: started.completedAt ? started.completedAt.toISOString() : null,
          ledgerEntryId: started.ledgerEntryId,
          recordedEvents: started.recordedEvents,
          verificationHint: hint,
        };
      }

      const def = defByKey.get(key)!;
      const state: MissionState = ruleWindowExpired ? 'expired' : 'not_started';
      return {
        missionKey: def.missionKey,
        participationId: null,
        missionDate: calendar.today,
        title: def.title,
        description: def.description,
        eventKind: def.eventKind,
        targetCount: def.targetCount,
        minOrderPoints: def.minOrderPoints,
        rewardPoints: def.rewardPoints,
        progressCount: 0,
        remainingCount: def.targetCount,
        state,
        ruleVersion: rule.version,
        ruleLocked: false,
        timeZone: rule.timeZone,
        startedAt: null,
        expiresAt: defaultExpiresAt.toISOString(),
        completedAt: null,
        ledgerEntryId: null,
        recordedEvents: [] as string[],
        verificationHint: ruleWindowExpired
          ? 'Chiến dịch nhiệm vụ này đã kết thúc.'
          : 'Bấm Tham gia nhiệm vụ trước khi thực hiện để khóa thể lệ và ghi nhận tiến độ.',
      };
    });

    const history = allParticipations
      .filter((row) => !includedIds.has(row.id))
      .slice(0, 10)
      .map((row) => this.serializeParticipation(row));

    return {
      campaign: {
        key: rule.campaignKey,
        ruleId: rule.id,
        ruleVersion: rule.version,
        title: rule.title,
        timeZone: rule.timeZone,
        endsAt: rule.endsAt ? rule.endsAt.toISOString() : null,
        todayExpiresAt: defaultExpiresAt.toISOString(),
        expired: ruleWindowExpired,
        ...calendar,
      },
      availablePoints,
      missions,
      history,
    };
  }
}

