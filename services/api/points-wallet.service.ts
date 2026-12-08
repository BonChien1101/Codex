import { Injectable } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';

import { AffiliateMarketplace, marketplaceNames, OrderStatus } from './affiliate/affiliate-provider';
import { Database } from './database';

interface LedgerMovement {
  id: string;
  balance: 'pending' | 'available';
  points: number;
  reason: string | null;
  createdAt: Date;
}

type WalletEntry = LedgerMovement & (
  | {
    orderLineId: string;
    orderNumber: string;
    productName: string;
    marketplaceId: AffiliateMarketplace;
    status: OrderStatus;
    sourceVersion: number;
  }
  | {
    orderLineId: null;
    giftTitle: string;
    complaintId: null;
    checkInId: null;
    missionParticipationId: null;
    communityMissionClaimId: null;
    referralRewardId: null;
    dealShareOrderId: null;
    rewardEventPlayId: null;
  }
  | {
    orderLineId: null;
    complaintId: string;
    complaintCode: string;
    checkInId: null;
    missionParticipationId: null;
    communityMissionClaimId: null;
    referralRewardId: null;
    dealShareOrderId: null;
    rewardEventPlayId: null;
  }
  | {
    orderLineId: null;
    complaintId: null;
    checkInId: string;
    checkInTitle: string;
    checkInDate: string;
    checkInPeriod: string;
    checkInDay: number;
    checkInTier: string;
    checkInRuleVersion: number;
    missionParticipationId: null;
    communityMissionClaimId: null;
    referralRewardId: null;
    dealShareOrderId: null;
    rewardEventPlayId: null;
  }
  | {
    orderLineId: null;
    complaintId: null;
    checkInId: null;
    missionParticipationId: string;
    missionTitle: string;
    missionDate: string;
    missionKey: string;
    missionRuleVersion: number;
    communityMissionClaimId: null;
    referralRewardId: null;
    dealShareOrderId: null;
    rewardEventPlayId: null;
  }
  | {
    orderLineId: null;
    complaintId: null;
    checkInId: null;
    missionParticipationId: null;
    communityMissionClaimId: string;
    communityMissionTitle: string;
    communityMissionClaimCode: string;
    communityMissionId: string;
    communityMissionRuleVersion: number;
    referralRewardId: null;
    dealShareOrderId: null;
    rewardEventPlayId: null;
  }
  | {
    orderLineId: null;
    complaintId: null;
    checkInId: null;
    missionParticipationId: null;
    communityMissionClaimId: null;
    referralRewardId: string;
    referralId: string;
    referralTitle: string;
    referralCode: string;
    referralRole: 'inviter' | 'invitee';
    referralRuleVersion: number;
    dealShareOrderId: null;
    rewardEventPlayId: null;
  }
  | {
    orderLineId: null;
    complaintId: null;
    checkInId: null;
    missionParticipationId: null;
    communityMissionClaimId: null;
    referralRewardId: null;
    dealShareOrderId: string;
    dealShareCode: string;
    dealShareCampaignKey: string;
    dealShareTitle: string;
    dealShareRuleVersion: number;
    rewardEventPlayId: null;
  }
  | {
    orderLineId: null;
    complaintId: null;
    checkInId: null;
    missionParticipationId: null;
    communityMissionClaimId: null;
    referralRewardId: null;
    dealShareOrderId: null;
    rewardEventPlayId: string;
    rewardEventPlayCode: string;
    rewardEventKey: string;
    rewardEventTitle: string;
    rewardEventOutcomeLabel: string;
    rewardEventRuleVersion: number;
  }
);

interface WalletOrder {
  id: string;
  orderNumber: string;
  productName: string;
  marketplaceId: AffiliateMarketplace;
  marketplaceName: string;
  status: OrderStatus;
  sourceVersion: number;
}

const heldPointsSql = `
  SELECT COALESCE(SUM(points_cost), 0) FROM voucher_redemptions
  WHERE account_id = $1 AND status IN ('pending', 'unknown')
`;

@Injectable()
export class PointsWalletService {
  constructor(private readonly db: Database) { }

