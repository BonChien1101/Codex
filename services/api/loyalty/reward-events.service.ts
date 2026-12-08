import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Pool, PoolClient } from 'pg';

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
import { MockRewardEventProvider, RewardEventOutcomeOption } from './mock-reward-event-provider';

type Viewer = Pick<Account, 'id' | 'role'>;
type Connection = Pool | PoolClient | Database;

export type RewardEventGameKind = 'spin_wheel' | 'lucky_shake' | 'fortune_bag';
export type RewardEventApprovalStatus = 'approved_sample' | 'pending_mechanism_check';
export type RewardEventAvailability =
  | 'open'
  | 'out_of_turns'
  | 'period_ended'
  | 'not_started'
  | 'event_disabled'
  | 'pending_mechanism_check';

export type RewardEventPlayOutcome =
  | 'played'
  | 'replayed'
  | 'out_of_turns'
  | 'period_ended'
  | 'not_started'
  | 'event_disabled'
  | 'pending_mechanism_check';

const defaultEventKey = 'vong-quay-san-sale-mau';
const endedSampleEventKey = 'lac-hop-qua-cuoi-tuan-mau';
const fortuneBagEventKey = 'tui-than-tai';
const eventKeyPattern = /^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])$/;
const outcomeKeyPattern = /^[a-z0-9](?:[a-z0-9_-]{0,38}[a-z0-9])?$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const maxPointsValue = 1_000_000;
const maxTurnsPerDay = 20;

interface EventRow {
  key: string;
  title: string;
  description: string;
  gameKind: RewardEventGameKind;
  approvalStatus: RewardEventApprovalStatus;
  mechanismNote: string;
  enabled: boolean;
  sortOrder: number;
  startsAt: Date | null;
  endsAt: Date | null;
  ruleId: string | null;
  ruleVersion: number | null;
  ruleTitle: string | null;
  timeZone: string | null;
  turnsPerDay: number | null;
}

interface OutcomeRow extends RewardEventOutcomeOption {
  ruleId: string;
}

interface PlayRow {
  id: string;
  playNumber: string;
  eventKey: string;
  eventTitle: string;
  gameKind: RewardEventGameKind;
  ruleId: string;
  ruleVersion: number;
  timeZone: string;
  playDate: string;
  periodKey: string;
  turnNumber: number;
  maxTurns: number;
  requestId: string;
  mockOutcomeMode: string;
  outcomeKey: string;
  outcomeLabel: string;
  rewardPoints: number;
  ledgerEntryId: string | null;
  createdAt: Date;
}

const eventColumns = `
  e.key,
  e.title,
  e.description,
  e.game_kind AS "gameKind",
  e.approval_status AS "approvalStatus",
  e.mechanism_note AS "mechanismNote",
  e.enabled,
  e.sort_order AS "sortOrder",
  e.starts_at AS "startsAt",
  e.ends_at AS "endsAt",
  r.id AS "ruleId",
  r.version AS "ruleVersion",
  r.title AS "ruleTitle",
  r.time_zone AS "timeZone",
  r.turns_per_day AS "turnsPerDay"
`;

