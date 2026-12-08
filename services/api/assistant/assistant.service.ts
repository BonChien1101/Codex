import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';

import { bearerToken } from '../auth/auth.controller';
import { Account, AuthService } from '../auth/auth.service';
import { Database } from '../database';
import {
  isValidTimeZone,
  LoyaltyClock,
  parseExplicitIsoInstant,
} from '../loyalty/campaign-time';
import {
  SaleReminderRecord,
  SaleRemindersService,
} from '../notifications/sale-reminders.service';
import {
  AssistantActionProposalDraft,
  AssistantCatalogOffer,
  AssistantCatalogSnapshot,
  MockAiProvider,
} from './mock-ai-provider';

const PROPOSAL_TTL_MS = 5 * 60 * 1000;

export type ActionProposalStatus = 'pending' | 'confirmed' | 'cancelled' | 'expired';

export interface AssistantActionProposalView {
  id: string;
  kind: 'schedule_sale_reminder';
  status: ActionProposalStatus;
  offerId: string;
  offerTitle: string;
  marketplaceId: string;
  marketplaceName: string;
  priceVnd: number | null;
  valueLabel: string;
  triggerAt: string;
  timeZone: string;
  triggerLabel: string;
  reasonLabel: string;
  requiresAccount: true;
  boundToAccount: boolean;
  createdAt: string;
  expiresAt: string;
  confirmedAt: string | null;
  cancelledAt: string | null;
  reminder: SaleReminderRecord | null;
}

interface OfferRow {
  id: string;
  kind: 'deal' | 'voucher';
  title: string;
  description: string;
  marketplaceId: string;
  marketplaceName: string;
  categoryId: string;
  categoryName: string;
  priceVnd: number | null;
  voucherCode: string | null;
  terms: string | null;
  expired: boolean;
  sortOrder: number;
}

interface ProposalRow {
  id: string;
  actionKind: 'schedule_sale_reminder';
  ownerAccountId: string | null;
  question: string;
  offerId: string;
  offerTitle: string;
  marketplaceId: string;
  marketplaceName: string;
  priceVnd: number | null;
  valueLabel: string;
  triggerAt: Date;
  timeZone: string;
  triggerLabel: string;
  reasonLabel: string;
  status: ActionProposalStatus;
  reminderId: string | null;
  createdAt: Date;
  expiresAt: Date;
  confirmedAt: Date | null;
  cancelledAt: Date | null;
  updatedAt: Date;
}

const proposalColumns = `
  id,
  action_kind AS "actionKind",
  owner_account_id AS "ownerAccountId",
  question,
  offer_id AS "offerId",
  offer_title AS "offerTitle",
  marketplace_id AS "marketplaceId",
  marketplace_name AS "marketplaceName",
  price_vnd AS "priceVnd",
  value_label AS "valueLabel",
  trigger_at AS "triggerAt",
  time_zone AS "timeZone",
  trigger_label AS "triggerLabel",
  reason_label AS "reasonLabel",
  status,
  reminder_id AS "reminderId",
  created_at AS "createdAt",
  expires_at AS "expiresAt",
  confirmed_at AS "confirmedAt",
  cancelled_at AS "cancelledAt",
  updated_at AS "updatedAt"
`;

function parseQuestion(value: unknown): string {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (!trimmed || trimmed.length > 300 || /\p{Cc}/u.test(trimmed)) {
    throw new BadRequestException('Câu hỏi phải có từ 1 đến 300 ký tự hợp lệ.');
  }
  return trimmed;
}

function parseOptionalTimeZone(value: unknown): string {
  if (value === undefined || value === null || value === '') {
    return 'Asia/Ho_Chi_Minh';
  }
  if (typeof value !== 'string' || !isValidTimeZone(value.trim())) {
    throw new BadRequestException('Múi giờ không hợp lệ.');
  }
  return value.trim();
}

@Injectable()
export class AssistantService {
  constructor(
    private readonly db: Database,
    private readonly clock: LoyaltyClock,
    private readonly provider: MockAiProvider,
    private readonly saleReminders: SaleRemindersService,
    @Optional() private readonly auth?: AuthService,
  ) {}

