import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PoolClient } from 'pg';

import { Database } from '../database';
import { LoyaltyClock } from '../loyalty/campaign-time';
import { PointsWalletService } from '../points-wallet.service';
import { MockDeliveryStatus, mockDeliveryStages, MockSupplier, MockSupplierOutcome, RewardKind } from './mock-supplier';

interface Reward {
  id: string;
  kind: RewardKind;
  title: string;
  terms: string;
  pointsCost: number;
  stock: number;
  expiresAt: Date;
}

interface LockedReward extends Reward {
  hidden: boolean;
}

interface Gift {
  id: string;
  rewardId: string;
  kind: RewardKind;
  title: string;
  terms: string;
  pointsCost: number;
  code: string | null;
  status: 'pending' | MockSupplierOutcome;
  expiresAt: Date;
}

interface GiftRecord extends Gift {
  deliveryAddress: string | null;
  deliveryStatus: MockDeliveryStatus | null;
}

const rewardFields = 'id, kind, title, terms, points_cost AS "pointsCost", stock, expires_at AS "expiresAt"';
const redemptionFields =
  'id, reward_id AS "rewardId", kind, title, terms, points_cost AS "pointsCost", code, status, expires_at AS "expiresAt"';
const ledgerReasons: Record<RewardKind, string> = {
  voucher: 'Đổi điểm lấy voucher.',
  phone_card: 'Đổi điểm lấy thẻ điện thoại.',
  physical: 'Đổi điểm lấy quà vật lý.',
};

@Injectable()
export class RewardsService {
  constructor(
    private readonly db: Database,
    private readonly wallet: PointsWalletService,
    private readonly supplier: MockSupplier,
    private readonly clock: LoyaltyClock,
  ) {}

  async catalog(accountId: string) {
    const [{ rows: rewards }, available] = await Promise.all([
      this.db.query<Reward>(
        `SELECT ${rewardFields} FROM voucher_rewards WHERE NOT hidden ORDER BY points_cost, id`,
      ),
      this.wallet.availablePoints(this.db, accountId),
    ]);
    const now = this.clock.now().getTime();
    return {
      rewards: rewards.map((reward) => ({ ...reward, expired: reward.expiresAt.getTime() <= now })),
      available: Math.max(0, available),
    };
  }

  async gifts(accountId: string) {
    const { rows: gifts } = await this.db.query<Gift>(`
      SELECT ${redemptionFields} FROM voucher_redemptions WHERE account_id = $1
      ORDER BY created_at DESC, id
    `, [accountId]);
    return { gifts };
  }

  async giftDetails(accountId: string, redemptionId: string) {
    const { gift, deliveryAddress, deliveryStatus } = await this.findGift(this.db, accountId, redemptionId);
    if (gift.kind === 'phone_card' && gift.status === MockSupplierOutcome.Issued) {
      return { ...gift, instructions: this.supplier.phoneCardInstructions() };
    }
    if (deliveryAddress && deliveryStatus) {
      return { ...gift, delivery: this.supplier.deliveryDetails(deliveryAddress, deliveryStatus) };
    }
    return gift;
  }

  mockDelivery(accountId: string, redemptionId: string, target: MockDeliveryStatus) {
    return this.wallet.withWalletLock(accountId, async (client) => {
      const { gift, deliveryAddress, deliveryStatus } = await this.findGift(client, accountId, redemptionId);
      if (!deliveryAddress || !deliveryStatus) {
        throw new ConflictException('Quà chưa có thông tin giao hàng.');
      }
      const currentStep = mockDeliveryStages.indexOf(deliveryStatus);
      const targetStep = mockDeliveryStages.indexOf(target);
      if (targetStep > currentStep + 1) throw new ConflictException('Chưa đến bước giao hàng này.');
      if (targetStep <= currentStep) {
        return { ...gift, delivery: this.supplier.deliveryDetails(deliveryAddress, deliveryStatus) };
      }
      await client.query('UPDATE voucher_redemptions SET delivery_status = $2 WHERE id = $1', [gift.id, target]);
      return { ...gift, delivery: this.supplier.deliveryDetails(deliveryAddress, target) };
    });
  }

