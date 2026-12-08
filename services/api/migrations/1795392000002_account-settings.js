exports.up = (pgm) => {
  pgm.sql(`
    ALTER TABLE accounts
      ADD COLUMN theme_mode text NOT NULL DEFAULT 'system'
        CHECK (theme_mode IN ('light', 'dark', 'system')),
      ADD COLUMN deletion_requested_at timestamptz;
  `);
};

exports.down = (pgm) => {
  pgm.dropColumns('accounts', ['theme_mode', 'deletion_requested_at']);
};
