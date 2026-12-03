-- Player profile onboarding (3-week build sheet item 1.1): how a person
-- plays, so a new player can say it in under a minute. The rules and the
-- words are packages/core/src/player-profile.ts.
--
-- player_sport_profiles: one row per person and sport (the club may play
-- several; tenants.sports is free text, so the sport is a short slug).
--   level       beginner, improver, intermediate, advanced or competitive.
--               Also seeds the start of the person's rating later (item
--               2.1; nothing is persisted for ratings yet).
--   side        left, right or either.
--   style       attacking, defensive, all_round or net_player.
--   discipline  singles, doubles or mixed.
-- Every answer is nullable: skipping never blocks the person, and a person
-- may fill in one answer and leave the rest.
--
-- Platform-wide, like social_profiles (0023): the person is one account
-- across clubs, how they play is theirs, not a club's, so there is no
-- tenant_id and no row-level security (the table is in PLATFORM_TABLES,
-- packages/db/tenancy.ts). Private to the person: the API returns a row to
-- its own player only, and no club or leaderboard query reads it. It is in
-- "Download my data" and goes when the account is deleted.
--
-- The foreign key to players is ON DELETE RESTRICT (accounts are only ever
-- soft-deleted: tests/account-fks.test.ts); the primary key starts with
-- player_id, so the foreign key is indexed.
--
-- Additive: one new, empty table. No existing row, column, function or grant
-- changes, and the app before this change never names it. Locks: only the
-- SHARE ROW EXCLUSIVE lock the new foreign key takes on players (the
-- runner's lock_timeout of 3 s makes it give up, changing nothing, if a long
-- query holds it).
--
-- To undo (before anyone saves a profile): DROP TABLE player_sport_profiles;
-- and remove 0045 from drizzle.__drizzle_migrations.
CREATE TABLE player_sport_profiles (
  player_id integer NOT NULL,
  sport text NOT NULL,
  level text,
  side text,
  style text,
  discipline text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT player_sport_profiles_pkey PRIMARY KEY (player_id, sport),
  CONSTRAINT player_sport_profiles_player_id_fkey FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT player_sport_profiles_sport_check CHECK (sport ~ '^[a-z][a-z-]{1,39}$'),
  CONSTRAINT player_sport_profiles_level_check CHECK (level IS NULL OR level IN ('beginner', 'improver', 'intermediate', 'advanced', 'competitive')),
  CONSTRAINT player_sport_profiles_side_check CHECK (side IS NULL OR side IN ('left', 'right', 'either')),
  CONSTRAINT player_sport_profiles_style_check CHECK (style IS NULL OR style IN ('attacking', 'defensive', 'all_round', 'net_player')),
  CONSTRAINT player_sport_profiles_discipline_check CHECK (discipline IS NULL OR discipline IN ('singles', 'doubles', 'mixed'))
);
