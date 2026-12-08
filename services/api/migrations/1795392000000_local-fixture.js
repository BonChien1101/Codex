exports.up = (pgm) => {
  pgm.sql(`
    CREATE TABLE local_fixtures (
      key text PRIMARY KEY,
      id uuid NOT NULL DEFAULT gen_random_uuid(),
      message text NOT NULL
    );

    INSERT INTO local_fixtures (key, message)
    VALUES ('welcome', 'Dữ liệu mẫu Noti');
  `);
};

exports.down = (pgm) => {
  pgm.dropTable('local_fixtures');
};
