exports.up = (pgm) => {
  pgm.sql(`
    CREATE TABLE accounts (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      auth_provider text NOT NULL,
      auth_subject text NOT NULL,
      display_name text NOT NULL,
      saved_item text NOT NULL,
      UNIQUE (auth_provider, auth_subject)
    );

    INSERT INTO accounts (auth_provider, auth_subject, display_name, saved_item)
    VALUES
      ('mock', 'demo-a', 'Tài khoản A', 'Đèn bàn'),
      ('mock', 'demo-b', 'Tài khoản B', 'Tai nghe');

    CREATE TABLE auth_sessions (
      token_hash text PRIMARY KEY,
      account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      expires_at timestamptz NOT NULL
    );
  `);
};

exports.down = (pgm) => {
  pgm.dropTable('auth_sessions');
  pgm.dropTable('accounts');
};