  getOverview() {
    return {
      provider: this.provider.info,
      presetQuestions: this.provider.presetQuestions,
      actionPresets: this.provider.actionPresets,
      guides: this.provider.guides.map((guide) => ({
        id: guide.id,
        title: guide.title,
        category: guide.category,
        summary: guide.summary,
        route: `/assistant/guides/${encodeURIComponent(guide.id)}`,
        primaryAction: guide.primaryAction,
        secondaryAction: guide.secondaryAction,
      })),
    };
  }

  getGuide(id: string) {
    const trimmed = typeof id === 'string' ? id.trim() : '';
    const guide = this.provider.getGuide(trimmed);
    if (!guide) {
      throw new NotFoundException('Không tìm thấy bài hướng dẫn này.');
    }
    return {
      id: guide.id,
      title: guide.title,
      category: guide.category,
      summary: guide.summary,
      steps: guide.steps,
      notes: guide.notes,
      primaryAction: guide.primaryAction,
      secondaryAction: guide.secondaryAction,
    };
  }

  async ask(
    body: { question?: unknown; timeZone?: unknown; clientNow?: unknown },
    authorization?: string,
  ) {
    const question = parseQuestion(body.question);
    const timeZone = parseOptionalTimeZone(body.timeZone);
    const serverNow = this.clock.now();
    let referenceNow = serverNow;
    if (
      body.clientNow !== undefined &&
      body.clientNow !== null &&
      this.clock.mockedIso() === null
    ) {
      const parsedClient = parseExplicitIsoInstant(body.clientNow, 'Thời điểm thiết bị');
      if (parsedClient.getTime() > serverNow.getTime()) {
        referenceNow = parsedClient;
      }
    }

    const catalog = await this.loadPublicCatalog();
    const planned = this.provider.answer(question, catalog, {
      referenceNow,
      timeZone,
    });
    const { proposalDraft, ...rest } = planned;

    if (!proposalDraft) {
      return {
        ...rest,
        actionProposal: null,
      };
    }

    const viewer = await this.resolveOptionalAccount(authorization);
    const actionProposal = await this.createActionProposal(
      question,
      proposalDraft,
      viewer?.id ?? null,
      serverNow,
    );

    return {
      ...rest,
      actionProposal,
    };
  }

  async replay(rawQuestions?: unknown) {
    let questions: string[];
    if (rawQuestions === undefined || rawQuestions === null) {
      questions = this.provider.presetQuestions.map((item) => item.question);
    } else {
      if (!Array.isArray(rawQuestions) || rawQuestions.length === 0 || rawQuestions.length > 12) {
        throw new BadRequestException('Bộ câu hỏi kiểm chứng phải gồm từ 1 đến 12 câu hỏi.');
      }
      questions = rawQuestions.map((entry) => parseQuestion(entry));
    }

    const catalog = await this.loadPublicCatalog();
    const referenceNow = this.clock.now();
    const firstPass = questions.map((question) =>
      this.provider.answer(question, catalog, { referenceNow }),
    );
    const secondPass = questions.map((question) =>
      this.provider.answer(question, catalog, { referenceNow }),
    );
    const deterministic = JSON.stringify(firstPass) === JSON.stringify(secondPass);

    return {
      deterministic,
      totalQuestions: firstPass.length,
      insufficientDataCount: firstPass.filter((item) => item.status === 'insufficient_data').length,
      provider: this.provider.info,
      results: firstPass,
    };
  }

  async getActionProposal(proposalId: string, authorization?: string) {
    const viewer = await this.resolveOptionalAccount(authorization, { strictIfPresent: true });
    const { rows: [proposal] } = await this.db.query<ProposalRow>(
      `SELECT ${proposalColumns} FROM assistant_action_proposals WHERE id = $1`,
      [proposalId],
    );
    if (!proposal) {
      throw new NotFoundException('Không tìm thấy phiên xác nhận hành động.');
    }
    this.assertOwnerAccess(proposal, viewer);

    const now = this.clock.now();
    let current = proposal;
    if (current.status === 'pending' && now.getTime() >= current.expiresAt.getTime()) {
      const { rows: [expiredRow] } = await this.db.query<ProposalRow>(
        `
          UPDATE assistant_action_proposals
          SET status = 'expired', updated_at = $2::timestamptz
          WHERE id = $1 AND status = 'pending'
          RETURNING ${proposalColumns}
        `,
        [proposalId, now.toISOString()],
      );
      if (expiredRow) current = expiredRow;
    }

    const reminder =
      current.reminderId && current.ownerAccountId
        ? await this.saleReminders.findByIdForAccount(current.ownerAccountId, current.reminderId)
        : null;

    return {
      proposal: this.toProposalView(current, reminder),
    };
  }

