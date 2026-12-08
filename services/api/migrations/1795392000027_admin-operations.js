const defaultNotificationConfigId = '0195f000-0000-7000-8000-000000000034';

exports.up = (pgm) => {
  pgm.sql(`
    CREATE TABLE notification_dispatch_configs (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      version integer NOT NULL UNIQUE CHECK (version >= 1),
      dispatch_enabled boolean NOT NULL DEFAULT true,
      delivery_policy text NOT NULL DEFAULT 'respect_member_level'
        CHECK (delivery_policy IN ('respect_member_level', 'priority_only')),
      allowed_category_ids text[] NOT NULL DEFAULT ARRAY['home', 'tech', 'beauty', 'fashion'],
      title_prefix text NOT NULL DEFAULT '' CHECK (char_length(title_prefix) <= 40),
      active boolean NOT NULL DEFAULT false,
      created_at timestamptz NOT NULL DEFAULT clock_timestamp()
    );

    CREATE UNIQUE INDEX notification_dispatch_configs_active_idx
      ON notification_dispatch_configs ((true)) WHERE active;

    INSERT INTO notification_dispatch_configs (
      id, version, dispatch_enabled, delivery_policy, allowed_category_ids, title_prefix, active
    )
    VALUES (
      '${defaultNotificationConfigId}',
      1,
      true,
      'respect_member_level',
      ARRAY['home', 'tech', 'beauty', 'fashion'],
      '',
      true
    );

    ALTER TABLE mock_deal_events
      ADD COLUMN raw_title text,
      ADD COLUMN category_id text,
      ADD COLUMN config_version integer NOT NULL DEFAULT 1,
      ADD COLUMN suppression_reason text CHECK (
        suppression_reason IS NULL
        OR suppression_reason IN ('dispatch_disabled', 'non_priority_filtered', 'category_filtered')
      ),
      ADD COLUMN triggered_by_role text NOT NULL DEFAULT 'customer' CHECK (
        triggered_by_role IN ('customer', 'support', 'editor', 'operator')
      );

    UPDATE mock_deal_events AS event
    SET raw_title = COALESCE(event.raw_title, event.title),
        category_id = COALESCE(event.category_id, offer.category_id, 'home')
    FROM offers AS offer
    WHERE offer.id = event.deal_id;

    UPDATE mock_deal_events
    SET raw_title = COALESCE(raw_title, title),
        category_id = COALESCE(category_id, 'home')
    WHERE raw_title IS NULL OR category_id IS NULL;

    ALTER TABLE mock_deal_events
      ALTER COLUMN raw_title SET NOT NULL,
      ALTER COLUMN category_id SET NOT NULL;

    CREATE TABLE admin_operation_logs (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      actor_id uuid NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
      actor_name text NOT NULL,
      actor_role text NOT NULL CHECK (actor_role = 'operator'),
      scope text NOT NULL CHECK (scope IN ('rule', 'notification')),
      target_key text NOT NULL,
      target_title text NOT NULL,
      action text NOT NULL CHECK (
        action IN ('rule_published', 'notification_config_updated', 'push_test_dispatched')
      ),
      previous_version integer CHECK (previous_version IS NULL OR previous_version >= 1),
      new_version integer NOT NULL CHECK (new_version >= 1),
      changed_fields text[] NOT NULL DEFAULT '{}',
      note text NOT NULL CHECK (char_length(note) BETWEEN 1 AND 500),
      snapshot jsonb NOT NULL,
      recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
    );

    CREATE INDEX admin_operation_logs_recent_idx
      ON admin_operation_logs (recorded_at DESC, id DESC);
    CREATE INDEX admin_operation_logs_scope_target_idx
      ON admin_operation_logs (scope, target_key, recorded_at DESC, id DESC);
  `);
};

exports.down = (pgm) => {
  pgm.dropTable('admin_operation_logs');
  pgm.sql(`
    ALTER TABLE mock_deal_events
      DROP COLUMN IF EXISTS triggered_by_role,
      DROP COLUMN IF EXISTS suppression_reason,
      DROP COLUMN IF EXISTS config_version,
      DROP COLUMN IF EXISTS category_id,
      DROP COLUMN IF EXISTS raw_title;
  `);
  pgm.dropTable('notification_dispatch_configs');
};

