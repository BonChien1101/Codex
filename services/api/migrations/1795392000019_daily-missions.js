const sampleMissionRuleId = '0195f000-0000-7000-8000-000000000026';

exports.up = (pgm) => {
  pgm.sql(`
    CREATE TABLE loyalty_mission_rules (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      campaign_key text NOT NULL DEFAULT 'daily-missions',
      version integer NOT NULL CHECK (version >= 1),
      title text NOT NULL,
      time_zone text NOT NULL,
      ends_at timestamptz,
      active boolean NOT NULL DEFAULT false,
      created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
      UNIQUE (campaign_key, version)
    );

    CREATE UNIQUE INDEX loyalty_mission_rules_active_idx
      ON loyalty_mission_rules (campaign_key) WHERE active;

    CREATE TABLE loyalty_mission_definitions (
      rule_id uuid NOT NULL REFERENCES loyalty_mission_rules(id) ON DELETE CASCADE,
      mission_key text NOT NULL CHECK (mission_key ~ '^[a-z0-9_-]{1,50}$'),
      sort_order integer NOT NULL CHECK (sort_order >= 1),
      title text NOT NULL,
      description text NOT NULL,
      event_kind text NOT NULL CHECK (event_kind IN ('deal_view', 'qualifying_order')),
      target_count integer NOT NULL CHECK (target_count >= 1),
      min_order_points integer NOT NULL DEFAULT 0 CHECK (
        (event_kind = 'deal_view' AND min_order_points = 0)
        OR (event_kind = 'qualifying_order' AND min_order_points >= 1)
      ),
      reward_points integer NOT NULL CHECK (reward_points > 0),
      PRIMARY KEY (rule_id, mission_key)
    );

    CREATE TABLE loyalty_mission_participations (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      campaign_key text NOT NULL DEFAULT 'daily-missions',
      mission_key text NOT NULL,
      mission_date date NOT NULL,
      period_key text NOT NULL,
      rule_id uuid NOT NULL REFERENCES loyalty_mission_rules(id),
      rule_version integer NOT NULL CHECK (rule_version >= 1),
      time_zone text NOT NULL,
      sort_order integer NOT NULL DEFAULT 1,
      title text NOT NULL,
      description text NOT NULL,
      event_kind text NOT NULL CHECK (event_kind IN ('deal_view', 'qualifying_order')),
      target_count integer NOT NULL CHECK (target_count >= 1),
      min_order_points integer NOT NULL DEFAULT 0 CHECK (min_order_points >= 0),
      reward_points integer NOT NULL CHECK (reward_points > 0),
      progress_count integer NOT NULL DEFAULT 0 CHECK (
        progress_count >= 0 AND progress_count <= target_count
      ),
      state text NOT NULL DEFAULT 'in_progress' CHECK (
        (state = 'in_progress' AND progress_count < target_count AND completed_at IS NULL)
        OR (state = 'completed' AND progress_count = target_count AND completed_at IS NOT NULL)
        OR (state = 'expired' AND progress_count < target_count AND completed_at IS NULL)
      ),
      last_note text,
      started_at timestamptz NOT NULL,
      expires_at timestamptz NOT NULL CHECK (expires_at > started_at),
      completed_at timestamptz,
      expired_at timestamptz,
      UNIQUE (account_id, id),
      UNIQUE (account_id, campaign_key, mission_key, mission_date)
    );

    CREATE INDEX loyalty_mission_participations_account_date_idx
      ON loyalty_mission_participations (account_id, campaign_key, mission_date DESC, sort_order ASC);

    CREATE TABLE loyalty_mission_events (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      participation_id uuid NOT NULL REFERENCES loyalty_mission_participations(id) ON DELETE CASCADE,
      event_key text NOT NULL,
      event_label text NOT NULL,
      recorded_at timestamptz NOT NULL,
      UNIQUE (participation_id, event_key)
    );

    CREATE INDEX loyalty_mission_events_participation_idx
      ON loyalty_mission_events (participation_id, recorded_at ASC, id ASC);

    INSERT INTO loyalty_mission_rules (id, campaign_key, version, title, time_zone, active)
    VALUES (
      '${sampleMissionRuleId}',
      'daily-missions',
      1,
      'Nhiệm vụ hằng ngày Noti',
      'Asia/Ho_Chi_Minh',
      true
    );

    INSERT INTO loyalty_mission_definitions (
      rule_id, mission_key, sort_order, title, description,
      event_kind, target_count, min_order_points, reward_points
    )
    VALUES
      (
        '${sampleMissionRuleId}',
        'deal-explorer',
        1,
        'Khám phá 2 deal còn hạn',
        'Mở xem chi tiết 2 deal khác nhau còn hiệu lực trong ngày chiến dịch.',
        'deal_view',
        2,
        0,
        20
      ),
      (
        '${sampleMissionRuleId}',
        'qualifying-order',
        2,
        'Đơn mua đủ chuẩn trong ngày',
        'Có 1 đơn mua khớp lượt nhấp được sàn đối soát duyệt từ 100 điểm trở lên trong ngày chiến dịch.',
        'qualifying_order',
        1,
        100,
        35
      );

    ALTER TABLE point_ledger_entries
      DROP CONSTRAINT point_ledger_entries_source_check,
      ADD COLUMN mission_participation_id uuid UNIQUE,
      ADD FOREIGN KEY (account_id, mission_participation_id)
        REFERENCES loyalty_mission_participations(account_id, id) ON DELETE CASCADE,
      ADD CONSTRAINT point_ledger_entries_source_check
        CHECK (
          num_nonnulls(
            order_line_id,
            voucher_redemption_id,
            complaint_id,
            checkin_id,
            mission_participation_id
          ) = 1
        ),
      ADD CONSTRAINT point_ledger_entries_mission_credit_check
        CHECK (mission_participation_id IS NULL OR (balance = 'available' AND points > 0));
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    DELETE FROM point_ledger_entries WHERE mission_participation_id IS NOT NULL;
    ALTER TABLE point_ledger_entries
      DROP CONSTRAINT point_ledger_entries_mission_credit_check,
      DROP CONSTRAINT point_ledger_entries_source_check,
      DROP COLUMN mission_participation_id,
      ADD CONSTRAINT point_ledger_entries_source_check
        CHECK (num_nonnulls(order_line_id, voucher_redemption_id, complaint_id, checkin_id) = 1);

    DROP TABLE loyalty_mission_events;
    DROP TABLE loyalty_mission_participations;
    DROP TABLE loyalty_mission_definitions;
    DROP TABLE loyalty_mission_rules;
  `);
};

