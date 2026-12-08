import { randomUUID } from 'node:crypto';

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Pool, PoolClient } from 'pg';

import {
  AffiliateMarketplace,
  AffiliateProvider,
  marketplaceNames,
  OrderStatus,
  ReconciliationStatus,
  ReturnPolicy,
} from '../affiliate/affiliate-provider';
import { AffiliateReconciliationService } from '../affiliate/affiliate-reconciliation.service';
import { Account } from '../auth/auth.service';
import { ComplaintsService } from '../complaints/complaints.service';
import { Database } from '../database';
import { PointsWalletService } from '../points-wallet.service';
import { seedReconciliationFixtures } from './reconciliation-seed-fixtures';

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const eventIdPattern = /^[\w:-]{1,128}$/;

export type SupportAuditAction =
  | 'reconcile_approved'
  | 'reconcile_rejected'
  | 'reconcile_returned'
  | 'complaint_review'
  | 'complaint_request_evidence'
  | 'complaint_approved'
  | 'complaint_rejected';

interface OrderQueryRow {
  id: string;
  marketplaceId: AffiliateMarketplace;
  marketplaceName: string;
  orderNumber: string;
  sourceLineId: string;
  productName: string;
  reportedClickId: string | null;
  clickId: string | null;
  productUrl: string | null;
  offerId: string | null;
  offerTitle: string | null;
  status: OrderStatus;
  sourceVersion: number;
  returnPolicy: ReturnPolicy;
  createdAt: Date;
  ownerId: string | null;
  ownerName: string | null;
  ownerSubject: string | null;
  points: number;
  eventCount: number;
  linkedComplaints: { id: string; code: string; status: string }[];
}

interface PartnerEventRow {
  id: string;
  marketplaceId: AffiliateMarketplace;
  sourceEventId: string;
  sourceVersion: number;
  status: ReconciliationStatus;
  reason: string;
  receivedAt: Date;
}

interface OrderLedgerRow {
  id: string;
  sourceKey: string;
  balance: 'pending' | 'available';
  points: number;
  reason: string | null;
  createdAt: Date;
}

interface ComplaintQueryRow {
  id: string;
  code: string;
  kind: 'order' | 'gift';
  status: 'submitted' | 'under_review' | 'evidence_requested' | 'evidence_received' | 'resolved';
  createdAt: Date;
  ownerId: string;
  ownerName: string;
  ownerSubject: string;
  marketplaceId: AffiliateMarketplace | null;
  marketplaceName: string | null;
  orderNumber: string | null;
  orderedOn: string | null;
  matched: boolean;
  giftId: string | null;
  giftTitle: string | null;
  giftPointsCost: number | null;
  evidenceCount: number;
  decisionOutcome: 'approved' | 'rejected' | null;
  decisionMessage: string | null;
  decisionNote: string | null;
  decisionRequestId: string | null;
  decidedBy: string | null;
  decidedByName: string | null;
  decidedAt: Date | null;
  adjustmentId: string | null;
  adjustmentPoints: number | null;
  adjustmentReason: string | null;
}

interface AuditLogRow {
  id: string;
  requestKey: string;
  targetKind: 'order_line' | 'complaint';
  targetId: string;
  orderLineId: string | null;
  complaintId: string | null;
  ownerAccountId: string | null;
  ownerName: string | null;
  targetCode: string;
  marketplaceId: AffiliateMarketplace | null;
  actorId: string;
  actorName: string;
  actorRole: string;
  action: SupportAuditAction;
  outcome: string;
  sourceEventId: string | null;
  sourceVersion: number | null;
  ledgerEntryId: string | null;
  pointsDelta: number;
  note: string;
  snapshot: Record<string, unknown>;
  recordedAt: Date;
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function parseNote(value: unknown, label = 'Ghi chú phản hồi'): string {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (!trimmed || trimmed.length > 500 || trimmed.includes('\0')) {
    throw new BadRequestException(`${label} phải có từ 1 đến 500 ký tự.`);
  }
  return trimmed;
}

function parseOptionalRequestId(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !uuidPattern.test(value.trim())) {
    throw new BadRequestException('Mã yêu cầu (requestId) không hợp lệ.');
  }
  return value.trim().toLowerCase();
}

const orderSelectColumns = `
  line.id,
  line.marketplace_id AS "marketplaceId",
  m.name AS "marketplaceName",
  line.order_number AS "orderNumber",
  line.source_line_id AS "sourceLineId",
  line.product_name AS "productName",
  line.reported_click_id AS "reportedClickId",
  line.click_id AS "clickId",
  click.product_url AS "productUrl",
  click.offer_id AS "offerId",
  offer.title AS "offerTitle",
  line.status,
  line.source_version AS "sourceVersion",
  line.return_policy AS "returnPolicy",
  line.created_at AS "createdAt",
  owner.id AS "ownerId",
  owner.display_name AS "ownerName",
  owner.auth_subject AS "ownerSubject",
  COALESCE(
    credit.points,
    CASE line.marketplace_id
      WHEN 'shopee' THEN 120
      WHEN 'lazada' THEN 80
      ELSE 100
    END
  )::integer AS points,
  (SELECT COUNT(*)::integer FROM affiliate_order_events evt WHERE evt.order_line_id = line.id) AS "eventCount",
  COALESCE(
    (
      SELECT json_agg(
        json_build_object(
          'id', c.id,
          'code', 'KN-' || c.case_number,
          'status', (
            SELECT st.status FROM order_complaint_status_events st
            WHERE st.complaint_id = c.id ORDER BY st.id DESC LIMIT 1
          )
        )
        ORDER BY c.case_number DESC
      )
      FROM order_complaints c
      WHERE c.marketplace_id = line.marketplace_id AND c.order_number = line.order_number
    ),
    '[]'::json
  ) AS "linkedComplaints"
`;

const orderJoins = `
  FROM affiliate_order_lines line
  JOIN marketplaces m ON m.id = line.marketplace_id
  LEFT JOIN affiliate_clicks click ON click.id = line.click_id
  LEFT JOIN accounts owner ON owner.id = click.account_id
  LEFT JOIN offers offer ON offer.id = click.offer_id
  LEFT JOIN point_ledger_entries credit ON credit.source_key = 'affiliate-pending:' || line.id
`;

