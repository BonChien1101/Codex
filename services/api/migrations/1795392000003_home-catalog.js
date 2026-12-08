exports.up = (pgm) => {
  pgm.sql(`
    CREATE TABLE marketplaces (
      id text PRIMARY KEY,
      name text NOT NULL,
      sort_order integer NOT NULL
    );

    CREATE TABLE categories (
      id text PRIMARY KEY,
      name text NOT NULL,
      sort_order integer NOT NULL
    );

    CREATE TABLE offers (
      id text PRIMARY KEY,
      kind text NOT NULL CHECK (kind IN ('deal', 'voucher')),
      title text NOT NULL,
      description text NOT NULL,
      marketplace_id text NOT NULL REFERENCES marketplaces(id),
      category_id text NOT NULL REFERENCES categories(id),
      price_vnd integer CHECK (price_vnd >= 0),
      voucher_code text,
      expires_at timestamptz NOT NULL,
      sort_order integer NOT NULL,
      CHECK (
        (kind = 'deal' AND price_vnd IS NOT NULL AND voucher_code IS NULL)
        OR (kind = 'voucher' AND price_vnd IS NULL AND voucher_code IS NOT NULL)
      )
    );
  `);
};

exports.down = (pgm) => {
  pgm.dropTable('offers');
  pgm.dropTable('categories');
  pgm.dropTable('marketplaces');
};
