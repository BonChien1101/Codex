import { randomUUID } from 'node:crypto';

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Pool, PoolClient } from 'pg';

import { Account } from '../auth/auth.service';
import { Database } from '../database';
import { isValidTimeZone, LoyaltyClock, parseExplicitIsoInstant } from '../loyalty/campaign-time';
import {
  MockPushProvider,
  PushDeliveryPolicy,
  PushDispatchVerification,
  PushSuppressionReason,
} from '../notifications/mock-push-provider';

export type OperationScope = 'rule' | 'notification';
export type OperationAction =
  | 'rule_published'
  | 'notification_config_updated'
  | 'push_test_dispatched';

export type ProgramKey =
  | 'daily-missions'
  | 'friend-referrals'
  | 'deal-shares'
  | 'daily-checkin'
  | 'community-missions'
  | 'reward-events';

type Connection = Pool | PoolClient | Database;

const maxPointsValue = 1_000_000;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const keySlugPattern = /^[a-z0-9_-]{1,50}$/;
const campaignSlugPattern = /^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])$/;
const outcomeKeyPattern = /^[a-z0-9](?:[a-z0-9_-]{0,38}[a-z0-9])?$/;

interface OperationLogRow {
  id: string;
  actorId: string;
  actorName: string;
  actorRole: string;
  scope: OperationScope;
  targetKey: string;
  targetTitle: string;
  action: OperationAction;
  previousVersion: number | null;
  newVersion: number;
  changedFields: string[];
  note: string;
  snapshot: Record<string, unknown>;
  recordedAt: Date;
}

interface NotificationConfigRow {
  id: string;
  version: number;
  dispatchEnabled: boolean;
  deliveryPolicy: PushDeliveryPolicy;
  allowedCategoryIds: string[];
  titlePrefix: string;
  active: boolean;
  createdAt: Date;
}

function parseNote(value: unknown): string {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (!trimmed || trimmed.length > 500 || /\p{Cc}/u.test(trimmed)) {
    throw new BadRequestException('Hãy nhập lý do hoặc ghi chú nhật ký quản trị (1–500 ký tự).');
  }
  return trimmed;
}

function parseText(value: unknown, maxLength: number, label: string, minLength = 1): string {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (trimmed.length < minLength || trimmed.length > maxLength || /\p{Cc}/u.test(trimmed)) {
    throw new BadRequestException(`${label} phải có từ ${minLength} đến ${maxLength} ký tự hợp lệ.`);
  }
  return trimmed;
}

function parseIntRange(value: unknown, min: number, max: number, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new BadRequestException(`${label} phải là số nguyên từ ${min} đến ${max}.`);
  }
  return value;
}

function parseTimeZone(value: unknown): string {
  const tz = typeof value === 'string' ? value.trim() : '';
  if (!isValidTimeZone(tz)) {
    throw new BadRequestException('Múi giờ chiến dịch không hợp lệ.');
  }
  return tz;
}

function parseOptionalInstant(value: unknown, label: string): Date | null {
  if (value === undefined || value === null || value === '') return null;
  return parseExplicitIsoInstant(value, label);
}

function serializeLog(row: OperationLogRow) {
  return {
    id: Number(row.id),
    actorId: row.actorId,
    actorName: row.actorName,
    actorRole: row.actorRole,
    scope: row.scope,
    targetKey: row.targetKey,
    targetTitle: row.targetTitle,
    action: row.action,
    previousVersion: row.previousVersion,
    newVersion: row.newVersion,
    changedFields: row.changedFields,
    note: row.note,
    snapshot: row.snapshot,
    recordedAt: row.recordedAt.toISOString(),
  };
}

