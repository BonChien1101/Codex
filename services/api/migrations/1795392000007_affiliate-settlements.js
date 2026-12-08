exports.up = (pgm) => {
  pgm.sql(`
    ALTER TABLE affiliate_order_lines
      ADD COLUMN status text NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'approved', 'rejected'));

    ALTER TABLE point_ledger_entries ADD COLUMN reason text;
  `);
};

exports.down = (pgm) => {
  pgm.dropColumn('point_ledger_entries', 'reason');
  pgm.dropColumn('affiliate_order_lines', 'status');
};