const playColumns = `
  p.id,
  p.play_number::text AS "playNumber",
  p.event_key AS "eventKey",
  e.title AS "eventTitle",
  e.game_kind AS "gameKind",
  p.rule_id AS "ruleId",
  p.rule_version AS "ruleVersion",
  p.time_zone AS "timeZone",
  to_char(p.play_date, 'YYYY-MM-DD') AS "playDate",
  p.period_key AS "periodKey",
  p.turn_number AS "turnNumber",
  p.max_turns AS "maxTurns",
  p.request_id AS "requestId",
  p.mock_outcome_mode AS "mockOutcomeMode",
  p.outcome_key AS "outcomeKey",
  p.outcome_label AS "outcomeLabel",
  p.reward_points AS "rewardPoints",
  entry.id AS "ledgerEntryId",
  p.created_at AS "createdAt"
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

function parseEventKey(raw: unknown): string {
  const normalized = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (!eventKeyPattern.test(normalized)) {
    throw new NotFoundException('Không tìm thấy sự kiện có thưởng.');
  }
  return normalized;
}

function approvalLabel(status: RewardEventApprovalStatus): string {
  return status === 'approved_sample'
    ? 'Thể lệ mẫu được duyệt cho bản thử'
    : 'Chờ đối chiếu cơ chế trước khi dùng thể lệ thật';
}

function formatPlay(row: PlayRow) {
  return {
    id: row.id,
    code: `SKCT-${row.playNumber}`,
    eventKey: row.eventKey,
    eventTitle: row.eventTitle,
    gameKind: row.gameKind,
    ruleVersion: row.ruleVersion,
    timeZone: row.timeZone,
    playDate: row.playDate,
    periodKey: row.periodKey,
    turnNumber: row.turnNumber,
    maxTurns: row.maxTurns,
    requestId: row.requestId,
    mockOutcomeMode: row.mockOutcomeMode,
    outcomeKey: row.outcomeKey,
    outcomeLabel: row.outcomeLabel,
    rewardPoints: row.rewardPoints,
    ledgerEntryId: row.ledgerEntryId,
    createdAt: row.createdAt,
  };
}

function parsePlayInput(body: unknown) {
  if (!body || typeof body !== 'object') {
    throw new BadRequestException('Yêu cầu lượt chơi không hợp lệ.');
  }
  const input = body as Record<string, unknown>;
  const requestId = typeof input.requestId === 'string' ? input.requestId.trim().toLowerCase() : '';
  if (!uuidPattern.test(requestId)) {
    throw new BadRequestException('Mã yêu cầu lượt chơi (requestId) phải là UUID hợp lệ.');
  }

  const hasExplicitMockOutcome = input.mockOutcome !== undefined && input.mockOutcome !== null;
  const mockOutcome = hasExplicitMockOutcome
    ? (typeof input.mockOutcome === 'string' ? input.mockOutcome.trim().toLowerCase() : '')
    : 'auto';
  if (mockOutcome !== 'auto' && !outcomeKeyPattern.test(mockOutcome)) {
    throw new BadRequestException('Mã kết quả mô phỏng không hợp lệ.');
  }

  let seed: string | null = null;
  if (input.seed !== undefined && input.seed !== null) {
    if (typeof input.seed !== 'string' || input.seed.trim().length > 120 || /\p{Cc}/u.test(input.seed)) {
      throw new BadRequestException('Hạt giống mô phỏng (seed) không hợp lệ.');
    }
    seed = input.seed.trim() || null;
  }

  const storedMode = seed && mockOutcome === 'auto' ? `auto:${seed}` : mockOutcome;
  return { requestId, mockOutcome, hasExplicitMockOutcome, seed, storedMode };
}

function validateRuleInput(raw: unknown) {
  if (!raw || typeof raw !== 'object') {
    throw new BadRequestException('Cấu hình thể lệ mẫu không hợp lệ.');
  }
  const input = raw as Record<string, unknown>;
  const title = input.title === undefined
    ? 'Thể lệ mẫu sự kiện có thưởng'
    : validateText(input.title, 120, 'Tên thể lệ');
  const timeZone = typeof input.timeZone === 'string' ? input.timeZone.trim() : 'Asia/Ho_Chi_Minh';
  if (!isValidTimeZone(timeZone)) {
    throw new BadRequestException('Múi giờ chiến dịch không hợp lệ.');
  }
  const turnsPerDay = validateInt(input.turnsPerDay ?? 2, 1, maxTurnsPerDay, 'Số lượt chơi mỗi ngày');

  if (!Array.isArray(input.outcomes) || input.outcomes.length === 0 || input.outcomes.length > 12) {
    throw new BadRequestException('Cần cấu hình từ 1 đến 12 kết quả thưởng trong thể lệ.');
  }
  const seenKeys = new Set<string>();
  const outcomes = input.outcomes.map((item, index) => {
    if (!item || typeof item !== 'object') {
      throw new BadRequestException('Kết quả thưởng không hợp lệ.');
    }
    const candidate = item as Record<string, unknown>;
    const key = typeof candidate.key === 'string' ? candidate.key.trim().toLowerCase() : '';
    if (!outcomeKeyPattern.test(key) || key === 'auto') {
      throw new BadRequestException('Mã kết quả thưởng không hợp lệ.');
    }
    if (seenKeys.has(key)) {
      throw new BadRequestException('Mã kết quả thưởng bị trùng trong cùng thể lệ.');
    }
    seenKeys.add(key);

    const label = validateText(candidate.label, 120, `Nhãn kết quả ${key}`);
    const rewardPoints = validateInt(candidate.rewardPoints, 0, maxPointsValue, `Điểm thưởng của ${label}`);
    const weight = validateInt(candidate.weight ?? 1, 1, 1000, `Trọng số của ${label}`);
    return {
      key,
      sortOrder: index + 1,
      label,
      rewardPoints,
      weight,
    };
  });

  return { title, timeZone, turnsPerDay, outcomes };
}

@Injectable()
export class RewardEventsService {
  constructor(
    private readonly db: Database,
    private readonly wallet: PointsWalletService,
    private readonly clock: LoyaltyClock,
    private readonly mockProvider: MockRewardEventProvider,
  ) {}

  async status(accountId: string, rawEventKey?: string) {
    const selectedKey = rawEventKey !== undefined && rawEventKey.trim() !== ''
      ? parseEventKey(rawEventKey)
      : defaultEventKey;
    return this.buildOverview(this.db, accountId, selectedKey, this.clock.now());
  }

  play(accountId: string, rawEventKey: string, body: unknown) {
    const eventKey = parseEventKey(rawEventKey);
    const parsed = parsePlayInput(body);

    return this.wallet.withWalletLock(accountId, async (client) => {
      const now = this.clock.now();

      const existing = await this.findPlayByRequestId(client, accountId, parsed.requestId);
      if (existing) {
        if (existing.eventKey !== eventKey) {
          throw new ConflictException('Mã yêu cầu lượt chơi đã được dùng cho sự kiện khác.');
        }
        if ((parsed.hasExplicitMockOutcome || parsed.seed !== null) && existing.mockOutcomeMode !== parsed.storedMode) {
          throw new ConflictException('Mã yêu cầu lượt chơi đã được dùng với cấu hình kết quả khác.');
        }
        const overview = await this.buildOverview(client, accountId, eventKey, now);
        const formatted = formatPlay(existing);
        return {
          outcome: 'replayed' as RewardEventPlayOutcome,
          eligible: true,
          replayed: true,
          play: formatted,
          reason: `Phát lại yêu cầu ${formatted.code}: giữ nguyên kết quả "${formatted.outcomeLabel}", không trừ thêm lượt và không ghi trùng điểm thưởng.`,
          ...overview,
        };
      }

      const event = await this.loadSingleEvent(client, eventKey, true);
      if (!event) {
        throw new NotFoundException('Không tìm thấy sự kiện có thưởng.');
      }

      if (event.approvalStatus === 'pending_mechanism_check') {
        const overview = await this.buildOverview(client, accountId, eventKey, now);
        return {
          outcome: 'pending_mechanism_check' as RewardEventPlayOutcome,
          eligible: false,
          replayed: false,
          play: null,
          reason: event.mechanismNote,
          ...overview,
        };
      }

      if (!event.enabled) {
        const overview = await this.buildOverview(client, accountId, eventKey, now);
        return {
          outcome: 'event_disabled' as RewardEventPlayOutcome,
          eligible: false,
          replayed: false,
          play: null,
          reason: `Sự kiện "${event.title}" hiện đang tạm dừng mở thưởng.`,
          ...overview,
        };
      }

      const outcomes = event.ruleId ? await this.loadOutcomesForRules(client, [event.ruleId]) : [];
      if (parsed.mockOutcome !== 'auto' && !outcomes.some((item) => item.key === parsed.mockOutcome)) {
        throw new BadRequestException('Kết quả mô phỏng không thuộc thể lệ đang áp dụng.');
      }

      if (event.startsAt && now.getTime() < event.startsAt.getTime()) {
        const overview = await this.buildOverview(client, accountId, eventKey, now);
        return {
          outcome: 'not_started' as RewardEventPlayOutcome,
          eligible: false,
          replayed: false,
          play: null,
          reason: `Sự kiện "${event.title}" chưa đến thời điểm mở kỳ tham gia.`,
          ...overview,
        };
      }

      if (event.endsAt && now.getTime() >= event.endsAt.getTime()) {
        const overview = await this.buildOverview(client, accountId, eventKey, now);
        return {
          outcome: 'period_ended' as RewardEventPlayOutcome,
          eligible: false,
          replayed: false,
          play: null,
          reason: `Sự kiện "${event.title}" đã kết thúc kỳ tham gia. Không phát sinh lượt chơi hay điểm thưởng mới.`,
          ...overview,
        };
      }

      if (!event.ruleId || !event.ruleVersion || !event.timeZone || !event.turnsPerDay) {
        throw new NotFoundException('Sự kiện chưa có thể lệ mẫu đang hoạt động.');
      }

      const calendar = campaignCalendar(now, event.timeZone);
      const turnsUsedToday = await this.countPlaysOnDate(client, accountId, eventKey, calendar.today);
      if (turnsUsedToday >= event.turnsPerDay) {
        const overview = await this.buildOverview(client, accountId, eventKey, now);
        return {
          outcome: 'out_of_turns' as RewardEventPlayOutcome,
          eligible: false,
          replayed: false,
          play: null,
          reason: `Bạn đã dùng hết ${event.turnsPerDay}/${event.turnsPerDay} lượt chơi của ngày ${calendar.today} (${event.timeZone}). Lượt mới sẽ mở khi sang ngày chiến dịch tiếp theo.`,
          ...overview,
        };
      }

      const turnNumber = turnsUsedToday + 1;
      const drawn = this.mockProvider.draw({
        outcomes,
        turnNumber,
        mockOutcome: parsed.mockOutcome,
        seed: parsed.seed,
      });

      const { rows: [inserted] } = await client.query<{ id: string; playNumber: string }>(`
        INSERT INTO loyalty_reward_event_plays (
          account_id, event_key, rule_id, rule_version, time_zone,
          play_date, period_key, turn_number, max_turns,
          request_id, mock_outcome_mode, outcome_key, outcome_label, reward_points, created_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
        RETURNING id, play_number::text AS "playNumber"
      `, [
        accountId,
        eventKey,
        event.ruleId,
        event.ruleVersion,
        event.timeZone,
        calendar.today,
        calendar.periodKey,
        turnNumber,
        event.turnsPerDay,
        parsed.requestId,
        parsed.storedMode,
        drawn.key,
        drawn.label,
        drawn.rewardPoints,
        now,
      ]);

      let ledgerEntryId: string | null = null;
      if (drawn.rewardPoints > 0) {
        const reason = `${event.title} · Lượt ${turnNumber}/${event.turnsPerDay} ngày ${calendar.today}: ${drawn.label} (thể lệ mẫu v${event.ruleVersion}).`;
        const { rows: [ledger] } = await client.query<{ id: string }>(`
          INSERT INTO point_ledger_entries (
            account_id, reward_event_play_id, source_key, balance, points, reason, created_at
          )
          VALUES ($1, $2, $3, 'available', $4, $5, statement_timestamp())
          RETURNING id
        `, [
          accountId,
          inserted.id,
          `loyalty-reward-event:${inserted.id}`,
          drawn.rewardPoints,
          reason,
        ]);
        ledgerEntryId = ledger.id;
      }

      const createdPlay: PlayRow = {
        id: inserted.id,
        playNumber: inserted.playNumber,
        eventKey,
        eventTitle: event.title,
        gameKind: event.gameKind,
        ruleId: event.ruleId,
        ruleVersion: event.ruleVersion,
        timeZone: event.timeZone,
        playDate: calendar.today,
        periodKey: calendar.periodKey,
        turnNumber,
        maxTurns: event.turnsPerDay,
        requestId: parsed.requestId,
        mockOutcomeMode: parsed.storedMode,
        outcomeKey: drawn.key,
        outcomeLabel: drawn.label,
        rewardPoints: drawn.rewardPoints,
        ledgerEntryId,
        createdAt: now,
      };

      const overview = await this.buildOverview(client, accountId, eventKey, now);
      const formatted = formatPlay(createdPlay);
      const reason = drawn.rewardPoints > 0
        ? `Lượt ${turnNumber}/${event.turnsPerDay} (${formatted.code}): ${drawn.label} · +${drawn.rewardPoints} điểm khả dụng đã ghi vào Ví điểm.`
        : `Lượt ${turnNumber}/${event.turnsPerDay} (${formatted.code}): ${drawn.label} · 0 điểm thưởng.`;
      return {
        outcome: 'played' as RewardEventPlayOutcome,
        eligible: true,
        replayed: false,
        play: formatted,
        reason,
        ...overview,
      };
    });
  }

  async configureMockEvent(viewer: Viewer, body: unknown) {
    if (viewer.role !== 'support') throw new ForbiddenException();
    if (!body || typeof body !== 'object') {
      throw new BadRequestException('Cấu hình sự kiện mẫu không hợp lệ.');
    }
    const input = body as Record<string, unknown>;
    const isReset = input.reset === true;

    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT key FROM loyalty_reward_events FOR UPDATE');

      let targetEventKey = defaultEventKey;

      if (isReset) {
        await client.query(`
          UPDATE loyalty_reward_events
          SET enabled = true,
              starts_at = CURRENT_TIMESTAMP - INTERVAL '30 days',
              ends_at = CURRENT_TIMESTAMP + INTERVAL '90 days'
          WHERE key = $1
        `, [defaultEventKey]);
        await client.query(`
          UPDATE loyalty_reward_events
          SET enabled = true,
              starts_at = CURRENT_TIMESTAMP - INTERVAL '45 days',
              ends_at = CURRENT_TIMESTAMP - INTERVAL '15 days'
          WHERE key = $1
        `, [endedSampleEventKey]);
        await client.query(`
          UPDATE loyalty_reward_events
          SET enabled = false,
              starts_at = NULL,
              ends_at = NULL
          WHERE key = $1
        `, [fortuneBagEventKey]);

        for (const key of [defaultEventKey, endedSampleEventKey]) {
          await client.query(
            'UPDATE loyalty_reward_event_rules SET active = false WHERE event_key = $1 AND active',
            [key],
          );
          await client.query(
            'UPDATE loyalty_reward_event_rules SET active = true WHERE event_key = $1 AND version = 1',
            [key],
          );
        }
      } else {
        targetEventKey = input.eventKey !== undefined
          ? parseEventKey(input.eventKey)
          : defaultEventKey;
        const current = await this.loadSingleEvent(client, targetEventKey, true);
        if (!current) {
          throw new NotFoundException('Không tìm thấy sự kiện có thưởng.');
        }

        if (current.approvalStatus === 'pending_mechanism_check') {
          if (input.enabled === true || input.rule !== undefined) {
            throw new ConflictException(
              'Cơ chế của Túi Thần Tài cần đối chiếu trước khi kích hoạt hoặc dùng thể lệ thật.',
            );
          }
        }

        const nextEnabled = input.enabled === undefined
          ? current.enabled
          : (() => {
              if (typeof input.enabled !== 'boolean') {
                throw new BadRequestException('Trạng thái bật/tắt sự kiện không hợp lệ.');
              }
              return input.enabled;
            })();

        const nextStartsAt = input.startsAt === undefined
          ? current.startsAt
          : input.startsAt === null
            ? null
            : parseExplicitIsoInstant(input.startsAt, 'Thời điểm bắt đầu kỳ');
        const nextEndsAt = input.endsAt === undefined
          ? current.endsAt
          : input.endsAt === null
            ? null
            : parseExplicitIsoInstant(input.endsAt, 'Thời điểm kết thúc kỳ');

        if (nextEndsAt !== null && (nextStartsAt === null || nextEndsAt.getTime() <= nextStartsAt.getTime())) {
          throw new BadRequestException('Thời điểm kết thúc kỳ phải sau thời điểm bắt đầu kỳ.');
        }

        await client.query(`
          UPDATE loyalty_reward_events
          SET enabled = $2, starts_at = $3, ends_at = $4
          WHERE key = $1
        `, [targetEventKey, nextEnabled, nextStartsAt, nextEndsAt]);

        if (input.rule !== undefined) {
          const parsedRule = validateRuleInput(input.rule);
          const { rows: [{ nextVersion }] } = await client.query<{ nextVersion: number }>(`
            SELECT COALESCE(MAX(version), 0)::int + 1 AS "nextVersion"
            FROM loyalty_reward_event_rules
            WHERE event_key = $1
          `, [targetEventKey]);

          await client.query(
            'UPDATE loyalty_reward_event_rules SET active = false WHERE event_key = $1 AND active',
            [targetEventKey],
          );

          const { rows: [{ id: ruleId }] } = await client.query<{ id: string }>(`
            INSERT INTO loyalty_reward_event_rules (
              event_key, version, title, time_zone, turns_per_day, active
            )
            VALUES ($1, $2, $3, $4, $5, true)
            RETURNING id
          `, [
            targetEventKey,
            nextVersion,
            parsedRule.title,
            parsedRule.timeZone,
            parsedRule.turnsPerDay,
          ]);

          for (const outcome of parsedRule.outcomes) {
            await client.query(`
              INSERT INTO loyalty_reward_event_outcomes (
                rule_id, outcome_key, sort_order, label, reward_points, weight
              )
              VALUES ($1, $2, $3, $4, $5, $6)
            `, [
              ruleId,
              outcome.key,
              outcome.sortOrder,
              outcome.label,
              outcome.rewardPoints,
              outcome.weight,
            ]);
          }
        }
      }

      const overview = await this.buildOverview(client, viewer.id, targetEventKey, this.clock.now());
      await client.query('COMMIT');
      return overview;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  private async loadAllEvents(connection: Connection): Promise<EventRow[]> {
    const { rows } = await connection.query<EventRow>(`
      SELECT ${eventColumns}
      FROM loyalty_reward_events e
      LEFT JOIN loyalty_reward_event_rules r ON r.event_key = e.key AND r.active
      ORDER BY e.sort_order ASC, e.key ASC
    `);
    return rows;
  }

  private async loadSingleEvent(connection: Connection, eventKey: string, lockRule = false): Promise<EventRow | null> {
    const lockClause = lockRule ? 'FOR SHARE OF e' : '';
    const { rows: [row] } = await connection.query<EventRow>(`
      SELECT ${eventColumns}
      FROM loyalty_reward_events e
      LEFT JOIN loyalty_reward_event_rules r ON r.event_key = e.key AND r.active
      WHERE e.key = $1
      ${lockClause}
    `, [eventKey]);
    return row ?? null;
  }

  private async loadOutcomesForRules(connection: Connection, ruleIds: string[]): Promise<OutcomeRow[]> {
    if (ruleIds.length === 0) return [];
    const { rows } = await connection.query<OutcomeRow>(`
      SELECT
        rule_id AS "ruleId",
        outcome_key AS key,
        sort_order AS "sortOrder",
        label,
        reward_points AS "rewardPoints",
        weight
      FROM loyalty_reward_event_outcomes
      WHERE rule_id = ANY($1::uuid[])
      ORDER BY sort_order ASC, outcome_key ASC
    `, [ruleIds]);
    return rows;
  }

  private async findPlayByRequestId(connection: Connection, accountId: string, requestId: string): Promise<PlayRow | null> {
    const { rows: [row] } = await connection.query<PlayRow>(`
      SELECT ${playColumns}
      FROM loyalty_reward_event_plays p
      JOIN loyalty_reward_events e ON e.key = p.event_key
      LEFT JOIN point_ledger_entries entry ON entry.reward_event_play_id = p.id
      WHERE p.account_id = $1 AND p.request_id = $2
    `, [accountId, requestId]);
    return row ?? null;
  }

  private async countPlaysOnDate(
    connection: Connection,
    accountId: string,
    eventKey: string,
    playDate: string,
  ): Promise<number> {
    const { rows: [row] } = await connection.query<{ count: number }>(`
      SELECT COUNT(*)::int AS count
      FROM loyalty_reward_event_plays
      WHERE account_id = $1 AND event_key = $2 AND play_date = $3
    `, [accountId, eventKey, playDate]);
    return row.count;
  }

  private async loadAccountHistory(connection: Connection, accountId: string): Promise<PlayRow[]> {
    const { rows } = await connection.query<PlayRow>(`
      SELECT ${playColumns}
      FROM loyalty_reward_event_plays p
      JOIN loyalty_reward_events e ON e.key = p.event_key
      LEFT JOIN point_ledger_entries entry ON entry.reward_event_play_id = p.id
      WHERE p.account_id = $1
      ORDER BY p.created_at DESC, p.play_number DESC
    `, [accountId]);
    return rows;
  }

  private describeEvent(
    row: EventRow,
    outcomes: OutcomeRow[],
    history: PlayRow[],
    now: Date,
  ) {
    const hasRule = row.ruleId !== null && row.ruleVersion !== null && row.timeZone !== null && row.turnsPerDay !== null;
    const calendar = hasRule ? campaignCalendar(now, row.timeZone!) : null;
    const turnsUsedToday = calendar
      ? history.filter((play) => play.eventKey === row.key && play.playDate === calendar.today).length
      : 0;
    const turnsPerDay = row.turnsPerDay ?? 0;
    const turnsRemaining = hasRule ? Math.max(0, turnsPerDay - turnsUsedToday) : 0;

    let availability: RewardEventAvailability;
    let statusReason: string;
    if (row.approvalStatus === 'pending_mechanism_check') {
      availability = 'pending_mechanism_check';
      statusReason = row.mechanismNote;
    } else if (!row.enabled) {
      availability = 'event_disabled';
      statusReason = `Sự kiện "${row.title}" hiện đang tạm dừng mở thưởng.`;
    } else if (row.startsAt && now.getTime() < row.startsAt.getTime()) {
      availability = 'not_started';
      statusReason = `Sự kiện chưa đến thời gian mở kỳ tham gia.`;
    } else if (row.endsAt && now.getTime() >= row.endsAt.getTime()) {
      availability = 'period_ended';
      statusReason = `Sự kiện đã kết thúc kỳ tham gia. Bạn vẫn xem được thể lệ mẫu và lịch sử thưởng.`;
    } else if (turnsRemaining === 0) {
      availability = 'out_of_turns';
      statusReason = `Đã dùng hết ${turnsPerDay}/${turnsPerDay} lượt của ngày ${calendar!.today} (${row.timeZone}). Lượt mới mở khi sang ngày chiến dịch tiếp theo.`;
    } else {
      availability = 'open';
      statusReason = `Còn ${turnsRemaining}/${turnsPerDay} lượt chơi trong ngày ${calendar!.today} (${row.timeZone}).`;
    }

    const canPlay = availability === 'open';
    const nextTurnResetAt = calendar && row.timeZone
      ? campaignDayEndUtc(calendar.today, row.timeZone).toISOString()
      : null;

    return {
      key: row.key,
      title: row.title,
      description: row.description,
      gameKind: row.gameKind,
      approvalStatus: row.approvalStatus,
      approvalLabel: approvalLabel(row.approvalStatus),
      mechanismNote: row.mechanismNote,
      enabled: row.enabled,
      availability,
      canPlay,
      statusReason,
      startsAt: row.startsAt,
      endsAt: row.endsAt,
      rule: hasRule && calendar
        ? {
            id: row.ruleId!,
            version: row.ruleVersion!,
            title: row.ruleTitle!,
            timeZone: row.timeZone!,
            today: calendar.today,
            periodKey: calendar.periodKey,
            nextTurnResetAt,
            turnsPerDay,
            turnsUsedToday,
            turnsRemaining,
            outcomes: outcomes.map(({ key, sortOrder, label, rewardPoints, weight }) => ({
              key,
              sortOrder,
              label,
              rewardPoints,
              weight,
            })),
          }
        : null,
    };
  }

  private async buildOverview(
    connection: Connection,
    accountId: string,
    selectedEventKey: string,
    now: Date,
  ) {
    const events = await this.loadAllEvents(connection);
    const selectedRow = events.find((item) => item.key === selectedEventKey);
    if (!selectedRow) {
      throw new NotFoundException('Không tìm thấy sự kiện có thưởng.');
    }

    const ruleIds = events.map((item) => item.ruleId).filter((id): id is string => id !== null);
    const [allOutcomes, history, rawAvailablePoints] = await Promise.all([
      this.loadOutcomesForRules(connection, ruleIds),
      this.loadAccountHistory(connection, accountId),
      this.wallet.availablePoints(connection as Pool | PoolClient, accountId),
    ]);

    const outcomesByRule = new Map<string, OutcomeRow[]>();
    for (const outcome of allOutcomes) {
      const group = outcomesByRule.get(outcome.ruleId) ?? [];
      group.push(outcome);
      outcomesByRule.set(outcome.ruleId, group);
    }

    const describedEvents = events.map((row) =>
      this.describeEvent(
        row,
        row.ruleId ? (outcomesByRule.get(row.ruleId) ?? []) : [],
        history,
        now,
      ),
    );
    const selected = describedEvents.find((item) => item.key === selectedEventKey)!;

    const eventHistory = history.filter((item) => item.eventKey === selectedEventKey);
    const eventWonPlays = eventHistory.filter((item) => item.rewardPoints > 0).length;
    const eventAwardedPoints = eventHistory.reduce((sum, item) => sum + item.rewardPoints, 0);
    const allEventsAwardedPoints = history.reduce((sum, item) => sum + item.rewardPoints, 0);

    return {
      mockedAt: this.clock.mockedIso(),
      selectedEventKey,
      event: selected,
      events: describedEvents.map((item) => ({
        key: item.key,
        title: item.title,
        gameKind: item.gameKind,
        approvalStatus: item.approvalStatus,
        approvalLabel: item.approvalLabel,
        enabled: item.enabled,
        availability: item.availability,
        canPlay: item.canPlay,
        ruleVersion: item.rule?.version ?? null,
        turnsPerDay: item.rule?.turnsPerDay ?? 0,
        turnsUsedToday: item.rule?.turnsUsedToday ?? 0,
        turnsRemaining: item.rule?.turnsRemaining ?? 0,
        startsAt: item.startsAt,
        endsAt: item.endsAt,
      })),
      wallet: {
        availablePoints: Math.max(0, rawAvailablePoints),
      },
      mySummary: {
        eventPlays: eventHistory.length,
        eventWonPlays,
        eventAwardedPoints,
        totalPlays: history.length,
        totalWonPlays: history.filter((item) => item.rewardPoints > 0).length,
        allEventsAwardedPoints,
      },
      history: history.map(formatPlay),
    };
  }
}

