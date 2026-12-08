exports.up = (pgm) => {
  pgm.sql(`
    ALTER TABLE voucher_rewards ADD COLUMN kind text NOT NULL DEFAULT 'voucher'
      CHECK (kind IN ('voucher', 'phone_card', 'physical'));
    ALTER TABLE voucher_redemptions
      DROP CONSTRAINT voucher_redemptions_check,
      ADD COLUMN kind text NOT NULL DEFAULT 'voucher' CHECK (kind IN ('voucher', 'phone_card', 'physical')),
      ADD COLUMN delivery_address text,
      ADD COLUMN delivery_status text CHECK (delivery_status IN ('preparing', 'shipping', 'delivered')),
      ADD CONSTRAINT voucher_redemptions_code_check CHECK (((status = 'issued') AND kind <> 'physical') = (code IS NOT NULL)),
      ADD CONSTRAINT voucher_redemptions_delivery_check CHECK (
        num_nonnulls(delivery_address, delivery_status) = CASE WHEN kind = 'physical' AND status = 'issued' THEN 2 ELSE 0 END
      );
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    DELETE FROM voucher_redemptions WHERE kind <> 'voucher';
    DELETE FROM voucher_rewards WHERE kind <> 'voucher';
    ALTER TABLE voucher_redemptions
      DROP CONSTRAINT voucher_redemptions_code_check,
      DROP CONSTRAINT voucher_redemptions_delivery_check,
      DROP COLUMN kind,
      DROP COLUMN delivery_address,
      DROP COLUMN delivery_status,
      ADD CONSTRAINT voucher_redemptions_check CHECK ((status = 'issued') = (code IS NOT NULL));
    ALTER TABLE voucher_rewards DROP COLUMN kind;
  `);
};
