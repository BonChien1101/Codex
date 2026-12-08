import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PoolClient } from 'pg';

import { DailyMissionsService } from '../loyalty/daily-missions.service';
import { DealSharesService } from '../loyalty/deal-shares.service';
import { ReferralsService } from '../loyalty/referrals.service';
import { PointsWalletService } from '../points-wallet.service';
import { AffiliateMarketplace, AffiliateProvider, OrderStatus, ReconciliationStatus, ReturnPolicy } from './affiliate-provider';

interface OrderLine {
  id: string;
  marketplaceId: AffiliateMarketplace;
  status: OrderStatus;
  sourceVersion: number;
  returnPolicy: ReturnPolicy;
  points: number;
}

interface SourceEvent {
  eventId: string;
  version: number;
  status: ReconciliationStatus;
}

export interface ReconciliationExecutionResult {
  status: OrderStatus;
  outcome: 'applied' | 'duplicate' | 'stale' | 'ignored';
  receiptId: string | null;
  ledgerEntryId: string | null;
  pointsDelta: number;
}

@Injectable()
export class AffiliateReconciliationService {
  constructor(
    private readonly wallet: PointsWalletService,
    private readonly provider: AffiliateProvider,
    private readonly missions: DailyMissionsService,
    private readonly referrals: ReferralsService,
    private readonly dealShares: DealSharesService,
  ) {}

  async simulateSettlement(accountId: string, orderLineId: string, scenario: unknown) {
    if (scenario !== 'approved' && scenario !== 'rejected') {
      throw new BadRequestException('Hãy chọn kịch bản duyệt hoặc từ chối điểm.');
    }
    const { status } = await this.reconcile(accountId, orderLineId, {
      eventId: `mock-settlement:${orderLineId.toLowerCase()}:${scenario}`,
      version: 2,
      status: scenario,
    });
    if (status !== scenario) throw new ConflictException('Đơn đã được xử lý. Hãy làm mới Ví điểm.');
    return { status };
  }

  simulateEvent(accountId: string, orderLineId: string, eventId: unknown, version: unknown, status: unknown) {
    if (typeof eventId !== 'string' || !/^[\w:-]{1,128}$/.test(eventId)
      || typeof version !== 'number' || !Number.isInteger(version) || version < 1 || version > 2_147_483_647
      || (status !== 'approved' && status !== 'rejected' && status !== 'returned')) {
      throw new BadRequestException('Hãy nhập mã sự kiện, phiên bản nguồn và trạng thái hợp lệ.');
    }
    return this.reconcile(accountId, orderLineId, { eventId, version, status });
  }

  async simulateSpend(accountId: string, orderLineId: string, requestId: string, points: unknown) {
    if (typeof points !== 'number' || !Number.isInteger(points) || points < 1 || points > 2_147_483_647) {
      throw new BadRequestException('Hãy nhập số nguyên dương cho số điểm muốn dùng.');
    }
    return this.wallet.withWalletLock(accountId, async (client) => {
      const line = await this.findLine(client, accountId, orderLineId);
      const sourceKey = `affiliate-mock-spend:${accountId}:${requestId.toLowerCase()}`;
      const { rows: [previous] } = await client.query<{ lineId: string; points: number }>(`
        SELECT order_line_id AS "lineId", points FROM point_ledger_entries WHERE source_key = $1
      `, [sourceKey]);
      if (previous) {
        if (previous.lineId !== line.id || previous.points !== -points) {
          throw new ConflictException('Mã yêu cầu đã được dùng cho một giao dịch khác.');
        }
        return { points };
      }
      if (line.status !== 'approved' || await this.wallet.availablePoints(client, accountId) < points) {
        throw new ConflictException('Cần dòng đơn đã duyệt và đủ điểm khả dụng.');
      }
      await client.query(`
        INSERT INTO point_ledger_entries (account_id, order_line_id, source_key, balance, points, reason, created_at)
        VALUES ($1, $2, $3, 'available', $4, 'Mô phỏng sử dụng điểm.', statement_timestamp())
      `, [accountId, line.id, sourceKey, -points]);
      return { points };
    });
  }

  reconcileWithClient(
    client: PoolClient,
    accountId: string,
    orderLineId: string,
    event: SourceEvent,
  ): Promise<ReconciliationExecutionResult> {
    return this.executeReconciliation(client, accountId, orderLineId, event);
  }

  private reconcile(accountId: string, orderLineId: string, event: SourceEvent) {
    return this.wallet.withWalletLock(accountId, async (client) => {
      const { status, outcome } = await this.executeReconciliation(client, accountId, orderLineId, event);
      return { status, outcome };
    });
  }

