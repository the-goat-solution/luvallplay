-- Phase 3 step 11 (several clubs per deployment, MULTI_CLUB): the clubs a
-- person belongs to, for the players' app's club list (clubs.list).
--
-- Under TENANT_SCOPE=enforce the app's role sees only the club its statement
-- runs as, so club_members can't answer "which clubs is this person in?"
-- across clubs. This runs as its owner (which row-level security does not
-- bind), with a fixed search path, like social_clubs_of (0023) and
-- market_clubs_of (0031), and answers that one narrow question: for one
-- account, each club_members row in an active club (the club's id, the
-- person's role and their status there). Nothing about anyone else, and
-- nothing for a deleted account.
--
-- Additive: one new function, no table, no row, no change to any existing
-- object. Only the app's role may call it.
CREATE FUNCTION player_clubs_of(p_player_id integer) RETURNS TABLE (club_id integer, role text, status text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $fn$
  SELECT cm.tenant_id, cm.role, cm.status
  FROM club_members cm
  JOIN tenants t ON t.id = cm.tenant_id
  JOIN players p ON p.id = cm.user_id AND p.deleted_at IS NULL
  WHERE cm.user_id = p_player_id AND t.status = 'active'
  ORDER BY cm.tenant_id
$fn$;
--> statement-breakpoint
DO $$
BEGIN
  -- A function can be run by anyone unless that is taken back. This one reads
  -- across clubs, so only the app's role may call it.
  REVOKE ALL ON FUNCTION player_clubs_of(integer) FROM PUBLIC;
  GRANT EXECUTE ON FUNCTION player_clubs_of(integer) TO luvallplay_app;
END $$;
