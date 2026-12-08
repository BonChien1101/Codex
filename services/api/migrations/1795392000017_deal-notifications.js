exports.up = (pgm) => {
  pgm.sql(`
    CREATE TABLE deal_notification_preferences (
      account_id uuid PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
      enabled boolean NOT NULL,
      level text NOT NULL CHECK (level IN ('all', 'priority'))
    );

    CREATE TABLE category_follows (
      account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      category_id text NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
      PRIMARY KEY (account_id, category_id)
    );
    CREATE INDEX category_follows_category_idx ON category_follows (category_id, account_id);

    CREATE TABLE mock_deal_events (
      id uuid PRIMARY KEY,
      deal_id text NOT NULL,
      title text NOT NULL,
      category_name text NOT NULL,
      priority boolean NOT NULL,
      occurred_at timestamptz NOT NULL
    );

    CREATE TABLE deal_notifications (
      account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      event_id uuid NOT NULL REFERENCES mock_deal_events(id),
      read_at timestamptz,
      PRIMARY KEY (account_id, event_id)
    );
  `);
};

exports.down = (pgm) => {
  pgm.dropTable('deal_notifications');
  pgm.dropTable('mock_deal_events');
  pgm.dropTable('category_follows');
  pgm.dropTable('deal_notification_preferences');
};
