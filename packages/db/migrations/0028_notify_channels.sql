-- How a person is notified, beyond push: by email, and by messages in the
-- app's Inbox. Account-wide (one row per person, not per club), like push_prefs.
--
-- notify_channels  one row per person who changed a choice. No row means both
--                  are on: email stays exactly as it was before this table.
--
-- Additive: one new, empty table. No row of any existing table changes.
CREATE TABLE notify_channels (
  player_id integer NOT NULL,
  email boolean DEFAULT true NOT NULL,
  inapp boolean DEFAULT true NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT notify_channels_pkey PRIMARY KEY (player_id),
  CONSTRAINT notify_channels_player_id_fkey FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE RESTRICT
);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON notify_channels TO luvallplay_app;
