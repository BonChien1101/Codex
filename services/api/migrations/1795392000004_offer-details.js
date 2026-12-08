exports.up = (pgm) => {
  pgm.sql(`
    ALTER TABLE offers
      ADD COLUMN hidden boolean NOT NULL DEFAULT false,
      ADD COLUMN terms text,
      ADD COLUMN image_asset text,
      ADD COLUMN video_asset text;
  `);
};

exports.down = (pgm) => {
  pgm.dropColumns('offers', ['hidden', 'terms', 'image_asset', 'video_asset']);
};
