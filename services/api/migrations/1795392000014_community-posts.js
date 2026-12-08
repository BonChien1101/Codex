exports.up = (pgm) => {
  pgm.sql(`
    CREATE TABLE community_posts (
      id uuid PRIMARY KEY,
      author_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      title text NOT NULL CHECK (char_length(title) <= 120),
      body text NOT NULL CHECK (char_length(body) <= 5000),
      link_url text CHECK (char_length(link_url) <= 2048),
      status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending', 'published', 'hidden')),
      image_type text CHECK (image_type IN ('image/jpeg', 'image/png')),
      image_content bytea CHECK (octet_length(image_content) BETWEEN 1 AND 5242880),
      updated_at timestamptz NOT NULL DEFAULT now(),
      published_at timestamptz,
      CHECK ((image_type IS NULL) = (image_content IS NULL)),
      CHECK (status = 'draft' OR (title <> '' AND body <> '')),
      CHECK (status <> 'published' OR published_at IS NOT NULL)
    );

    CREATE INDEX community_posts_feed ON community_posts (published_at DESC, id DESC)
      WHERE status = 'published';
    CREATE INDEX community_posts_author ON community_posts (author_id, updated_at DESC, id DESC);
  `);
};

exports.down = (pgm) => pgm.dropTable('community_posts');
