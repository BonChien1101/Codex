import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';

import { Database } from '../database';

interface NotificationSettings {
  enabled: boolean;
  level: 'all' | 'priority';
  categories: { id: string; name: string; followed: boolean }[];
}

@Injectable()
export class NotificationsService {
  constructor(private readonly db: Database) {}

  async settings(accountId: string, connection: Pick<Database, 'query'> = this.db) {
    const { rows: [settings] } = await connection.query<NotificationSettings>(`
      SELECT COALESCE(preferences.enabled, false) AS enabled,
        COALESCE(preferences.level, 'all') AS level,
        ARRAY(SELECT row_to_json(category) FROM (
          SELECT c.id, c.name, follows.account_id IS NOT NULL AS followed
          FROM categories c LEFT JOIN category_follows follows
            ON follows.category_id = c.id AND follows.account_id = $1
          ORDER BY c.sort_order, c.id
        ) category) AS categories
      FROM (VALUES ($1::uuid)) AS account(id)
      LEFT JOIN deal_notification_preferences preferences ON preferences.account_id = account.id
    `, [accountId]);
    return settings;
  }

  async saveSettings(accountId: string, enabled: unknown, level: unknown, categoryIds: unknown) {
    if (
      typeof enabled !== 'boolean' || (level !== 'all' && level !== 'priority') ||
      !Array.isArray(categoryIds) || categoryIds.some((id: unknown) =>
        typeof id !== 'string' || !id || id.includes('\0')) ||
      new Set(categoryIds).size !== categoryIds.length
    ) {
      throw new BadRequestException('Invalid notification settings.');
    }

    const connection = await this.db.connect();
    try {
      await connection.query('BEGIN');
      await connection.query(`
        INSERT INTO deal_notification_preferences (account_id, enabled, level) VALUES ($1, $2, $3)
        ON CONFLICT (account_id) DO UPDATE SET enabled = EXCLUDED.enabled, level = EXCLUDED.level
      `, [accountId, enabled, level]);
      await connection.query(`
        DELETE FROM category_follows WHERE account_id = $1 AND NOT (category_id = ANY($2::text[]))
      `, [accountId, categoryIds]);
      const result = await connection.query(`
        INSERT INTO category_follows (account_id, category_id)
        SELECT $1, id FROM categories WHERE id = ANY($2::text[])
        ON CONFLICT (account_id, category_id) DO UPDATE SET category_id = EXCLUDED.category_id
      `, [accountId, categoryIds]);
      if (result.rowCount !== categoryIds.length) {
        throw new BadRequestException('Unknown category.');
      }
      const saved = await this.settings(accountId, connection);
      await connection.query('COMMIT');
      return saved;
    } catch (error) {
      await connection.query('ROLLBACK');
      throw error;
    } finally {
      connection.release();
    }
  }

  async inbox(accountId: string) {
    const { rows } = await this.db.query(`
      SELECT event.id, event.deal_id AS "dealId", event.title, event.category_name AS "categoryName",
        event.priority, event.config_version AS "configVersion",
        event.occurred_at AS "occurredAt", n.read_at AS "readAt"
      FROM deal_notifications n JOIN mock_deal_events event ON event.id = n.event_id
      WHERE n.account_id = $1 ORDER BY event.occurred_at DESC, event.id DESC
    `, [accountId]);
    return { notifications: rows };
  }

  async markRead(accountId: string, id: string) {
    const result = await this.db.query(`
      UPDATE deal_notifications SET read_at = COALESCE(read_at, CURRENT_TIMESTAMP)
      WHERE account_id = $1 AND event_id = $2
    `, [accountId, id]);
    if (result.rowCount === 0) throw new NotFoundException('Notification not found.');
  }
}