  redeem(accountId: string, rewardId: string, requestId: string, defer: boolean) {
    return this.wallet.withWalletLock(accountId, async (client) => {
      const { rows: [previous] } = await client.query<Gift>(`
        SELECT ${redemptionFields} FROM voucher_redemptions WHERE account_id = $1 AND request_id = $2
      `, [accountId, requestId]);
      if (previous) {
        if (previous.rewardId !== rewardId) {
          throw new ConflictException({ code: 'request_conflict', message: 'Mã yêu cầu đã được dùng cho quà khác.' });
        }
        return previous;
      }

      const { rows: [reward] } = await client.query<LockedReward>(`
        SELECT ${rewardFields}, hidden FROM voucher_rewards WHERE id = $1 FOR NO KEY UPDATE
      `, [rewardId]);
      if (!reward || reward.hidden) throw new NotFoundException('Không tìm thấy quà.');
      if (reward.expiresAt.getTime() <= this.clock.now().getTime()) {
        throw new ConflictException({ code: 'expired', message: 'Quà đã hết hạn.' });
      }
      if (reward.stock === 0) {
        throw new ConflictException({ code: 'out_of_stock', message: 'Quà đã hết hàng.' });
      }
      if (await this.wallet.availablePoints(client, accountId) < reward.pointsCost) {
        throw new ConflictException({ code: 'insufficient_points', message: 'Bạn chưa đủ điểm khả dụng.' });
      }

      const { rows: [gift] } = await client.query<Gift>(`
        INSERT INTO voucher_redemptions (
          account_id, reward_id, request_id, title, terms, points_cost, expires_at, kind, status
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending')
        RETURNING ${redemptionFields}
      `, [
        accountId,
        reward.id,
        requestId,
        reward.title,
        reward.terms,
        reward.pointsCost,
        reward.expiresAt,
        reward.kind,
      ]);
      await client.query('UPDATE voucher_rewards SET stock = stock - 1 WHERE id = $1', [reward.id]);

      return defer ? gift : this.applyOutcome(client, gift, MockSupplierOutcome.Issued);
    });
  }

  mockCallback(accountId: string, redemptionId: string, outcome: MockSupplierOutcome) {
    return this.wallet.withWalletLock(accountId, async (client) => {
      const { gift } = await this.findGift(client, accountId, redemptionId);
      return this.applyOutcome(client, gift, outcome);
    });
  }

  private async findGift(client: Database | PoolClient, accountId: string, redemptionId: string) {
    const { rows: [row] } = await client.query<GiftRecord>(`
      SELECT ${redemptionFields}, delivery_address AS "deliveryAddress", delivery_status AS "deliveryStatus"
      FROM voucher_redemptions WHERE account_id = $1 AND id = $2
    `, [accountId, redemptionId]);
    if (!row) throw new NotFoundException('Không tìm thấy yêu cầu đổi quà.');
    const { deliveryAddress, deliveryStatus, ...gift } = row;
    return { gift, deliveryAddress, deliveryStatus };
  }

  private async applyOutcome(client: PoolClient, gift: Gift, outcome: MockSupplierOutcome) {
    // The wallet lock serializes callbacks with replays and makes terminal outcomes final.
    if (gift.status === outcome || gift.status === MockSupplierOutcome.Issued || gift.status === MockSupplierOutcome.Failed) {
      return gift;
    }

    await client.query('SELECT id FROM voucher_rewards WHERE id = $1 FOR NO KEY UPDATE', [gift.rewardId]);

    let code: string | null = null;
    let deliveryAddress: string | null = null;
    if (outcome === MockSupplierOutcome.Issued) {
      ({ code, deliveryAddress } = this.supplier.fulfill(gift.kind));
      await client.query(`
        INSERT INTO point_ledger_entries (account_id, voucher_redemption_id, source_key, balance, points, reason, created_at)
        SELECT account_id, id, $2, 'available', -points_cost, $3, statement_timestamp()
        FROM voucher_redemptions WHERE id = $1
      `, [gift.id, `voucher-redemption:${gift.id}`, ledgerReasons[gift.kind]]);
    } else if (outcome === MockSupplierOutcome.Failed) {
      await client.query('UPDATE voucher_rewards SET stock = stock + 1 WHERE id = $1', [gift.rewardId]);
    }

    const { rows: [updated] } = await client.query<Gift>(`
      UPDATE voucher_redemptions SET status = $2, code = $3, delivery_address = $4, delivery_status = $5
      WHERE id = $1 RETURNING ${redemptionFields}
    `, [gift.id, outcome, code, deliveryAddress, deliveryAddress ? MockDeliveryStatus.Preparing : null]);
    return updated;
  }
}
