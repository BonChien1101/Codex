import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { PoolClient } from 'pg';

import { Account } from '../auth/auth.service';
import { Database } from '../database';
import {
  isValidTimeZone,
  LoyaltyClock,
  parseExplicitIsoInstant,
} from '../loyalty/campaign-time';

export type SaleReminderState = 'scheduled' | 'delivered' | 'cancelled';
export type SaleReminderSource = 'ui' | 'assistant';

export interface SaleReminderRecord {
  id: string;
  offerId: string;
  offerTitle: string;
  marketplaceId: string;
  marketplaceName: string;
  triggerAt: string;
  timeZone: string;
  source: SaleReminderSource;
  state: SaleReminderState;
  createdAt: string;
  updatedAt: string;
}

interface SaleReminderRow {
  id: string;
  accountId: string;
  requestId: string;
  offerId: string;
  offerTitle: string;
  marketplaceId: string;
  marketplaceName: string;
  triggerAt: Date;
  timeZone: string;
  source: SaleReminderSource;
  state: SaleReminderState;
  createdAt: Date;
  updatedAt: Date;
}

interface SchedulableOfferRow {
  id: string;
  kind: 'deal' | 'voucher';
  title: string;
  marketplaceId: string;
  marketplaceName: string;
  hidden: boolean;
  notStarted: boolean;
  autoHidden: boolean;
  expired: boolean;
}

type Queryable = Pick<Database, 'query'> | PoolClient;

const reminderColumns = `
  id,
  account_id AS "accountId",
  request_id AS "requestId",
  offer_id AS "offerId",
  offer_title AS "offerTitle",
  marketplace_id AS "marketplaceId",
  marketplace_name AS "marketplaceName",
  trigger_at AS "triggerAt",
  time_zone AS "timeZone",
  source,
  state,
  created_at AS "createdAt",
  updated_at AS "updatedAt"
`;

function parseIdentifier(value: unknown, label: string, maxLength = 120): string {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (!trimmed || trimmed.length > maxLength || /\p{Cc}/u.test(trimmed)) {
    throw new BadRequestException(`${label} không hợp lệ.`);
  }
  return trimmed;
}

function parseTimeZoneOrDefault(value: unknown): string {
  if (value === undefined || value === null || value === '') {
    return 'Asia/Ho_Chi_Minh';
  }
  if (typeof value !== 'string' || !isValidTimeZone(value.trim())) {
    throw new BadRequestException('Múi giờ lịch nhắc không hợp lệ.');
  }
  return value.trim();
}

@Injectable()
export class SaleRemindersService {
  constructor(
    private readonly db: Database,
    private readonly clock: LoyaltyClock,
  ) {}

  assertMemberCanManageReminders(account: Account | null | undefined): asserts account is Account {
    if (!account) {
      throw new UnauthorizedException('Hãy đăng nhập tài khoản thành viên để đặt lịch nhắc săn sale.');
    }
    if (account.role !== 'customer') {
      throw new ForbiddenException(
        'Chỉ tài khoản thành viên mới có quyền đặt và quản lý lịch nhắc săn sale.',
      );
    }
  }

  async listReminders(account: Account) {
    this.assertMemberCanManageReminders(account);
    const { rows } = await this.db.query<SaleReminderRow>(
      `
        SELECT ${reminderColumns}
        FROM sale_reminders
        WHERE account_id = $1
          AND state <> 'cancelled'
        ORDER BY trigger_at ASC, created_at ASC
      `,
      [account.id],
    );
    return {
      reminders: rows.map((row) => this.toRecord(row)),
    };
  }

  async findByIdForAccount(
    accountId: string,
    reminderId: string,
    connection: Queryable = this.db,
  ): Promise<SaleReminderRecord | null> {
    const { rows: [row] } = await connection.query<SaleReminderRow>(
      `
        SELECT ${reminderColumns}
        FROM sale_reminders
        WHERE id = $1 AND account_id = $2
      `,
      [reminderId, accountId],
    );
    return row ? this.toRecord(row) : null;
  }

