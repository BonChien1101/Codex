exports.up = (pgm) => {
  pgm.sql(`
    ALTER TABLE accounts DROP CONSTRAINT accounts_role_check;
    ALTER TABLE accounts ADD CONSTRAINT accounts_role_check
      CHECK (role IN ('customer', 'support', 'editor', 'operator'));

    INSERT INTO accounts (auth_provider, auth_subject, display_name, saved_item, role)
    VALUES ('mock', 'demo-operator', 'Vận hành mẫu', '', 'operator')
    ON CONFLICT (auth_provider, auth_subject) DO UPDATE
      SET role = 'operator', display_name = EXCLUDED.display_name;

    ALTER TABLE voucher_rewards
      ADD COLUMN hidden boolean NOT NULL DEFAULT false,
      ADD COLUMN updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP;

    ALTER TABLE voucher_redemptions
      ADD COLUMN terms text;

    UPDATE voucher_redemptions AS gift
    SET terms = reward.terms
    FROM voucher_rewards AS reward
    WHERE reward.id = gift.reward_id AND gift.terms IS NULL;

    UPDATE voucher_redemptions
    SET terms = ''
    WHERE terms IS NULL;

    ALTER TABLE voucher_redemptions
      ALTER COLUMN terms SET NOT NULL;

    CREATE INDEX voucher_redemptions_reward_status_idx
      ON voucher_redemptions (reward_id, status);

    CREATE TABLE reward_inventory_logs (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      reward_id text NOT NULL REFERENCES voucher_rewards(id) ON DELETE CASCADE,
      actor_id uuid NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
      actor_name text NOT NULL,
      actor_role text NOT NULL CHECK (actor_role = 'operator'),
      action text NOT NULL CHECK (
        action IN ('created', 'updated', 'stock_adjusted', 'hidden', 'unhidden')
      ),
      note text NOT NULL CHECK (char_length(note) BETWEEN 1 AND 500),
      changed_fields text[] NOT NULL DEFAULT '{}',
      previous_total_stock integer CHECK (previous_total_stock IS NULL OR previous_total_stock >= 0),
      new_total_stock integer NOT NULL CHECK (new_total_stock >= 0),
      reserved_stock integer NOT NULL DEFAULT 0 CHECK (reserved_stock >= 0),
      previous_available_stock integer CHECK (previous_available_stock IS NULL OR previous_available_stock >= 0),
      new_available_stock integer NOT NULL CHECK (new_available_stock >= 0),
      previous_points_cost integer CHECK (previous_points_cost IS NULL OR previous_points_cost > 0),
      new_points_cost integer NOT NULL CHECK (new_points_cost > 0),
      snapshot jsonb NOT NULL,
      recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
    );

    CREATE INDEX reward_inventory_logs_recent_idx
      ON reward_inventory_logs (recorded_at DESC, id DESC);
    CREATE INDEX reward_inventory_logs_reward_idx
      ON reward_inventory_logs (reward_id, recorded_at DESC, id DESC);
  `);
};

exports.down = (pgm) => {
  pgm.dropTable('reward_inventory_logs');
  pgm.sql(`
    DROP INDEX IF EXISTS voucher_redemptions_reward_status_idx;

    ALTER TABLE voucher_redemptions
      DROP COLUMN IF EXISTS terms;

    ALTER TABLE voucher_rewards
      DROP COLUMN IF EXISTS updated_at,
      DROP COLUMN IF EXISTS hidden;

    DELETE FROM accounts WHERE auth_provider = 'mock' AND auth_subject = 'demo-operator';
    UPDATE accounts SET role = 'customer' WHERE role = 'operator';
    ALTER TABLE accounts DROP CONSTRAINT accounts_role_check;
    ALTER TABLE accounts ADD CONSTRAINT accounts_role_check
      CHECK (role IN ('customer', 'support', 'editor'));
  `);
};

