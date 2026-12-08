import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';

import { Database } from '../database';
import { LoyaltyClock } from '../loyalty/campaign-time';

export type PushDeliveryPolicy = 'respect_member_level' | 'priority_only';
export type PushSuppressionReason =
  | 'dispatch_disabled'
  | 'non_priority_filtered'
  | 'category_filtered';

export interface PushDispatchVerification {
  outcome: 'published' | 'duplicate';
  eventId: string;
  dealId: string;
  dealTitle: string;
  formattedTitle: string;
  categoryId: string;
  categoryName: string;
  priority: boolean;
  configVersion: number;
  suppressionReason: PushSuppressionReason | null;
  occurredAt: string;
  deliveredCount: number;
  recipients: {
    accountId: string;
    displayName: string;
    optedIn: boolean;
    alertLevel: 'all' | 'priority';
    followsCategory: boolean;
    delivered: boolean;
    reason: string;
  }[];
}

type Connection = Pool | PoolClient | Database;

interface PublishedEventRow {
  title: string;
  rawTitle: string;
  categoryId: string;
  categoryName: string;
  configVersion: number;
  suppressionReason: PushSuppressionReason | null;
  occurredAt: Date;
  deliveredCount: number;
  deliveredAccountIds: string[];
  delivered: boolean;
}

interface PreviousEventRow {
  dealId: string;
  title: string;
  rawTitle: string;
  categoryId: string;
  categoryName: string;
  priority: boolean;
  configVersion: number;
  suppressionReason: PushSuppressionReason | null;
  occurredAt: Date;
}

@Injectable()
export class MockPushProvider {
  constructor(
    private readonly db: Database,
    private readonly clock: LoyaltyClock,
  ) {}

  async publish(accountId: string, eventId: string, dealId: string, priority: boolean) {
    const result = await this.executeDispatch(this.db, {
      actorAccountId: accountId,
      triggeredByRole: 'customer',
      eventId,
      dealId,
      priority,
    });
    if (result.outcome === 'duplicate') {
      return { outcome: 'duplicate' as const, delivery: null };
    }
    const delivery = result.event.delivered
      ? { id: eventId, title: result.event.title }
      : null;
    if (result.event.suppressionReason) {
      return {
        outcome: 'published' as const,
        delivery,
        suppressionReason: result.event.suppressionReason,
      };
    }
    return { outcome: 'published' as const, delivery };
  }

  async verifyAdminDispatch(
    connection: Connection,
    actorAccountId: string,
    eventId: string,
    dealId: string,
    priority: boolean,
  ): Promise<PushDispatchVerification> {
    const result = await this.executeDispatch(connection, {
      actorAccountId,
      triggeredByRole: 'operator',
      eventId,
      dealId,
      priority,
    });

    const meta = result.outcome === 'published'
      ? {
          title: result.event.title,
          rawTitle: result.event.rawTitle,
          categoryId: result.event.categoryId,
          categoryName: result.event.categoryName,
          configVersion: result.event.configVersion,
          suppressionReason: result.event.suppressionReason,
          occurredAt: result.event.occurredAt,
        }
      : {
          title: result.previous.title,
          rawTitle: result.previous.rawTitle,
          categoryId: result.previous.categoryId,
          categoryName: result.previous.categoryName,
          configVersion: result.previous.configVersion,
          suppressionReason: result.previous.suppressionReason,
          occurredAt: result.previous.occurredAt,
        };

    const { rows: subscriberRows } = await connection.query<{
      accountId: string;
      displayName: string;
      optedIn: boolean;
      alertLevel: 'all' | 'priority';
      followsCategory: boolean;
      delivered: boolean;
    }>(`
      SELECT
        a.id AS "accountId",
        a.display_name AS "displayName",
        COALESCE(p.enabled, false) AS "optedIn",
        COALESCE(p.level, 'all') AS "alertLevel",
        (cf.account_id IS NOT NULL) AS "followsCategory",
        (dn.account_id IS NOT NULL) AS delivered
      FROM accounts a
      LEFT JOIN deal_notification_preferences p ON p.account_id = a.id
      LEFT JOIN category_follows cf ON cf.account_id = a.id AND cf.category_id = $2
      LEFT JOIN deal_notifications dn ON dn.account_id = a.id AND dn.event_id = $1
      WHERE a.role = 'customer'
        AND a.auth_subject IN ('demo-a', 'demo-b', 'demo-c')
      ORDER BY a.auth_subject ASC
    `, [eventId, meta.categoryId]);

    const { rows: [{ totalDelivered }] } = await connection.query<{ totalDelivered: number }>(`
      SELECT COUNT(*)::int AS "totalDelivered"
      FROM deal_notifications
      WHERE event_id = $1
    `, [eventId]);

    const recipients = subscriberRows.map((row) => {
      let reason = 'Đã giao vào Hộp thông báo.';
      if (!row.delivered) {
        if (meta.suppressionReason === 'dispatch_disabled') {
          reason = 'Chặn bởi công tắc tạm tắt gửi thông báo toàn cục.';
        } else if (meta.suppressionReason === 'non_priority_filtered') {
          reason = 'Chặn bởi chính sách quản trị chỉ phát deal nổi bật.';
        } else if (meta.suppressionReason === 'category_filtered') {
          reason = `Chặn vì danh mục ${meta.categoryName} đang tắt trong cấu hình quản trị.`;
        } else if (!row.optedIn) {
          reason = 'Tài khoản đang tắt nhận thông báo Deal Feed.';
        } else if (!row.followsCategory) {
          reason = `Tài khoản chưa theo dõi danh mục ${meta.categoryName}.`;
        } else if (row.alertLevel === 'priority' && !priority) {
          reason = 'Tài khoản chỉ nhận thông báo deal nổi bật.';
        } else {
          reason = 'Không khớp điều kiện tại thời điểm phát sự kiện.';
        }
      }
      return { ...row, reason };
    });

    return {
      outcome: result.outcome,
      eventId,
      dealId,
      dealTitle: meta.rawTitle,
      formattedTitle: meta.title,
      categoryId: meta.categoryId,
      categoryName: meta.categoryName,
      priority,
      configVersion: meta.configVersion,
      suppressionReason: meta.suppressionReason,
      occurredAt: meta.occurredAt.toISOString(),
      deliveredCount: totalDelivered,
      recipients,
    };
  }

