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
import { campaignCalendar, isValidTimeZone, LoyaltyClock } from './campaign-time';

type Viewer = Pick<Account, 'id' | 'role'>;
type Connection = Pool | PoolClient | Database;

const campaignKey = 'daily-checkin';
const maxPointsValue = 1_000_000;

interface RuleRow {
  id: string;
  campaignKey: string;
  version: number;
  title: string;
  timeZone: string;
  dailyPoints: number[];
}

interface TierRow {
  key: string;
  name: string;
  minPoints: number;
  bonusPoints: number;
  benefits: string;
}

interface CheckInRow {
  id: string;
  ledgerEntryId: string;
  date: string;
  periodKey: string;
  dayNumber: number;
  tierKey: string;
  tierName: string;
  basePoints: number;
  bonusPoints: number;
  totalPoints: number;
  ruleVersion: number;
  createdAt: Date;
}

const qualifyingPointsSql = `
  SELECT GREATEST(0, COALESCE(SUM(
    CASE
      WHEN entry.order_line_id IS NOT NULL
        AND entry.balance = 'available'
        AND entry.source_key NOT LIKE 'affiliate-mock-spend:%'
        AND entry.source_key NOT LIKE 'affiliate-event:%:waiver'
      THEN entry.points
      WHEN entry.complaint_id IS NOT NULL
        AND complaint.gift_id IS NULL
        AND entry.balance = 'available'
      THEN entry.points
      WHEN entry.checkin_id IS NOT NULL
        AND entry.balance = 'available'
      THEN entry.points
      ELSE 0
    END
  ), 0))::int AS points
  FROM point_ledger_entries entry
  LEFT JOIN order_complaints complaint ON complaint.id = entry.complaint_id
  WHERE entry.account_id = $1
`;

const checkInFields = `
  checkin.id,
  entry.id AS "ledgerEntryId",
  to_char(checkin.checkin_date, 'YYYY-MM-DD') AS date,
  checkin.period_key AS "periodKey",
  checkin.day_number AS "dayNumber",
  checkin.tier_key AS "tierKey",
  checkin.tier_name AS "tierName",
  checkin.base_points AS "basePoints",
  checkin.bonus_points AS "bonusPoints",
  checkin.total_points AS "totalPoints",
  checkin.rule_version AS "ruleVersion",
  checkin.created_at AS "createdAt"
`;

function checkInReason(dayNumber: number, basePoints: number, bonusPoints: number, tierName: string, ruleVersion: number) {
  return bonusPoints > 0
    ? `Điểm danh ngày ${dayNumber} (${basePoints} điểm mốc ngày + ${bonusPoints} điểm hạng ${tierName}, thể lệ v${ruleVersion}).`
    : `Điểm danh ngày ${dayNumber} (${basePoints} điểm mốc ngày, hạng ${tierName}, thể lệ v${ruleVersion}).`;
}

