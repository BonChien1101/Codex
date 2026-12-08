exports.up = (pgm) => {
  pgm.sql(`
    ALTER TABLE offers ADD COLUMN affiliate_url text;

    CREATE TABLE affiliate_clicks (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      request_id uuid NOT NULL,
      marketplace_id text NOT NULL REFERENCES marketplaces(id),
      product_url text NOT NULL,
      offer_id text REFERENCES offers(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (account_id, request_id)
    );
  `);
};

exports.down = (pgm) => {
  pgm.dropTable('affiliate_clicks');
  pgm.dropColumn('offers', 'affiliate_url');
};