  async scheduleReminder(
    account: Account,
    input: {
      requestId: unknown;
      offerId: unknown;
      triggerAt: unknown;
      timeZone?: unknown;
      source?: SaleReminderSource;
    },
    connection: Queryable = this.db,
  ): Promise<{ reminder: SaleReminderRecord; replayed: boolean }> {
    this.assertMemberCanManageReminders(account);

    const requestId = parseIdentifier(input.requestId, 'Khóa yêu cầu lịch nhắc');
    const offerId = parseIdentifier(input.offerId, 'Mã ưu đãi');
    const triggerDate =
      input.triggerAt instanceof Date
        ? input.triggerAt
        : parseExplicitIsoInstant(input.triggerAt, 'Thời điểm nhắc giờ sale');
    const timeZone = parseTimeZoneOrDefault(input.timeZone);
    const source: SaleReminderSource = input.source === 'assistant' ? 'assistant' : 'ui';

    const { rows: [existingByRequest] } = await connection.query<SaleReminderRow>(
      `
        SELECT ${reminderColumns}
        FROM sale_reminders
        WHERE account_id = $1 AND request_id = $2
      `,
      [account.id, requestId],
    );
    if (existingByRequest) {
      if (
        existingByRequest.offerId !== offerId ||
        existingByRequest.triggerAt.getTime() !== triggerDate.getTime()
      ) {
        throw new ConflictException('Khóa yêu cầu đặt lịch nhắc đã được dùng cho nội dung khác.');
      }
      return { reminder: this.toRecord(existingByRequest), replayed: true };
    }

    const now = this.clock.now();
    const offer = await this.requireSchedulableDeal(offerId, now, connection);

    if (triggerDate.getTime() <= now.getTime()) {
      if (source === 'assistant') {
        throw new ConflictException(
          'Thời điểm nhắc giờ sale đã qua. Hãy tạo đề xuất mới với thời điểm trong tương lai.',
        );
      }
      throw new BadRequestException('Thời điểm nhắc giờ sale phải nằm trong tương lai.');
    }

    const { rows: [existingActiveSlot] } = await connection.query<SaleReminderRow>(
      `
        SELECT ${reminderColumns}
        FROM sale_reminders
        WHERE account_id = $1
          AND offer_id = $2
          AND trigger_at = $3::timestamptz
          AND state = 'scheduled'
        LIMIT 1
      `,
      [account.id, offer.id, triggerDate.toISOString()],
    );
    if (existingActiveSlot) {
      return { reminder: this.toRecord(existingActiveSlot), replayed: true };
    }

    const nowIso = now.toISOString();
    const { rows: [inserted] } = await connection.query<SaleReminderRow>(
      `
        INSERT INTO sale_reminders (
          account_id,
          request_id,
          offer_id,
          offer_title,
          marketplace_id,
          marketplace_name,
          trigger_at,
          time_zone,
          source,
          state,
          created_at,
          updated_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7::timestamptz, $8, $9, 'scheduled', $10::timestamptz, $10::timestamptz)
        ON CONFLICT DO NOTHING
        RETURNING ${reminderColumns}
      `,
      [
        account.id,
        requestId,
        offer.id,
        offer.title,
        offer.marketplaceId,
        offer.marketplaceName,
        triggerDate.toISOString(),
        timeZone,
        source,
        nowIso,
      ],
    );

    if (inserted) {
      return { reminder: this.toRecord(inserted), replayed: false };
    }

    const { rows: [raced] } = await connection.query<SaleReminderRow>(
      `
        SELECT ${reminderColumns}
        FROM sale_reminders
        WHERE account_id = $1
          AND (
            request_id = $2
            OR (offer_id = $3 AND trigger_at = $4::timestamptz AND state = 'scheduled')
          )
        ORDER BY (request_id = $2) DESC, created_at ASC
        LIMIT 1
      `,
      [account.id, requestId, offer.id, triggerDate.toISOString()],
    );
    if (!raced) {
      throw new ConflictException('Không thể lưu lịch nhắc do xung đột trạng thái.');
    }
    return { reminder: this.toRecord(raced), replayed: true };
  }

