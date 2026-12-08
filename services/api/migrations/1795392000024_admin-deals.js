exports.up = (pgm) => {
  pgm.sql(`
    ALTER TABLE accounts DROP CONSTRAINT accounts_role_check;
    ALTER TABLE accounts ADD CONSTRAINT accounts_role_check
      CHECK (role IN ('customer', 'support', 'editor'));

    INSERT INTO accounts (auth_provider, auth_subject, display_name, saved_item, role)
    VALUES ('mock', 'demo-editor', 'Biên tập viên mẫu', '', 'editor')
    ON CONFLICT (auth_provider, auth_subject) DO UPDATE
      SET role = 'editor', display_name = EXCLUDED.display_name;

    ALTER TABLE offers
      ADD COLUMN starts_at timestamptz,
      ADD COLUMN hide_at timestamptz,
      ADD COLUMN updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP;

    UPDATE offers
    SET starts_at = LEAST(expires_at - INTERVAL '90 days', CURRENT_TIMESTAMP - INTERVAL '90 days')
    WHERE starts_at IS NULL;

    ALTER TABLE offers
      ALTER COLUMN starts_at SET NOT NULL,
      ALTER COLUMN starts_at SET DEFAULT CURRENT_TIMESTAMP,
      ADD CONSTRAINT offers_schedule_window_check CHECK (expires_at > starts_at),
      ADD CONSTRAINT offers_hide_after_start_check CHECK (hide_at IS NULL OR hide_at > starts_at);

    CREATE INDEX offers_public_schedule_idx
      ON offers (sort_order, id)
      WHERE NOT hidden;

    CREATE TABLE offer_editorial_logs (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      offer_id text NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
      actor_id uuid NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
      actor_name text NOT NULL,
      actor_role text NOT NULL CHECK (actor_role = 'editor'),
      action text NOT NULL CHECK (action IN ('created', 'scheduled', 'updated', 'hidden', 'unhidden')),
      note text NOT NULL CHECK (char_length(note) BETWEEN 1 AND 500),
      changed_fields text[] NOT NULL DEFAULT '{}',
      snapshot jsonb NOT NULL,
      recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
    );

    CREATE INDEX offer_editorial_logs_recent_idx
      ON offer_editorial_logs (recorded_at DESC, id DESC);
    CREATE INDEX offer_editorial_logs_offer_idx
      ON offer_editorial_logs (offer_id, recorded_at DESC, id DESC);
  `);
};

exports.down = (pgm) => {
  pgm.dropTable('offer_editorial_logs');
  pgm.sql(`
    DELETE FROM offers WHERE id = 'scheduled-flash-deal';
    DROP INDEX IF EXISTS offers_public_schedule_idx;
    ALTER TABLE offers
      DROP CONSTRAINT IF EXISTS offers_hide_after_start_check,
      DROP CONSTRAINT IF EXISTS offers_schedule_window_check,
      DROP COLUMN starts_at,
      DROP COLUMN hide_at,
      DROP COLUMN updated_at;

    DELETE FROM accounts WHERE auth_provider = 'mock' AND auth_subject = 'demo-editor';
    UPDATE accounts SET role = 'customer' WHERE role = 'editor';
    ALTER TABLE accounts DROP CONSTRAINT accounts_role_check;
    ALTER TABLE accounts ADD CONSTRAINT accounts_role_check
      CHECK (role IN ('customer', 'support'));
  `);
};