const complaintSelectColumns = `
  c.id,
  'KN-' || c.case_number AS code,
  CASE WHEN c.gift_id IS NULL THEN 'order' ELSE 'gift' END AS kind,
  (
    SELECT st.status FROM order_complaint_status_events st
    WHERE st.complaint_id = c.id ORDER BY st.id DESC LIMIT 1
  ) AS status,
  c.created_at AS "createdAt",
  owner.id AS "ownerId",
  owner.display_name AS "ownerName",
  owner.auth_subject AS "ownerSubject",
  c.marketplace_id AS "marketplaceId",
  m.name AS "marketplaceName",
  c.order_number AS "orderNumber",
  to_char(c.ordered_on, 'YYYY-MM-DD') AS "orderedOn",
  EXISTS (
    SELECT 1 FROM affiliate_order_lines line
    JOIN affiliate_clicks click ON click.id = line.click_id
    WHERE line.marketplace_id = c.marketplace_id
      AND line.order_number = c.order_number
      AND click.account_id = c.account_id
  ) AS matched,
  c.gift_id AS "giftId",
  gift.title AS "giftTitle",
  gift.points_cost AS "giftPointsCost",
  (SELECT COUNT(*)::integer FROM order_complaint_evidence ev WHERE ev.complaint_id = c.id) AS "evidenceCount",
  decision.outcome AS "decisionOutcome",
  decision.message AS "decisionMessage",
  decision.note AS "decisionNote",
  decision.request_id AS "decisionRequestId",
  decision.decided_by AS "decidedBy",
  staff.display_name AS "decidedByName",
  decision.decided_at AS "decidedAt",
  entry.id AS "adjustmentId",
  entry.points AS "adjustmentPoints",
  entry.reason AS "adjustmentReason"
`;

const complaintJoins = `
  FROM order_complaints c
  JOIN accounts owner ON owner.id = c.account_id
  LEFT JOIN marketplaces m ON m.id = c.marketplace_id
  LEFT JOIN voucher_redemptions gift ON gift.id = c.gift_id
  LEFT JOIN order_complaint_decisions decision ON decision.complaint_id = c.id
  LEFT JOIN accounts staff ON staff.id = decision.decided_by
  LEFT JOIN point_ledger_entries entry ON entry.complaint_id = c.id
`;

const auditLogColumns = `
  log.id,
  log.request_key AS "requestKey",
  log.target_kind AS "targetKind",
  log.target_id AS "targetId",
  log.order_line_id AS "orderLineId",
  log.complaint_id AS "complaintId",
  log.owner_account_id AS "ownerAccountId",
  log.owner_name AS "ownerName",
  log.target_code AS "targetCode",
  log.marketplace_id AS "marketplaceId",
  log.actor_id AS "actorId",
  log.actor_name AS "actorName",
  log.actor_role AS "actorRole",
  log.action,
  log.outcome,
  log.source_event_id AS "sourceEventId",
  log.source_version AS "sourceVersion",
  log.ledger_entry_id AS "ledgerEntryId",
  log.points_delta AS "pointsDelta",
  log.note,
  log.snapshot,
  log.recorded_at AS "recordedAt"
`;

@Injectable()
export class AdminReconciliationService {
  constructor(
    private readonly db: Database,
    private readonly wallet: PointsWalletService,
    private readonly reconciliation: AffiliateReconciliationService,
    private readonly affiliateProvider: AffiliateProvider,
    private readonly complaints: ComplaintsService,
  ) {}

  assertSupport(account: Account) {
    if (account.role !== 'support') {
      throw new ForbiddenException('Tài khoản này không có quyền đối soát đơn và xử lý khiếu nại.');
    }
  }

  private async readWalletSummary(connection: Pool | PoolClient, accountId: string) {
    const { rows: [row] } = await connection.query<{
      rawAvailable: string;
      pending: string;
      heldPoints: string;
    }>(
      `SELECT
         COALESCE(SUM(CASE WHEN balance = 'available' THEN points ELSE 0 END), 0) AS "rawAvailable",
         COALESCE(SUM(CASE WHEN balance = 'pending' THEN points ELSE 0 END), 0) AS pending,
         (
           SELECT COALESCE(SUM(points_cost), 0)
           FROM voucher_redemptions
           WHERE account_id = $1 AND status IN ('pending', 'unknown')
         ) AS "heldPoints"
       FROM point_ledger_entries
       WHERE account_id = $1`,
      [accountId],
    );
    const rawAvailable = Number(row?.rawAvailable ?? 0);
    const pending = Number(row?.pending ?? 0);
    const heldPoints = Number(row?.heldPoints ?? 0);
    return {
      available: Math.max(0, rawAvailable - heldPoints),
      pending,
      heldPoints,
      pointsDebt: Math.max(0, -rawAvailable),
    };
  }

  private describeOrder(row: OrderQueryRow) {
    return {
      id: row.id,
      marketplaceId: row.marketplaceId,
      marketplaceName: row.marketplaceName,
      orderNumber: row.orderNumber,
      sourceLineId: row.sourceLineId,
      productName: row.productName,
      matched: row.clickId !== null,
      clickId: row.clickId,
      reportedClickId: row.reportedClickId,
      productUrl: row.productUrl,
      offerId: row.offerId,
      offerTitle: row.offerTitle,
      status: row.status,
      sourceVersion: row.sourceVersion,
      returnPolicy: row.returnPolicy,
      points: Number(row.points),
      eventCount: Number(row.eventCount),
      linkedComplaints: row.linkedComplaints ?? [],
      createdAt: row.createdAt.toISOString(),
      owner: row.ownerId
        ? {
            id: row.ownerId,
            displayName: row.ownerName!,
            subject: row.ownerSubject!,
          }
        : null,
    };
  }

