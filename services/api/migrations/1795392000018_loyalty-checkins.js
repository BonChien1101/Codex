const sampleRuleId = '0195f000-0000-7000-8000-000000000025';

exports.up = (pgm) => {
  pgm.sql(`
    CREATE TABLE loyalty_checkin_rules (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      campaign_key text NOT NULL DEFAULT 'daily-checkin',
      version integer NOT NULL CHECK (version >= 1),
      title text NOT NULL,
      time_zone text NOT NULL,
      daily_points integer[] NOT NULL CHECK (
        array_ndims(daily_points) = 1
        AND array_lower(daily_points, 1) = 1
        AND cardinality(daily_points) = 7
        AND array_position(daily_points, NULL) IS NULL
        AND 0 < ALL (daily_points)
      ),
      active boolean NOT NULL DEFAULT false,
      created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
      UNIQUE (campaign_key, version)
    );

    CREATE UNIQUE INDEX loyalty_checkin_rules_active_idx
      ON loyalty_checkin_rules (campaign_key) WHERE active;

    CREATE TABLE loyalty_rule_tiers (
      rule_id uuid NOT NULL REFERENCES loyalty_checkin_rules(id) ON DELETE CASCADE,
      tier_key text NOT NULL,
      name text NOT NULL,
      min_points integer NOT NULL CHECK (min_points >= 0),
      bonus_points integer NOT NULL CHECK (bonus_points >= 0),
      benefits text NOT NULL,
      PRIMARY KEY (rule_id, tier_key),
      UNIQUE (rule_id, min_points)
    );

    CREATE TABLE loyalty_checkins (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      campaign_key text NOT NULL DEFAULT 'daily-checkin',
      rule_id uuid NOT NULL REFERENCES loyalty_checkin_rules(id),
      rule_version integer NOT NULL CHECK (rule_version >= 1),
      time_zone text NOT NULL,
      period_key text NOT NULL,
      checkin_date date NOT NULL,
      day_number integer NOT NULL CHECK (day_number BETWEEN 1 AND 7),
      tier_key text NOT NULL,
      tier_name text NOT NULL,
      base_points integer NOT NULL CHECK (base_points > 0),
      bonus_points integer NOT NULL CHECK (bonus_points >= 0),
      total_points integer NOT NULL CHECK (total_points = base_points + bonus_points),
      created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
      UNIQUE (account_id, id),
      UNIQUE (account_id, campaign_key, checkin_date),
      UNIQUE (account_id, campaign_key, period_key, day_number)
    );

    CREATE INDEX loyalty_checkins_account_period_idx
      ON loyalty_checkins (account_id, campaign_key, period_key, day_number);

    INSERT INTO loyalty_checkin_rules (id, campaign_key, version, title, time_zone, daily_points, active)
    VALUES (
      '${sampleRuleId}',
      'daily-checkin',
      1,
      'Điểm danh tuần Noti',
      'Asia/Ho_Chi_Minh',
      ARRAY[10, 15, 20, 25, 30, 35, 50],
      true
    );

    INSERT INTO loyalty_rule_tiers (rule_id, tier_key, name, min_points, bonus_points, benefits)
    VALUES
      ('${sampleRuleId}', 'bronze', 'Đồng', 0, 0,
        'Nhận điểm cơ bản theo từng mốc ngày điểm danh trong tuần.'),
      ('${sampleRuleId}', 'silver', 'Bạc', 100, 5,
        'Cộng thêm 5 điểm khả dụng cho mỗi ngày điểm danh hợp lệ.'),
      ('${sampleRuleId}', 'gold', 'Vàng', 250, 15,
        'Cộng thêm 15 điểm khả dụng cho mỗi ngày điểm danh hợp lệ.');

    ALTER TABLE point_ledger_entries
      DROP CONSTRAINT point_ledger_entries_source_check,
      ADD COLUMN checkin_id uuid UNIQUE,
      ADD FOREIGN KEY (account_id, checkin_id)
        REFERENCES loyalty_checkins(account_id, id) ON DELETE CASCADE,
      ADD CONSTRAINT point_ledger_entries_source_check
        CHECK (num_nonnulls(order_line_id, voucher_redemption_id, complaint_id, checkin_id) = 1),
      ADD CONSTRAINT point_ledger_entries_checkin_credit_check
        CHECK (checkin_id IS NULL OR (balance = 'available' AND points > 0));
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    DELETE FROM point_ledger_entries WHERE checkin_id IS NOT NULL;
    ALTER TABLE point_ledger_entries
      DROP CONSTRAINT point_ledger_entries_checkin_credit_check,
      DROP CONSTRAINT point_ledger_entries_source_check,
      DROP COLUMN checkin_id,
      ADD CONSTRAINT point_ledger_entries_source_check
        CHECK (num_nonnulls(order_line_id, voucher_redemption_id, complaint_id) = 1);

    DROP TABLE loyalty_checkins;
    DROP TABLE loyalty_rule_tiers;
    DROP TABLE loyalty_checkin_rules;
  `);
};

