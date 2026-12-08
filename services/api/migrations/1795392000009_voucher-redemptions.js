exports.up = (pgm) => {
  pgm.sql(`
    CREATE TABLE voucher_rewards (
      id text PRIMARY KEY,
      title text NOT NULL,
      terms text NOT NULL,
      points_cost integer NOT NULL CHECK (points_cost > 0),
      stock integer NOT NULL CHECK (stock >= 0),
      expires_at timestamptz NOT NULL
    );

    CREATE TABLE voucher_redemptions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      reward_id text NOT NULL REFERENCES voucher_rewards(id),
      request_id uuid NOT NULL,
      title text NOT NULL,
      code text NOT NULL UNIQUE,
      expires_at timestamptz NOT NULL,
      created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
      UNIQUE (account_id, request_id),
      UNIQUE (account_id, id)
    );

    ALTER TABLE point_ledger_entries
      ALTER COLUMN order_line_id DROP NOT NULL,
      ADD COLUMN voucher_redemption_id uuid UNIQUE,
      ADD FOREIGN KEY (account_id, voucher_redemption_id)
        REFERENCES voucher_redemptions(account_id, id) ON DELETE CASCADE,
      ADD CHECK (num_nonnulls(order_line_id, voucher_redemption_id) = 1),
      ADD CHECK (voucher_redemption_id IS NULL OR (balance = 'available' AND points < 0));
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    DELETE FROM point_ledger_entries WHERE voucher_redemption_id IS NOT NULL;
    ALTER TABLE point_ledger_entries
      DROP COLUMN voucher_redemption_id,
      ALTER COLUMN order_line_id SET NOT NULL;
    DROP TABLE voucher_redemptions;
    DROP TABLE voucher_rewards;
  `);
};
