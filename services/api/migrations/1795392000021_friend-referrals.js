const sampleReferralRuleId = '0195f000-0000-7000-8000-000000000028';
const sampleExpiredReferralCodeId = '0195f000-0000-7000-8000-000000000201';

exports.up = (pgm) => {
  pgm.sql(`
    INSERT INTO accounts (auth_provider, auth_subject, display_name, saved_item, role)
    VALUES ('mock', 'demo-c', 'Tài khoản C', 'Bàn phím', 'customer')
    ON CONFLICT (auth_provider, auth_subject) DO NOTHING;

    CREATE TABLE loyalty_referral_rules (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      campaign_key text NOT NULL DEFAULT 'friend-referrals',
      version integer NOT NULL CHECK (version >= 1),
      title text NOT NULL,
      time_zone text NOT NULL,
      target_orders integer NOT NULL DEFAULT 1 CHECK (target_orders >= 1),
      min_order_points integer NOT NULL DEFAULT 100 CHECK (min_order_points >= 1),
      completion_hours integer NOT NULL DEFAULT 168 CHECK (completion_hours >= 1),
      inviter_reward_points integer NOT NULL CHECK (inviter_reward_points >= 0),
      invitee_reward_points integer NOT NULL CHECK (invitee_reward_points >= 0),
      max_referrals_per_inviter integer NOT NULL DEFAULT 50 CHECK (max_referrals_per_inviter >= 1),
      ends_at timestamptz,
      active boolean NOT NULL DEFAULT false,
      created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
      UNIQUE (campaign_key, version),
      CHECK (inviter_reward_points > 0 OR invitee_reward_points > 0)
    );

    CREATE UNIQUE INDEX loyalty_referral_rules_active_idx
      ON loyalty_referral_rules (campaign_key) WHERE active;

    CREATE TABLE loyalty_referral_codes (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      campaign_key text NOT NULL DEFAULT 'friend-referrals',
      owner_id uuid REFERENCES accounts(id) ON DELETE CASCADE,
      code text NOT NULL CHECK (code ~ '^[A-Z0-9](?:[A-Z0-9-]{2,18}[A-Z0-9])$'),
      rule_id uuid NOT NULL REFERENCES loyalty_referral_rules(id),
      rule_version integer NOT NULL CHECK (rule_version >= 1),
      starts_at timestamptz NOT NULL,
      expires_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
      UNIQUE (campaign_key, code),
      CHECK (expires_at IS NULL OR expires_at > starts_at)
    );

    CREATE UNIQUE INDEX loyalty_referral_codes_owner_idx
      ON loyalty_referral_codes (campaign_key, owner_id) WHERE owner_id IS NOT NULL;

    CREATE TABLE loyalty_referrals (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      referral_number bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
      campaign_key text NOT NULL DEFAULT 'friend-referrals',
      code_id uuid NOT NULL REFERENCES loyalty_referral_codes(id),
      code text NOT NULL,
      inviter_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      invitee_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      rule_id uuid NOT NULL REFERENCES loyalty_referral_rules(id),
      rule_version integer NOT NULL CHECK (rule_version >= 1),
      time_zone text NOT NULL,
      target_orders integer NOT NULL CHECK (target_orders >= 1),
      min_order_points integer NOT NULL CHECK (min_order_points >= 1),
      inviter_reward_points integer NOT NULL CHECK (inviter_reward_points >= 0),
      invitee_reward_points integer NOT NULL CHECK (invitee_reward_points >= 0),
      progress_count integer NOT NULL DEFAULT 0 CHECK (
        progress_count >= 0 AND progress_count <= target_orders
      ),
      state text NOT NULL DEFAULT 'in_progress' CHECK (
        (state = 'in_progress' AND progress_count < target_orders AND completed_at IS NULL)
        OR (state = 'completed' AND progress_count = target_orders AND completed_at IS NOT NULL)
        OR (state = 'expired' AND progress_count < target_orders AND completed_at IS NULL)
      ),
      last_note text,
      attributed_at timestamptz NOT NULL,
      expires_at timestamptz NOT NULL CHECK (expires_at > attributed_at),
      created_wall_at timestamptz NOT NULL DEFAULT statement_timestamp(),
      completed_at timestamptz,
      expired_at timestamptz,
      UNIQUE (campaign_key, invitee_id),
      CHECK (inviter_id <> invitee_id),
      CHECK (inviter_reward_points > 0 OR invitee_reward_points > 0)
    );

    CREATE INDEX loyalty_referrals_inviter_idx
      ON loyalty_referrals (inviter_id, campaign_key, attributed_at DESC, referral_number DESC);

    CREATE TABLE loyalty_referral_events (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      referral_id uuid NOT NULL REFERENCES loyalty_referrals(id) ON DELETE CASCADE,
      event_key text NOT NULL,
      event_label text NOT NULL,
      order_line_id uuid REFERENCES affiliate_order_lines(id) ON DELETE SET NULL,
      recorded_at timestamptz NOT NULL,
      UNIQUE (referral_id, event_key)
    );

    CREATE INDEX loyalty_referral_events_referral_idx
      ON loyalty_referral_events (referral_id, recorded_at ASC, id ASC);

    CREATE TABLE loyalty_referral_rewards (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      referral_id uuid NOT NULL REFERENCES loyalty_referrals(id) ON DELETE CASCADE,
      account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      recipient_role text NOT NULL CHECK (recipient_role IN ('inviter', 'invitee')),
      rule_version integer NOT NULL CHECK (rule_version >= 1),
      points integer NOT NULL CHECK (points > 0),
      created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
      UNIQUE (account_id, id),
      UNIQUE (referral_id, recipient_role),
      UNIQUE (referral_id, account_id)
    );

    INSERT INTO loyalty_referral_rules (
      id, campaign_key, version, title, time_zone,
      target_orders, min_order_points, completion_hours,
      inviter_reward_points, invitee_reward_points, max_referrals_per_inviter, active
    )
    VALUES (
      '${sampleReferralRuleId}',
      'friend-referrals',
      1,
      'Giới thiệu bạn bè Noti',
      'Asia/Ho_Chi_Minh',
      1,
      100,
      168,
      50,
      30,
      50,
      true
    );

    INSERT INTO loyalty_referral_codes (
      id, campaign_key, owner_id, code, rule_id, rule_version, starts_at, expires_at
    )
    VALUES (
      '${sampleExpiredReferralCodeId}',
      'friend-referrals',
      NULL,
      'NOTI-HET-HAN',
      '${sampleReferralRuleId}',
      1,
      CURRENT_TIMESTAMP - INTERVAL '14 days',
      CURRENT_TIMESTAMP - INTERVAL '2 days'
    );

    ALTER TABLE point_ledger_entries
      DROP CONSTRAINT point_ledger_entries_source_check,
      ADD COLUMN referral_reward_id uuid UNIQUE,
      ADD FOREIGN KEY (account_id, referral_reward_id)
        REFERENCES loyalty_referral_rewards(account_id, id) ON DELETE CASCADE,
      ADD CONSTRAINT point_ledger_entries_source_check
        CHECK (
          num_nonnulls(
            order_line_id,
            voucher_redemption_id,
            complaint_id,
            checkin_id,
            mission_participation_id,
            community_mission_claim_id,
            referral_reward_id
          ) = 1
        ),
      ADD CONSTRAINT point_ledger_entries_referral_credit_check
        CHECK (referral_reward_id IS NULL OR (balance = 'available' AND points > 0));
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    DELETE FROM point_ledger_entries WHERE referral_reward_id IS NOT NULL;
    ALTER TABLE point_ledger_entries
      DROP CONSTRAINT point_ledger_entries_referral_credit_check,
      DROP CONSTRAINT point_ledger_entries_source_check,
      DROP COLUMN referral_reward_id,
      ADD CONSTRAINT point_ledger_entries_source_check
        CHECK (
          num_nonnulls(
            order_line_id,
            voucher_redemption_id,
            complaint_id,
            checkin_id,
            mission_participation_id,
            community_mission_claim_id
          ) = 1
        );

    DROP TABLE loyalty_referral_rewards;
    DROP TABLE loyalty_referral_events;
    DROP TABLE loyalty_referrals;
    DROP TABLE loyalty_referral_codes;
    DROP TABLE loyalty_referral_rules;

    DELETE FROM accounts
    WHERE auth_provider = 'mock'
      AND (auth_subject = 'demo-c' OR auth_subject LIKE 'demo-user-%');
  `);
};

