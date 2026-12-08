exports.up = (pgm) => {
  pgm.sql(`
    ALTER TABLE affiliate_order_lines
      DROP CONSTRAINT affiliate_order_lines_marketplace_id_order_number_key,
      DROP CONSTRAINT affiliate_order_lines_status_check,
      ADD COLUMN source_line_id text NOT NULL DEFAULT '1',
      ADD COLUMN source_version integer NOT NULL DEFAULT 1 CHECK (source_version > 0),
      ADD COLUMN return_policy text NOT NULL DEFAULT 'carry-debt'
        CHECK (return_policy IN ('carry-debt', 'waive-shortfall')),
      ADD CONSTRAINT affiliate_order_lines_source_key UNIQUE (marketplace_id, order_number, source_line_id),
      ADD CONSTRAINT affiliate_order_lines_status_check CHECK (status IN ('pending', 'approved', 'rejected', 'returned'));

    UPDATE affiliate_order_lines SET source_version = 2 WHERE status IN ('approved', 'rejected');

    CREATE TABLE affiliate_order_events (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      marketplace_id text NOT NULL REFERENCES marketplaces(id),
      source_event_id text NOT NULL,
      order_line_id uuid NOT NULL REFERENCES affiliate_order_lines(id) ON DELETE CASCADE,
      source_version integer NOT NULL CHECK (source_version > 0),
      status text NOT NULL CHECK (status IN ('approved', 'rejected', 'returned')),
      reason text NOT NULL,
      received_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (marketplace_id, source_event_id)
    );

    CREATE INDEX affiliate_order_events_line ON affiliate_order_events (order_line_id);
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    DROP TABLE affiliate_order_events;
    ALTER TABLE affiliate_order_lines
      DROP CONSTRAINT affiliate_order_lines_source_key,
      DROP CONSTRAINT affiliate_order_lines_status_check,
      DROP COLUMN source_line_id,
      DROP COLUMN source_version,
      DROP COLUMN return_policy,
      ADD CONSTRAINT affiliate_order_lines_marketplace_id_order_number_key UNIQUE (marketplace_id, order_number),
      ADD CONSTRAINT affiliate_order_lines_status_check CHECK (status IN ('pending', 'approved', 'rejected'));
  `);
};
