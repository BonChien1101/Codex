exports.up = (pgm) => {
  pgm.sql(`
    ALTER TABLE order_complaints
      ALTER COLUMN marketplace_id DROP NOT NULL,
      ALTER COLUMN order_number DROP NOT NULL,
      ALTER COLUMN ordered_on DROP NOT NULL,
      ADD COLUMN gift_id uuid,
      ADD UNIQUE (account_id, id),
      ADD FOREIGN KEY (account_id, gift_id)
        REFERENCES voucher_redemptions(account_id, id) ON DELETE CASCADE,
      ADD CONSTRAINT order_complaints_subject_check CHECK (
        (gift_id IS NULL AND num_nonnulls(marketplace_id, order_number, ordered_on) = 3)
        OR (gift_id IS NOT NULL AND num_nonnulls(marketplace_id, order_number, ordered_on) = 0)
      );

    ALTER TABLE order_complaint_evidence
      ADD COLUMN request_id uuid,
      ADD UNIQUE (complaint_id, request_id);

    ALTER TABLE order_complaint_status_events
      DROP CONSTRAINT order_complaint_status_events_complaint_id_status_key,
      DROP CONSTRAINT order_complaint_status_events_status_check,
      ADD CONSTRAINT order_complaint_status_events_status_check CHECK (
        status IN ('submitted', 'under_review', 'evidence_requested', 'evidence_received', 'resolved')
      );

    CREATE INDEX order_complaint_status_case_history ON order_complaint_status_events (complaint_id, id);

    CREATE TABLE order_complaint_decisions (
      complaint_id uuid PRIMARY KEY REFERENCES order_complaints(id) ON DELETE CASCADE,
      decided_by uuid REFERENCES accounts(id) ON DELETE SET NULL,
      outcome text NOT NULL CHECK (outcome IN ('approved', 'rejected')),
      message text NOT NULL
    );

    ALTER TABLE point_ledger_entries
      DROP CONSTRAINT point_ledger_entries_check,
      ADD COLUMN complaint_id uuid UNIQUE,
      ADD FOREIGN KEY (account_id, complaint_id)
        REFERENCES order_complaints(account_id, id) ON DELETE CASCADE,
      ADD CONSTRAINT point_ledger_entries_source_check
        CHECK (num_nonnulls(order_line_id, voucher_redemption_id, complaint_id) = 1),
      ADD CONSTRAINT point_ledger_entries_complaint_credit_check
        CHECK (complaint_id IS NULL OR (balance = 'available' AND points > 0));
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    DELETE FROM point_ledger_entries WHERE complaint_id IS NOT NULL;
    ALTER TABLE point_ledger_entries
      DROP COLUMN complaint_id,
      ADD CONSTRAINT point_ledger_entries_check CHECK (num_nonnulls(order_line_id, voucher_redemption_id) = 1);

    DROP TABLE order_complaint_decisions;
    DELETE FROM order_complaints WHERE gift_id IS NOT NULL;
    DELETE FROM order_complaint_evidence WHERE request_id IS NOT NULL;
    DELETE FROM order_complaint_status_events WHERE status NOT IN ('submitted', 'under_review');
    DROP INDEX order_complaint_status_case_history;
    ALTER TABLE order_complaint_status_events
      DROP CONSTRAINT order_complaint_status_events_status_check,
      ADD CONSTRAINT order_complaint_status_events_status_check CHECK (status IN ('submitted', 'under_review')),
      ADD UNIQUE (complaint_id, status);

    ALTER TABLE order_complaint_evidence DROP COLUMN request_id;
    ALTER TABLE order_complaints
      DROP COLUMN gift_id,
      DROP CONSTRAINT order_complaints_account_id_id_key,
      ALTER COLUMN marketplace_id SET NOT NULL,
      ALTER COLUMN order_number SET NOT NULL,
      ALTER COLUMN ordered_on SET NOT NULL;
  `);
};
