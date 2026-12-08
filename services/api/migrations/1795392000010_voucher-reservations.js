exports.up = (pgm) => {
  pgm.sql(`
    ALTER TABLE voucher_redemptions
      ALTER COLUMN code DROP NOT NULL,
      ADD COLUMN status text NOT NULL DEFAULT 'issued'
        CHECK (status IN ('pending', 'unknown', 'issued', 'failed')),
      ADD COLUMN points_cost integer CHECK (points_cost > 0),
      ADD CHECK ((status = 'issued') = (code IS NOT NULL));

    UPDATE voucher_redemptions AS gift SET points_cost = -entry.points
    FROM point_ledger_entries AS entry WHERE entry.voucher_redemption_id = gift.id;

    ALTER TABLE voucher_redemptions
      ALTER COLUMN points_cost SET NOT NULL,
      ALTER COLUMN status DROP DEFAULT;

    CREATE INDEX voucher_redemptions_active_holds
      ON voucher_redemptions (account_id) WHERE status IN ('pending', 'unknown');
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    UPDATE voucher_rewards AS reward SET stock = reward.stock + holds.units
    FROM (
      SELECT reward_id, COUNT(*) AS units FROM voucher_redemptions
      WHERE status IN ('pending', 'unknown') GROUP BY reward_id
    ) AS holds WHERE holds.reward_id = reward.id;

    DELETE FROM voucher_redemptions WHERE status <> 'issued';
    ALTER TABLE voucher_redemptions
      ALTER COLUMN code SET NOT NULL,
      DROP COLUMN status,
      DROP COLUMN points_cost;
  `);
};