  async cancelActionProposal(proposalId: string, authorization?: string) {
    const viewer = await this.resolveOptionalAccount(authorization, { strictIfPresent: true });
    const client = await this.db.connect();
    let expiredBeforeCancel = false;
    try {
      await client.query('BEGIN');
      const { rows: [proposal] } = await client.query<ProposalRow>(
        `SELECT ${proposalColumns} FROM assistant_action_proposals WHERE id = $1 FOR UPDATE`,
        [proposalId],
      );
      if (!proposal) {
        throw new NotFoundException('Không tìm thấy phiên xác nhận hành động.');
      }
      this.assertOwnerAccess(proposal, viewer);

      if (proposal.status === 'cancelled') {
        await client.query('COMMIT');
        return {
          outcome: 'cancelled' as const,
          replayed: true,
          proposal: this.toProposalView(proposal, null),
        };
      }
      if (proposal.status === 'confirmed') {
        throw new ConflictException(
          'Đề xuất này đã được xác nhận trước đó. Hãy hủy lịch trong Đồng hồ săn sale nếu cần.',
        );
      }

      const now = this.clock.now();
      if (proposal.status === 'expired' || now.getTime() >= proposal.expiresAt.getTime()) {
        if (proposal.status === 'pending') {
          await client.query(
            `
              UPDATE assistant_action_proposals
              SET status = 'expired', updated_at = $2::timestamptz
              WHERE id = $1
            `,
            [proposalId, now.toISOString()],
          );
        }
        await client.query('COMMIT');
        expiredBeforeCancel = true;
      } else {
        const { rows: [cancelled] } = await client.query<ProposalRow>(
          `
            UPDATE assistant_action_proposals
            SET status = 'cancelled', cancelled_at = $2::timestamptz, updated_at = $2::timestamptz
            WHERE id = $1
            RETURNING ${proposalColumns}
          `,
          [proposalId, now.toISOString()],
        );
        await client.query('COMMIT');
        return {
          outcome: 'cancelled' as const,
          replayed: false,
          proposal: this.toProposalView(cancelled, null),
        };
      }
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }

    if (expiredBeforeCancel) {
      throw new ConflictException('Phiên xác nhận đã hết hạn. Không có thay đổi nào được lưu.');
    }
    throw new ConflictException('Không thể hủy phiên xác nhận.');
  }