  private async executeReconciliation(
    client: PoolClient,
    accountId: string,
    orderLineId: string,
    event: SourceEvent,
  ): Promise<ReconciliationExecutionResult> {
    const line = await this.findLine(client, accountId, orderLineId);
    const reason = this.provider.mockReconciliationReason(event.status);
    const { rows: [receipt] } = await client.query<{ id: string }>(`
      INSERT INTO affiliate_order_events (marketplace_id, source_event_id, order_line_id, source_version, status, reason)
      VALUES ($1, $2, $3, $4, $5, $6)
      ON CONFLICT (marketplace_id, source_event_id) DO NOTHING
      RETURNING id
    `, [line.marketplaceId, event.eventId, line.id, event.version, event.status, reason]);
    if (!receipt) {
      const { rows: [previous] } = await client.query<SourceEvent & { id: string; lineId: string }>(`
        SELECT id, order_line_id AS "lineId", source_version AS version, status
        FROM affiliate_order_events WHERE marketplace_id = $1 AND source_event_id = $2
      `, [line.marketplaceId, event.eventId]);
      if (previous.lineId !== line.id || previous.version !== event.version || previous.status !== event.status) {
        throw new ConflictException('Mã sự kiện đã được dùng cho một nội dung khác.');
      }
      const { rows: existingMovements } = await client.query<{ id: string; balance: string; points: number }>(`
        SELECT id, balance, points
        FROM point_ledger_entries
        WHERE order_line_id = $1 AND source_key LIKE 'affiliate-event:' || $2 || ':%'
        ORDER BY CASE WHEN balance = 'available' THEN 0 ELSE 1 END, created_at ASC
      `, [line.id, previous.id]);
      const netAvailable = existingMovements
        .filter((m) => m.balance === 'available')
        .reduce((sum, m) => sum + m.points, 0);
      return {
        status: line.status,
        outcome: 'duplicate',
        receiptId: previous.id,
        ledgerEntryId: existingMovements[0]?.id ?? null,
        pointsDelta: netAvailable,
      };
    }
    if (event.version <= line.sourceVersion) {
      return { status: line.status, outcome: 'stale', receiptId: receipt.id, ledgerEntryId: null, pointsDelta: 0 };
    }
    if (event.status !== line.status && line.status !== 'pending' && event.status !== 'returned') {
      return { status: line.status, outcome: 'ignored', receiptId: receipt.id, ledgerEntryId: null, pointsDelta: 0 };
    }

    const pending = line.status === 'pending' ? -line.points : 0;
    const available = line.points * (Number(event.status === 'approved') - Number(line.status === 'approved'));
    let waivedPoints = 0;
    if (available < 0 && line.returnPolicy === 'waive-shortfall') {
      const spendable = Math.max(0, await this.wallet.availablePoints(client, accountId));
      waivedPoints = Math.max(0, -available - spendable);
    }

    await client.query(`
      UPDATE affiliate_order_lines SET status = $2, source_version = $3 WHERE id = $1
    `, [line.id, event.status, event.version]);
    const { rows: insertedMovements } = await client.query<{ id: string; balance: string; points: number; sourceKey: string }>(`
      INSERT INTO point_ledger_entries (account_id, order_line_id, source_key, balance, points, reason, created_at)
      SELECT $1, $2, 'affiliate-event:' || $3::text || ':' || movement.kind, movement.balance, movement.points,
        movement.reason, statement_timestamp()
      FROM (VALUES
        ('pending', 'pending', $4::integer, $7::text),
        ('available', 'available', $5::integer, $7::text),
        ('waiver', 'available', $6::integer, 'Thể lệ bù phần điểm thu hồi vượt số dư khả dụng.')
      ) AS movement(kind, balance, points, reason)
      WHERE movement.points <> 0
      RETURNING id, balance, points, source_key AS "sourceKey"
    `, [accountId, line.id, receipt.id, pending, available, waivedPoints, reason]);
    if (event.status === 'approved') {
      await this.missions.onOrderApproved(client, accountId, line.id);
    }
    await this.referrals.onOrderReconciled(client, accountId, line.id);
    await this.dealShares.onOrderReconciled(client, accountId, line.id);

    const primaryEntry =
      insertedMovements.find((m) => m.sourceKey.endsWith(':available'))
      ?? insertedMovements[0]
      ?? null;
    return {
      status: event.status,
      outcome: 'applied',
      receiptId: receipt.id,
      ledgerEntryId: primaryEntry?.id ?? null,
      pointsDelta: available + waivedPoints,
    };
  }

  private async findLine(client: PoolClient, accountId: string, orderLineId: string) {
    const { rows: [line] } = await client.query<OrderLine>(`
      SELECT line.id, line.marketplace_id AS "marketplaceId", line.status, credit.points,
        line.source_version AS "sourceVersion", line.return_policy AS "returnPolicy"
      FROM affiliate_order_lines AS line
      JOIN point_ledger_entries AS credit ON credit.source_key = 'affiliate-pending:' || line.id
      WHERE line.id = $1 AND credit.account_id = $2
      FOR NO KEY UPDATE OF line
    `, [orderLineId, accountId]);
    if (!line) throw new NotFoundException('Không tìm thấy dòng đơn tích điểm.');
    return line;
  }
}
