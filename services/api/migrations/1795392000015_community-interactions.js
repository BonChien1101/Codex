exports.up = (pgm) => {
  pgm.sql(`
    CREATE TABLE community_post_votes (
      post_id uuid NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE,
      account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      value smallint NOT NULL CHECK (value IN (-1, 1)),
      PRIMARY KEY (post_id, account_id)
    );

    CREATE TABLE community_post_bookmarks (
      account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      post_id uuid NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE,
      saved_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (account_id, post_id)
    );

    CREATE TABLE community_post_comments (
      post_id uuid NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE,
      author_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      id uuid NOT NULL,
      body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1000),
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (post_id, author_id, id)
    );

    CREATE INDEX community_post_comments_order
      ON community_post_comments (post_id, created_at, id);
  `);
};

exports.down = (pgm) => {
  pgm.dropTable('community_post_comments');
  pgm.dropTable('community_post_bookmarks');
  pgm.dropTable('community_post_votes');
};