  private describeComplaintSummary(row: ComplaintQueryRow) {
    return {
      id: row.id,
      code: row.code,
      kind: row.kind,
      status: row.status,
      createdAt: row.createdAt.toISOString(),
      owner: {
        id: row.ownerId,
        displayName: row.ownerName,
        subject: row.ownerSubject,
      },
      marketplaceId: row.marketplaceId,
      marketplaceName: row.marketplaceName,
      orderNumber: row.orderNumber,
      orderedOn: row.orderedOn,
      matched: Boolean(row.matched),
      giftId: row.giftId,
      giftTitle: row.giftTitle,
      giftPointsCost: row.giftPointsCost !== null ? Number(row.giftPointsCost) : null,
      evidenceCount: Number(row.evidenceCount),
      decision: row.decisionOutcome
        ? {
            outcome: row.decisionOutcome,
            message: row.decisionMessage!,
            note: row.decisionNote,
            requestId: row.decisionRequestId,
            decidedBy: row.decidedBy,
            decidedByName: row.decidedByName,
            decidedAt: row.decidedAt ? row.decidedAt.toISOString() : null,
            adjustment: row.adjustmentId
              ? {
                  id: row.adjustmentId,
                  points: Number(row.adjustmentPoints),
                  reason: row.adjustmentReason!,
                }
              : null,
          }
        : null,
    };
  }

  private describeLog(row: AuditLogRow) {
    return {
      id: Number(row.id),
      requestKey: row.requestKey,
      targetKind: row.targetKind,
      targetId: row.targetId,
      orderLineId: row.orderLineId,
      complaintId: row.complaintId,
      ownerAccountId: row.ownerAccountId,
      ownerName: row.ownerName,
      targetCode: row.targetCode,
      marketplaceId: row.marketplaceId,
      marketplaceName: row.marketplaceId ? marketplaceNames[row.marketplaceId] : null,
      actorId: row.actorId,
      actorName: row.actorName,
      actorRole: row.actorRole,
      action: row.action,
      outcome: row.outcome,
      sourceEventId: row.sourceEventId,
      sourceVersion: row.sourceVersion,
      ledgerEntryId: row.ledgerEntryId,
      pointsDelta: Number(row.pointsDelta),
      note: row.note,
      snapshot: row.snapshot,
      recordedAt: row.recordedAt.toISOString(),
    };
  }

  private marketplacesList() {
    return (Object.keys(marketplaceNames) as AffiliateMarketplace[]).map((id) => ({
      id,
      name: marketplaceNames[id],
    }));
  }

  async listOrders(
    account: Account,
    filters: { q?: string; marketplaceId?: string; status?: string } = {},
  ) {
    this.assertSupport(account);
    const clauses: string[] = [];
    const params: unknown[] = [];

    const marketplaceId = typeof filters.marketplaceId === 'string' ? filters.marketplaceId.trim() : '';
    if (marketplaceId && marketplaceId !== 'all') {
      if (!Object.hasOwn(marketplaceNames, marketplaceId)) {
        throw new BadRequestException('Sàn lọc không hợp lệ.');
      }
      params.push(marketplaceId);
      clauses.push(`line.marketplace_id = $${params.length}`);
    }

    const status = typeof filters.status === 'string' ? filters.status.trim() : '';
    if (status && status !== 'all') {
      if (status === 'unmatched') {
        clauses.push('line.click_id IS NULL');
      } else if (status === 'matched') {
        clauses.push('line.click_id IS NOT NULL');
      } else if (
        status === 'pending'
        || status === 'approved'
        || status === 'rejected'
        || status === 'returned'
      ) {
        params.push(status);
        clauses.push(`line.click_id IS NOT NULL AND line.status = $${params.length}`);
      } else {
        throw new BadRequestException('Trạng thái dòng đơn lọc không hợp lệ.');
      }
    }

    const q = typeof filters.q === 'string' ? filters.q.trim() : '';
    if (q) {
      params.push(`%${escapeLike(q)}%`);
      const p = `$${params.length}`;
      clauses.push(`(
        line.order_number ILIKE ${p} ESCAPE '\\'
        OR line.product_name ILIKE ${p} ESCAPE '\\'
        OR COALESCE(owner.display_name, '') ILIKE ${p} ESCAPE '\\'
        OR COALESCE(owner.auth_subject, '') ILIKE ${p} ESCAPE '\\'
        OR COALESCE(line.click_id::text, '') ILIKE ${p} ESCAPE '\\'
        OR COALESCE(line.reported_click_id::text, '') ILIKE ${p} ESCAPE '\\'
        OR line.id::text ILIKE ${p} ESCAPE '\\'
        OR EXISTS (
          SELECT 1 FROM order_complaints c
          WHERE c.marketplace_id = line.marketplace_id
            AND c.order_number = line.order_number
            AND ('KN-' || c.case_number) ILIKE ${p} ESCAPE '\\'
        )
      )`);
    }

    const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const { rows } = await this.db.query<OrderQueryRow>(
      `SELECT ${orderSelectColumns}
       ${orderJoins}
       ${whereSql}
       ORDER BY line.created_at DESC, line.order_number DESC, line.source_line_id ASC
       LIMIT 100`,
      params,
    );

    return {
      marketplaces: this.marketplacesList(),
      orders: rows.map((row) => this.describeOrder(row)),
    };
  }