  private async executeDispatch(
    connection: Connection,
    params: {
      actorAccountId: string;
      triggeredByRole: 'customer' | 'operator';
      eventId: string;
      dealId: string;
      priority: boolean;
    },
  ): Promise<
    | { outcome: 'published'; event: PublishedEventRow }
    | { outcome: 'duplicate'; previous: PreviousEventRow }
  > {
    const nowIso = this.clock.now().toISOString();
    const { rows: [event] } = await connection.query<PublishedEventRow>(`
      WITH cfg AS (
        SELECT
          COALESCE((SELECT version FROM notification_dispatch_configs WHERE active LIMIT 1), 1)::int AS version,
          COALESCE((SELECT dispatch_enabled FROM notification_dispatch_configs WHERE active LIMIT 1), true) AS dispatch_enabled,
          COALESCE((SELECT delivery_policy FROM notification_dispatch_configs WHERE active LIMIT 1), 'respect_member_level') AS delivery_policy,
          COALESCE(
            (SELECT allowed_category_ids FROM notification_dispatch_configs WHERE active LIMIT 1),
            ARRAY['home', 'tech', 'beauty', 'fashion']::text[]
          ) AS allowed_category_ids,
          COALESCE((SELECT title_prefix FROM notification_dispatch_configs WHERE active LIMIT 1), '') AS title_prefix
      ), deal AS (
        SELECT
          o.id,
          o.title AS raw_title,
          CASE
            WHEN cfg.title_prefix <> '' THEN cfg.title_prefix || ' ' || o.title
            ELSE o.title
          END AS formatted_title,
          o.category_id,
          c.name AS category_name,
          o.expires_at,
          cfg.version AS config_version,
          CASE
            WHEN NOT cfg.dispatch_enabled THEN 'dispatch_disabled'
            WHEN cfg.delivery_policy = 'priority_only' AND NOT $3 THEN 'non_priority_filtered'
            WHEN NOT (o.category_id = ANY(cfg.allowed_category_ids)) THEN 'category_filtered'
            ELSE NULL
          END AS suppression_reason
        FROM offers o
        JOIN categories c ON c.id = o.category_id
        CROSS JOIN cfg
        WHERE o.id = $2 AND o.kind = 'deal'
          AND NOT o.hidden
          AND o.starts_at <= $5::timestamptz
          AND (o.hide_at IS NULL OR o.hide_at > $5::timestamptz)
      ), event AS (
        INSERT INTO mock_deal_events (
          id, deal_id, title, raw_title, category_id, category_name,
          priority, config_version, suppression_reason, triggered_by_role, occurred_at
        )
        SELECT
          $1, id, formatted_title, raw_title, category_id, category_name,
          $3, config_version, suppression_reason, $6,
          LEAST($5::timestamptz, expires_at - INTERVAL '1 second')
        FROM deal
        ON CONFLICT (id) DO NOTHING
        RETURNING id, title, raw_title, category_id, category_name, config_version, suppression_reason, occurred_at
      ), delivered AS (
        INSERT INTO deal_notifications (account_id, event_id)
        SELECT follows.account_id, event.id
        FROM event
        JOIN category_follows follows ON follows.category_id = event.category_id
        JOIN deal_notification_preferences preferences ON preferences.account_id = follows.account_id
        WHERE event.suppression_reason IS NULL
          AND preferences.enabled
          AND (preferences.level = 'all' OR $3)
        RETURNING account_id
      )
      SELECT
        event.title,
        event.raw_title AS "rawTitle",
        event.category_id AS "categoryId",
        event.category_name AS "categoryName",
        event.config_version AS "configVersion",
        event.suppression_reason AS "suppressionReason",
        event.occurred_at AS "occurredAt",
        (SELECT COUNT(*)::int FROM delivered) AS "deliveredCount",
        COALESCE(ARRAY(SELECT account_id FROM delivered), ARRAY[]::uuid[]) AS "deliveredAccountIds",
        EXISTS (SELECT 1 FROM delivered WHERE account_id = $4) AS delivered
      FROM event
    `, [
      params.eventId,
      params.dealId,
      params.priority,
      params.actorAccountId,
      nowIso,
      params.triggeredByRole,
    ]);

    if (event) {
      return { outcome: 'published', event };
    }

    const { rows: [previous] } = await connection.query<PreviousEventRow>(`
      SELECT
        deal_id AS "dealId",
        title,
        raw_title AS "rawTitle",
        category_id AS "categoryId",
        category_name AS "categoryName",
        priority,
        config_version AS "configVersion",
        suppression_reason AS "suppressionReason",
        occurred_at AS "occurredAt"
      FROM mock_deal_events
      WHERE id = $1
    `, [params.eventId]);
    if (!previous) throw new NotFoundException('Deal not found.');
    if (previous.dealId !== params.dealId || previous.priority !== params.priority) {
      throw new ConflictException('Event ID has already been used for another payload.');
    }
    return { outcome: 'duplicate', previous };
  }
}