function validatePositiveInt(value: unknown, label: string, allowZero = false): number {
  const min = allowZero ? 0 : 1;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > maxPointsValue) {
    throw new BadRequestException(`${label} phải là số nguyên từ ${min} đến ${maxPointsValue}.`);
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

function validateRuleInput(input: unknown) {
  if (!input || typeof input !== 'object') {
    throw new BadRequestException('Cấu hình thể lệ không hợp lệ.');
  }
  const raw = input as Record<string, unknown>;
  const title = raw.title === undefined
    ? 'Điểm danh tuần Noti'
    : validateText(raw.title, 100, 'Tên thể lệ');
  const timeZone = typeof raw.timeZone === 'string' ? raw.timeZone.trim() : '';
  if (!isValidTimeZone(timeZone)) {
    throw new BadRequestException('Múi giờ chiến dịch không hợp lệ.');
  }
  if (!Array.isArray(raw.dailyPoints) || raw.dailyPoints.length !== 7) {
    throw new BadRequestException('Cần cấu hình đúng 7 mốc điểm ngày trong kỳ.');
  }
  const dailyPoints = raw.dailyPoints.map((value, index) =>
    validatePositiveInt(value, `Điểm mốc ngày ${index + 1}`),
  );

  if (!Array.isArray(raw.tiers) || raw.tiers.length === 0 || raw.tiers.length > 10) {
    throw new BadRequestException('Cần cấu hình từ 1 đến 10 hạng thành viên.');
  }
  const seenKeys = new Set<string>();
  const seenMinPoints = new Set<number>();
  const tiers: TierRow[] = raw.tiers.map((item) => {
    if (!item || typeof item !== 'object') {
      throw new BadRequestException('Hạng thành viên không hợp lệ.');
    }
    const tier = item as Record<string, unknown>;
    const key = typeof tier.key === 'string' ? tier.key.trim().toLowerCase() : '';
    if (!/^[a-z0-9_-]{1,40}$/.test(key)) {
      throw new BadRequestException('Mã hạng thành viên không hợp lệ.');
    }
    if (seenKeys.has(key)) {
      throw new BadRequestException('Mã hạng thành viên bị trùng.');
    }
    seenKeys.add(key);

    const name = validateText(tier.name, 80, 'Tên hạng thành viên');
    const minPoints = validatePositiveInt(tier.minPoints, `Điểm tối thiểu hạng ${name}`, true);
    if (seenMinPoints.has(minPoints)) {
      throw new BadRequestException('Ngưỡng điểm xét hạng bị trùng.');
    }
    seenMinPoints.add(minPoints);

    const bonusPoints = validatePositiveInt(tier.bonusPoints, `Điểm cộng thêm hạng ${name}`, true);
    const benefits = validateText(tier.benefits, 240, `Quyền lợi hạng ${name}`);
    return { key, name, minPoints, bonusPoints, benefits };
  });

  tiers.sort((first, second) => first.minPoints - second.minPoints);
  if (tiers[0].minPoints !== 0) {
    throw new BadRequestException('Cần có hạng khởi điểm từ 0 điểm xét hạng.');
  }
  return { title, timeZone, dailyPoints, tiers };
}

@Injectable()
export class LoyaltyService {
  constructor(
    private readonly db: Database,
    private readonly wallet: PointsWalletService,
    private readonly clock: LoyaltyClock,
  ) {}

  async status(accountId: string) {
    const { rule, tiers } = await this.loadActiveRule(this.db);
    return this.buildState(this.db, accountId, rule, tiers, this.clock.now());
  }

  checkIn(accountId: string) {
    return this.wallet.withWalletLock(accountId, async (client) => {
      const { rule, tiers } = await this.loadActiveRule(client, true);
      const now = this.clock.now();
      const calendar = campaignCalendar(now, rule.timeZone);

      const existingToday = await this.findCheckInByDate(client, accountId, calendar.today);
      if (existingToday) {
        const state = await this.buildState(client, accountId, rule, tiers, now);
        return { outcome: 'already_claimed' as const, checkIn: existingToday, ...state };
      }

      const periodCheckIns = await this.loadPeriodCheckIns(client, accountId, calendar.periodKey);
      const dayNumber = periodCheckIns.length + 1;
      if (dayNumber > rule.dailyPoints.length) {
        throw new ConflictException('Đã nhận đủ 7 mốc điểm danh của kỳ này.');
      }

      const qualifyingPoints = await this.readQualifyingPoints(client, accountId);
      const currentTier = this.resolveTier(tiers, qualifyingPoints);
      const basePoints = rule.dailyPoints[dayNumber - 1];
      const bonusPoints = currentTier.bonusPoints;
      const totalPoints = basePoints + bonusPoints;
      const reason = checkInReason(dayNumber, basePoints, bonusPoints, currentTier.name, rule.version);

      const { rows: [inserted] } = await client.query<{ id: string; createdAt: Date }>(`
        INSERT INTO loyalty_checkins (
          account_id, campaign_key, rule_id, rule_version, time_zone,
          period_key, checkin_date, day_number, tier_key, tier_name,
          base_points, bonus_points, total_points, created_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, statement_timestamp())
        RETURNING id, created_at AS "createdAt"
      `, [
        accountId, campaignKey, rule.id, rule.version, rule.timeZone,
        calendar.periodKey, calendar.today, dayNumber, currentTier.key, currentTier.name,
        basePoints, bonusPoints, totalPoints,
      ]);

      const { rows: [ledger] } = await client.query<{ id: string }>(`
        INSERT INTO point_ledger_entries (
          account_id, checkin_id, source_key, balance, points, reason, created_at
        )
        VALUES ($1, $2, $3, 'available', $4, $5, statement_timestamp())
        RETURNING id
      `, [accountId, inserted.id, `loyalty-checkin:${inserted.id}`, totalPoints, reason]);

      const checkIn: CheckInRow = {
        id: inserted.id,
        ledgerEntryId: ledger.id,
        date: calendar.today,
        periodKey: calendar.periodKey,
        dayNumber,
        tierKey: currentTier.key,
        tierName: currentTier.name,
        basePoints,
        bonusPoints,
        totalPoints,
        ruleVersion: rule.version,
        createdAt: inserted.createdAt,
      };
      const state = await this.buildState(client, accountId, rule, tiers, now);
      return { outcome: 'claimed' as const, checkIn, ...state };
    });
  }

  async configureMockClock(viewer: Viewer, at: unknown) {
    if (viewer.role !== 'support') throw new ForbiddenException();
    const mockedAt = this.clock.set(at);
    const { rule } = await this.loadActiveRule(this.db);
    const calendar = campaignCalendar(this.clock.now(), rule.timeZone);
    return {
      mockedAt,
      campaign: {
        key: rule.campaignKey,
        ruleId: rule.id,
        ruleVersion: rule.version,
        title: rule.title,
        timeZone: rule.timeZone,
        ...calendar,
      },
    };
  }

  async configureMockRule(viewer: Viewer, body: unknown) {
    if (viewer.role !== 'support') throw new ForbiddenException();
    const isReset = Boolean(
      body && typeof body === 'object' && (body as Record<string, unknown>).reset === true,
    );
    const parsed = isReset ? null : validateRuleInput(body);

    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        'SELECT id FROM loyalty_checkin_rules WHERE campaign_key = $1 FOR UPDATE',
        [campaignKey],
      );
      if (isReset) {
        const { rowCount } = await client.query(
          'SELECT 1 FROM loyalty_checkin_rules WHERE campaign_key = $1 AND version = 1',
          [campaignKey],
        );
        if (!rowCount) throw new NotFoundException('Không tìm thấy thể lệ mẫu mặc định.');
        await client.query(
          'UPDATE loyalty_checkin_rules SET active = false WHERE campaign_key = $1 AND active',
          [campaignKey],
        );
        await client.query(
          'UPDATE loyalty_checkin_rules SET active = true WHERE campaign_key = $1 AND version = 1',
          [campaignKey],
        );
      } else if (parsed) {
        const { rows: [{ nextVersion }] } = await client.query<{ nextVersion: number }>(`
          SELECT COALESCE(MAX(version), 0)::int + 1 AS "nextVersion"
          FROM loyalty_checkin_rules WHERE campaign_key = $1
        `, [campaignKey]);
        await client.query(
          'UPDATE loyalty_checkin_rules SET active = false WHERE campaign_key = $1 AND active',
          [campaignKey],
        );
        const { rows: [{ id: ruleId }] } = await client.query<{ id: string }>(`
          INSERT INTO loyalty_checkin_rules (
            campaign_key, version, title, time_zone, daily_points, active
          )
          VALUES ($1, $2, $3, $4, $5, true)
          RETURNING id
        `, [campaignKey, nextVersion, parsed.title, parsed.timeZone, parsed.dailyPoints]);

        for (const tier of parsed.tiers) {
          await client.query(`
            INSERT INTO loyalty_rule_tiers (rule_id, tier_key, name, min_points, bonus_points, benefits)
            VALUES ($1, $2, $3, $4, $5, $6)
          `, [ruleId, tier.key, tier.name, tier.minPoints, tier.bonusPoints, tier.benefits]);
        }
      }

      const { rule, tiers } = await this.loadActiveRule(client);
      await client.query('COMMIT');
      const calendar = campaignCalendar(this.clock.now(), rule.timeZone);
      return {
        rule: {
          id: rule.id,
          key: rule.campaignKey,
          version: rule.version,
          title: rule.title,
          timeZone: rule.timeZone,
          dailyPoints: rule.dailyPoints,
          tiers,
        },
        campaign: {
          key: rule.campaignKey,
          ruleId: rule.id,
          ruleVersion: rule.version,
          title: rule.title,
          timeZone: rule.timeZone,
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

  private async loadActiveRule(connection: Connection, lock = false) {
    const lockClause = lock ? 'FOR SHARE' : '';
    const { rows: [rule] } = await connection.query<RuleRow>(`
      SELECT id, campaign_key AS "campaignKey", version, title,
        time_zone AS "timeZone", daily_points AS "dailyPoints"
      FROM loyalty_checkin_rules
      WHERE campaign_key = $1 AND active
      ${lockClause}
    `, [campaignKey]);
    if (!rule) throw new NotFoundException('Chưa có thể lệ điểm danh đang hoạt động.');

    const { rows: tiers } = await connection.query<TierRow>(`
      SELECT tier_key AS key, name, min_points AS "minPoints",
        bonus_points AS "bonusPoints", benefits
      FROM loyalty_rule_tiers
      WHERE rule_id = $1
      ORDER BY min_points ASC, tier_key ASC
    `, [rule.id]);
    if (tiers.length === 0) throw new NotFoundException('Thể lệ chưa có hạng thành viên.');
    return { rule, tiers };
  }

  private async readQualifyingPoints(connection: Connection, accountId: string) {
    const { rows: [row] } = await connection.query<{ points: number }>(qualifyingPointsSql, [accountId]);
    return row.points;
  }

  private resolveTier(tiers: TierRow[], qualifyingPoints: number): TierRow {
    let matched = tiers[0];
    for (const tier of tiers) {
      if (qualifyingPoints >= tier.minPoints) {
        matched = tier;
      }
    }
    return matched;
  }

  private async findCheckInByDate(connection: Connection, accountId: string, date: string) {
    const { rows: [row] } = await connection.query<CheckInRow>(`
      SELECT ${checkInFields}
      FROM loyalty_checkins checkin
      JOIN point_ledger_entries entry ON entry.checkin_id = checkin.id
      WHERE checkin.account_id = $1 AND checkin.campaign_key = $2 AND checkin.checkin_date = $3
    `, [accountId, campaignKey, date]);
    return row ?? null;
  }

  private async loadPeriodCheckIns(connection: Connection, accountId: string, periodKey: string) {
    const { rows } = await connection.query<CheckInRow>(`
      SELECT ${checkInFields}
      FROM loyalty_checkins checkin
      JOIN point_ledger_entries entry ON entry.checkin_id = checkin.id
      WHERE checkin.account_id = $1 AND checkin.campaign_key = $2 AND checkin.period_key = $3
      ORDER BY checkin.day_number ASC
    `, [accountId, campaignKey, periodKey]);
    return rows;
  }

  private async buildState(
    connection: Connection,
    accountId: string,
    rule: RuleRow,
    tiers: TierRow[],
    now: Date,
  ) {
    const calendar = campaignCalendar(now, rule.timeZone);
    const qualifyingPoints = await this.readQualifyingPoints(connection, accountId);
    const rawAvailable = await this.wallet.availablePoints(
      connection as Pool | PoolClient,
      accountId,
    );
    const periodCheckIns = await this.loadPeriodCheckIns(connection, accountId, calendar.periodKey);
    const availablePoints = Math.max(0, rawAvailable);
    const currentTier = this.resolveTier(tiers, qualifyingPoints);
    const currentTierIndex = tiers.findIndex((tier) => tier.key === currentTier.key);
    const nextTierRow = currentTierIndex >= 0 && currentTierIndex + 1 < tiers.length
      ? tiers[currentTierIndex + 1]
      : null;

    const claimedByDay = new Map<number, CheckInRow>();
    for (const row of periodCheckIns) {
      claimedByDay.set(row.dayNumber, row);
    }
    const todayCheckIn = periodCheckIns.find((row) => row.date === calendar.today) ?? null;
    const checkedInToday = todayCheckIn !== null;
    const claimedDaysInPeriod = periodCheckIns.length;
    const nextDayNumber = claimedDaysInPeriod < rule.dailyPoints.length ? claimedDaysInPeriod + 1 : null;
    const todayDayNumber = todayCheckIn ? todayCheckIn.dayNumber : nextDayNumber;
    const todayBase = todayCheckIn
      ? todayCheckIn.basePoints
      : todayDayNumber !== null
        ? rule.dailyPoints[todayDayNumber - 1]
        : 0;
    const todayBonus = todayCheckIn
      ? todayCheckIn.bonusPoints
      : todayDayNumber !== null
        ? currentTier.bonusPoints
        : 0;

    const milestones = rule.dailyPoints.map((configuredBase, index) => {
      const dayNumber = index + 1;
      const claimed = claimedByDay.get(dayNumber);
      if (claimed) {
        return {
          dayNumber,
          basePoints: claimed.basePoints,
          bonusPoints: claimed.bonusPoints,
          totalPoints: claimed.totalPoints,
          tierName: claimed.tierName,
          state: 'claimed' as const,
          checkedInDate: claimed.date,
          ledgerEntryId: claimed.ledgerEntryId,
          ruleVersion: claimed.ruleVersion,
        };
      }
      const isAvailableToday = !checkedInToday && dayNumber === todayDayNumber;
      return {
        dayNumber,
        basePoints: configuredBase,
        bonusPoints: currentTier.bonusPoints,
        totalPoints: configuredBase + currentTier.bonusPoints,
        tierName: currentTier.name,
        state: isAvailableToday ? ('available' as const) : ('upcoming' as const),
        checkedInDate: null,
        ledgerEntryId: null,
        ruleVersion: rule.version,
      };
    });

    return {
      campaign: {
        key: rule.campaignKey,
        ruleId: rule.id,
        ruleVersion: rule.version,
        title: rule.title,
        timeZone: rule.timeZone,
        ...calendar,
      },
      membership: {
        qualifyingPoints,
        availablePoints,
        currentTier,
        nextTier: nextTierRow
          ? {
              key: nextTierRow.key,
              name: nextTierRow.name,
              minPoints: nextTierRow.minPoints,
              bonusPoints: nextTierRow.bonusPoints,
              pointsNeeded: Math.max(0, nextTierRow.minPoints - qualifyingPoints),
            }
          : null,
        tiers: tiers.map((tier) => ({
          ...tier,
          current: tier.key === currentTier.key,
        })),
      },
      status: {
        checkedInToday,
        claimedDaysInPeriod,
        todayDayNumber,
        todayPoints: todayDayNumber === null
          ? null
          : {
              base: todayBase,
              bonus: todayBonus,
              total: todayBase + todayBonus,
            },
        todayCheckIn,
      },
      milestones,
    };
  }
}
