const activeCampaignRuleId = '0195f000-0000-7000-8000-000000000029';
const disabledCampaignRuleId = '0195f000-0000-7000-8000-000000000030';
const sampleDisabledShareLinkId = '0195f000-0000-7000-8000-000000000301';

exports.up = (pgm) => {
  pgm.sql(`
    CREATE TABLE loyalty_deal_share_campaigns (
      key text PRIMARY KEY CHECK (key ~ '^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])$'),
      title text NOT NULL,
      description text NOT NULL,
      enabled boolean NOT NULL DEFAULT true,
      sort_order integer NOT NULL DEFAULT 1,
      starts_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP - INTERVAL '1 day',
      ends_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
      CHECK (ends_at IS NULL OR ends_at > starts_at)
    );

    CREATE TABLE loyalty_deal_share_rules (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      campaign_key text NOT NULL REFERENCES loyalty_deal_share_campaigns(key) ON DELETE CASCADE,
      version integer NOT NULL CHECK (version >= 1),
      time_zone text NOT NULL,
      min_order_points integer NOT NULL DEFAULT 100 CHECK (min_order_points >= 1),
      sharer_reward_points integer NOT NULL DEFAULT 40 CHECK (sharer_reward_points >= 1),
      attribution_hours integer NOT NULL DEFAULT 72 CHECK (attribution_hours >= 1),
      max_rewarded_orders_per_sharer integer NOT NULL DEFAULT 50 CHECK (max_rewarded_orders_per_sharer >= 1),
      active boolean NOT NULL DEFAULT false,
      created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
      UNIQUE (campaign_key, version)
    );

    CREATE UNIQUE INDEX loyalty_deal_share_rules_active_idx
      ON loyalty_deal_share_rules (campaign_key) WHERE active;

    CREATE TABLE loyalty_deal_share_links (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      link_number bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
      campaign_key text NOT NULL REFERENCES loyalty_deal_share_campaigns(key) ON DELETE CASCADE,
      sharer_id uuid REFERENCES accounts(id) ON DELETE CASCADE,
      offer_id text REFERENCES offers(id) ON DELETE CASCADE,
      code text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9](?:[A-Z0-9-]{2,22}[A-Z0-9])$'),
      rule_id uuid NOT NULL REFERENCES loyalty_deal_share_rules(id),
      rule_version integer NOT NULL CHECK (rule_version >= 1),
      created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
      CHECK (sharer_id IS NULL OR offer_id IS NOT NULL)
    );

    CREATE UNIQUE INDEX loyalty_deal_share_links_owner_offer_idx
      ON loyalty_deal_share_links (campaign_key, sharer_id, offer_id)
      WHERE sharer_id IS NOT NULL;

    CREATE INDEX loyalty_deal_share_links_campaign_sharer_idx
      ON loyalty_deal_share_links (campaign_key, sharer_id, created_at ASC);

    CREATE TABLE loyalty_deal_share_opens (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      open_number bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
      campaign_key text NOT NULL REFERENCES loyalty_deal_share_campaigns(key) ON DELETE CASCADE,
      link_id uuid NOT NULL REFERENCES loyalty_deal_share_links(id) ON DELETE CASCADE,
      sharer_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      opener_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      offer_id text NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
      request_id uuid,
      rule_id uuid NOT NULL REFERENCES loyalty_deal_share_rules(id),
      rule_version integer NOT NULL CHECK (rule_version >= 1),
      time_zone text NOT NULL,
      min_order_points integer NOT NULL CHECK (min_order_points >= 1),
      sharer_reward_points integer NOT NULL CHECK (sharer_reward_points >= 1),
      max_rewarded_orders_per_sharer integer NOT NULL CHECK (max_rewarded_orders_per_sharer >= 1),
      opened_at timestamptz NOT NULL,
      expires_at timestamptz NOT NULL CHECK (expires_at > opened_at),
      created_wall_at timestamptz NOT NULL DEFAULT statement_timestamp(),
      CHECK (sharer_id <> opener_id)
    );

    CREATE UNIQUE INDEX loyalty_deal_share_opens_request_idx
      ON loyalty_deal_share_opens (opener_id, request_id)
      WHERE request_id IS NOT NULL;

    CREATE INDEX loyalty_deal_share_opens_link_idx
      ON loyalty_deal_share_opens (link_id, opened_at DESC);

    CREATE INDEX loyalty_deal_share_opens_opener_idx
      ON loyalty_deal_share_opens (campaign_key, opener_id, opened_at DESC);

    ALTER TABLE affiliate_clicks
      ADD COLUMN deal_share_open_id uuid REFERENCES loyalty_deal_share_opens(id) ON DELETE SET NULL;

    CREATE TABLE loyalty_deal_share_orders (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      share_order_number bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
      campaign_key text NOT NULL REFERENCES loyalty_deal_share_campaigns(key) ON DELETE CASCADE,
      link_id uuid NOT NULL REFERENCES loyalty_deal_share_links(id) ON DELETE CASCADE,
      open_id uuid NOT NULL REFERENCES loyalty_deal_share_opens(id) ON DELETE CASCADE,
      sharer_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      buyer_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      offer_id text NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
      click_id uuid NOT NULL REFERENCES affiliate_clicks(id) ON DELETE CASCADE,
      marketplace_id text NOT NULL REFERENCES marketplaces(id),
      order_number text NOT NULL,
      rule_id uuid NOT NULL REFERENCES loyalty_deal_share_rules(id),
      rule_version integer NOT NULL CHECK (rule_version >= 1),
      min_order_points integer NOT NULL CHECK (min_order_points >= 1),
      sharer_reward_points integer NOT NULL CHECK (sharer_reward_points >= 1),
      approved_points integer NOT NULL DEFAULT 0 CHECK (approved_points >= 0),
      pending_points integer NOT NULL DEFAULT 0 CHECK (pending_points >= 0),
      awarded_points integer NOT NULL DEFAULT 0 CHECK (awarded_points >= 0),
      state text NOT NULL DEFAULT 'pending' CHECK (
        state IN (
          'pending',
          'qualified',
          'insufficient_order',
          'rejected',
          'expired',
          'limit_reached',
          'revoked'
        )
      ),
      last_note text,
      created_at timestamptz NOT NULL,
      qualified_at timestamptz,
      revoked_at timestamptz,
      updated_at timestamptz NOT NULL DEFAULT statement_timestamp(),
      UNIQUE (sharer_id, id),
      UNIQUE (marketplace_id, order_number),
      CHECK (sharer_id <> buyer_id),
      CHECK (
        (state = 'qualified' AND awarded_points = sharer_reward_points AND qualified_at IS NOT NULL AND revoked_at IS NULL)
        OR (state = 'revoked' AND awarded_points = 0 AND qualified_at IS NOT NULL AND revoked_at IS NOT NULL)
        OR (state NOT IN ('qualified', 'revoked') AND awarded_points = 0)
      )
    );

    CREATE INDEX loyalty_deal_share_orders_campaign_sharer_idx
      ON loyalty_deal_share_orders (campaign_key, sharer_id, created_at DESC);

    INSERT INTO loyalty_deal_share_campaigns (
      key, title, description, enabled, sort_order
    )
    VALUES
      (
        'bang-vang-dot-1',
        'Bảng vàng chia sẻ deal Đợt 1',
        'Chia sẻ liên kết deal còn hạn cho bạn bè đặt đơn hợp lệ để nhận điểm khả dụng và đua thứ hạng Bảng vàng.',
        true,
        1
      ),
      (
        'bang-vang-dot-mau-tat',
        'Chiến dịch chia sẻ Flash Sale mẫu',
        'Chiến dịch mẫu ở trạng thái đang tắt để kiểm thử điều kiện bật/tắt chiến dịch chia sẻ deal.',
        false,
        2
      );

    INSERT INTO loyalty_deal_share_rules (
      id, campaign_key, version, time_zone,
      min_order_points, sharer_reward_points, attribution_hours, max_rewarded_orders_per_sharer, active
    )
    VALUES
      (
        '${activeCampaignRuleId}',
        'bang-vang-dot-1',
        1,
        'Asia/Ho_Chi_Minh',
        100,
        40,
        72,
        50,
        true
      ),
      (
        '${disabledCampaignRuleId}',
        'bang-vang-dot-mau-tat',
        1,
        'Asia/Ho_Chi_Minh',
        80,
        25,
        48,
        20,
        true
      );

    INSERT INTO loyalty_deal_share_links (
      id, campaign_key, sharer_id, offer_id, code, rule_id, rule_version
    )
    VALUES (
      '${sampleDisabledShareLinkId}',
      'bang-vang-dot-mau-tat',
      NULL,
      (SELECT id FROM offers WHERE id = 'thermos'),
      'SHARE-TAT-MAU',
      '${disabledCampaignRuleId}',
      1
    );

    ALTER TABLE point_ledger_entries
      DROP CONSTRAINT point_ledger_entries_source_check,
      ADD COLUMN deal_share_order_id uuid,
      ADD FOREIGN KEY (account_id, deal_share_order_id)
        REFERENCES loyalty_deal_share_orders(sharer_id, id) ON DELETE CASCADE,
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
        ),
      ADD CONSTRAINT point_ledger_entries_deal_share_balance_check
        CHECK (deal_share_order_id IS NULL OR balance = 'available');

    CREATE UNIQUE INDEX point_ledger_entries_deal_share_dir_idx
      ON point_ledger_entries (deal_share_order_id, (points > 0))
      WHERE deal_share_order_id IS NOT NULL;
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    DELETE FROM point_ledger_entries WHERE deal_share_order_id IS NOT NULL;
    DROP INDEX IF EXISTS point_ledger_entries_deal_share_dir_idx;
    ALTER TABLE point_ledger_entries
      DROP CONSTRAINT point_ledger_entries_deal_share_balance_check,
      DROP CONSTRAINT point_ledger_entries_source_check,
      DROP COLUMN deal_share_order_id,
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
        );

    ALTER TABLE affiliate_clicks DROP COLUMN deal_share_open_id;

    DROP TABLE loyalty_deal_share_orders;
    DROP TABLE loyalty_deal_share_opens;
    DROP TABLE loyalty_deal_share_links;
    DROP TABLE loyalty_deal_share_rules;
    DROP TABLE loyalty_deal_share_campaigns;
  `);
};

