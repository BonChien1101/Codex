const sampleCommunityRuleId = '0195f000-0000-7000-8000-000000000027';
const sampleShopeeMissionId = '0195f000-0000-7000-8000-000000000101';
const sampleLazadaMissionId = '0195f000-0000-7000-8000-000000000102';
const sampleExpiredMissionId = '0195f000-0000-7000-8000-000000000103';

exports.up = (pgm) => {
  pgm.sql(`
    CREATE TABLE loyalty_community_mission_rules (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      campaign_key text NOT NULL DEFAULT 'community-missions',
      version integer NOT NULL CHECK (version >= 1),
      title text NOT NULL,
      time_zone text NOT NULL,
      allow_member_create boolean NOT NULL DEFAULT true,
      member_reward_points integer NOT NULL CHECK (member_reward_points > 0),
      max_claims_limit integer NOT NULL DEFAULT 50 CHECK (max_claims_limit >= 1),
      supplement_hours integer NOT NULL DEFAULT 24 CHECK (supplement_hours >= 1),
      ends_at timestamptz,
      active boolean NOT NULL DEFAULT false,
      created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
      UNIQUE (campaign_key, version)
    );

    CREATE UNIQUE INDEX loyalty_community_mission_rules_active_idx
      ON loyalty_community_mission_rules (campaign_key) WHERE active;

    CREATE TABLE loyalty_community_missions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      mission_number bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
      campaign_key text NOT NULL DEFAULT 'community-missions',
      rule_id uuid NOT NULL REFERENCES loyalty_community_mission_rules(id),
      rule_version integer NOT NULL CHECK (rule_version >= 1),
      creator_id uuid REFERENCES accounts(id) ON DELETE SET NULL,
      request_id uuid,
      request_hash text,
      title text NOT NULL,
      description text NOT NULL,
      requirements text NOT NULL,
      reference_url text,
      reward_points integer NOT NULL CHECK (reward_points > 0),
      max_claims integer NOT NULL CHECK (max_claims >= 1),
      starts_at timestamptz NOT NULL,
      expires_at timestamptz NOT NULL CHECK (expires_at > starts_at),
      created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
      UNIQUE (creator_id, request_id),
      CHECK (
        (request_id IS NULL AND request_hash IS NULL)
        OR (creator_id IS NOT NULL AND request_id IS NOT NULL AND request_hash IS NOT NULL)
      )
    );

    CREATE INDEX loyalty_community_missions_campaign_idx
      ON loyalty_community_missions (campaign_key, expires_at DESC, mission_number DESC);

    CREATE TABLE loyalty_community_mission_claims (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      claim_number bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
      mission_id uuid NOT NULL REFERENCES loyalty_community_missions(id) ON DELETE CASCADE,
      account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      rule_id uuid NOT NULL REFERENCES loyalty_community_mission_rules(id),
      rule_version integer NOT NULL CHECK (rule_version >= 1),
      mission_title text NOT NULL,
      reward_points integer NOT NULL CHECK (reward_points > 0),
      status text NOT NULL CHECK (
        status IN (
          'claimed',
          'submitted',
          'under_review',
          'evidence_requested',
          'evidence_received',
          'approved',
          'rejected',
          'expired'
        )
      ),
      review_note text,
      decision_outcome text CHECK (decision_outcome IN ('approved', 'rejected')),
      decision_message text,
      decided_by uuid REFERENCES accounts(id) ON DELETE SET NULL,
      claimed_at timestamptz NOT NULL,
      expires_at timestamptz NOT NULL CHECK (expires_at > claimed_at),
      submitted_at timestamptz,
      decided_at timestamptz,
      expired_at timestamptz,
      UNIQUE (account_id, id),
      UNIQUE (mission_id, account_id),
      CHECK (
        (status = 'approved' AND decision_outcome = 'approved' AND decided_at IS NOT NULL)
        OR (status = 'rejected' AND decision_outcome = 'rejected' AND decided_at IS NOT NULL)
        OR (status NOT IN ('approved', 'rejected') AND decision_outcome IS NULL AND decided_at IS NULL)
      )
    );

    CREATE INDEX loyalty_community_mission_claims_account_idx
      ON loyalty_community_mission_claims (account_id, claimed_at DESC, claim_number DESC);

    CREATE INDEX loyalty_community_mission_claims_status_idx
      ON loyalty_community_mission_claims (status, claimed_at ASC);

    CREATE TABLE loyalty_community_mission_evidence (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      seq bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
      claim_id uuid NOT NULL REFERENCES loyalty_community_mission_claims(id) ON DELETE CASCADE,
      request_id uuid NOT NULL,
      round_kind text NOT NULL CHECK (round_kind IN ('initial', 'supplement')),
      file_name text NOT NULL,
      content_type text NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'video/mp4')),
      note text,
      content bytea NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 5242880),
      created_at timestamptz NOT NULL,
      UNIQUE (claim_id, request_id)
    );

    CREATE INDEX loyalty_community_mission_evidence_claim_idx
      ON loyalty_community_mission_evidence (claim_id, seq ASC);

    CREATE TABLE loyalty_community_mission_events (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      claim_id uuid NOT NULL REFERENCES loyalty_community_mission_claims(id) ON DELETE CASCADE,
      status text NOT NULL CHECK (
        status IN (
          'claimed',
          'submitted',
          'under_review',
          'evidence_requested',
          'evidence_received',
          'approved',
          'rejected',
          'expired'
        )
      ),
      actor_id uuid REFERENCES accounts(id) ON DELETE SET NULL,
      note text,
      created_at timestamptz NOT NULL
    );

    CREATE INDEX loyalty_community_mission_events_claim_idx
      ON loyalty_community_mission_events (claim_id, id ASC);

    INSERT INTO loyalty_community_mission_rules (
      id, campaign_key, version, title, time_zone,
      allow_member_create, member_reward_points, max_claims_limit, supplement_hours, active
    )
    VALUES (
      '${sampleCommunityRuleId}',
      'community-missions',
      1,
      'Nhiệm vụ cộng đồng Noti',
      'Asia/Ho_Chi_Minh',
      true,
      25,
      50,
      24,
      true
    );

    INSERT INTO loyalty_community_missions (
      id, campaign_key, rule_id, rule_version,
      title, description, requirements, reference_url,
      reward_points, max_claims, starts_at, expires_at
    )
    VALUES
      (
        '${sampleShopeeMissionId}',
        'community-missions',
        '${sampleCommunityRuleId}',
        1,
        'Kiểm tra mã giảm giá Shopee Mall',
        'Áp thử mã giảm giá tại giỏ hàng Shopee và gửi ảnh hoặc video màn hình hiển thị mức giảm thực tế.',
        'Đính kèm ảnh JPG/PNG hoặc video MP4 tối đa 5 MiB thể hiện rõ tên sản phẩm, mã áp dụng và mức giảm.',
        'https://shopee.vn/product/1001/2001',
        45,
        20,
        CURRENT_TIMESTAMP - INTERVAL '1 day',
        CURRENT_TIMESTAMP + INTERVAL '60 days'
      ),
      (
        '${sampleLazadaMissionId}',
        'community-missions',
        '${sampleCommunityRuleId}',
        1,
        'Quay video hoặc chụp ảnh xác nhận deal Lazada',
        'Chia sẻ ảnh chụp hoặc video ngắn kiểm tra tình trạng ưu đãi tai nghe trên Lazada để cộng đồng tham khảo.',
        'Đính kèm ảnh JPG/PNG hoặc video MP4 tối đa 5 MiB quay rõ trang ưu đãi hoặc sản phẩm thực tế.',
        'https://www.lazada.vn/products/noti-tai-nghe-i2002.html',
        60,
        20,
        CURRENT_TIMESTAMP - INTERVAL '1 day',
        CURRENT_TIMESTAMP + INTERVAL '60 days'
      ),
      (
        '${sampleExpiredMissionId}',
        'community-missions',
        '${sampleCommunityRuleId}',
        1,
        'Xác minh deal túi tote cuối tuần',
        'Kiểm tra giá sau ưu đãi cho mẫu túi tote canvas đợt cuối tuần trước.',
        'Ảnh chụp màn hình trang sản phẩm kèm thời gian kiểm tra.',
        'https://shopee.vn/product/1001/2004',
        30,
        10,
        CURRENT_TIMESTAMP - INTERVAL '10 days',
        CURRENT_TIMESTAMP - INTERVAL '2 days'
      );

    ALTER TABLE point_ledger_entries
      DROP CONSTRAINT point_ledger_entries_source_check,
      ADD COLUMN community_mission_claim_id uuid UNIQUE,
      ADD FOREIGN KEY (account_id, community_mission_claim_id)
        REFERENCES loyalty_community_mission_claims(account_id, id) ON DELETE CASCADE,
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
        ),
      ADD CONSTRAINT point_ledger_entries_community_mission_credit_check
        CHECK (community_mission_claim_id IS NULL OR (balance = 'available' AND points > 0));
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    DELETE FROM point_ledger_entries WHERE community_mission_claim_id IS NOT NULL;
    ALTER TABLE point_ledger_entries
      DROP CONSTRAINT point_ledger_entries_community_mission_credit_check,
      DROP CONSTRAINT point_ledger_entries_source_check,
      DROP COLUMN community_mission_claim_id,
      ADD CONSTRAINT point_ledger_entries_source_check
        CHECK (
          num_nonnulls(
            order_line_id,
            voucher_redemption_id,
            complaint_id,
            checkin_id,
            mission_participation_id
          ) = 1
        );

    DROP TABLE loyalty_community_mission_events;
    DROP TABLE loyalty_community_mission_evidence;
    DROP TABLE loyalty_community_mission_claims;
    DROP TABLE loyalty_community_missions;
    DROP TABLE loyalty_community_mission_rules;
  `);
};

