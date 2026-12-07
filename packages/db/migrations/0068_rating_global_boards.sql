-- Wider skill-rating boards: City, Country and World (build sheet item N1).
--
-- A club's rating board (lib/ratings/store.ts) lists that club's members. N1 adds boards that cross clubs. They are
-- OPT-IN per person (off until the person turns it on in their own settings, off again any time), adults only, and
-- show a person only by a name and a handle of their own. This migration holds the two things that needs.
--
-- rating_global_profiles   one row = this person opted in to wider boards. Platform-wide, like social_profiles: no
--                          tenant_id, no row-level security. The row is the whole switch:
--                          player_id           the person (one row each)
--                          handle              12 random letters and digits, the person's name on a wider board
--                                              instead of an account id (the same shape as social_profiles.public_id).
--                                              A new one is drawn each time they opt in again, so the old one can't
--                                              be followed.
--                          adult_confirmed_at  the 18-or-over confirmation they gave when they turned it on, as
--                                              social_profiles and market_members hold theirs. NOT NULL: no row
--                                              without it. Juniors have no account at all (junior_profiles), so they
--                                              can't have a row; this is the gate for everyone else.
--                          Turning it off DELETES the row: the person is off every wider board at once, with
--                          nothing kept (no UPDATE for the app's role: a row is written once, or deleted).
--
-- rating_global_rows(viewer, sport, discipline, country)
--                          the rows of the wider boards, for one viewer. ratings is a platform table, but WHERE a
--                          person plays is club_members (row-level security, 0007), which names the club's city
--                          (tenants.theme.directory.city, only for a club listed in the directory) and country
--                          (tenants.country); under TENANT_SCOPE=enforce the app can read only its own club's rows,
--                          so a cross-club board needs this one narrow function, SECURITY DEFINER with a fixed
--                          search path. Nothing the person did not opt in with can come out of it:
--                            - the viewer must have opted in themselves (a row in rating_global_profiles), be a live
--                              account and not suspended from Social or everything; otherwise it returns nothing
--                              (wider boards are two-way: you see them by being on them);
--                            - a person comes out only with a row in rating_global_profiles (opted in, adult), a
--                              live account, no standing suspension from Social or everything (by account id; the
--                              email and phone indexes are the app's to match, as for Social), visible on
--                              leaderboards (players.leaderboard_visible, club_members.leaderboard_visible: a person
--                              who hides from boards hides from these too), a counted game in the sport and
--                              discipline asked for;
--                            - their place is an ACTIVE membership of an active club that has the ratings module on
--                              and is not private (tenants.privacy): a private club's members are not placed on a
--                              city or a country by it;
--                            - nobody who blocked the viewer or whom the viewer blocked (player_blocks of any club,
--                              user_blocks), in either direction;
--                            - what comes out is the handle, a display name (the same one the club board shows: the
--                              display name, else the first name and the initial of the last), the rating, its RD,
--                              the game count, the date of the latest game, and the club's city and country. NEVER
--                              an account id, an email, a club id or slug, a club-private fact, or whether someone
--                              is in a given club. A person with two clubs gives two rows (the app counts them
--                              once).
--                          country: NULL for every country (World), or a 2-letter code. At most 20000 rows.
--                          Callable by the app's role only.
--
-- Additive: one new, empty table and one new function. No row of any existing table changes, and the app before this
-- change runs unchanged (it never names either).
--
-- The function reads past row-level security, so its owner must bypass it: the first statement refuses to run as a
-- role that doesn't (superuser or BYPASSRLS), as 0055's and 0065's do. Locks: CREATE TABLE with a foreign key takes
-- a SHARE ROW EXCLUSIVE lock on players for the moment of the statement (no rows are read); the runner's lock_timeout
-- of 3 s makes it give up, changing nothing, if a long query holds it.
--
-- To undo (before anyone has opted in): DROP FUNCTION rating_global_rows(integer, text, text, text); DROP TABLE
-- rating_global_profiles; and remove 0068 from drizzle.__drizzle_migrations.
DO $$
BEGIN
  IF NOT (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION '0068 must run as a role with BYPASSRLS (or a superuser): % has neither, and its SECURITY DEFINER function would see one club only', current_user
      USING HINT = 'Run the migration as the database owner that holds BYPASSRLS, as production''s does (0007).';
  END IF;
END $$;
--> statement-breakpoint
CREATE TABLE rating_global_profiles (
  player_id integer NOT NULL,
  handle text NOT NULL,
  adult_confirmed_at timestamp with time zone NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT rating_global_profiles_pkey PRIMARY KEY (player_id),
  CONSTRAINT rating_global_profiles_handle_key UNIQUE (handle),
  CONSTRAINT rating_global_profiles_handle_check CHECK (handle ~ '^[0-9A-Za-z]{12}$'),
  CONSTRAINT rating_global_profiles_player_id_fkey FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE RESTRICT
);
--> statement-breakpoint
CREATE FUNCTION rating_global_rows(p_viewer integer, p_sport text, p_discipline text, p_country text DEFAULT NULL)
RETURNS TABLE (handle text, name text, rating double precision, rd double precision, games integer, last_played date, city text, country text, is_viewer boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $fn$
  SELECT g.handle,
         coalesce(nullif(trim(p.display_name), ''), p.first_name || CASE WHEN p.last_name <> '' THEN ' ' || upper(left(p.last_name, 1)) || '.' ELSE '' END),
         r.rating, r.rd, r.games, r.last_played,
         CASE WHEN t.theme #> '{directory,listed}' = 'true'::jsonb THEN nullif(btrim(t.theme #>> '{directory,city}'), '') END,
         t.country,
         p.id = p_viewer
  FROM rating_global_profiles v
  JOIN players vp ON vp.id = v.player_id AND vp.deleted_at IS NULL
  JOIN rating_global_profiles g ON true
  JOIN players p ON p.id = g.player_id AND p.deleted_at IS NULL AND p.leaderboard_visible
  JOIN ratings r ON r.player_id = p.id AND r.sport = p_sport AND r.discipline = p_discipline AND r.games > 0 AND r.last_played IS NOT NULL
  JOIN club_members cm ON cm.user_id = p.id AND cm.status = 'active' AND cm.leaderboard_visible
  JOIN tenants t ON t.id = cm.tenant_id AND t.status = 'active' AND t.privacy <> 'private'
  JOIN tenant_modules m ON m.tenant_id = t.id AND m.module_id = 'ratings' AND m.enabled
  WHERE v.player_id = p_viewer
    AND (p_country IS NULL OR t.country = p_country)
    AND NOT EXISTS (SELECT 1 FROM player_suspensions s
                    WHERE s.player_id IN (p.id, p_viewer) AND s.action = 'suspend' AND s.scope IN ('social', 'all') AND (s.until IS NULL OR s.until > now())
                      AND NOT EXISTS (SELECT 1 FROM player_suspensions u WHERE u.action = 'unsuspend' AND u.player_id = s.player_id AND u.id > s.id AND (u.scope = 'all' OR u.scope = s.scope)))
    AND (p.id = p_viewer OR (
      NOT EXISTS (SELECT 1 FROM player_blocks b WHERE (b.blocker_id = p_viewer AND b.blocked_id = p.id) OR (b.blocker_id = p.id AND b.blocked_id = p_viewer))
      AND NOT EXISTS (SELECT 1 FROM user_blocks b WHERE (b.blocker_id = p_viewer AND b.blocked_id = p.id) OR (b.blocker_id = p.id AND b.blocked_id = p_viewer))))
  ORDER BY r.rating DESC, g.handle, t.id
  LIMIT 20000
$fn$;
--> statement-breakpoint
DO $$
BEGIN
  -- New tables get every right by default (0007). A profile is written once, with the opt-in, and deleted with the
  -- opt-out: never changed.
  REVOKE UPDATE ON rating_global_profiles FROM luvallplay_app;
  -- A function can be run by anyone unless that is taken back. This one reads across clubs, so only the app's role
  -- may call it.
  REVOKE ALL ON FUNCTION rating_global_rows(integer, text, text, text) FROM PUBLIC;
  GRANT EXECUTE ON FUNCTION rating_global_rows(integer, text, text, text) TO luvallplay_app;
END $$;