function serializeNotificationConfig(row: NotificationConfigRow) {
  return {
    id: row.id,
    version: row.version,
    dispatchEnabled: row.dispatchEnabled,
    deliveryPolicy: row.deliveryPolicy,
    allowedCategoryIds: row.allowedCategoryIds,
    titlePrefix: row.titlePrefix,
    active: row.active,
    createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class AdminOperationsService {
  constructor(
    private readonly db: Database,
    private readonly clock: LoyaltyClock,
    private readonly push: MockPushProvider,
  ) {}

  private assertOperator(account: Account) {
    if (account.role !== 'operator') {
      throw new ForbiddenException('Tài khoản này không có quyền cấu hình thể lệ và thông báo.');
    }
  }

  async getOverview(account: Account) {
    this.assertOperator(account);
    const [programs, notification, history] = await Promise.all([
      this.loadAllPrograms(this.db),
      this.loadNotificationWorkspace(this.db),
      this.queryLogs(this.db, {}, 25),
    ]);

    const totalLockedParticipations = programs.reduce(
      (sum, program) =>
        sum + program.participations.filter((item) => item.lockedToPreviousVersion).length,
      0,
    );
    const totalCurrentParticipations = programs.reduce(
      (sum, program) =>
        sum + program.participations.filter((item) => !item.lockedToPreviousVersion).length,
      0,
    );

    return {
      serverNow: this.clock.now().toISOString(),
      mockedClockAt: this.clock.mockedIso(),
      summary: {
        programCount: programs.length,
        publishedRuleVersions: programs.reduce((sum, p) => sum + p.versions.length, 0),
        lockedPreviousParticipations: totalLockedParticipations,
        currentVersionParticipations: totalCurrentParticipations,
        notificationConfigVersion: notification.config.version,
        notificationDispatchEnabled: notification.config.dispatchEnabled,
        recentLogCount: history.length,
      },
      programs,
      notification,
      recentLogs: history,
    };
  }

  async getNotifications(account: Account) {
    this.assertOperator(account);
    return {
      serverNow: this.clock.now().toISOString(),
      ...(await this.loadNotificationWorkspace(this.db)),
    };
  }

  async listHistory(
    account: Account,
    filters: { scope?: string; targetKey?: string; q?: string },
  ) {
    this.assertOperator(account);
    const logs = await this.queryLogs(this.db, filters, 100);
    return {
      serverNow: this.clock.now().toISOString(),
      logs,
    };
  }

  async publishProgramRule(account: Account, rawProgramKey: string, body: unknown) {
    this.assertOperator(account);
    const programKey = rawProgramKey.trim().toLowerCase() as ProgramKey;
    const validKeys: Set<ProgramKey> = new Set([
      'daily-missions',
      'friend-referrals',
      'deal-shares',
      'daily-checkin',
      'community-missions',
      'reward-events',
    ]);
    if (!validKeys.has(programKey)) {
      throw new NotFoundException('Không tìm thấy chương trình thể lệ này.');
    }
    if (!body || typeof body !== 'object') {
      throw new BadRequestException('Dữ liệu xuất bản phiên bản thể lệ không hợp lệ.');
    }
    const raw = body as Record<string, unknown>;
    const note = parseNote(raw.note);

    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      let log: ReturnType<typeof serializeLog>;

      switch (programKey) {
        case 'daily-missions':
          log = await this.publishDailyMissionsRule(client, account, raw, note);
          break;
        case 'friend-referrals':
          log = await this.publishReferralsRule(client, account, raw, note);
          break;
        case 'deal-shares':
          log = await this.publishDealSharesRule(client, account, raw, note);
          break;
        case 'daily-checkin':
          log = await this.publishDailyCheckInRule(client, account, raw, note);
          break;
        case 'community-missions':
          log = await this.publishCommunityMissionsRule(client, account, raw, note);
          break;
        case 'reward-events':
          log = await this.publishRewardEventsRule(client, account, raw, note);
          break;
      }

      const program = await this.loadSingleProgram(client, programKey);
      await client.query('COMMIT');
      return {
        serverNow: this.clock.now().toISOString(),
        program,
        log,
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async updateNotificationConfig(account: Account, body: unknown) {
    this.assertOperator(account);
    if (!body || typeof body !== 'object') {
      throw new BadRequestException('Cấu hình gửi thông báo không hợp lệ.');
    }
    const raw = body as Record<string, unknown>;
    const note = parseNote(raw.note);

    if (typeof raw.dispatchEnabled !== 'boolean') {
      throw new BadRequestException('Trạng thái bật/tắt gửi thông báo phải là boolean.');
    }
    const deliveryPolicy = raw.deliveryPolicy;
    if (deliveryPolicy !== 'respect_member_level' && deliveryPolicy !== 'priority_only') {
      throw new BadRequestException(
        'Chính sách lọc mức thông báo phải là respect_member_level hoặc priority_only.',
      );
    }
    if (!Array.isArray(raw.allowedCategoryIds)) {
      throw new BadRequestException('Danh sách danh mục cho phép phát thông báo không hợp lệ.');
    }
    const requestedIds = raw.allowedCategoryIds.map((item) => {
      if (typeof item !== 'string' || !item.trim() || item.includes('\0')) {
        throw new BadRequestException('Mã danh mục thông báo không hợp lệ.');
      }
      return item.trim();
    });
    if (new Set(requestedIds).size !== requestedIds.length) {
      throw new BadRequestException('Danh mục thông báo không được trùng lặp.');
    }

    let titlePrefix = '';
    if (raw.titlePrefix !== undefined && raw.titlePrefix !== null) {
      if (typeof raw.titlePrefix !== 'string' || /\p{Cc}/u.test(raw.titlePrefix)) {
        throw new BadRequestException('Tiền tố tiêu đề thông báo không hợp lệ.');
      }
      titlePrefix = raw.titlePrefix.trim();
      if (titlePrefix.length > 40) {
        throw new BadRequestException('Tiền tố tiêu đề thông báo tối đa 40 ký tự.');
      }
    }

    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT id FROM notification_dispatch_configs FOR UPDATE');

      const { rows: validCats } = await client.query<{ id: string }>(
        'SELECT id FROM categories WHERE id = ANY($1::text[]) ORDER BY sort_order, id',
        [requestedIds],
      );
      if (validCats.length !== requestedIds.length) {
        throw new BadRequestException('Có danh mục không tồn tại trong hệ thống.');
      }
      const orderedCategoryIds = validCats.map((row) => row.id);

      const current = await this.loadActiveNotificationConfig(client);
      const { rows: [{ nextVersion }] } = await client.query<{ nextVersion: number }>(`
        SELECT COALESCE(MAX(version), 0)::int + 1 AS "nextVersion"
        FROM notification_dispatch_configs
      `);

      await client.query(
        'UPDATE notification_dispatch_configs SET active = false WHERE active',
      );
      const { rows: [inserted] } = await client.query<NotificationConfigRow>(`
        INSERT INTO notification_dispatch_configs (
          version, dispatch_enabled, delivery_policy, allowed_category_ids, title_prefix, active
        )
        VALUES ($1, $2, $3, $4, $5, true)
        RETURNING
          id,
          version,
          dispatch_enabled AS "dispatchEnabled",
          delivery_policy AS "deliveryPolicy",
          allowed_category_ids AS "allowedCategoryIds",
          title_prefix AS "titlePrefix",
          active,
          created_at AS "createdAt"
      `, [
        nextVersion,
        raw.dispatchEnabled,
        deliveryPolicy,
        orderedCategoryIds,
        titlePrefix,
      ]);

      const changedFields: string[] = [];
      if (current.dispatchEnabled !== inserted.dispatchEnabled) {
        changedFields.push('dispatchEnabled');
      }
      if (current.deliveryPolicy !== inserted.deliveryPolicy) {
        changedFields.push('deliveryPolicy');
      }
      if (current.allowedCategoryIds.join(',') !== inserted.allowedCategoryIds.join(',')) {
        changedFields.push('allowedCategoryIds');
      }
      if (current.titlePrefix !== inserted.titlePrefix) {
        changedFields.push('titlePrefix');
      }
      if (changedFields.length === 0) {
        changedFields.push('republished');
      }

      const serializedConfig = serializeNotificationConfig(inserted);
      const log = await this.insertOperationLog(client, {
        actor: account,
        scope: 'notification',
        targetKey: 'deal-feed-push',
        targetTitle: 'Cấu hình gửi thông báo Deal Feed',
        action: 'notification_config_updated',
        previousVersion: current.version,
        newVersion: inserted.version,
        changedFields,
        note,
        snapshot: serializedConfig,
      });

      const workspace = await this.loadNotificationWorkspace(client);
      await client.query('COMMIT');
      return {
        serverNow: this.clock.now().toISOString(),
        config: serializedConfig,
        notification: workspace,
        log,
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async verifyNotificationDispatch(account: Account, body: unknown) {
    this.assertOperator(account);
    if (!body || typeof body !== 'object') {
      throw new BadRequestException('Yêu cầu kiểm tra thông báo không hợp lệ.');
    }
    const raw = body as Record<string, unknown>;
    const note = parseNote(raw.note);

    let eventId: string = randomUUID();
    if (raw.eventId !== undefined && raw.eventId !== null && raw.eventId !== '') {
      if (typeof raw.eventId !== 'string' || !uuidPattern.test(raw.eventId.trim())) {
        throw new BadRequestException('Mã sự kiện kiểm tra (eventId) phải là UUID hợp lệ.');
      }
      eventId = raw.eventId.trim().toLowerCase();
    }

    const dealId = typeof raw.dealId === 'string' ? raw.dealId.trim() : '';
    if (!dealId || dealId.length > 100 || dealId.includes('\0')) {
      throw new BadRequestException('Hãy chọn một deal hợp lệ để kiểm tra gửi thông báo.');
    }
    if (typeof raw.priority !== 'boolean') {
      throw new BadRequestException('Cờ deal nổi bật (priority) phải là boolean.');
    }

    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      const verification: PushDispatchVerification = await this.push.verifyAdminDispatch(
        client,
        account.id,
        eventId,
        dealId,
        raw.priority,
      );

      let log: ReturnType<typeof serializeLog> | null = null;
      if (verification.outcome === 'published') {
        const resultField = verification.suppressionReason ?? 'delivered';
        log = await this.insertOperationLog(client, {
          actor: account,
          scope: 'notification',
          targetKey: 'mock-push-provider',
          targetTitle: `Mock Push · ${verification.formattedTitle}`,
          action: 'push_test_dispatched',
          previousVersion: verification.configVersion,
          newVersion: verification.configVersion,
          changedFields: [resultField],
          note,
          snapshot: verification as unknown as Record<string, unknown>,
        });
      }

      const workspace = await this.loadNotificationWorkspace(client);
      await client.query('COMMIT');
      return {
        serverNow: this.clock.now().toISOString(),
        verification,
        notification: workspace,
        log,
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async configureMockClock(account: Account, at: unknown) {
    this.assertOperator(account);
    const mockedAt = this.clock.set(at);
    return {
      mockedAt,
      serverNow: this.clock.now().toISOString(),
    };
  }

  async resetMockState(account: Account, body: unknown) {
    this.assertOperator(account);
    if (!body || typeof body !== 'object' || (body as Record<string, unknown>).reset !== true) {
      throw new BadRequestException('Cần truyền {"reset": true} để khôi phục cấu hình mẫu.');
    }
    const clearTestArtifacts = (body as Record<string, unknown>).clearTestArtifacts === true;
    this.clock.set(null);

    const client = await this.db.connect();
    try {
      await client.query('BEGIN');

      if (clearTestArtifacts) {
        await client.query('DELETE FROM admin_operation_logs');
        await client.query(`
          DELETE FROM deal_notifications
          WHERE event_id IN (
            SELECT id FROM mock_deal_events
            WHERE config_version > 1 OR triggered_by_role = 'operator'
          )
        `);
        await client.query(`
          DELETE FROM mock_deal_events
          WHERE config_version > 1 OR triggered_by_role = 'operator'
        `);

        await client.query(`
          DELETE FROM loyalty_mission_participations
          WHERE rule_version > 1
            OR account_id IN (
              SELECT id FROM accounts WHERE auth_subject LIKE 'demo-user-ops-%'
            )
            OR mission_date = '2026-12-09'::date
        `);
        await client.query(`
          DELETE FROM loyalty_referrals
          WHERE rule_version > 1
            OR inviter_id IN (
              SELECT id FROM accounts WHERE auth_subject LIKE 'demo-user-%'
            )
            OR invitee_id IN (
              SELECT id FROM accounts WHERE auth_subject LIKE 'demo-user-%'
            )
        `);
        await client.query(`
          DELETE FROM loyalty_referral_codes
          WHERE rule_version > 1
            OR owner_id IN (
              SELECT id FROM accounts WHERE auth_subject LIKE 'demo-user-%'
            )
        `);
        await client.query(`
          DELETE FROM loyalty_deal_share_orders
          WHERE rule_version > 1
            OR sharer_id IN (
              SELECT id FROM accounts WHERE auth_subject LIKE 'demo-user-%'
            )
            OR buyer_id IN (
              SELECT id FROM accounts WHERE auth_subject LIKE 'demo-user-%'
            )
        `);
        await client.query(`
          DELETE FROM loyalty_deal_share_opens
          WHERE rule_version > 1
            OR sharer_id IN (
              SELECT id FROM accounts WHERE auth_subject LIKE 'demo-user-%'
            )
            OR opener_id IN (
              SELECT id FROM accounts WHERE auth_subject LIKE 'demo-user-%'
            )
        `);
        await client.query(`
          DELETE FROM loyalty_deal_share_links
          WHERE sharer_id IS NOT NULL
            AND (
              rule_version > 1
              OR sharer_id IN (
                SELECT id FROM accounts WHERE auth_subject LIKE 'demo-user-%'
              )
            )
        `);
        await client.query(`
          DELETE FROM loyalty_checkins
          WHERE rule_version > 1
        `);
        await client.query(`
          DELETE FROM loyalty_community_mission_claims
          WHERE rule_version > 1
        `);
        await client.query(`
          DELETE FROM loyalty_community_missions
          WHERE creator_id IS NOT NULL AND rule_version > 1
        `);
        await client.query(`
          DELETE FROM loyalty_reward_event_plays
          WHERE rule_version > 1
            OR account_id IN (
              SELECT id FROM accounts WHERE auth_subject LIKE 'demo-user-ops-%'
            )
        `);
      }

      // Restore v1 active across all 6 programs (deactivate active rows first to satisfy partial unique indexes)
      await client.query(
        "UPDATE loyalty_checkin_rules SET active = false WHERE campaign_key = 'daily-checkin' AND active",
      );
      await client.query(
        "UPDATE loyalty_checkin_rules SET active = true WHERE campaign_key = 'daily-checkin' AND version = 1",
      );
      await client.query(
        "UPDATE loyalty_mission_rules SET active = false WHERE campaign_key = 'daily-missions' AND active",
      );
      await client.query(
        "UPDATE loyalty_mission_rules SET active = true WHERE campaign_key = 'daily-missions' AND version = 1",
      );
      await client.query(
        "UPDATE loyalty_community_mission_rules SET active = false WHERE campaign_key = 'community-missions' AND active",
      );
      await client.query(
        "UPDATE loyalty_community_mission_rules SET active = true WHERE campaign_key = 'community-missions' AND version = 1",
      );
      await client.query(
        "UPDATE loyalty_referral_rules SET active = false WHERE campaign_key = 'friend-referrals' AND active",
      );
      await client.query(
        "UPDATE loyalty_referral_rules SET active = true WHERE campaign_key = 'friend-referrals' AND version = 1",
      );
      await client.query(`
        UPDATE loyalty_deal_share_campaigns
        SET title = 'Bảng vàng chia sẻ deal Đợt 1',
            description = 'Chia sẻ liên kết deal còn hạn cho bạn bè đặt đơn hợp lệ để nhận điểm khả dụng và đua thứ hạng Bảng vàng.',
            enabled = true,
            ends_at = NULL
        WHERE key = 'bang-vang-dot-1'
      `);
      await client.query(
        "UPDATE loyalty_deal_share_rules SET active = false WHERE campaign_key IN ('bang-vang-dot-1', 'bang-vang-dot-mau-tat') AND active",
      );
      await client.query(
        "UPDATE loyalty_deal_share_rules SET active = true WHERE campaign_key IN ('bang-vang-dot-1', 'bang-vang-dot-mau-tat') AND version = 1",
      );
      await client.query(`
        UPDATE loyalty_reward_events
        SET enabled = true,
            starts_at = CURRENT_TIMESTAMP - INTERVAL '30 days',
            ends_at = CURRENT_TIMESTAMP + INTERVAL '90 days'
        WHERE key = 'vong-quay-san-sale-mau'
      `);
      await client.query(
        "UPDATE loyalty_reward_event_rules SET active = false WHERE event_key IN ('vong-quay-san-sale-mau', 'lac-hop-qua-cuoi-tuan-mau') AND active",
      );
      await client.query(
        "UPDATE loyalty_reward_event_rules SET active = true WHERE event_key IN ('vong-quay-san-sale-mau', 'lac-hop-qua-cuoi-tuan-mau') AND version = 1",
      );

      // Restore v1 notification dispatch config
      await client.query('UPDATE notification_dispatch_configs SET active = false WHERE active');
      await client.query('UPDATE notification_dispatch_configs SET active = true WHERE version = 1');

      if (clearTestArtifacts) {
        await client.query(`
          DELETE FROM loyalty_checkin_rules r
          WHERE r.version > 1
            AND NOT EXISTS (SELECT 1 FROM loyalty_checkins c WHERE c.rule_id = r.id)
        `);
        await client.query(`
          DELETE FROM loyalty_mission_rules r
          WHERE r.version > 1
            AND NOT EXISTS (SELECT 1 FROM loyalty_mission_participations p WHERE p.rule_id = r.id)
        `);
        await client.query(`
          DELETE FROM loyalty_community_mission_rules r
          WHERE r.version > 1
            AND NOT EXISTS (SELECT 1 FROM loyalty_community_missions m WHERE m.rule_id = r.id)
            AND NOT EXISTS (SELECT 1 FROM loyalty_community_mission_claims c WHERE c.rule_id = r.id)
        `);
        await client.query(`
          DELETE FROM loyalty_referral_rules r
          WHERE r.version > 1
            AND NOT EXISTS (SELECT 1 FROM loyalty_referral_codes c WHERE c.rule_id = r.id)
            AND NOT EXISTS (SELECT 1 FROM loyalty_referrals l WHERE l.rule_id = r.id)
        `);
        await client.query(`
          DELETE FROM loyalty_deal_share_rules r
          WHERE r.version > 1
            AND NOT EXISTS (SELECT 1 FROM loyalty_deal_share_links l WHERE l.rule_id = r.id)
            AND NOT EXISTS (SELECT 1 FROM loyalty_deal_share_opens o WHERE o.rule_id = r.id)
            AND NOT EXISTS (SELECT 1 FROM loyalty_deal_share_orders d WHERE d.rule_id = r.id)
        `);
        await client.query(`
          DELETE FROM loyalty_reward_event_rules r
          WHERE r.version > 1
            AND NOT EXISTS (SELECT 1 FROM loyalty_reward_event_plays p WHERE p.rule_id = r.id)
        `);
        await client.query('DELETE FROM notification_dispatch_configs WHERE version > 1');
      }

      // Ensure demo-c has seeded sample notification preferences
      const { rows: [demoCAccount] } = await client.query<{ id: string }>(
        "SELECT id FROM accounts WHERE auth_provider = 'mock' AND auth_subject = 'demo-c'",
      );
      if (demoCAccount) {
        await client.query(
          `INSERT INTO deal_notification_preferences (account_id, enabled, level)
           VALUES ($1, true, 'all')
           ON CONFLICT (account_id) DO UPDATE SET enabled = true, level = 'all'`,
          [demoCAccount.id],
        );
        await client.query('DELETE FROM category_follows WHERE account_id = $1', [demoCAccount.id]);
        await client.query(
          `INSERT INTO category_follows (account_id, category_id)
           VALUES ($1, 'home'), ($1, 'tech')
           ON CONFLICT (account_id, category_id) DO NOTHING`,
          [demoCAccount.id],
        );
      }

      await client.query('COMMIT');
      return this.getOverview(account);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  private async publishDailyMissionsRule(
    client: PoolClient,
    actor: Account,
    raw: Record<string, unknown>,
    note: string,
  ) {
    const campaignKey = 'daily-missions';
    const title = raw.title === undefined
      ? 'Nhiệm vụ hằng ngày Noti'
      : parseText(raw.title, 100, 'Tên thể lệ nhiệm vụ');
    const timeZone = parseTimeZone(raw.timeZone ?? 'Asia/Ho_Chi_Minh');
    const endsAt = parseOptionalInstant(raw.endsAt, 'Thời điểm kết thúc chiến dịch');

    if (!Array.isArray(raw.missions) || raw.missions.length === 0 || raw.missions.length > 10) {
      throw new BadRequestException('Cần cấu hình từ 1 đến 10 nhiệm vụ hằng ngày.');
    }
    const seenKeys = new Set<string>();
    const missions = raw.missions.map((item, index) => {
      if (!item || typeof item !== 'object') {
        throw new BadRequestException('Cấu hình nhiệm vụ không hợp lệ.');
      }
      const m = item as Record<string, unknown>;
      const key = typeof m.key === 'string' ? m.key.trim().toLowerCase() : '';
      if (!keySlugPattern.test(key)) {
        throw new BadRequestException('Mã nhiệm vụ không hợp lệ.');
      }
      if (seenKeys.has(key)) {
        throw new BadRequestException('Mã nhiệm vụ bị trùng trong cùng thể lệ.');
      }
      seenKeys.add(key);

      const missionTitle = parseText(m.title, 100, 'Tên nhiệm vụ');
      const description = parseText(m.description, 280, `Mô tả nhiệm vụ ${missionTitle}`);
      const eventKind = m.eventKind;
      if (eventKind !== 'deal_view' && eventKind !== 'qualifying_order') {
        throw new BadRequestException('Loại sự kiện nhiệm vụ phải là deal_view hoặc qualifying_order.');
      }
      const targetCount = parseIntRange(m.targetCount, 1, 100, `Mục tiêu nhiệm vụ ${missionTitle}`);
      const minOrderPoints = eventKind === 'deal_view'
        ? parseIntRange(m.minOrderPoints ?? 0, 0, 0, `Ngưỡng điểm đơn của ${missionTitle}`)
        : parseIntRange(
            m.minOrderPoints,
            1,
            maxPointsValue,
            `Ngưỡng điểm đơn tối thiểu của ${missionTitle}`,
          );
      const rewardPoints = parseIntRange(
        m.rewardPoints,
        1,
        maxPointsValue,
        `Điểm thưởng nhiệm vụ ${missionTitle}`,
      );
      return {
        key,
        sortOrder: index + 1,
        title: missionTitle,
        description,
        eventKind,
        targetCount,
        minOrderPoints,
        rewardPoints,
      };
    });

    await client.query(
      'SELECT id FROM loyalty_mission_rules WHERE campaign_key = $1 FOR UPDATE',
      [campaignKey],
    );
    const { rows: [prev] } = await client.query<{ version: number }>(
      'SELECT version FROM loyalty_mission_rules WHERE campaign_key = $1 AND active',
      [campaignKey],
    );
    const { rows: [{ nextVersion }] } = await client.query<{ nextVersion: number }>(
      'SELECT COALESCE(MAX(version), 0)::int + 1 AS "nextVersion" FROM loyalty_mission_rules WHERE campaign_key = $1',
      [campaignKey],
    );

    await client.query(
      'UPDATE loyalty_mission_rules SET active = false WHERE campaign_key = $1 AND active',
      [campaignKey],
    );
    const { rows: [{ id: ruleId }] } = await client.query<{ id: string }>(`
      INSERT INTO loyalty_mission_rules (campaign_key, version, title, time_zone, ends_at, active)
      VALUES ($1, $2, $3, $4, $5, true)
      RETURNING id
    `, [campaignKey, nextVersion, title, timeZone, endsAt ? endsAt.toISOString() : null]);

    for (const mission of missions) {
      await client.query(`
        INSERT INTO loyalty_mission_definitions (
          rule_id, mission_key, sort_order, title, description,
          event_kind, target_count, min_order_points, reward_points
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      `, [
        ruleId,
        mission.key,
        mission.sortOrder,
        mission.title,
        mission.description,
        mission.eventKind,
        mission.targetCount,
        mission.minOrderPoints,
        mission.rewardPoints,
      ]);
    }

    return this.insertOperationLog(client, {
      actor,
      scope: 'rule',
      targetKey: 'daily-missions',
      targetTitle: `Nhiệm vụ hằng ngày · ${title}`,
      action: 'rule_published',
      previousVersion: prev?.version ?? null,
      newVersion: nextVersion,
      changedFields: ['title', 'timeZone', 'missions', ...(endsAt ? ['endsAt'] : [])],
      note,
      snapshot: {
        ruleId,
        version: nextVersion,
        title,
        timeZone,
        endsAt: endsAt ? endsAt.toISOString() : null,
        missions,
      },
    });
  }

  private async publishReferralsRule(
    client: PoolClient,
    actor: Account,
    raw: Record<string, unknown>,
    note: string,
  ) {
    const campaignKey = 'friend-referrals';
    const title = raw.title === undefined
      ? 'Giới thiệu bạn bè Noti'
      : parseText(raw.title, 100, 'Tên thể lệ giới thiệu');
    const timeZone = parseTimeZone(raw.timeZone ?? 'Asia/Ho_Chi_Minh');
    const targetOrders = parseIntRange(raw.targetOrders ?? 1, 1, 20, 'Số đơn hợp lệ mục tiêu');
    const minOrderPoints = parseIntRange(
      raw.minOrderPoints,
      1,
      maxPointsValue,
      'Ngưỡng điểm đơn hợp lệ tối thiểu',
    );
    const completionHours = parseIntRange(
      raw.completionHours ?? 168,
      1,
      24 * 365,
      'Thời hạn hoàn thành (giờ)',
    );
    const inviterRewardPoints = parseIntRange(
      raw.inviterRewardPoints,
      0,
      maxPointsValue,
      'Điểm thưởng người giới thiệu',
    );
    const inviteeRewardPoints = parseIntRange(
      raw.inviteeRewardPoints,
      0,
      maxPointsValue,
      'Điểm thưởng người được giới thiệu',
    );
    if (inviterRewardPoints === 0 && inviteeRewardPoints === 0) {
      throw new BadRequestException('Ít nhất một bên phải có mức điểm thưởng lớn hơn 0.');
    }
    const maxReferralsPerInviter = parseIntRange(
      raw.maxReferralsPerInviter ?? 50,
      1,
      10_000,
      'Giới hạn lượt giới thiệu mỗi tài khoản',
    );
    const endsAt = parseOptionalInstant(raw.endsAt, 'Thời điểm kết thúc chiến dịch');

    await client.query(
      'SELECT id FROM loyalty_referral_rules WHERE campaign_key = $1 FOR UPDATE',
      [campaignKey],
    );
    const { rows: [prev] } = await client.query<{ version: number }>(
      'SELECT version FROM loyalty_referral_rules WHERE campaign_key = $1 AND active',
      [campaignKey],
    );
    const { rows: [{ nextVersion }] } = await client.query<{ nextVersion: number }>(
      'SELECT COALESCE(MAX(version), 0)::int + 1 AS "nextVersion" FROM loyalty_referral_rules WHERE campaign_key = $1',
      [campaignKey],
    );

    await client.query(
      'UPDATE loyalty_referral_rules SET active = false WHERE campaign_key = $1 AND active',
      [campaignKey],
    );
    const { rows: [{ id: ruleId }] } = await client.query<{ id: string }>(`
      INSERT INTO loyalty_referral_rules (
        campaign_key, version, title, time_zone,
        target_orders, min_order_points, completion_hours,
        inviter_reward_points, invitee_reward_points, max_referrals_per_inviter,
        ends_at, active
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, true)
      RETURNING id
    `, [
      campaignKey,
      nextVersion,
      title,
      timeZone,
      targetOrders,
      minOrderPoints,
      completionHours,
      inviterRewardPoints,
      inviteeRewardPoints,
      maxReferralsPerInviter,
      endsAt ? endsAt.toISOString() : null,
    ]);

    return this.insertOperationLog(client, {
      actor,
      scope: 'rule',
      targetKey: 'friend-referrals',
      targetTitle: `Giới thiệu bạn bè · ${title}`,
      action: 'rule_published',
      previousVersion: prev?.version ?? null,
      newVersion: nextVersion,
      changedFields: [
        'title',
        'targetOrders',
        'minOrderPoints',
        'completionHours',
        'inviterRewardPoints',
        'inviteeRewardPoints',
        'maxReferralsPerInviter',
      ],
      note,
      snapshot: {
        ruleId,
        version: nextVersion,
        title,
        timeZone,
        targetOrders,
        minOrderPoints,
        completionHours,
        inviterRewardPoints,
        inviteeRewardPoints,
        maxReferralsPerInviter,
        endsAt: endsAt ? endsAt.toISOString() : null,
      },
    });
  }

  private async publishDealSharesRule(
    client: PoolClient,
    actor: Account,
    raw: Record<string, unknown>,
    note: string,
  ) {
    const campaignKey = raw.campaignKey === undefined
      ? 'bang-vang-dot-1'
      : (() => {
          const candidate = typeof raw.campaignKey === 'string' ? raw.campaignKey.trim().toLowerCase() : '';
          if (!campaignSlugPattern.test(candidate)) {
            throw new BadRequestException('Mã chiến dịch chia sẻ deal không hợp lệ.');
          }
          return candidate;
        })();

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
      FOR UPDATE
    `, [campaignKey]);
    if (!existingCampaign) {
      throw new NotFoundException('Không tìm thấy chiến dịch chia sẻ deal.');
    }

    if (raw.enabled !== undefined && typeof raw.enabled !== 'boolean') {
      throw new BadRequestException('Trạng thái bật/tắt chiến dịch chia sẻ deal phải là boolean.');
    }
    const enabled = raw.enabled === undefined ? existingCampaign.enabled : raw.enabled;
    const title = raw.title === undefined
      ? existingCampaign.title
      : parseText(raw.title, 120, 'Tên chiến dịch chia sẻ deal');
    const description = raw.description === undefined
      ? existingCampaign.description
      : parseText(raw.description, 300, 'Mô tả chiến dịch chia sẻ deal');
    const endsAt = raw.endsAt === undefined
      ? existingCampaign.endsAt
      : parseOptionalInstant(raw.endsAt, 'Thời điểm kết thúc chiến dịch');

    const timeZone = parseTimeZone(raw.timeZone ?? 'Asia/Ho_Chi_Minh');
    const minOrderPoints = parseIntRange(
      raw.minOrderPoints ?? 100,
      1,
      maxPointsValue,
      'Ngưỡng điểm đơn đủ điều kiện tối thiểu',
    );
    const sharerRewardPoints = parseIntRange(
      raw.sharerRewardPoints ?? 40,
      1,
      maxPointsValue,
      'Điểm thưởng người chia sẻ mỗi đơn',
    );
    const attributionHours = parseIntRange(
      raw.attributionHours ?? 72,
      1,
      24 * 365,
      'Thời hạn ghi nhận đơn (giờ)',
    );
    const maxRewardedOrdersPerSharer = parseIntRange(
      raw.maxRewardedOrdersPerSharer ?? 50,
      1,
      10_000,
      'Giới hạn đơn nhận thưởng mỗi người chia sẻ',
    );

    await client.query(`
      UPDATE loyalty_deal_share_campaigns
      SET enabled = $2, title = $3, description = $4, ends_at = $5::timestamptz
      WHERE key = $1
    `, [campaignKey, enabled, title, description, endsAt ? endsAt.toISOString() : null]);

    await client.query(
      'SELECT id FROM loyalty_deal_share_rules WHERE campaign_key = $1 FOR UPDATE',
      [campaignKey],
    );
    const { rows: [prev] } = await client.query<{ version: number }>(
      'SELECT version FROM loyalty_deal_share_rules WHERE campaign_key = $1 AND active',
      [campaignKey],
    );
    const { rows: [{ nextVersion }] } = await client.query<{ nextVersion: number }>(
      'SELECT COALESCE(MAX(version), 0)::int + 1 AS "nextVersion" FROM loyalty_deal_share_rules WHERE campaign_key = $1',
      [campaignKey],
    );

    await client.query(
      'UPDATE loyalty_deal_share_rules SET active = false WHERE campaign_key = $1 AND active',
      [campaignKey],
    );
    const { rows: [{ id: ruleId }] } = await client.query<{ id: string }>(`
      INSERT INTO loyalty_deal_share_rules (
        campaign_key, version, time_zone,
        min_order_points, sharer_reward_points, attribution_hours, max_rewarded_orders_per_sharer, active
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, true)
      RETURNING id
    `, [
      campaignKey,
      nextVersion,
      timeZone,
      minOrderPoints,
      sharerRewardPoints,
      attributionHours,
      maxRewardedOrdersPerSharer,
    ]);

    return this.insertOperationLog(client, {
      actor,
      scope: 'rule',
      targetKey: 'deal-shares',
      targetTitle: `Chia sẻ deal · ${title}`,
      action: 'rule_published',
      previousVersion: prev?.version ?? null,
      newVersion: nextVersion,
      changedFields: [
        'enabled',
        'title',
        'minOrderPoints',
        'sharerRewardPoints',
        'attributionHours',
        'maxRewardedOrdersPerSharer',
      ],
      note,
      snapshot: {
        campaignKey,
        ruleId,
        version: nextVersion,
        enabled,
        title,
        description,
        timeZone,
        minOrderPoints,
        sharerRewardPoints,
        attributionHours,
        maxRewardedOrdersPerSharer,
        endsAt: endsAt ? endsAt.toISOString() : null,
      },
    });
  }

  private async publishDailyCheckInRule(
    client: PoolClient,
    actor: Account,
    raw: Record<string, unknown>,
    note: string,
  ) {
    const campaignKey = 'daily-checkin';
    const title = raw.title === undefined
      ? 'Điểm danh tuần Noti'
      : parseText(raw.title, 100, 'Tên thể lệ điểm danh');
    const timeZone = parseTimeZone(raw.timeZone ?? 'Asia/Ho_Chi_Minh');

    if (!Array.isArray(raw.dailyPoints) || raw.dailyPoints.length !== 7) {
      throw new BadRequestException('Cần cấu hình đúng 7 mốc điểm ngày trong kỳ.');
    }
    const dailyPoints = raw.dailyPoints.map((value, idx) =>
      parseIntRange(value, 1, maxPointsValue, `Điểm mốc ngày ${idx + 1}`),
    );

    if (!Array.isArray(raw.tiers) || raw.tiers.length === 0 || raw.tiers.length > 10) {
      throw new BadRequestException('Cần cấu hình từ 1 đến 10 hạng thành viên.');
    }
    const seenKeys = new Set<string>();
    const seenMinPoints = new Set<number>();
    const tiers = raw.tiers.map((item) => {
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

      const name = parseText(tier.name, 80, 'Tên hạng thành viên');
      const minPoints = parseIntRange(tier.minPoints, 0, maxPointsValue, `Điểm xét hạng ${name}`);
      if (seenMinPoints.has(minPoints)) {
        throw new BadRequestException('Ngưỡng điểm xét hạng bị trùng.');
      }
      seenMinPoints.add(minPoints);

      const bonusPoints = parseIntRange(tier.bonusPoints, 0, maxPointsValue, `Điểm cộng thêm hạng ${name}`);
      const benefits = parseText(tier.benefits, 240, `Quyền lợi hạng ${name}`);
      return { key, name, minPoints, bonusPoints, benefits };
    });
    tiers.sort((a, b) => a.minPoints - b.minPoints);
    if (tiers[0].minPoints !== 0) {
      throw new BadRequestException('Cần có hạng khởi điểm từ 0 điểm xét hạng.');
    }

    await client.query(
      'SELECT id FROM loyalty_checkin_rules WHERE campaign_key = $1 FOR UPDATE',
      [campaignKey],
    );
    const { rows: [prev] } = await client.query<{ version: number }>(
      'SELECT version FROM loyalty_checkin_rules WHERE campaign_key = $1 AND active',
      [campaignKey],
    );
    const { rows: [{ nextVersion }] } = await client.query<{ nextVersion: number }>(
      'SELECT COALESCE(MAX(version), 0)::int + 1 AS "nextVersion" FROM loyalty_checkin_rules WHERE campaign_key = $1',
      [campaignKey],
    );

    await client.query(
      'UPDATE loyalty_checkin_rules SET active = false WHERE campaign_key = $1 AND active',
      [campaignKey],
    );
    const { rows: [{ id: ruleId }] } = await client.query<{ id: string }>(`
      INSERT INTO loyalty_checkin_rules (campaign_key, version, title, time_zone, daily_points, active)
      VALUES ($1, $2, $3, $4, $5, true)
      RETURNING id
    `, [campaignKey, nextVersion, title, timeZone, dailyPoints]);

    for (const tier of tiers) {
      await client.query(`
        INSERT INTO loyalty_rule_tiers (rule_id, tier_key, name, min_points, bonus_points, benefits)
        VALUES ($1, $2, $3, $4, $5, $6)
      `, [ruleId, tier.key, tier.name, tier.minPoints, tier.bonusPoints, tier.benefits]);
    }

    return this.insertOperationLog(client, {
      actor,
      scope: 'rule',
      targetKey: 'daily-checkin',
      targetTitle: `Điểm danh & Hạng · ${title}`,
      action: 'rule_published',
      previousVersion: prev?.version ?? null,
      newVersion: nextVersion,
      changedFields: ['title', 'timeZone', 'dailyPoints', 'tiers'],
      note,
      snapshot: { ruleId, version: nextVersion, title, timeZone, dailyPoints, tiers },
    });
  }

  private async publishCommunityMissionsRule(
    client: PoolClient,
    actor: Account,
    raw: Record<string, unknown>,
    note: string,
  ) {
    const campaignKey = 'community-missions';
    const title = raw.title === undefined
      ? 'Nhiệm vụ cộng đồng Noti'
      : parseText(raw.title, 100, 'Tên thể lệ nhiệm vụ cộng đồng', 3);
    const timeZone = parseTimeZone(raw.timeZone ?? 'Asia/Ho_Chi_Minh');
    if (raw.allowMemberCreate !== undefined && typeof raw.allowMemberCreate !== 'boolean') {
      throw new BadRequestException('Cờ cho phép thành viên tạo nhiệm vụ phải là boolean.');
    }
    const allowMemberCreate = raw.allowMemberCreate === undefined ? true : raw.allowMemberCreate;
    const memberRewardPoints = parseIntRange(
      raw.memberRewardPoints ?? 25,
      1,
      maxPointsValue,
      'Điểm thưởng nhiệm vụ do thành viên tạo',
    );
    const maxClaimsLimit = parseIntRange(
      raw.maxClaimsLimit ?? 50,
      1,
      500,
      'Giới hạn số suất tối đa',
    );
    const supplementHours = parseIntRange(
      raw.supplementHours ?? 24,
      1,
      24 * 30,
      'Thời hạn bổ sung minh chứng (giờ)',
    );
    const endsAt = parseOptionalInstant(raw.endsAt, 'Thời điểm kết thúc chiến dịch');

    await client.query(
      'SELECT id FROM loyalty_community_mission_rules WHERE campaign_key = $1 FOR UPDATE',
      [campaignKey],
    );
    const { rows: [prev] } = await client.query<{ version: number }>(
      'SELECT version FROM loyalty_community_mission_rules WHERE campaign_key = $1 AND active',
      [campaignKey],
    );
    const { rows: [{ nextVersion }] } = await client.query<{ nextVersion: number }>(
      'SELECT COALESCE(MAX(version), 0)::int + 1 AS "nextVersion" FROM loyalty_community_mission_rules WHERE campaign_key = $1',
      [campaignKey],
    );

    await client.query(
      'UPDATE loyalty_community_mission_rules SET active = false WHERE campaign_key = $1 AND active',
      [campaignKey],
    );
    const { rows: [{ id: ruleId }] } = await client.query<{ id: string }>(`
      INSERT INTO loyalty_community_mission_rules (
        campaign_key, version, title, time_zone,
        allow_member_create, member_reward_points, max_claims_limit, supplement_hours, ends_at, active
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, true)
      RETURNING id
    `, [
      campaignKey,
      nextVersion,
      title,
      timeZone,
      allowMemberCreate,
      memberRewardPoints,
      maxClaimsLimit,
      supplementHours,
      endsAt ? endsAt.toISOString() : null,
    ]);

    return this.insertOperationLog(client, {
      actor,
      scope: 'rule',
      targetKey: 'community-missions',
      targetTitle: `Nhiệm vụ cộng đồng · ${title}`,
      action: 'rule_published',
      previousVersion: prev?.version ?? null,
      newVersion: nextVersion,
      changedFields: [
        'title',
        'allowMemberCreate',
        'memberRewardPoints',
        'maxClaimsLimit',
        'supplementHours',
      ],
      note,
      snapshot: {
        ruleId,
        version: nextVersion,
        title,
        timeZone,
        allowMemberCreate,
        memberRewardPoints,
        maxClaimsLimit,
        supplementHours,
        endsAt: endsAt ? endsAt.toISOString() : null,
      },
    });
  }

  private async publishRewardEventsRule(
    client: PoolClient,
    actor: Account,
    raw: Record<string, unknown>,
    note: string,
  ) {
    const eventKey = raw.eventKey === undefined
      ? 'vong-quay-san-sale-mau'
      : (() => {
          const candidate = typeof raw.eventKey === 'string' ? raw.eventKey.trim().toLowerCase() : '';
          if (!campaignSlugPattern.test(candidate)) {
            throw new NotFoundException('Không tìm thấy sự kiện có thưởng.');
          }
          return candidate;
        })();

    const { rows: [currentEvent] } = await client.query<{
      key: string;
      title: string;
      approvalStatus: string;
      enabled: boolean;
      startsAt: Date | null;
      endsAt: Date | null;
    }>(`
      SELECT key, title, approval_status AS "approvalStatus", enabled,
        starts_at AS "startsAt", ends_at AS "endsAt"
      FROM loyalty_reward_events
      WHERE key = $1
      FOR UPDATE
    `, [eventKey]);

    if (!currentEvent) {
      throw new NotFoundException('Không tìm thấy sự kiện có thưởng.');
    }
    if (currentEvent.approvalStatus === 'pending_mechanism_check') {
      throw new ConflictException(
        'Cơ chế của Túi Thần Tài cần đối chiếu trước khi kích hoạt hoặc dùng thể lệ thật.',
      );
    }

    if (raw.enabled !== undefined && typeof raw.enabled !== 'boolean') {
      throw new BadRequestException('Trạng thái bật/tắt sự kiện không hợp lệ.');
    }
    const enabled = raw.enabled === undefined ? currentEvent.enabled : raw.enabled;
    const startsAt = raw.startsAt === undefined
      ? currentEvent.startsAt
      : parseOptionalInstant(raw.startsAt, 'Thời điểm bắt đầu kỳ');
    const endsAt = raw.endsAt === undefined
      ? currentEvent.endsAt
      : parseOptionalInstant(raw.endsAt, 'Thời điểm kết thúc kỳ');
    if (endsAt !== null && (startsAt === null || endsAt.getTime() <= startsAt.getTime())) {
      throw new BadRequestException('Thời điểm kết thúc kỳ phải sau thời điểm bắt đầu kỳ.');
    }

    const title = raw.title === undefined
      ? 'Thể lệ mẫu sự kiện có thưởng'
      : parseText(raw.title, 120, 'Tên thể lệ sự kiện');
    const timeZone = parseTimeZone(raw.timeZone ?? 'Asia/Ho_Chi_Minh');
    const turnsPerDay = parseIntRange(raw.turnsPerDay ?? 2, 1, 20, 'Số lượt chơi mỗi ngày');

    if (!Array.isArray(raw.outcomes) || raw.outcomes.length === 0 || raw.outcomes.length > 12) {
      throw new BadRequestException('Cần cấu hình từ 1 đến 12 kết quả thưởng trong thể lệ.');
    }
    const seenKeys = new Set<string>();
    const outcomes = raw.outcomes.map((item, idx) => {
      if (!item || typeof item !== 'object') {
        throw new BadRequestException('Kết quả thưởng không hợp lệ.');
      }
      const c = item as Record<string, unknown>;
      const key = typeof c.key === 'string' ? c.key.trim().toLowerCase() : '';
      if (!outcomeKeyPattern.test(key) || key === 'auto') {
        throw new BadRequestException('Mã kết quả thưởng không hợp lệ.');
      }
      if (seenKeys.has(key)) {
        throw new BadRequestException('Mã kết quả thưởng bị trùng trong cùng thể lệ.');
      }
      seenKeys.add(key);

      const label = parseText(c.label, 120, `Nhãn kết quả ${key}`);
      const rewardPoints = parseIntRange(c.rewardPoints, 0, maxPointsValue, `Điểm thưởng của ${label}`);
      const weight = parseIntRange(c.weight ?? 1, 1, 1000, `Trọng số của ${label}`);
      return { key, sortOrder: idx + 1, label, rewardPoints, weight };
    });

    await client.query(`
      UPDATE loyalty_reward_events
      SET enabled = $2, starts_at = $3, ends_at = $4
      WHERE key = $1
    `, [eventKey, enabled, startsAt, endsAt]);

    await client.query(
      'SELECT id FROM loyalty_reward_event_rules WHERE event_key = $1 FOR UPDATE',
      [eventKey],
    );
    const { rows: [prev] } = await client.query<{ version: number }>(
      'SELECT version FROM loyalty_reward_event_rules WHERE event_key = $1 AND active',
      [eventKey],
    );
    const { rows: [{ nextVersion }] } = await client.query<{ nextVersion: number }>(
      'SELECT COALESCE(MAX(version), 0)::int + 1 AS "nextVersion" FROM loyalty_reward_event_rules WHERE event_key = $1',
      [eventKey],
    );

    await client.query(
      'UPDATE loyalty_reward_event_rules SET active = false WHERE event_key = $1 AND active',
      [eventKey],
    );
    const { rows: [{ id: ruleId }] } = await client.query<{ id: string }>(`
      INSERT INTO loyalty_reward_event_rules (
        event_key, version, title, time_zone, turns_per_day, active
      )
      VALUES ($1, $2, $3, $4, $5, true)
      RETURNING id
    `, [eventKey, nextVersion, title, timeZone, turnsPerDay]);

    for (const outcome of outcomes) {
      await client.query(`
        INSERT INTO loyalty_reward_event_outcomes (
          rule_id, outcome_key, sort_order, label, reward_points, weight
        )
        VALUES ($1, $2, $3, $4, $5, $6)
      `, [ruleId, outcome.key, outcome.sortOrder, outcome.label, outcome.rewardPoints, outcome.weight]);
    }

    return this.insertOperationLog(client, {
      actor,
      scope: 'rule',
      targetKey: 'reward-events',
      targetTitle: `${currentEvent.title} · ${title}`,
      action: 'rule_published',
      previousVersion: prev?.version ?? null,
      newVersion: nextVersion,
      changedFields: ['enabled', 'title', 'turnsPerDay', 'outcomes'],
      note,
      snapshot: {
        eventKey,
        ruleId,
        version: nextVersion,
        enabled,
        title,
        timeZone,
        turnsPerDay,
        outcomes,
      },
    });
  }

  private async loadAllPrograms(connection: Connection) {
    const keys: ProgramKey[] = [
      'daily-missions',
      'friend-referrals',
      'deal-shares',
      'daily-checkin',
      'community-missions',
      'reward-events',
    ];
    return Promise.all(keys.map((key) => this.loadSingleProgram(connection, key)));
  }

  private async loadSingleProgram(connection: Connection, key: ProgramKey) {
    switch (key) {
      case 'daily-missions':
        return this.loadDailyMissionsProgram(connection);
      case 'friend-referrals':
        return this.loadReferralsProgram(connection);
      case 'deal-shares':
        return this.loadDealSharesProgram(connection);
      case 'daily-checkin':
        return this.loadDailyCheckInProgram(connection);
      case 'community-missions':
        return this.loadCommunityMissionsProgram(connection);
      case 'reward-events':
        return this.loadRewardEventsProgram(connection);
    }
  }

  private async loadDailyMissionsProgram(connection: Connection) {
    const { rows: rules } = await connection.query<{
      id: string;
      version: number;
      title: string;
      timeZone: string;
      endsAt: Date | null;
      active: boolean;
      createdAt: Date;
    }>(`
      SELECT id, version, title, time_zone AS "timeZone",
        ends_at AS "endsAt", active, created_at AS "createdAt"
      FROM loyalty_mission_rules
      WHERE campaign_key = 'daily-missions'
      ORDER BY version DESC
    `);
    const active = rules.find((r) => r.active) ?? rules[0];
    const { rows: missions } = await connection.query<{
      key: string;
      title: string;
      description: string;
      eventKind: string;
      targetCount: number;
      minOrderPoints: number;
      rewardPoints: number;
    }>(`
      SELECT mission_key AS key, title, description,
        event_kind AS "eventKind", target_count AS "targetCount",
        min_order_points AS "minOrderPoints", reward_points AS "rewardPoints"
      FROM loyalty_mission_definitions
      WHERE rule_id = $1
      ORDER BY sort_order ASC, mission_key ASC
    `, [active.id]);

    const { rows: participations } = await connection.query<{
      id: string;
      accountName: string;
      title: string;
      state: string;
      progressCount: number;
      targetCount: number;
      minOrderPoints: number;
      rewardPoints: number;
      ruleVersion: number;
      startedAt: Date;
    }>(`
      SELECT
        p.id,
        a.display_name AS "accountName",
        p.title,
        p.state,
        p.progress_count AS "progressCount",
        p.target_count AS "targetCount",
        p.min_order_points AS "minOrderPoints",
        p.reward_points AS "rewardPoints",
        p.rule_version AS "ruleVersion",
        p.started_at AS "startedAt"
      FROM loyalty_mission_participations p
      JOIN accounts a ON a.id = p.account_id
      WHERE p.campaign_key = 'daily-missions'
      ORDER BY p.started_at DESC, p.id DESC
      LIMIT 15
    `);

    return {
      key: 'daily-missions' as const,
      name: 'Nhiệm vụ hằng ngày',
      unitLabel: 'Lượt tham gia nhiệm vụ',
      activeRule: {
        id: active.id,
        version: active.version,
        title: active.title,
        timeZone: active.timeZone,
        endsAt: active.endsAt ? active.endsAt.toISOString() : null,
        missions,
      },
      versions: rules.map((r) => ({
        version: r.version,
        title: r.title,
        timeZone: r.timeZone,
        active: r.active,
        createdAt: r.createdAt.toISOString(),
      })),
      participations: participations.map((p) => ({
        id: p.id,
        accountName: p.accountName,
        label: p.title,
        status: p.state,
        progressLabel: `${p.progressCount}/${p.targetCount}`,
        rewardSummary:
          p.minOrderPoints > 0
            ? `+${p.rewardPoints} điểm (đơn >= ${p.minOrderPoints} điểm)`
            : `+${p.rewardPoints} điểm (${p.targetCount} lượt xem deal)`,
        ruleVersion: p.ruleVersion,
        activeRuleVersion: active.version,
        lockedToPreviousVersion: p.ruleVersion !== active.version,
        startedAt: p.startedAt.toISOString(),
      })),
    };
  }

  private async loadReferralsProgram(connection: Connection) {
    const { rows: rules } = await connection.query<{
      id: string;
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
      active: boolean;
      createdAt: Date;
    }>(`
      SELECT
        id, version, title, time_zone AS "timeZone",
        target_orders AS "targetOrders",
        min_order_points AS "minOrderPoints",
        completion_hours AS "completionHours",
        inviter_reward_points AS "inviterRewardPoints",
        invitee_reward_points AS "inviteeRewardPoints",
        max_referrals_per_inviter AS "maxReferralsPerInviter",
        ends_at AS "endsAt", active, created_at AS "createdAt"
      FROM loyalty_referral_rules
      WHERE campaign_key = 'friend-referrals'
      ORDER BY version DESC
    `);
    const active = rules.find((r) => r.active) ?? rules[0];

    const { rows: participations } = await connection.query<{
      id: string;
      inviterName: string;
      inviteeName: string;
      code: string;
      state: string;
      progressCount: number;
      targetOrders: number;
      minOrderPoints: number;
      inviterRewardPoints: number;
      inviteeRewardPoints: number;
      ruleVersion: number;
      attributedAt: Date;
    }>(`
      SELECT
        r.id,
        inviter.display_name AS "inviterName",
        invitee.display_name AS "inviteeName",
        r.code,
        r.state,
        r.progress_count AS "progressCount",
        r.target_orders AS "targetOrders",
        r.min_order_points AS "minOrderPoints",
        r.inviter_reward_points AS "inviterRewardPoints",
        r.invitee_reward_points AS "inviteeRewardPoints",
        r.rule_version AS "ruleVersion",
        r.attributed_at AS "attributedAt"
      FROM loyalty_referrals r
      JOIN accounts inviter ON inviter.id = r.inviter_id
      JOIN accounts invitee ON invitee.id = r.invitee_id
      WHERE r.campaign_key = 'friend-referrals'
      ORDER BY r.attributed_at DESC, r.referral_number DESC
      LIMIT 15
    `);

    return {
      key: 'friend-referrals' as const,
      name: 'Giới thiệu bạn bè',
      unitLabel: 'Lượt giới thiệu',
      activeRule: {
        id: active.id,
        version: active.version,
        title: active.title,
        timeZone: active.timeZone,
        targetOrders: active.targetOrders,
        minOrderPoints: active.minOrderPoints,
        completionHours: active.completionHours,
        inviterRewardPoints: active.inviterRewardPoints,
        inviteeRewardPoints: active.inviteeRewardPoints,
        maxReferralsPerInviter: active.maxReferralsPerInviter,
        endsAt: active.endsAt ? active.endsAt.toISOString() : null,
      },
      versions: rules.map((r) => ({
        version: r.version,
        title: r.title,
        timeZone: r.timeZone,
        active: r.active,
        createdAt: r.createdAt.toISOString(),
      })),
      participations: participations.map((p) => ({
        id: p.id,
        accountName: `${p.inviterName} → ${p.inviteeName}`,
        label: `Mã ${p.code}`,
        status: p.state,
        progressLabel: `${p.progressCount}/${p.targetOrders} đơn`,
        rewardSummary: `+${p.inviterRewardPoints}/+${p.inviteeRewardPoints} điểm (đơn >= ${p.minOrderPoints} điểm)`,
        ruleVersion: p.ruleVersion,
        activeRuleVersion: active.version,
        lockedToPreviousVersion: p.ruleVersion !== active.version,
        startedAt: p.attributedAt.toISOString(),
      })),
    };
  }

  private async loadDealSharesProgram(connection: Connection) {
    const campaignKey = 'bang-vang-dot-1';
    const { rows: [campaign] } = await connection.query<{
      key: string;
      title: string;
      description: string;
      enabled: boolean;
      endsAt: Date | null;
    }>(`
      SELECT key, title, description, enabled, ends_at AS "endsAt"
      FROM loyalty_deal_share_campaigns
      WHERE key = $1
    `, [campaignKey]);

    const { rows: rules } = await connection.query<{
      id: string;
      version: number;
      timeZone: string;
      minOrderPoints: number;
      sharerRewardPoints: number;
      attributionHours: number;
      maxRewardedOrdersPerSharer: number;
      active: boolean;
      createdAt: Date;
    }>(`
      SELECT
        id, version, time_zone AS "timeZone",
        min_order_points AS "minOrderPoints",
        sharer_reward_points AS "sharerRewardPoints",
        attribution_hours AS "attributionHours",
        max_rewarded_orders_per_sharer AS "maxRewardedOrdersPerSharer",
        active, created_at AS "createdAt"
      FROM loyalty_deal_share_rules
      WHERE campaign_key = $1
      ORDER BY version DESC
    `, [campaignKey]);
    const active = rules.find((r) => r.active) ?? rules[0];

    const { rows: participations } = await connection.query<{
      id: string;
      sharerName: string;
      openerName: string;
      offerTitle: string;
      linkCode: string;
      orderState: string | null;
      minOrderPoints: number;
      sharerRewardPoints: number;
      ruleVersion: number;
      openedAt: Date;
    }>(`
      SELECT
        o.id,
        sharer.display_name AS "sharerName",
        opener.display_name AS "openerName",
        off.title AS "offerTitle",
        l.code AS "linkCode",
        (
          SELECT dso.state
          FROM loyalty_deal_share_orders dso
          WHERE dso.open_id = o.id
          ORDER BY dso.created_at DESC
          LIMIT 1
        ) AS "orderState",
        o.min_order_points AS "minOrderPoints",
        o.sharer_reward_points AS "sharerRewardPoints",
        o.rule_version AS "ruleVersion",
        o.opened_at AS "openedAt"
      FROM loyalty_deal_share_opens o
      JOIN loyalty_deal_share_links l ON l.id = o.link_id
      JOIN accounts sharer ON sharer.id = o.sharer_id
      JOIN accounts opener ON opener.id = o.opener_id
      JOIN offers off ON off.id = o.offer_id
      WHERE o.campaign_key = $1
      ORDER BY o.opened_at DESC, o.open_number DESC
      LIMIT 15
    `, [campaignKey]);

    return {
      key: 'deal-shares' as const,
      name: 'Chia sẻ deal có thưởng',
      unitLabel: 'Lượt mở liên kết chia sẻ',
      activeRule: {
        id: active.id,
        campaignKey,
        version: active.version,
        title: campaign.title,
        description: campaign.description,
        enabled: campaign.enabled,
        timeZone: active.timeZone,
        minOrderPoints: active.minOrderPoints,
        sharerRewardPoints: active.sharerRewardPoints,
        attributionHours: active.attributionHours,
        maxRewardedOrdersPerSharer: active.maxRewardedOrdersPerSharer,
        endsAt: campaign.endsAt ? campaign.endsAt.toISOString() : null,
      },
      versions: rules.map((r) => ({
        version: r.version,
        title: `${campaign.title} · v${r.version}`,
        timeZone: r.timeZone,
        active: r.active,
        createdAt: r.createdAt.toISOString(),
      })),
      participations: participations.map((p) => ({
        id: p.id,
        accountName: `${p.sharerName} → ${p.openerName}`,
        label: `${p.offerTitle} (${p.linkCode})`,
        status: p.orderState ?? 'opened',
        progressLabel: p.orderState ?? 'Đã mở link',
        rewardSummary: `+${p.sharerRewardPoints} điểm (đơn >= ${p.minOrderPoints} điểm)`,
        ruleVersion: p.ruleVersion,
        activeRuleVersion: active.version,
        lockedToPreviousVersion: p.ruleVersion !== active.version,
        startedAt: p.openedAt.toISOString(),
      })),
    };
  }

  private async loadDailyCheckInProgram(connection: Connection) {
    const { rows: rules } = await connection.query<{
      id: string;
      version: number;
      title: string;
      timeZone: string;
      dailyPoints: number[];
      active: boolean;
      createdAt: Date;
    }>(`
      SELECT id, version, title, time_zone AS "timeZone",
        daily_points AS "dailyPoints", active, created_at AS "createdAt"
      FROM loyalty_checkin_rules
      WHERE campaign_key = 'daily-checkin'
      ORDER BY version DESC
    `);
    const active = rules.find((r) => r.active) ?? rules[0];

    const { rows: tiers } = await connection.query<{
      key: string;
      name: string;
      minPoints: number;
      bonusPoints: number;
      benefits: string;
    }>(`
      SELECT tier_key AS key, name, min_points AS "minPoints",
        bonus_points AS "bonusPoints", benefits
      FROM loyalty_rule_tiers
      WHERE rule_id = $1
      ORDER BY min_points ASC, tier_key ASC
    `, [active.id]);

    const { rows: participations } = await connection.query<{
      id: string;
      accountName: string;
      periodKey: string;
      dayNumber: number;
      tierName: string;
      basePoints: number;
      bonusPoints: number;
      totalPoints: number;
      ruleVersion: number;
      createdAt: Date;
    }>(`
      SELECT
        c.id,
        a.display_name AS "accountName",
        c.period_key AS "periodKey",
        c.day_number AS "dayNumber",
        c.tier_name AS "tierName",
        c.base_points AS "basePoints",
        c.bonus_points AS "bonusPoints",
        c.total_points AS "totalPoints",
        c.rule_version AS "ruleVersion",
        c.created_at AS "createdAt"
      FROM loyalty_checkins c
      JOIN accounts a ON a.id = c.account_id
      WHERE c.campaign_key = 'daily-checkin'
      ORDER BY c.created_at DESC
      LIMIT 15
    `);

    return {
      key: 'daily-checkin' as const,
      name: 'Điểm danh & Hạng thành viên',
      unitLabel: 'Lượt điểm danh đã nhận',
      activeRule: {
        id: active.id,
        version: active.version,
        title: active.title,
        timeZone: active.timeZone,
        dailyPoints: active.dailyPoints,
        tiers,
      },
      versions: rules.map((r) => ({
        version: r.version,
        title: r.title,
        timeZone: r.timeZone,
        active: r.active,
        createdAt: r.createdAt.toISOString(),
      })),
      participations: participations.map((p) => ({
        id: p.id,
        accountName: p.accountName,
        label: `Kỳ ${p.periodKey} · Ngày ${p.dayNumber}`,
        status: 'claimed',
        progressLabel: `Hạng ${p.tierName}`,
        rewardSummary: `+${p.totalPoints} điểm (${p.basePoints} + ${p.bonusPoints})`,
        ruleVersion: p.ruleVersion,
        activeRuleVersion: active.version,
        lockedToPreviousVersion: p.ruleVersion !== active.version,
        startedAt: p.createdAt.toISOString(),
      })),
    };
  }

  private async loadCommunityMissionsProgram(connection: Connection) {
    const { rows: rules } = await connection.query<{
      id: string;
      version: number;
      title: string;
      timeZone: string;
      allowMemberCreate: boolean;
      memberRewardPoints: number;
      maxClaimsLimit: number;
      supplementHours: number;
      endsAt: Date | null;
      active: boolean;
      createdAt: Date;
    }>(`
      SELECT
        id, version, title, time_zone AS "timeZone",
        allow_member_create AS "allowMemberCreate",
        member_reward_points AS "memberRewardPoints",
        max_claims_limit AS "maxClaimsLimit",
        supplement_hours AS "supplementHours",
        ends_at AS "endsAt", active, created_at AS "createdAt"
      FROM loyalty_community_mission_rules
      WHERE campaign_key = 'community-missions'
      ORDER BY version DESC
    `);
    const active = rules.find((r) => r.active) ?? rules[0];

    const { rows: participations } = await connection.query<{
      id: string;
      claimNumber: string;
      accountName: string;
      missionTitle: string;
      status: string;
      rewardPoints: number;
      ruleVersion: number;
      claimedAt: Date;
    }>(`
      SELECT
        c.id,
        c.claim_number::text AS "claimNumber",
        a.display_name AS "accountName",
        c.mission_title AS "missionTitle",
        c.status,
        c.reward_points AS "rewardPoints",
        c.rule_version AS "ruleVersion",
        c.claimed_at AS "claimedAt"
      FROM loyalty_community_mission_claims c
      JOIN accounts a ON a.id = c.account_id
      ORDER BY c.claimed_at DESC, c.claim_number DESC
      LIMIT 15
    `);

    return {
      key: 'community-missions' as const,
      name: 'Nhiệm vụ cộng đồng',
      unitLabel: 'Lượt nhận nhiệm vụ cộng đồng',
      activeRule: {
        id: active.id,
        version: active.version,
        title: active.title,
        timeZone: active.timeZone,
        allowMemberCreate: active.allowMemberCreate,
        memberRewardPoints: active.memberRewardPoints,
        maxClaimsLimit: active.maxClaimsLimit,
        supplementHours: active.supplementHours,
        endsAt: active.endsAt ? active.endsAt.toISOString() : null,
      },
      versions: rules.map((r) => ({
        version: r.version,
        title: r.title,
        timeZone: r.timeZone,
        active: r.active,
        createdAt: r.createdAt.toISOString(),
      })),
      participations: participations.map((p) => ({
        id: p.id,
        accountName: p.accountName,
        label: `HSNV-${p.claimNumber} · ${p.missionTitle}`,
        status: p.status,
        progressLabel: p.status,
        rewardSummary: `+${p.rewardPoints} điểm khóa lúc nhận`,
        ruleVersion: p.ruleVersion,
        activeRuleVersion: active.version,
        lockedToPreviousVersion: p.ruleVersion !== active.version,
        startedAt: p.claimedAt.toISOString(),
      })),
    };
  }

  private async loadRewardEventsProgram(connection: Connection) {
    const eventKey = 'vong-quay-san-sale-mau';
    const { rows: allEvents } = await connection.query<{
      key: string;
      title: string;
      gameKind: string;
      approvalStatus: string;
      mechanismNote: string;
      enabled: boolean;
      startsAt: Date | null;
      endsAt: Date | null;
    }>(`
      SELECT
        key, title, game_kind AS "gameKind",
        approval_status AS "approvalStatus",
        mechanism_note AS "mechanismNote",
        enabled, starts_at AS "startsAt", ends_at AS "endsAt"
      FROM loyalty_reward_events
      ORDER BY sort_order ASC, key ASC
    `);
    const targetEvent = allEvents.find((e) => e.key === eventKey) ?? allEvents[0];

    const { rows: rules } = await connection.query<{
      id: string;
      version: number;
      title: string;
      timeZone: string;
      turnsPerDay: number;
      active: boolean;
      createdAt: Date;
    }>(`
      SELECT id, version, title, time_zone AS "timeZone",
        turns_per_day AS "turnsPerDay", active, created_at AS "createdAt"
      FROM loyalty_reward_event_rules
      WHERE event_key = $1
      ORDER BY version DESC
    `, [eventKey]);
    const active = rules.find((r) => r.active) ?? rules[0];

    const { rows: outcomes } = await connection.query<{
      key: string;
      label: string;
      rewardPoints: number;
      weight: number;
    }>(`
      SELECT outcome_key AS key, label, reward_points AS "rewardPoints", weight
      FROM loyalty_reward_event_outcomes
      WHERE rule_id = $1
      ORDER BY sort_order ASC, outcome_key ASC
    `, [active.id]);

    const { rows: participations } = await connection.query<{
      id: string;
      playNumber: string;
      accountName: string;
      turnNumber: number;
      maxTurns: number;
      outcomeLabel: string;
      rewardPoints: number;
      ruleVersion: number;
      createdAt: Date;
    }>(`
      SELECT
        p.id,
        p.play_number::text AS "playNumber",
        a.display_name AS "accountName",
        p.turn_number AS "turnNumber",
        p.max_turns AS "maxTurns",
        p.outcome_label AS "outcomeLabel",
        p.reward_points AS "rewardPoints",
        p.rule_version AS "ruleVersion",
        p.created_at AS "createdAt"
      FROM loyalty_reward_event_plays p
      JOIN accounts a ON a.id = p.account_id
      WHERE p.event_key = $1
      ORDER BY p.created_at DESC, p.play_number DESC
      LIMIT 15
    `, [eventKey]);

    return {
      key: 'reward-events' as const,
      name: 'Sự kiện có thưởng (Mini-game)',
      unitLabel: 'Lượt chơi sự kiện',
      events: allEvents.map((e) => ({
        key: e.key,
        title: e.title,
        gameKind: e.gameKind,
        approvalStatus: e.approvalStatus,
        mechanismNote: e.mechanismNote,
        enabled: e.enabled,
      })),
      activeRule: {
        id: active.id,
        eventKey,
        eventTitle: targetEvent.title,
        enabled: targetEvent.enabled,
        startsAt: targetEvent.startsAt ? targetEvent.startsAt.toISOString() : null,
        endsAt: targetEvent.endsAt ? targetEvent.endsAt.toISOString() : null,
        version: active.version,
        title: active.title,
        timeZone: active.timeZone,
        turnsPerDay: active.turnsPerDay,
        outcomes,
      },
      versions: rules.map((r) => ({
        version: r.version,
        title: r.title,
        timeZone: r.timeZone,
        active: r.active,
        createdAt: r.createdAt.toISOString(),
      })),
      participations: participations.map((p) => ({
        id: p.id,
        accountName: p.accountName,
        label: `SKCT-${p.playNumber} · Lượt ${p.turnNumber}/${p.maxTurns}`,
        status: 'played',
        progressLabel: p.outcomeLabel,
        rewardSummary: `+${p.rewardPoints} điểm`,
        ruleVersion: p.ruleVersion,
        activeRuleVersion: active.version,
        lockedToPreviousVersion: p.ruleVersion !== active.version,
        startedAt: p.createdAt.toISOString(),
      })),
    };
  }

  private async loadActiveNotificationConfig(connection: Connection): Promise<NotificationConfigRow> {
    const { rows: [row] } = await connection.query<NotificationConfigRow>(`
      SELECT
        id,
        version,
        dispatch_enabled AS "dispatchEnabled",
        delivery_policy AS "deliveryPolicy",
        allowed_category_ids AS "allowedCategoryIds",
        title_prefix AS "titlePrefix",
        active,
        created_at AS "createdAt"
      FROM notification_dispatch_configs
      WHERE active
      LIMIT 1
    `);
    if (!row) {
      throw new NotFoundException('Chưa có cấu hình gửi thông báo đang hoạt động.');
    }
    return row;
  }

  private async loadNotificationWorkspace(connection: Connection) {
    const nowIso = this.clock.now().toISOString();
    const active = await this.loadActiveNotificationConfig(connection);

    const [versionsRes, categoriesRes, dealsRes, subscribersRes, dispatchesRes] =
      await Promise.all([
        connection.query<NotificationConfigRow>(`
          SELECT
            id,
            version,
            dispatch_enabled AS "dispatchEnabled",
            delivery_policy AS "deliveryPolicy",
            allowed_category_ids AS "allowedCategoryIds",
            title_prefix AS "titlePrefix",
            active,
            created_at AS "createdAt"
          FROM notification_dispatch_configs
          ORDER BY version DESC
          LIMIT 20
        `),
        connection.query<{ id: string; name: string }>(`
          SELECT id, name FROM categories ORDER BY sort_order ASC, id ASC
        `),
        connection.query<{
          id: string;
          title: string;
          categoryId: string;
          categoryName: string;
          marketplaceName: string;
          expired: boolean;
        }>(`
          SELECT
            o.id,
            o.title,
            o.category_id AS "categoryId",
            c.name AS "categoryName",
            m.name AS "marketplaceName",
            (o.expires_at <= $1::timestamptz) AS expired
          FROM offers o
          JOIN categories c ON c.id = o.category_id
          JOIN marketplaces m ON m.id = o.marketplace_id
          WHERE o.kind = 'deal'
            AND NOT o.hidden
            AND o.starts_at <= $1::timestamptz
            AND (o.hide_at IS NULL OR o.hide_at > $1::timestamptz)
          ORDER BY o.sort_order ASC, o.id ASC
        `, [nowIso]),
        connection.query<{
          accountId: string;
          displayName: string;
          enabled: boolean;
          level: 'all' | 'priority';
          followedCategories: { id: string; name: string }[];
          inboxCount: number;
        }>(`
          SELECT
            a.id AS "accountId",
            a.display_name AS "displayName",
            COALESCE(p.enabled, false) AS enabled,
            COALESCE(p.level, 'all') AS level,
            COALESCE((
              SELECT json_agg(
                json_build_object('id', c.id, 'name', c.name)
                ORDER BY c.sort_order ASC, c.id ASC
              )
              FROM category_follows cf
              JOIN categories c ON c.id = cf.category_id
              WHERE cf.account_id = a.id
            ), '[]'::json) AS "followedCategories",
            (
              SELECT COUNT(*)::int
              FROM deal_notifications dn
              WHERE dn.account_id = a.id
            ) AS "inboxCount"
          FROM accounts a
          LEFT JOIN deal_notification_preferences p ON p.account_id = a.id
          WHERE a.role = 'customer'
            AND a.auth_subject IN ('demo-a', 'demo-b', 'demo-c')
          ORDER BY a.auth_subject ASC
        `),
        connection.query<{
          id: string;
          dealId: string;
          title: string;
          rawTitle: string;
          categoryId: string;
          categoryName: string;
          priority: boolean;
          configVersion: number;
          suppressionReason: PushSuppressionReason | null;
          triggeredByRole: string;
          deliveredCount: number;
          occurredAt: Date;
        }>(`
          SELECT
            e.id,
            e.deal_id AS "dealId",
            e.title,
            e.raw_title AS "rawTitle",
            e.category_id AS "categoryId",
            e.category_name AS "categoryName",
            e.priority,
            e.config_version AS "configVersion",
            e.suppression_reason AS "suppressionReason",
            e.triggered_by_role AS "triggeredByRole",
            (
              SELECT COUNT(*)::int
              FROM deal_notifications dn
              WHERE dn.event_id = e.id
            ) AS "deliveredCount",
            e.occurred_at AS "occurredAt"
          FROM mock_deal_events e
          ORDER BY e.occurred_at DESC, e.id DESC
          LIMIT 15
        `),
      ]);

    return {
      config: serializeNotificationConfig(active),
      versions: versionsRes.rows.map(serializeNotificationConfig),
      categories: categoriesRes.rows,
      deals: dealsRes.rows,
      subscribers: subscribersRes.rows,
      recentDispatches: dispatchesRes.rows.map((row) => ({
        ...row,
        occurredAt: row.occurredAt.toISOString(),
      })),
    };
  }

  private async insertOperationLog(
    client: PoolClient,
    input: {
      actor: Account;
      scope: OperationScope;
      targetKey: string;
      targetTitle: string;
      action: OperationAction;
      previousVersion: number | null;
      newVersion: number;
      changedFields: string[];
      note: string;
      snapshot: Record<string, unknown>;
    },
  ) {
    const { rows: [row] } = await client.query<OperationLogRow>(`
      INSERT INTO admin_operation_logs (
        actor_id, actor_name, actor_role, scope, target_key, target_title,
        action, previous_version, new_version, changed_fields, note, snapshot
      )
      VALUES ($1, $2, 'operator', $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb)
      RETURNING
        id::text AS id,
        actor_id AS "actorId",
        actor_name AS "actorName",
        actor_role AS "actorRole",
        scope,
        target_key AS "targetKey",
        target_title AS "targetTitle",
        action,
        previous_version AS "previousVersion",
        new_version AS "newVersion",
        changed_fields AS "changedFields",
        note,
        snapshot,
        recorded_at AS "recordedAt"
    `, [
      input.actor.id,
      input.actor.displayName,
      input.scope,
      input.targetKey,
      input.targetTitle,
      input.action,
      input.previousVersion,
      input.newVersion,
      input.changedFields,
      input.note,
      JSON.stringify(input.snapshot),
    ]);
    return serializeLog(row);
  }

  private async queryLogs(
    connection: Connection,
    filters: { scope?: string; targetKey?: string; q?: string },
    limit: number,
  ) {
    const clauses: string[] = [];
    const params: unknown[] = [];

    if (filters.scope && filters.scope !== 'all') {
      if (filters.scope !== 'rule' && filters.scope !== 'notification') {
        throw new BadRequestException('Bộ lọc phạm vi nhật ký phải là all, rule hoặc notification.');
      }
      params.push(filters.scope);
      clauses.push(`scope = $${params.length}`);
    }
    if (filters.targetKey && filters.targetKey.trim() && filters.targetKey !== 'all') {
      params.push(filters.targetKey.trim());
      clauses.push(`target_key = $${params.length}`);
    }
    if (filters.q && filters.q.trim()) {
      params.push(`%${filters.q.trim()}%`);
      const placeholder = `$${params.length}`;
      clauses.push(`(
        target_title ILIKE ${placeholder}
        OR target_key ILIKE ${placeholder}
        OR actor_name ILIKE ${placeholder}
        OR note ILIKE ${placeholder}
        OR action ILIKE ${placeholder}
      )`);
    }

    params.push(limit);
    const whereClause = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const { rows } = await connection.query<OperationLogRow>(`
      SELECT
        id::text AS id,
        actor_id AS "actorId",
        actor_name AS "actorName",
        actor_role AS "actorRole",
        scope,
        target_key AS "targetKey",
        target_title AS "targetTitle",
        action,
        previous_version AS "previousVersion",
        new_version AS "newVersion",
        changed_fields AS "changedFields",
        note,
        snapshot,
        recorded_at AS "recordedAt"
      FROM admin_operation_logs
      ${whereClause}
      ORDER BY recorded_at DESC, id DESC
      LIMIT $${params.length}
    `, params);

    return rows.map(serializeLog);
  }
}
