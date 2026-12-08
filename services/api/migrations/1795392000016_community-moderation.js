exports.up = (pgm) => {
  pgm.sql(`
    CREATE TABLE community_moderation_decisions (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      post_id uuid NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE,
      actor_id uuid NOT NULL,
      actor_name text NOT NULL,
      action text NOT NULL CHECK (action IN ('published', 'hidden', 'keep')),
      reason text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 500),
      decided_at timestamptz NOT NULL DEFAULT clock_timestamp()
    );

    CREATE TABLE community_post_reports (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      post_id uuid NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE,
      reporter_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      reason text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 500),
      created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
      decision_id bigint REFERENCES community_moderation_decisions(id),
      UNIQUE (post_id, reporter_id)
    );

    CREATE INDEX community_post_reports_open ON community_post_reports (post_id, id)
      WHERE decision_id IS NULL;
  `);
};

exports.down = (pgm) => {
  pgm.dropTable('community_post_reports');
  pgm.dropTable('community_moderation_decisions');
};