  private async readOrderWithConnection(connection: Pool | PoolClient, orderLineId: string) {
    const { rows: [row] } = await connection.query<OrderQueryRow>(
      `SELECT ${orderSelectColumns}
       ${orderJoins}
       WHERE line.id = $1`,
      [orderLineId],
    );
    if (!row) {
      throw new NotFoundException('Không tìm thấy dòng đơn tích điểm.');
    }

    const base = this.describeOrder(row);
    const ownerWithWallet = base.owner
      ? {
          ...base.owner,
          wallet: await this.readWalletSummary(connection, base.owner.id),
        }
      : null;

    const [{ rows: eventRows }, { rows: ledgerRows }, { rows: logRows }] = await Promise.all([
      connection.query<PartnerEventRow>(
        `SELECT id, marketplace_id AS "marketplaceId", source_event_id AS "sourceEventId",
           source_version AS "sourceVersion", status, reason, received_at AS "receivedAt"
         FROM affiliate_order_events
         WHERE order_line_id = $1
         ORDER BY received_at DESC, source_version DESC`,
        [orderLineId],
      ),
      connection.query<OrderLedgerRow>(
        `SELECT id, source_key AS "sourceKey", balance, points, reason, created_at AS "createdAt"
         FROM point_ledger_entries
         WHERE order_line_id = $1
         ORDER BY created_at DESC, balance ASC, id ASC`,
        [orderLineId],
      ),
      connection.query<AuditLogRow>(
        `SELECT ${auditLogColumns}
         FROM support_reconciliation_logs log
         WHERE log.order_line_id = $1
         ORDER BY log.recorded_at DESC, log.id DESC`,
        [orderLineId],
      ),
    ]);

    const mockFeed = this.affiliateProvider.inspectMockPartnerFeed({
      marketplaceId: base.marketplaceId,
      orderNumber: base.orderNumber,
      sourceLineId: base.sourceLineId,
      currentVersion: base.sourceVersion,
      attributionState: base.matched ? 'matched' : 'unmatched_click',
      points: base.points,
    });

    return {
      order: {
        ...base,
        owner: ownerWithWallet,
      },
      mockFeed,
      events: eventRows.map((evt) => ({
        id: evt.id,
        marketplaceId: evt.marketplaceId,
        marketplaceName: marketplaceNames[evt.marketplaceId],
        sourceEventId: evt.sourceEventId,
        sourceVersion: evt.sourceVersion,
        status: evt.status,
        reason: evt.reason,
        receivedAt: evt.receivedAt.toISOString(),
      })),
      ledgerEntries: ledgerRows.map((entry) => ({
        id: entry.id,
        sourceKey: entry.sourceKey,
        balance: entry.balance,
        points: Number(entry.points),
        reason: entry.reason,
        createdAt: entry.createdAt.toISOString(),
      })),
      auditLogs: logRows.map((log) => this.describeLog(log)),
    };
  }

  async readOrder(account: Account, orderLineId: string) {
    this.assertSupport(account);
    return this.readOrderWithConnection(this.db, orderLineId);
  }

  async reconcileOrderEvent(account: Account, orderLineId: string, body: unknown) {
    this.assertSupport(account);
    const payload = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
    const eventId = typeof payload.eventId === 'string' ? payload.eventId.trim() : '';
    const version = payload.version;
    const status = payload.status;
    const note = parseNote(payload.note, 'Ghi chú đối soát');

    if (
      !eventIdPattern.test(eventId)
      || typeof version !== 'number'
      || !Number.isInteger(version)
      || version < 1
      || version > 2_147_483_647
      || (status !== 'approved' && status !== 'rejected' && status !== 'returned')
    ) {
      throw new BadRequestException('Hãy nhập mã sự kiện, phiên bản nguồn và trạng thái đối soát hợp lệ.');
    }

    const { rows: [target] } = await this.db.query<{
      id: string;
      marketplaceId: AffiliateMarketplace;
      orderNumber: string;
      sourceLineId: string;
      ownerId: string | null;
      ownerName: string | null;
    }>(
      `SELECT line.id, line.marketplace_id AS "marketplaceId", line.order_number AS "orderNumber",
         line.source_line_id AS "sourceLineId", owner.id AS "ownerId", owner.display_name AS "ownerName"
       FROM affiliate_order_lines line
       LEFT JOIN affiliate_clicks click ON click.id = line.click_id
       LEFT JOIN accounts owner ON owner.id = click.account_id
       WHERE line.id = $1`,
      [orderLineId],
    );
    if (!target) {
      throw new NotFoundException('Không tìm thấy dòng đơn tích điểm.');
    }
    if (!target.ownerId) {
      throw new ConflictException(
        'Dòng đơn chưa khớp lượt nhấp tài khoản. Hãy xử lý qua hồ sơ khiếu nại của người mua.',
      );
    }

    const ownerAccountId = target.ownerId;
    const requestKey = `order-event:${target.marketplaceId}:${eventId}`;
    const action: SupportAuditAction =
      status === 'approved'
        ? 'reconcile_approved'
        : status === 'rejected'
          ? 'reconcile_rejected'
          : 'reconcile_returned';

    return this.wallet.withWalletLock(ownerAccountId, async (client) => {
      const result = await this.reconciliation.reconcileWithClient(client, ownerAccountId, orderLineId, {
        eventId,
        version,
        status,
      });

      const detail = await this.readOrderWithConnection(client, orderLineId);
      if (result.outcome === 'duplicate') {
        const { rows: [existingLog] } = await client.query<AuditLogRow>(
          `SELECT ${auditLogColumns}
           FROM support_reconciliation_logs log
           WHERE log.request_key = $1`,
          [requestKey],
        );
        if (existingLog) {
          return {
            replayed: true,
            outcome: 'duplicate' as const,
            order: detail.order,
            detail,
            log: this.describeLog(existingLog),
          };
        }
      }

      const snapshot = {
        orderId: detail.order.id,
        orderNumber: detail.order.orderNumber,
        sourceLineId: detail.order.sourceLineId,
        status: detail.order.status,
        sourceVersion: detail.order.sourceVersion,
        eventId,
        eventVersion: version,
        eventStatus: status,
        outcome: result.outcome,
        pointsDelta: result.pointsDelta,
        ledgerEntryId: result.ledgerEntryId,
      };

      const { rows: [insertedLog] } = await client.query<AuditLogRow>(
        `INSERT INTO support_reconciliation_logs (
           request_key, target_kind, target_id, order_line_id, owner_account_id, owner_name,
           target_code, marketplace_id, actor_id, actor_name, actor_role, action, outcome,
           source_event_id, source_version, ledger_entry_id, points_delta, note, snapshot
         )
         VALUES ($1, 'order_line', $2, $2, $3, $4, $5, $6, $7, $8, 'support', $9, $10, $11, $12, $13, $14, $15, $16::jsonb)
         ON CONFLICT (request_key) DO UPDATE SET request_key = EXCLUDED.request_key
         RETURNING ${auditLogColumns.replaceAll('log.', '')}`,
        [
          requestKey,
          orderLineId,
          ownerAccountId,
          target.ownerName,
          `${target.orderNumber} · Dòng #${target.sourceLineId}`,
          target.marketplaceId,
          account.id,
          account.displayName,
          action,
          result.outcome,
          eventId,
          version,
          result.ledgerEntryId,
          result.pointsDelta,
          note,
          JSON.stringify(snapshot),
        ],
      );

      const refreshed = await this.readOrderWithConnection(client, orderLineId);
      return {
        replayed: result.outcome === 'duplicate',
        outcome: result.outcome,
        order: refreshed.order,
        detail: refreshed,
        log: this.describeLog(insertedLog),
      };
    });
  }

