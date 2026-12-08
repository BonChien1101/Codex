exports.up = (pgm) => {
  pgm.sql(`
    CREATE TABLE sale_reminders (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      request_id text NOT NULL,
      offer_id text NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
      offer_title text NOT NULL,
      marketplace_id text NOT NULL,
      marketplace_name text NOT NULL,
      trigger_at timestamptz NOT NULL,
      time_zone text NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
      source text NOT NULL DEFAULT 'ui' CHECK (source IN ('ui', 'assistant')),
      state text NOT NULL DEFAULT 'scheduled' CHECK (state IN ('scheduled', 'delivered', 'cancelled')),
      created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (account_id, request_id)
    );

    CREATE UNIQUE INDEX sale_reminders_active_slot_idx
      ON sale_reminders (account_id, offer_id, trigger_at)
      WHERE state = 'scheduled';

    CREATE INDEX sale_reminders_account_trigger_idx
      ON sale_reminders (account_id, state, trigger_at ASC);

    CREATE TABLE assistant_action_proposals (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      action_kind text NOT NULL CHECK (action_kind IN ('schedule_sale_reminder')),
      owner_account_id uuid REFERENCES accounts(id) ON DELETE SET NULL,
      question text NOT NULL,
      offer_id text NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
      offer_title text NOT NULL,
      marketplace_id text NOT NULL,
      marketplace_name text NOT NULL,
      price_vnd bigint,
      value_label text NOT NULL,
      trigger_at timestamptz NOT NULL,
      time_zone text NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
      trigger_label text NOT NULL,
      reason_label text NOT NULL,
      status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'cancelled', 'expired')),
      reminder_id uuid REFERENCES sale_reminders(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL,
      expires_at timestamptz NOT NULL,
      confirmed_at timestamptz,
      cancelled_at timestamptz,
      updated_at timestamptz NOT NULL
    );

    CREATE INDEX assistant_action_proposals_owner_idx
      ON assistant_action_proposals (owner_account_id, created_at DESC);
  `);
};

exports.down = (pgm) => {
  pgm.dropTable('assistant_action_proposals');
  pgm.dropTable('sale_reminders');
};