  async confirmActionProposal(proposalId: string, authorization?: string) {
    const account = await this.requireAuthenticatedAccount(authorization);

    const client = await this.db.connect();
    let expiredAtExecution = false;
    try {
      await client.query('BEGIN');
      const { rows: [proposal] } = await client.query<ProposalRow>(
        `SELECT ${proposalColumns} FROM assistant_action_proposals WHERE id = $1 FOR UPDATE`,
        [proposalId],
      );
      if (!proposal) {
        throw new NotFoundException('Không tìm thấy phiên xác nhận hành động.');
      }
      if (proposal.ownerAccountId !== null && proposal.ownerAccountId !== account.id) {
        throw new ForbiddenException('Phiên xác nhận này thuộc tài khoản khác, không thể thực thi.');
      }

      // Re-check role permissions at execution time (same rule as UI /account/sale-reminders)
      this.saleReminders.assertMemberCanManageReminders(account);

      if (proposal.status === 'confirmed') {
        const existingReminder = proposal.reminderId
          ? await this.saleReminders.findByIdForAccount(account.id, proposal.reminderId, client)
          : null;
        if (existingReminder) {
          await client.query('COMMIT');
          return {
            outcome: 'confirmed' as const,
            replayed: true,
            proposal: this.toProposalView(proposal, existingReminder),
            reminder: existingReminder,
          };
        }
      }

      if (proposal.status === 'cancelled') {
        throw new ConflictException('Đề xuất hành động đã bị hủy nên không thực thi.');
      }

      const now = this.clock.now();
      if (proposal.status === 'expired' || now.getTime() >= proposal.expiresAt.getTime()) {
        if (proposal.status === 'pending') {
          await client.query(
            `
              UPDATE assistant_action_proposals
              SET status = 'expired', updated_at = $2::timestamptz
              WHERE id = $1
            `,
            [proposalId, now.toISOString()],
          );
        }
        await client.query('COMMIT');
        expiredAtExecution = true;
      } else {
        // Execute through the exact same scheduling flow as UI (/account/sale-reminders)
        const scheduled = await this.saleReminders.scheduleReminder(
          account,
          {
            requestId: `assistant-proposal:${proposal.id}`,
            offerId: proposal.offerId,
            triggerAt: proposal.triggerAt,
            timeZone: proposal.timeZone,
            source: 'assistant',
          },
          client,
        );

        const nowIso = now.toISOString();
        const { rows: [confirmed] } = await client.query<ProposalRow>(
          `
            UPDATE assistant_action_proposals
            SET
              status = 'confirmed',
              owner_account_id = COALESCE(owner_account_id, $2),
              reminder_id = $3,
              confirmed_at = COALESCE(confirmed_at, $4::timestamptz),
              updated_at = $4::timestamptz
            WHERE id = $1
            RETURNING ${proposalColumns}
          `,
          [proposal.id, account.id, scheduled.reminder.id, nowIso],
        );

        await client.query('COMMIT');
        return {
          outcome: 'confirmed' as const,
          replayed: scheduled.replayed,
          proposal: this.toProposalView(confirmed, scheduled.reminder),
          reminder: scheduled.reminder,
        };
      }
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }

    if (expiredAtExecution) {
      throw new ConflictException('Phiên xác nhận đã hết hạn. Không có lịch nhắc nào được lưu.');
    }
    throw new ConflictException('Không thể xác nhận hành động.');
  }

  async mockExpireActionProposal(proposalId: string, authorization?: string) {
    if (process.env.NOTI_AUTH_PROVIDER !== 'mock') {
      throw new NotFoundException();
    }
    const viewer = await this.resolveOptionalAccount(authorization, { strictIfPresent: true });
    const { rows: [proposal] } = await this.db.query<ProposalRow>(
      `SELECT ${proposalColumns} FROM assistant_action_proposals WHERE id = $1`,
      [proposalId],
    );
    if (!proposal) {
      throw new NotFoundException('Không tìm thấy phiên xác nhận hành động.');
    }
    this.assertOwnerAccess(proposal, viewer);
    if (proposal.status === 'confirmed') {
      throw new ConflictException('Đề xuất đã được xác nhận nên không thể mô phỏng hết hạn.');
    }
    if (proposal.status === 'cancelled') {
      throw new ConflictException('Đề xuất đã bị hủy trước đó.');
    }

    const now = this.clock.now();
    const expiredInstant = new Date(now.getTime() - 1000).toISOString();
    const { rows: [expired] } = await this.db.query<ProposalRow>(
      `
        UPDATE assistant_action_proposals
        SET
          status = 'expired',
          expires_at = LEAST(expires_at, $2::timestamptz),
          updated_at = $3::timestamptz
        WHERE id = $1
        RETURNING ${proposalColumns}
      `,
      [proposalId, expiredInstant, now.toISOString()],
    );
    return {
      outcome: 'expired' as const,
      proposal: this.toProposalView(expired, null),
    };
  }

  private async createActionProposal(
    question: string,
    draft: AssistantActionProposalDraft,
    ownerAccountId: string | null,
    now: Date,
  ): Promise<AssistantActionProposalView> {
    const createdAtIso = now.toISOString();
    const expiresAtIso = new Date(now.getTime() + PROPOSAL_TTL_MS).toISOString();
    const { rows: [inserted] } = await this.db.query<ProposalRow>(
      `
        INSERT INTO assistant_action_proposals (
          action_kind,
          owner_account_id,
          question,
          offer_id,
          offer_title,
          marketplace_id,
          marketplace_name,
          price_vnd,
          value_label,
          trigger_at,
          time_zone,
          trigger_label,
          reason_label,
          status,
          created_at,
          expires_at,
          updated_at
        )
        VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8, $9,
          $10::timestamptz, $11, $12, $13, 'pending',
          $14::timestamptz, $15::timestamptz, $14::timestamptz
        )
        RETURNING ${proposalColumns}
      `,
      [
        draft.kind,
        ownerAccountId,
        question,
        draft.offerId,
        draft.offerTitle,
        draft.marketplaceId,
        draft.marketplaceName,
        draft.priceVnd,
        draft.valueLabel,
        draft.triggerAt,
        draft.timeZone,
        draft.triggerLabel,
        draft.reasonLabel,
        createdAtIso,
        expiresAtIso,
      ],
    );
    return this.toProposalView(inserted, null);
  }