  async listComplaints(
    account: Account,
    filters: { q?: string; marketplaceId?: string; status?: string; kind?: string } = {},
  ) {
    this.assertSupport(account);
    const clauses: string[] = [];
    const params: unknown[] = [];

    const marketplaceId = typeof filters.marketplaceId === 'string' ? filters.marketplaceId.trim() : '';
    if (marketplaceId && marketplaceId !== 'all') {
      if (!Object.hasOwn(marketplaceNames, marketplaceId)) {
        throw new BadRequestException('Sàn lọc không hợp lệ.');
      }
      params.push(marketplaceId);
      clauses.push(`c.marketplace_id = $${params.length}`);
    }

    const kind = typeof filters.kind === 'string' ? filters.kind.trim() : '';
    if (kind && kind !== 'all') {
      if (kind === 'order') {
        clauses.push('c.gift_id IS NULL');
      } else if (kind === 'gift') {
        clauses.push('c.gift_id IS NOT NULL');
      } else {
        throw new BadRequestException('Loại hồ sơ lọc không hợp lệ.');
      }
    }

    const status = typeof filters.status === 'string' ? filters.status.trim() : '';
    if (status && status !== 'all') {
      if (
        status !== 'submitted'
        && status !== 'under_review'
        && status !== 'evidence_requested'
        && status !== 'evidence_received'
        && status !== 'resolved'
      ) {
        throw new BadRequestException('Trạng thái hồ sơ lọc không hợp lệ.');
      }
      params.push(status);
      clauses.push(
        `(SELECT st.status FROM order_complaint_status_events st WHERE st.complaint_id = c.id ORDER BY st.id DESC LIMIT 1) = $${params.length}`,
      );
    }

    const q = typeof filters.q === 'string' ? filters.q.trim() : '';
    if (q) {
      params.push(`%${escapeLike(q)}%`);
      const p = `$${params.length}`;
      clauses.push(`(
        ('KN-' || c.case_number) ILIKE ${p} ESCAPE '\\'
        OR c.case_number::text = $${params.length + 1}
        OR COALESCE(c.order_number, '') ILIKE ${p} ESCAPE '\\'
        OR COALESCE(gift.title, '') ILIKE ${p} ESCAPE '\\'
        OR owner.display_name ILIKE ${p} ESCAPE '\\'
        OR owner.auth_subject ILIKE ${p} ESCAPE '\\'
        OR c.id::text ILIKE ${p} ESCAPE '\\'
      )`);
      params.push(q.replace(/^KN-/i, ''));
    }

    const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const { rows } = await this.db.query<ComplaintQueryRow>(
      `SELECT ${complaintSelectColumns}
       ${complaintJoins}
       ${whereSql}
       ORDER BY c.created_at DESC, c.case_number DESC
       LIMIT 100`,
      params,
    );

    return {
      marketplaces: this.marketplacesList(),
      complaints: rows.map((row) => this.describeComplaintSummary(row)),
    };
  }

  private async readComplaintWithConnection(connection: Pool | PoolClient, complaintId: string) {
    const { rows: [row] } = await connection.query<ComplaintQueryRow>(
      `SELECT ${complaintSelectColumns}
       ${complaintJoins}
       WHERE c.id = $1`,
      [complaintId],
    );
    if (!row) {
      throw new NotFoundException('Không tìm thấy hồ sơ khiếu nại.');
    }

    const summary = this.describeComplaintSummary(row);
    const walletSummary = await this.readWalletSummary(connection, summary.owner.id);

    const [{ rows: historyRows }, { rows: evidenceRows }, { rows: logRows }] = await Promise.all([
      connection.query<{
        status: ComplaintQueryRow['status'];
        at: Date;
        note: string | null;
        actorName: string | null;
      }>(
        `SELECT status, created_at AS at, note, actor_name AS "actorName"
         FROM order_complaint_status_events
         WHERE complaint_id = $1
         ORDER BY id ASC`,
        [complaintId],
      ),
      connection.query<{ id: string; fileName: string; contentType: string; createdAt: Date }>(
        `SELECT id, file_name AS "fileName", content_type AS "contentType", created_at AS "createdAt"
         FROM order_complaint_evidence
         WHERE complaint_id = $1
         ORDER BY created_at ASC, id ASC`,
        [complaintId],
      ),
      connection.query<AuditLogRow>(
        `SELECT ${auditLogColumns}
         FROM support_reconciliation_logs log
         WHERE log.complaint_id = $1
         ORDER BY log.recorded_at DESC, log.id DESC`,
        [complaintId],
      ),
    ]);

    let relatedOrders: ReturnType<AdminReconciliationService['describeOrder']>[] = [];
    let mockPartnerReport = null;
    if (summary.kind === 'order' && summary.marketplaceId && summary.orderNumber) {
      const { rows: orderRows } = await connection.query<OrderQueryRow>(
        `SELECT ${orderSelectColumns}
         ${orderJoins}
         WHERE line.marketplace_id = $1 AND line.order_number = $2
         ORDER BY line.source_line_id ASC`,
        [summary.marketplaceId, summary.orderNumber],
      );
      relatedOrders = orderRows.map((o) => this.describeOrder(o));
      const primaryOrder = relatedOrders[0];
      mockPartnerReport = this.affiliateProvider.inspectMockPartnerFeed({
        marketplaceId: summary.marketplaceId,
        orderNumber: summary.orderNumber,
        sourceLineId: primaryOrder?.sourceLineId ?? '1',
        currentVersion: primaryOrder?.sourceVersion ?? 1,
        attributionState: summary.matched
          ? 'matched'
          : primaryOrder
            ? 'unmatched_click'
            : 'unrecorded',
        points: primaryOrder?.points,
      });
    }

    return {
      complaint: {
        ...summary,
        owner: {
          ...summary.owner,
          wallet: walletSummary,
        },
        history: historyRows.map((h) => ({
          status: h.status,
          at: h.at.toISOString(),
          note: h.note,
          actorName: h.actorName,
        })),
        evidence: evidenceRows.map((e) => ({
          id: e.id,
          fileName: e.fileName,
          contentType: e.contentType,
          createdAt: e.createdAt.toISOString(),
          downloadPath: `/admin/reconciliation/complaints/${complaintId}/evidence/${e.id}`,
        })),
      },
      relatedOrders,
      mockPartnerReport,
      auditLogs: logRows.map((l) => this.describeLog(l)),
    };
  }

