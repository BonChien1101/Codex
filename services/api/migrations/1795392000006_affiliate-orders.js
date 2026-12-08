exports.up = (pgm) => {
  pgm.sql(`
    CREATE TABLE affiliate_order_lines (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      marketplace_id text NOT NULL REFERENCES marketplaces(id),
      order_number text NOT NULL,
      product_name text NOT NULL,
      reported_click_id uuid,
      click_id uuid REFERENCES affiliate_clicks(id) ON DELETE CASCADE,
      created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (marketplace_id, order_number)
    );

    CREATE TABLE point_ledger_entries (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      order_line_id uuid NOT NULL REFERENCES affiliate_order_lines(id) ON DELETE CASCADE,
      source_key text NOT NULL UNIQUE,
      balance text NOT NULL CHECK (balance IN ('pending', 'available')),
      points integer NOT NULL CHECK (points <> 0),
      created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX point_ledger_account_history ON point_ledger_entries (account_id, created_at DESC, id);
  `);
};

exports.down = (pgm) => {
  pgm.dropTable('point_ledger_entries');
  pgm.dropTable('affiliate_order_lines');
};