  private assertOwnerAccess(proposal: ProposalRow, viewer: Account | null) {
    if (proposal.ownerAccountId === null) {
      return;
    }
    if (!viewer) {
      throw new UnauthorizedException('Hãy đăng nhập tài khoản đã tạo đề xuất để tiếp tục.');
    }
    if (viewer.id !== proposal.ownerAccountId) {
      throw new ForbiddenException('Phiên xác nhận này thuộc tài khoản khác.');
    }
  }

  private async requireAuthenticatedAccount(authorization?: string): Promise<Account> {
    if (!this.auth) {
      throw new UnauthorizedException('Chức năng xác nhận hành động yêu cầu đăng nhập tài khoản.');
    }
    const token = bearerToken(authorization);
    const { account } = await this.auth.restore(token);
    return account;
  }

  private async resolveOptionalAccount(
    authorization?: string,
    options?: { strictIfPresent?: boolean },
  ): Promise<Account | null> {
    if (!authorization || !authorization.trim() || !this.auth) {
      return null;
    }
    try {
      const token = bearerToken(authorization);
      const { account } = await this.auth.restore(token);
      return account;
    } catch (error) {
      if (options?.strictIfPresent) {
        throw error;
      }
      return null;
    }
  }

  private toProposalView(
    row: ProposalRow,
    reminder: SaleReminderRecord | null,
  ): AssistantActionProposalView {
    return {
      id: row.id,
      kind: row.actionKind,
      status: row.status,
      offerId: row.offerId,
      offerTitle: row.offerTitle,
      marketplaceId: row.marketplaceId,
      marketplaceName: row.marketplaceName,
      priceVnd: row.priceVnd === null ? null : Number(row.priceVnd),
      valueLabel: row.valueLabel,
      triggerAt: row.triggerAt.toISOString(),
      timeZone: row.timeZone,
      triggerLabel: row.triggerLabel,
      reasonLabel: row.reasonLabel,
      requiresAccount: true,
      boundToAccount: row.ownerAccountId !== null,
      createdAt: row.createdAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
      confirmedAt: row.confirmedAt ? row.confirmedAt.toISOString() : null,
      cancelledAt: row.cancelledAt ? row.cancelledAt.toISOString() : null,
      reminder,
    };
  }

  private async loadPublicCatalog(): Promise<AssistantCatalogSnapshot> {
    const nowIso = this.clock.now().toISOString();
    const { rows } = await this.db.query<OfferRow>(
      `
        SELECT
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
          o.expires_at <= $1::timestamptz AS expired,
          o.sort_order AS "sortOrder"
        FROM offers o
        JOIN marketplaces m ON m.id = o.marketplace_id
        JOIN categories c ON c.id = o.category_id
        WHERE NOT o.hidden
          AND o.starts_at <= $1::timestamptz
          AND (o.hide_at IS NULL OR o.hide_at > $1::timestamptz)
        ORDER BY o.sort_order ASC, o.id ASC
      `,
      [nowIso],
    );
    const offers: AssistantCatalogOffer[] = rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      title: row.title,
      description: row.description,
      marketplaceId: row.marketplaceId,
      marketplaceName: row.marketplaceName,
      categoryId: row.categoryId,
      categoryName: row.categoryName,
      priceVnd: row.priceVnd === null ? null : Number(row.priceVnd),
      voucherCode: row.voucherCode,
      terms: row.terms,
      expired: Boolean(row.expired),
      sortOrder: Number(row.sortOrder),
    }));
    return { offers };
  }
}
