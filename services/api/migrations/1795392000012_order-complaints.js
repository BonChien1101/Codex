exports.up = (pgm) => {
  pgm.sql(`
    ALTER TABLE accounts ADD COLUMN role text NOT NULL DEFAULT 'customer'
      CHECK (role IN ('customer', 'support'));

    INSERT INTO accounts (auth_provider, auth_subject, display_name, saved_item, role)
    VALUES ('mock', 'demo-support', 'Hỗ trợ mẫu', '', 'support');

    CREATE TABLE order_complaints (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      case_number bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
      account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      marketplace_id text NOT NULL REFERENCES marketplaces(id),
      order_number text NOT NULL,
      ordered_on date NOT NULL,
      request_id uuid NOT NULL,
      request_hash text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (account_id, request_id)
    );

    CREATE INDEX order_complaints_account_history
      ON order_complaints (account_id, created_at DESC, case_number DESC);

    CREATE TABLE order_complaint_evidence (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      complaint_id uuid NOT NULL REFERENCES order_complaints(id) ON DELETE CASCADE,
      file_name text NOT NULL,
      content_type text NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'video/mp4')),
      content bytea NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 5242880),
      created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX order_complaint_evidence_case ON order_complaint_evidence (complaint_id);

    CREATE TABLE order_complaint_status_events (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      complaint_id uuid NOT NULL REFERENCES order_complaints(id) ON DELETE CASCADE,
      status text NOT NULL CHECK (status IN ('submitted', 'under_review')),
      created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (complaint_id, status)
    );
  `);
};

exports.down = (pgm) => {
  pgm.dropTable('order_complaint_status_events');
  pgm.dropTable('order_complaint_evidence');
  pgm.dropTable('order_complaints');
  pgm.sql(`
    DELETE FROM accounts WHERE auth_provider = 'mock' AND auth_subject = 'demo-support';
    ALTER TABLE accounts DROP COLUMN role;
  `);
};