  async readComplaint(account: Account, complaintId: string) {
    this.assertSupport(account);
    return this.readComplaintWithConnection(this.db, complaintId);
  }

  async readComplaintEvidence(account: Account, complaintId: string, evidenceId: string) {
    this.assertSupport(account);
    return this.complaints.readEvidence(account, complaintId, evidenceId);
  }

  async respondComplaint(account: Account, complaintId: string, body: unknown) {
    this.assertSupport(account);
    const payload = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
    const action = payload.action;
    if (action !== 'under_review' && action !== 'evidence_requested') {
      throw new BadRequestException('Chọn thao tác phản hồi hợp lệ (đang kiểm tra hoặc yêu cầu bổ sung minh chứng).');
    }
    const note = parseNote(payload.note, 'Nội dung phản hồi cho chủ hồ sơ');
    const requestId = parseOptionalRequestId(payload.requestId) ?? randomUUID();

    const { rows: [owner] } = await this.db.query<{ accountId: string }>(
      `SELECT account_id AS "accountId" FROM order_complaints WHERE id = $1`,
      [complaintId],
    );
    if (!owner) {
      throw new NotFoundException('Không tìm thấy hồ sơ khiếu nại.');
    }

    const auditAction: SupportAuditAction =
      action === 'under_review' ? 'complaint_review' : 'complaint_request_evidence';
    const requestKey = `complaint-respond:${complaintId}:${requestId}`;

    return this.wallet.withWalletLock(owner.accountId, async (client) => {
      const { rows: [existingLog] } = await client.query<AuditLogRow>(
        `SELECT ${auditLogColumns}
         FROM support_reconciliation_logs log
         WHERE log.request_key = $1`,
        [requestKey],
      );
      if (existingLog) {
        if (existingLog.action !== auditAction || existingLog.note !== note) {
          throw new ConflictException('Mã yêu cầu phản hồi đã được dùng cho nội dung khác.');
        }
        const current = await this.readComplaintWithConnection(client, complaintId);
        return {
          replayed: true,
          complaint: current.complaint,
          detail: current,
          log: this.describeLog(existingLog),
        };
      }

      const before = await this.readComplaintWithConnection(client, complaintId);
      if (before.complaint.status === 'resolved') {
        throw new ConflictException('Hồ sơ đã có kết luận.');
      }

      await client.query(
        `INSERT INTO order_complaint_status_events (
           complaint_id, status, actor_id, actor_name, note, created_at
         )
         VALUES ($1, $2, $3, $4, $5, statement_timestamp())`,
        [complaintId, action, account.id, account.displayName, note],
      );

      const snapshot = {
        complaintId,
        code: before.complaint.code,
        kind: before.complaint.kind,
        previousStatus: before.complaint.status,
        nextStatus: action,
        note,
      };

      const { rows: [insertedLog] } = await client.query<AuditLogRow>(
        `INSERT INTO support_reconciliation_logs (
           request_key, target_kind, target_id, complaint_id, owner_account_id, owner_name,
           target_code, marketplace_id, actor_id, actor_name, actor_role, action, outcome,
           points_delta, note, snapshot
         )
         VALUES ($1, 'complaint', $2, $2, $3, $4, $5, $6, $7, $8, 'support', $9, $10, 0, $11, $12::jsonb)
         RETURNING ${auditLogColumns.replaceAll('log.', '')}`,
        [
          requestKey,
          complaintId,
          before.complaint.owner.id,
          before.complaint.owner.displayName,
          before.complaint.code,
          before.complaint.marketplaceId,
          account.id,
          account.displayName,
          auditAction,
          action,
          note,
          JSON.stringify(snapshot),
        ],
      );

      const refreshed = await this.readComplaintWithConnection(client, complaintId);
      return {
        replayed: false,
        complaint: refreshed.complaint,
        detail: refreshed,
        log: this.describeLog(insertedLog),
      };
    });
  }

