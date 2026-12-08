exports.up = (pgm) => {
  pgm.sql(`
    ALTER TABLE order_complaint_status_events
      ADD COLUMN actor_id uuid REFERENCES accounts(id) ON DELETE SET NULL,
      ADD COLUMN actor_name text,
      ADD COLUMN note text CHECK (note IS NULL OR char_length(note) BETWEEN 1 AND 500);

    ALTER TABLE order_complaint_decisions
      ADD COLUMN note text CHECK (note IS NULL OR char_length(note) BETWEEN 1 AND 500),
      ADD COLUMN request_id uuid,
      ADD COLUMN decided_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP;

    CREATE TABLE support_reconciliation_logs (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      request_key text NOT NULL UNIQUE,
      target_kind text NOT NULL CHECK (target_kind IN ('order_line', 'complaint')),
      target_id uuid NOT NULL,
      order_line_id uuid REFERENCES affiliate_order_lines(id) ON DELETE SET NULL,
      complaint_id uuid REFERENCES order_complaints(id) ON DELETE SET NULL,
      owner_account_id uuid REFERENCES accounts(id) ON DELETE SET NULL,
      owner_name text,
      target_code text NOT NULL,
      marketplace_id text REFERENCES marketplaces(id),
      actor_id uuid NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
      actor_name text NOT NULL,
      actor_role text NOT NULL CHECK (actor_role = 'support'),
      action text NOT NULL CHECK (
        action IN (
          'reconcile_approved',
          'reconcile_rejected',
          'reconcile_returned',
          'complaint_review',
          'complaint_request_evidence',
          'complaint_approved',
          'complaint_rejected'
        )
      ),
      outcome text NOT NULL,
      source_event_id text,
      source_version integer,
      ledger_entry_id uuid REFERENCES point_ledger_entries(id) ON DELETE SET NULL,
      points_delta integer NOT NULL DEFAULT 0,
      note text NOT NULL CHECK (char_length(note) BETWEEN 1 AND 500),
      snapshot jsonb NOT NULL,
      recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
    );

    CREATE INDEX support_reconciliation_logs_recent_idx
      ON support_reconciliation_logs (recorded_at DESC, id DESC);
    CREATE INDEX support_reconciliation_logs_order_idx
      ON support_reconciliation_logs (order_line_id, recorded_at DESC, id DESC)
      WHERE order_line_id IS NOT NULL;
    CREATE INDEX support_reconciliation_logs_complaint_idx
      ON support_reconciliation_logs (complaint_id, recorded_at DESC, id DESC)
      WHERE complaint_id IS NOT NULL;
  `);
};

exports.down = (pgm) => {
  pgm.dropTable('support_reconciliation_logs');
  pgm.sql(`
    DELETE FROM order_complaints WHERE id IN (
      '0195f000-0000-4000-8000-000000000405',
      '0195f000-0000-7000-8000-000000000405'
    );
    DELETE FROM affiliate_order_lines WHERE id IN (
      '0195f000-0000-4000-8000-000000000403',
      '0195f000-0000-4000-8000-000000000404',
      '0195f000-0000-7000-8000-000000000403',
      '0195f000-0000-7000-8000-000000000404'
    );
    DELETE FROM affiliate_clicks WHERE id IN (
      '0195f000-0000-4000-8000-000000000401',
      '0195f000-0000-7000-8000-000000000401'
    );

    ALTER TABLE order_complaint_decisions
      DROP COLUMN IF EXISTS decided_at,
      DROP COLUMN IF EXISTS request_id,
      DROP COLUMN IF EXISTS note;

    ALTER TABLE order_complaint_status_events
      DROP COLUMN IF EXISTS note,
      DROP COLUMN IF EXISTS actor_name,
      DROP COLUMN IF EXISTS actor_id;
  `);
};

