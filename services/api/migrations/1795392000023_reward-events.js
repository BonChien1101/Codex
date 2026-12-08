const activeWheelRuleId = '0195f000-0000-7000-8000-000000000031';
const endedShakeRuleId = '0195f000-0000-7000-8000-000000000032';

exports.up = (pgm) => {
  pgm.sql(`
    CREATE TABLE loyalty_reward_events (
      key text PRIMARY KEY CHECK (key ~ '^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])$'),
      title text NOT NULL,
      description text NOT NULL,
      game_kind text NOT NULL CHECK (game_kind IN ('spin_wheel', 'lucky_shake', 'fortune_bag')),
      approval_status text NOT NULL CHECK (approval_status IN ('approved_sample', 'pending_mechanism_check')),
      mechanism_note text NOT NULL,
      enabled boolean NOT NULL DEFAULT true,
      sort_order integer NOT NULL DEFAULT 1,
      starts_at timestamptz,
      ends_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
      CHECK (ends_at IS NULL OR (starts_at IS NOT NULL AND ends_at > starts_at)),
      CHECK (approval_status <> 'pending_mechanism_check' OR enabled = false)
    );

    CREATE TABLE loyalty_reward_event_rules (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      event_key text NOT NULL REFERENCES loyalty_reward_events(key) ON DELETE CASCADE,
      version integer NOT NULL CHECK (version >= 1),
      title text NOT NULL,
      time_zone text NOT NULL,
      turns_per_day integer NOT NULL DEFAULT 2 CHECK (turns_per_day >= 1 AND turns_per_day <= 20),
      active boolean NOT NULL DEFAULT false,
      created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
      UNIQUE (event_key, version)
    );

    CREATE UNIQUE INDEX loyalty_reward_event_rules_active_idx
      ON loyalty_reward_event_rules (event_key) WHERE active;

    CREATE TABLE loyalty_reward_event_outcomes (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      rule_id uuid NOT NULL REFERENCES loyalty_reward_event_rules(id) ON DELETE CASCADE,
      outcome_key text NOT NULL CHECK (outcome_key ~ '^[a-z0-9](?:[a-z0-9_-]{0,38}[a-z0-9])?$'),
      sort_order integer NOT NULL CHECK (sort_order >= 1),
      label text NOT NULL,
      reward_points integer NOT NULL CHECK (reward_points >= 0),
      weight integer NOT NULL DEFAULT 1 CHECK (weight >= 1),
      UNIQUE (rule_id, outcome_key)
    );

    CREATE TABLE loyalty_reward_event_plays (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      play_number bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
      account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      event_key text NOT NULL REFERENCES loyalty_reward_events(key) ON DELETE CASCADE,
      rule_id uuid NOT NULL REFERENCES loyalty_reward_event_rules(id),
      rule_version integer NOT NULL CHECK (rule_version >= 1),
      time_zone text NOT NULL,
      play_date date NOT NULL,
      period_key text NOT NULL,
      turn_number integer NOT NULL CHECK (turn_number >= 1),
      max_turns integer NOT NULL CHECK (max_turns >= 1 AND turn_number <= max_turns),
      request_id uuid NOT NULL,
      mock_outcome_mode text NOT NULL,
      outcome_key text NOT NULL,
      outcome_label text NOT NULL,
      reward_points integer NOT NULL CHECK (reward_points >= 0),
      created_at timestamptz NOT NULL,
      created_wall_at timestamptz NOT NULL DEFAULT statement_timestamp(),
      UNIQUE (account_id, id),
      UNIQUE (account_id, request_id),
      UNIQUE (account_id, event_key, play_date, turn_number)
    );

    CREATE INDEX loyalty_reward_event_plays_account_idx
      ON loyalty_reward_event_plays (account_id, created_at DESC, play_number DESC);

    CREATE INDEX loyalty_reward_event_plays_account_day_idx
      ON loyalty_reward_event_plays (account_id, event_key, play_date);

    INSERT INTO loyalty_reward_events (
      key, title, description, game_kind, approval_status, mechanism_note,
      enabled, sort_order, starts_at, ends_at
    )
    VALUES
      (
        'vong-quay-san-sale-mau',
        'Vòng quay săn sale mẫu',
        'Mini-game quay thưởng hằng ngày dùng thể lệ mẫu được duyệt cho bản thử, trả kết quả mock tái lập được và ghi điểm khả dụng vào Ví điểm.',
        'spin_wheel',
        'approved_sample',
        'Áp dụng thể lệ mẫu được duyệt cho bản thử (2 lượt mỗi ngày theo múi giờ chiến dịch, kết quả mock tái lập được).',
        true,
        1,
        CURRENT_TIMESTAMP - INTERVAL '30 days',
        CURRENT_TIMESTAMP + INTERVAL '90 days'
      ),
      (
        'lac-hop-qua-cuoi-tuan-mau',
        'Lắc hộp quà cuối tuần mẫu',
        'Sự kiện mini-game mẫu đã kết thúc kỳ tham gia để kiểm thử tái lập ca hết kỳ không phát sinh lượt chơi hay điểm thưởng mới.',
        'lucky_shake',
        'approved_sample',
        'Áp dụng thể lệ mẫu được duyệt cho bản thử; kỳ tham gia của đợt mẫu này đã kết thúc.',
        true,
        2,
        CURRENT_TIMESTAMP - INTERVAL '45 days',
        CURRENT_TIMESTAMP - INTERVAL '15 days'
      ),
      (
        'tui-than-tai',
        'Túi Thần Tài',
        'Chương trình Túi Thần Tài ghi nhận từ bản tham chiếu, hiện giữ trạng thái chờ đối chiếu cơ chế trước khi mở thể lệ thật.',
        'fortune_bag',
        'pending_mechanism_check',
        'Cơ chế nguồn lượt chơi, lịch mở, hạn mức tồn thưởng và cách trao giải của Túi Thần Tài cần đối chiếu trước khi dùng thể lệ thật.',
        false,
        3,
        NULL,
        NULL
      );

    INSERT INTO loyalty_reward_event_rules (
      id, event_key, version, title, time_zone, turns_per_day, active
    )
    VALUES
      (
        '${activeWheelRuleId}',
        'vong-quay-san-sale-mau',
        1,
        'Thể lệ mẫu vòng quay bản thử',
        'Asia/Ho_Chi_Minh',
        2,
        true
      ),
      (
        '${endedShakeRuleId}',
        'lac-hop-qua-cuoi-tuan-mau',
        1,
        'Thể lệ mẫu lắc hộp quà bản thử',
        'Asia/Ho_Chi_Minh',
        1,
        true
      );

    INSERT INTO loyalty_reward_event_outcomes (
      rule_id, outcome_key, sort_order, label, reward_points, weight
    )
    VALUES
      ('${activeWheelRuleId}', 'bonus_15', 1, 'Thưởng 15 điểm khả dụng', 15, 4),
      ('${activeWheelRuleId}', 'bonus_30', 2, 'Giải may mắn 30 điểm khả dụng', 30, 2),
      ('${activeWheelRuleId}', 'good_luck', 3, 'Chúc may mắn lần sau', 0, 2),
      ('${endedShakeRuleId}', 'gift_20', 1, 'Hộp quà 20 điểm khả dụng', 20, 3),
      ('${endedShakeRuleId}', 'good_luck', 2, 'Chúc may mắn lần sau', 0, 1);

    ALTER TABLE point_ledger_entries
      DROP CONSTRAINT point_ledger_entries_source_check,
      ADD COLUMN reward_event_play_id uuid,
      ADD FOREIGN KEY (account_id, reward_event_play_id)
        REFERENCES loyalty_reward_event_plays(account_id, id) ON DELETE CASCADE,
      ADD CONSTRAINT point_ledger_entries_source_check
        CHECK (
          num_nonnulls(
            order_line_id,
            voucher_redemption_id,
            complaint_id,
            checkin_id,
            mission_participation_id,
            community_mission_claim_id,
            referral_reward_id,
            deal_share_order_id,
            reward_event_play_id
          ) = 1
        ),
      ADD CONSTRAINT point_ledger_entries_reward_event_check
        CHECK (reward_event_play_id IS NULL OR (balance = 'available' AND points > 0));

    CREATE UNIQUE INDEX point_ledger_entries_reward_event_play_idx
      ON point_ledger_entries (reward_event_play_id)
      WHERE reward_event_play_id IS NOT NULL;
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    DELETE FROM point_ledger_entries WHERE reward_event_play_id IS NOT NULL;
    DROP INDEX IF EXISTS point_ledger_entries_reward_event_play_idx;
    ALTER TABLE point_ledger_entries
      DROP CONSTRAINT point_ledger_entries_reward_event_check,
      DROP CONSTRAINT point_ledger_entries_source_check,
      DROP COLUMN reward_event_play_id,
      ADD CONSTRAINT point_ledger_entries_source_check
        CHECK (
          num_nonnulls(
            order_line_id,
            voucher_redemption_id,
            complaint_id,
            checkin_id,
            mission_participation_id,
            community_mission_claim_id,
            referral_reward_id,
            deal_share_order_id
          ) = 1
        );

    DROP TABLE loyalty_reward_event_plays;
    DROP TABLE loyalty_reward_event_outcomes;
    DROP TABLE loyalty_reward_event_rules;
    DROP TABLE loyalty_reward_events;
  `);
};