  async updateReminder(
    account: Account,
    reminderId: string,
    input: {
      offerId?: unknown;
      triggerAt?: unknown;
      timeZone?: unknown;
    },
  ): Promise<{ reminder: SaleReminderRecord }> {
    this.assertMemberCanManageReminders(account);

    const { rows: [current] } = await this.db.query<SaleReminderRow>(
      `
        SELECT ${reminderColumns}
        FROM sale_reminders
        WHERE id = $1 AND account_id = $2
      `,
      [reminderId, account.id],
    );
    if (!current || current.state !== 'scheduled') {
      throw new NotFoundException('Không tìm thấy lịch nhắc đang chờ để chỉnh sửa.');
    }

    const now = this.clock.now();
    const offerId =
      input.offerId !== undefined
        ? parseIdentifier(input.offerId, 'Mã ưu đãi')
        : current.offerId;
    const triggerDate =
      input.triggerAt !== undefined
        ? parseExplicitIsoInstant(input.triggerAt, 'Thời điểm nhắc giờ sale')
        : current.triggerAt;
    const timeZone =
      input.timeZone !== undefined
        ? parseTimeZoneOrDefault(input.timeZone)
        : current.timeZone;

    if (triggerDate.getTime() <= now.getTime()) {
      throw new BadRequestException('Thời điểm nhắc giờ sale phải nằm trong tương lai.');
    }

    const offer = await this.requireSchedulableDeal(offerId, now, this.db);

    const { rows: [duplicateSlot] } = await this.db.query<SaleReminderRow>(
      `
        SELECT ${reminderColumns}
        FROM sale_reminders
        WHERE account_id = $1
          AND offer_id = $2
          AND trigger_at = $3::timestamptz
          AND state = 'scheduled'
          AND id <> $4
        LIMIT 1
      `,
      [account.id, offer.id, triggerDate.toISOString(), reminderId],
    );
    if (duplicateSlot) {
      await this.db.query(
        `
          UPDATE sale_reminders
          SET state = 'cancelled', updated_at = $3::timestamptz
          WHERE id = $1 AND account_id = $2
        `,
        [reminderId, account.id, now.toISOString()],
      );
      return { reminder: this.toRecord(duplicateSlot) };
    }

    const { rows: [updated] } = await this.db.query<SaleReminderRow>(
      `
        UPDATE sale_reminders
        SET
          offer_id = $3,
          offer_title = $4,
          marketplace_id = $5,
          marketplace_name = $6,
          trigger_at = $7::timestamptz,
          time_zone = $8,
          updated_at = $9::timestamptz
        WHERE id = $1 AND account_id = $2 AND state = 'scheduled'
        RETURNING ${reminderColumns}
      `,
      [
        reminderId,
        account.id,
        offer.id,
        offer.title,
        offer.marketplaceId,
        offer.marketplaceName,
        triggerDate.toISOString(),
        timeZone,
        now.toISOString(),
      ],
    );
    if (!updated) {
      throw new NotFoundException('Không tìm thấy lịch nhắc đang chờ để chỉnh sửa.');
    }
    return { reminder: this.toRecord(updated) };
  }

  async cancelReminder(account: Account, reminderId: string): Promise<void> {
    this.assertMemberCanManageReminders(account);
    const nowIso = this.clock.now().toISOString();
    const result = await this.db.query(
      `
        UPDATE sale_reminders
        SET state = 'cancelled', updated_at = $3::timestamptz
        WHERE id = $1 AND account_id = $2 AND state = 'scheduled'
      `,
      [reminderId, account.id, nowIso],
    );
    if (result.rowCount === 0) {
      throw new NotFoundException('Không tìm thấy lịch nhắc đang chờ để hủy.');
    }
  }

  private async requireSchedulableDeal(
    offerId: string,
    now: Date,
    connection: Queryable,
  ): Promise<SchedulableOfferRow> {
    const nowIso = now.toISOString();
    const { rows: [offer] } = await connection.query<SchedulableOfferRow>(
      `
        SELECT
          o.id,
          o.kind,
          o.title,
          o.marketplace_id AS "marketplaceId",
          m.name AS "marketplaceName",
          o.hidden,
          o.starts_at > $2::timestamptz AS "notStarted",
          (o.hide_at IS NOT NULL AND o.hide_at <= $2::timestamptz) AS "autoHidden",
          o.expires_at <= $2::timestamptz AS expired
        FROM offers o
        JOIN marketplaces m ON m.id = o.marketplace_id
        WHERE o.id = $1
      `,
      [offerId, nowIso],
    );
    if (!offer) {
      throw new NotFoundException('Không tìm thấy ưu đãi này.');
    }
    if (offer.hidden || offer.notStarted || offer.autoHidden) {
      throw new ConflictException(
        'Ưu đãi hiện không còn hiển thị công khai nên không thể đặt lịch nhắc.',
      );
    }
    if (offer.kind !== 'deal') {
      throw new BadRequestException('Chỉ hỗ trợ đặt lịch nhắc giờ sale cho ưu đãi dạng deal.');
    }
    if (offer.expired) {
      throw new ConflictException('Ưu đãi đã hết hạn nên không thể đặt lịch nhắc.');
    }
    return offer;
  }

  private toRecord(row: SaleReminderRow): SaleReminderRecord {
    return {
      id: row.id,
      offerId: row.offerId,
      offerTitle: row.offerTitle,
      marketplaceId: row.marketplaceId,
      marketplaceName: row.marketplaceName,
      triggerAt: row.triggerAt.toISOString(),
      timeZone: row.timeZone,
      source: row.source,
      state: row.state,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}