  async decideComplaint(account: Account, complaintId: string, body: unknown) {
    this.assertSupport(account);
    const payload = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
    const outcome = payload.outcome;
    if (outcome !== 'approved' && outcome !== 'rejected') {
      throw new BadRequestException('Chọn kết luận duyệt hoặc từ chối hợp lệ.');
    }
    const note = parseNote(payload.note, 'Lý do kết luận hồ sơ');
    const requestId = parseOptionalRequestId(payload.requestId);

    let requestedPoints: number | undefined;
    if (
      payload.adjustmentPoints !== undefined
      && payload.adjustmentPoints !== null
      && payload.adjustmentPoints !== ''
    ) {
      if (
        typeof payload.adjustmentPoints !== 'number'
        || !Number.isInteger(payload.adjustmentPoints)
        || payload.adjustmentPoints < 1
        || payload.adjustmentPoints > 100_000
      ) {
        throw new BadRequestException('Số điểm điều chỉnh phải là số nguyên dương từ 1 đến 100.000.');
      }
      if (outcome === 'rejected') {
        throw new BadRequestException('Kết luận từ chối không đi kèm điểm bù dương.');
      }
      requestedPoints = payload.adjustmentPoints;
    }

    const { rows: [owner] } = await this.db.query<{ accountId: string }>(
      `SELECT account_id AS "accountId" FROM order_complaints WHERE id = $1`,
      [complaintId],
    );
    if (!owner) {
      throw new NotFoundException('Không tìm thấy hồ sơ khiếu nại.');
    }

    const auditAction: SupportAuditAction =
      outcome === 'approved' ? 'complaint_approved' : 'complaint_rejected';

    return this.wallet.withWalletLock(owner.accountId, async (client) => {
      if (requestId) {
        const { rows: [foreignLog] } = await client.query<{ complaintId: string | null }>(
          `SELECT complaint_id AS "complaintId"
           FROM support_reconciliation_logs
           WHERE request_key = $1`,
          [`complaint-decide:${requestId}`],
        );
        if (foreignLog && foreignLog.complaintId !== complaintId) {
          throw new ConflictException('Mã yêu cầu quyết định đã được dùng cho một hồ sơ khác.');
        }
      }

      const current = await this.readComplaintWithConnection(client, complaintId);
      const existingDecision = current.complaint.decision;
      if (existingDecision) {
        if (existingDecision.outcome !== outcome) {
          throw new ConflictException('Hồ sơ đã có kết luận khác.');
        }
        if (
          outcome === 'approved'
          && requestedPoints !== undefined
          && existingDecision.adjustment !== null
          && existingDecision.adjustment.points !== requestedPoints
        ) {
          throw new ConflictException('Hồ sơ đã có kết luận với mức điểm điều chỉnh khác.');
        }

        const existingAuditLog = current.auditLogs.find(
          (l) => l.action === 'complaint_approved' || l.action === 'complaint_rejected',
        );
        if (existingAuditLog) {
          return {
            replayed: true,
            complaint: current.complaint,
            detail: current,
            log: existingAuditLog,
          };
        }

        // Backfill single audit log if the case had been decided earlier via legacy mock-decision endpoint
        const fallbackKey = `complaint-decide-legacy:${complaintId}`;
        const { rows: [legacyLog] } = await client.query<AuditLogRow>(
          `INSERT INTO support_reconciliation_logs (
             request_key, target_kind, target_id, complaint_id, owner_account_id, owner_name,
             target_code, marketplace_id, actor_id, actor_name, actor_role, action, outcome,
             ledger_entry_id, points_delta, note, snapshot
           )
           VALUES ($1, 'complaint', $2, $2, $3, $4, $5, $6, $7, $8, 'support', $9, $10, $11, $12, $13, $14::jsonb)
           ON CONFLICT (request_key) DO UPDATE SET request_key = EXCLUDED.request_key
           RETURNING ${auditLogColumns.replaceAll('log.', '')}`,
          [
            fallbackKey,
            complaintId,
            current.complaint.owner.id,
            current.complaint.owner.displayName,
            current.complaint.code,
            current.complaint.marketplaceId,
            account.id,
            account.displayName,
            auditAction,
            outcome,
            existingDecision.adjustment?.id ?? null,
            existingDecision.adjustment?.points ?? 0,
            existingDecision.note ?? existingDecision.message,
            JSON.stringify({
              complaintId,
              code: current.complaint.code,
              outcome,
              adjustment: existingDecision.adjustment,
            }),
          ],
        );
        const refreshed = await this.readComplaintWithConnection(client, complaintId);
        return {
          replayed: true,
          complaint: refreshed.complaint,
          detail: refreshed,
          log: this.describeLog(legacyLog),
        };
      }

      if (current.complaint.status === 'evidence_requested') {
        throw new ConflictException('Hồ sơ đang chờ minh chứng bổ sung.');
      }

      let message: string;
      let ledgerEntryId: string | null = null;
      let pointsDelta = 0;

      if (outcome === 'rejected') {
        message = `Từ chối khiếu nại: ${note}`;
      } else if (current.complaint.kind === 'order' && current.complaint.matched) {
        message = `Đơn đã xuất hiện trong Ví điểm. Điểm của đơn được xử lý theo kết quả đối soát. Phản hồi hỗ trợ: ${note}`;
      } else if (current.complaint.kind === 'order') {
        const points = requestedPoints ?? 120;
        const reason = `Bù điểm cho đơn chưa ghi nhận. ${note}`.slice(0, 500);
        const source = JSON.stringify([
          owner.accountId,
          current.complaint.marketplaceId,
          current.complaint.orderNumber,
        ]);
        const { rows: [insertedEntry] } = await client.query<{ id: string; points: number }>(
          `INSERT INTO point_ledger_entries (
             account_id, complaint_id, source_key, balance, points, reason, created_at
           )
           VALUES ($1, $2, $3, 'available', $4, $5, statement_timestamp())
           ON CONFLICT (source_key) DO NOTHING
           RETURNING id, points`,
          [owner.accountId, complaintId, `complaint:order:${source}`, points, reason],
        );
        if (insertedEntry) {
          ledgerEntryId = insertedEntry.id;
          pointsDelta = Number(insertedEntry.points);
          message = `Bù +${pointsDelta} điểm khả dụng cho đơn chưa ghi nhận. ${note}`;
        } else {
          message = `Điểm của đơn hoặc quà này đã được điều chỉnh ở hồ sơ khác. ${note}`;
        }
      } else {
        const { rows: [charge] } = await client.query<{ points: number }>(
          `SELECT -points AS points
           FROM point_ledger_entries
           WHERE account_id = $1 AND voucher_redemption_id = $2`,
          [owner.accountId, current.complaint.giftId],
        );
        if (!charge) {
          throw new ConflictException('Không tìm thấy bút toán đổi quà gốc.');
        }
        if (requestedPoints !== undefined && requestedPoints !== Number(charge.points)) {
          throw new BadRequestException(
            `Hoàn điểm khiếu nại quà phải khớp số điểm gốc đã trừ (${charge.points} điểm).`,
          );
        }
        const reason = `Hoàn điểm cho quà có vấn đề. ${note}`.slice(0, 500);
        const { rows: [insertedEntry] } = await client.query<{ id: string; points: number }>(
          `INSERT INTO point_ledger_entries (
             account_id, complaint_id, source_key, balance, points, reason, created_at
           )
           VALUES ($1, $2, $3, 'available', $4, $5, statement_timestamp())
           ON CONFLICT (source_key) DO NOTHING
           RETURNING id, points`,
          [
            owner.accountId,
            complaintId,
            `complaint:gift:${current.complaint.giftId}`,
            Number(charge.points),
            reason,
          ],
        );
        if (insertedEntry) {
          ledgerEntryId = insertedEntry.id;
          pointsDelta = Number(insertedEntry.points);
          message = `Hoàn +${pointsDelta} điểm khả dụng cho quà có vấn đề. ${note}`;
        } else {
          message = `Điểm của đơn hoặc quà này đã được điều chỉnh ở hồ sơ khác. ${note}`;
        }
      }

      await client.query(
        `INSERT INTO order_complaint_decisions (
           complaint_id, decided_by, outcome, message, note, request_id, decided_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, statement_timestamp())`,
        [complaintId, account.id, outcome, message, note, requestId],
      );

      await client.query(
        `INSERT INTO order_complaint_status_events (
           complaint_id, status, actor_id, actor_name, note, created_at
         )
         VALUES ($1, 'resolved', $2, $3, $4, statement_timestamp())`,
        [complaintId, account.id, account.displayName, note],
      );

      const snapshot = {
        complaintId,
        code: current.complaint.code,
        kind: current.complaint.kind,
        marketplaceId: current.complaint.marketplaceId,
        orderNumber: current.complaint.orderNumber,
        giftId: current.complaint.giftId,
        outcome,
        message,
        note,
        ledgerEntryId,
        pointsDelta,
      };

      const requestKey = `complaint-decide:${requestId ?? complaintId}`;
      const { rows: [insertedLog] } = await client.query<AuditLogRow>(
        `INSERT INTO support_reconciliation_logs (
           request_key, target_kind, target_id, complaint_id, owner_account_id, owner_name,
           target_code, marketplace_id, actor_id, actor_name, actor_role, action, outcome,
           ledger_entry_id, points_delta, note, snapshot
         )
         VALUES ($1, 'complaint', $2, $2, $3, $4, $5, $6, $7, $8, 'support', $9, $10, $11, $12, $13, $14::jsonb)
         RETURNING ${auditLogColumns.replaceAll('log.', '')}`,
        [
          requestKey,
          complaintId,
          current.complaint.owner.id,
          current.complaint.owner.displayName,
          current.complaint.code,
          current.complaint.marketplaceId,
          account.id,
          account.displayName,
          auditAction,
          outcome,
          ledgerEntryId,
          pointsDelta,
          note,
          JSON.stringify(snapshot),
        ],
      );

      const refreshed = await this.readComplaintWithConnection(client, complaintId);
      return {
        replayed: false,
        complaint: refreshed.complaint,
        detail: refreshed,
        log: this.describeLog(insertedLog),
      };
    });
  }