  async read(accountId: string) {
    const { rows } = await this.db.query<WalletEntry & { heldPoints: string }>(`
      SELECT entry.id, entry.order_line_id AS "orderLineId", line.order_number AS "orderNumber",
        line.product_name AS "productName", line.marketplace_id AS "marketplaceId",
        line.status, line.source_version AS "sourceVersion", gift.title AS "giftTitle",
        entry.complaint_id AS "complaintId", 'KN-' || complaint.case_number AS "complaintCode",
        entry.checkin_id AS "checkInId",
        'Điểm danh ' || checkin.period_key || ' · Ngày ' || checkin.day_number AS "checkInTitle",
        to_char(checkin.checkin_date, 'YYYY-MM-DD') AS "checkInDate",
        checkin.period_key AS "checkInPeriod",
        checkin.day_number AS "checkInDay",
        checkin.tier_name AS "checkInTier",
        checkin.rule_version AS "checkInRuleVersion",
        entry.mission_participation_id AS "missionParticipationId",
        'Nhiệm vụ ' || to_char(mission.mission_date, 'YYYY-MM-DD') || ' · ' || mission.title AS "missionTitle",
        to_char(mission.mission_date, 'YYYY-MM-DD') AS "missionDate",
        mission.mission_key AS "missionKey",
        mission.rule_version AS "missionRuleVersion",
        entry.community_mission_claim_id AS "communityMissionClaimId",
        'Nhiệm vụ cộng đồng HSNV-' || cm_claim.claim_number || ' · ' || cm_claim.mission_title AS "communityMissionTitle",
        'HSNV-' || cm_claim.claim_number AS "communityMissionClaimCode",
        cm_claim.mission_id AS "communityMissionId",
        cm_claim.rule_version AS "communityMissionRuleVersion",
        entry.referral_reward_id AS "referralRewardId",
        referral.id AS "referralId",
        CASE
          WHEN ref_reward.recipient_role = 'inviter'
            THEN 'Giới thiệu bạn bè GTBB-' || referral.referral_number || ' · Người giới thiệu (' || referral.code || ')'
          WHEN ref_reward.recipient_role = 'invitee'
            THEN 'Giới thiệu bạn bè GTBB-' || referral.referral_number || ' · Nhập mã ' || referral.code
        END AS "referralTitle",
        'GTBB-' || referral.referral_number AS "referralCode",
        ref_reward.recipient_role AS "referralRole",
        ref_reward.rule_version AS "referralRuleVersion",
        entry.deal_share_order_id AS "dealShareOrderId",
        'CSDL-' || ds_order.share_order_number AS "dealShareCode",
        ds_order.campaign_key AS "dealShareCampaignKey",
        CASE
          WHEN entry.points > 0
            THEN 'Chia sẻ deal CSDL-' || ds_order.share_order_number || ' · ' || ds_offer.title
          ELSE 'Thu hồi thưởng chia sẻ CSDL-' || ds_order.share_order_number || ' · ' || ds_offer.title
        END AS "dealShareTitle",
        ds_order.rule_version AS "dealShareRuleVersion",
        entry.reward_event_play_id AS "rewardEventPlayId",
        'SKCT-' || re_play.play_number AS "rewardEventPlayCode",
        re_play.event_key AS "rewardEventKey",
        'Sự kiện có thưởng SKCT-' || re_play.play_number || ' · ' || re_event.title AS "rewardEventTitle",
        re_play.outcome_label AS "rewardEventOutcomeLabel",
        re_play.rule_version AS "rewardEventRuleVersion",
        entry.balance, entry.points, entry.reason, entry.created_at AS "createdAt",
        (${heldPointsSql}) AS "heldPoints"
      FROM point_ledger_entries entry
      LEFT JOIN affiliate_order_lines line ON line.id = entry.order_line_id
      LEFT JOIN voucher_redemptions gift ON gift.id = entry.voucher_redemption_id
      LEFT JOIN order_complaints complaint ON complaint.id = entry.complaint_id
      LEFT JOIN loyalty_checkins checkin ON checkin.id = entry.checkin_id
      LEFT JOIN loyalty_mission_participations mission ON mission.id = entry.mission_participation_id
      LEFT JOIN loyalty_community_mission_claims cm_claim ON cm_claim.id = entry.community_mission_claim_id
      LEFT JOIN loyalty_referral_rewards ref_reward ON ref_reward.id = entry.referral_reward_id
      LEFT JOIN loyalty_referrals referral ON referral.id = ref_reward.referral_id
      LEFT JOIN loyalty_deal_share_orders ds_order ON ds_order.id = entry.deal_share_order_id
      LEFT JOIN offers ds_offer ON ds_offer.id = ds_order.offer_id
      LEFT JOIN loyalty_reward_event_plays re_play ON re_play.id = entry.reward_event_play_id
      LEFT JOIN loyalty_reward_events re_event ON re_event.key = re_play.event_key
      WHERE entry.account_id = $1
      ORDER BY entry.created_at DESC, entry.balance, entry.id
    `, [accountId]);

    const balances = { available: 0, pending: 0 };
    const orders = new Map<string, WalletOrder>();
    const entries = rows.map((entry) => {
      const { id, balance, points, reason, createdAt } = entry;
      balances[balance] += points;
      const movement = { id, balance, points, reason, createdAt };
      if (entry.orderLineId === null) {
        if (entry.complaintId !== null) {
          return { ...movement, complaintId: entry.complaintId, complaintCode: entry.complaintCode };
        }
        if (entry.checkInId !== null) {
          return {
            ...movement,
            checkInId: entry.checkInId,
            checkInTitle: entry.checkInTitle,
            checkInDate: entry.checkInDate,
            periodKey: entry.checkInPeriod,
            dayNumber: entry.checkInDay,
            tierName: entry.checkInTier,
            ruleVersion: entry.checkInRuleVersion,
          };
        }
        if (entry.missionParticipationId !== null) {
          return {
            ...movement,
            missionParticipationId: entry.missionParticipationId,
            missionTitle: entry.missionTitle,
            missionDate: entry.missionDate,
            missionKey: entry.missionKey,
            ruleVersion: entry.missionRuleVersion,
          };
        }
        if (entry.communityMissionClaimId !== null) {
          return {
            ...movement,
            communityMissionClaimId: entry.communityMissionClaimId,
            communityMissionTitle: entry.communityMissionTitle,
            communityMissionClaimCode: entry.communityMissionClaimCode,
            communityMissionId: entry.communityMissionId,
            ruleVersion: entry.communityMissionRuleVersion,
          };
        }
        if (entry.referralRewardId !== null) {
          return {
            ...movement,
            referralRewardId: entry.referralRewardId,
            referralId: entry.referralId,
            referralTitle: entry.referralTitle,
            referralCode: entry.referralCode,
            referralRole: entry.referralRole,
            ruleVersion: entry.referralRuleVersion,
          };
        }
        if (entry.dealShareOrderId !== null) {
          return {
            ...movement,
            dealShareOrderId: entry.dealShareOrderId,
            dealShareCode: entry.dealShareCode,
            dealShareCampaignKey: entry.dealShareCampaignKey,
            dealShareTitle: entry.dealShareTitle,
            ruleVersion: entry.dealShareRuleVersion,
          };
        }
        if (entry.rewardEventPlayId !== null) {
          return {
            ...movement,
            rewardEventPlayId: entry.rewardEventPlayId,
            rewardEventPlayCode: entry.rewardEventPlayCode,
            rewardEventKey: entry.rewardEventKey,
            rewardEventTitle: entry.rewardEventTitle,
            rewardEventOutcomeLabel: entry.rewardEventOutcomeLabel,
            ruleVersion: entry.rewardEventRuleVersion,
          };
        }
        return { ...movement, giftTitle: entry.giftTitle };
      }

      const { orderLineId, orderNumber, productName, marketplaceId, status, sourceVersion } = entry;
      orders.set(orderLineId, {
        id: orderLineId,
        orderNumber,
        productName,
        marketplaceId,
        marketplaceName: marketplaceNames[marketplaceId],
        status,
        sourceVersion,
      });
      return { ...movement, orderLineId, orderNumber };
    });
    const heldPoints = Number(rows[0]?.heldPoints ?? 0);
    const pointsDebt = Math.max(0, -balances.available);
    balances.available = Math.max(0, balances.available - heldPoints);
    return { balances, heldPoints, pointsDebt, orders: [...orders.values()], entries };
  }

  async availablePoints(connection: Pool | PoolClient, accountId: string) {
    const { rows: [balance] } = await connection.query<{ points: string }>(`
      SELECT COALESCE(SUM(points), 0) - (${heldPointsSql}) AS points FROM point_ledger_entries
      WHERE account_id = $1 AND balance = 'available'
    `, [accountId]);
    return Number(balance.points);
  }

  async withWalletLock<T>(accountId: string, operation: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT id FROM accounts WHERE id = $1 FOR NO KEY UPDATE', [accountId]);
      const result = await operation(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}