  async listHistory(
    account: Account,
    filters: { q?: string; targetKind?: string; orderLineId?: string; complaintId?: string } = {},
  ) {
    this.assertSupport(account);
    const clauses: string[] = [];
    const params: unknown[] = [];

    const targetKind = typeof filters.targetKind === 'string' ? filters.targetKind.trim() : '';
    if (targetKind && targetKind !== 'all') {
      if (targetKind !== 'order_line' && targetKind !== 'complaint') {
        throw new BadRequestException('Loại nhật ký lọc không hợp lệ.');
      }
      params.push(targetKind);
      clauses.push(`log.target_kind = $${params.length}`);
    }

    const orderLineId = typeof filters.orderLineId === 'string' ? filters.orderLineId.trim() : '';
    if (orderLineId) {
      if (!uuidPattern.test(orderLineId)) {
        throw new BadRequestException('Mã dòng đơn không hợp lệ.');
      }
      params.push(orderLineId);
      clauses.push(`log.order_line_id = $${params.length}`);
    }

    const complaintId = typeof filters.complaintId === 'string' ? filters.complaintId.trim() : '';
    if (complaintId) {
      if (!uuidPattern.test(complaintId)) {
        throw new BadRequestException('Mã hồ sơ khiếu nại không hợp lệ.');
      }
      params.push(complaintId);
      clauses.push(`log.complaint_id = $${params.length}`);
    }

    const q = typeof filters.q === 'string' ? filters.q.trim() : '';
    if (q) {
      params.push(`%${escapeLike(q)}%`);
      const p = `$${params.length}`;
      clauses.push(`(
        log.target_code ILIKE ${p} ESCAPE '\\'
        OR COALESCE(log.owner_name, '') ILIKE ${p} ESCAPE '\\'
        OR log.actor_name ILIKE ${p} ESCAPE '\\'
        OR log.note ILIKE ${p} ESCAPE '\\'
        OR COALESCE(log.source_event_id, '') ILIKE ${p} ESCAPE '\\'
      )`);
    }

    const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const { rows } = await this.db.query<AuditLogRow>(
      `SELECT ${auditLogColumns}
       FROM support_reconciliation_logs log
       ${whereSql}
       ORDER BY log.recorded_at DESC, log.id DESC
       LIMIT 120`,
      params,
    );

    return {
      logs: rows.map((row) => this.describeLog(row)),
    };
  }

  async resetMockState(account: Account, body: unknown) {
    this.assertSupport(account);
    const payload = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
    if (payload.reset !== true) {
      throw new BadRequestException('Truyền {"reset": true} để khôi phục dữ liệu mẫu đối soát.');
    }

    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      await seedReconciliationFixtures(client, { reset: true });
      await client.query('COMMIT');
      return { reset: true };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}

