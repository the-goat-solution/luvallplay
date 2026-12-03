-- The Arena: singles (one against one) challenges, sent from a player's profile or rank card
-- (docs/plans/challenges.md, "Singles"). Doubles challenges are unchanged: a pair puts itself up on the
-- board and any other pair accepts.
--
-- arena_challenges (and the preview deployments' copy, pv_arena_challenges)
--   format          'doubles' (every challenge so far, and the default) or 'singles'.
--   invited_player  the one person a singles challenge was sent to: only they can accept or decline it.
--                   NULL for doubles. Not a foreign key, as p1, p2, a1 and a2 aren't (accounts are only ever
--                   soft-deleted; lib/arena-db.ts endPlayerArena cancels what a deleted account had waiting).
--   posting_pair    now NULL for a singles challenge: a side of one player is no pair.
-- A singles row keeps p2 = p1 (and a2 = a1 once accepted), so every query that names a challenge's players as
-- (p1, p2, a1, a2) still finds them, with nobody new in it. The shape check holds both formats to that.
--
-- Additive: two new columns (one NOT NULL with a constant default: no table rewrite on PG 11+), one NOT NULL
-- lifted, two CHECKs that every existing row (all doubles, with a posting pair) already meets. Locks: the CHECKs
-- scan the table under an ACCESS EXCLUSIVE lock (a few thousand rows at most); the runner's lock_timeout of
-- 3 s makes it give up, changing nothing, if a long query holds the table. The app before this change never
-- names a new column and always sets posting_pair, so it runs unchanged against the new schema.
--
-- To undo (before any singles challenge is written): drop the two CHECKs and the two columns, SET NOT NULL on
-- posting_pair again, and remove 0052 from drizzle.__drizzle_migrations.
ALTER TABLE arena_challenges
  ADD COLUMN format text DEFAULT 'doubles' NOT NULL,
  ADD COLUMN invited_player integer,
  ALTER COLUMN posting_pair DROP NOT NULL,
  ADD CONSTRAINT arena_challenges_format_check CHECK (format IN ('doubles', 'singles')),
  ADD CONSTRAINT arena_challenges_singles_shape_check CHECK (
    (format = 'doubles' AND posting_pair IS NOT NULL)
    OR (format = 'singles' AND posting_pair IS NULL AND accepting_pair IS NULL AND invited_player IS NOT NULL AND p2 = p1 AND (a1 IS NULL OR a2 = a1))
  );
--> statement-breakpoint
ALTER TABLE pv_arena_challenges
  ADD COLUMN format text DEFAULT 'doubles' NOT NULL,
  ADD COLUMN invited_player integer,
  ALTER COLUMN posting_pair DROP NOT NULL,
  ADD CONSTRAINT pv_arena_challenges_format_check CHECK (format IN ('doubles', 'singles')),
  ADD CONSTRAINT pv_arena_challenges_singles_shape_check CHECK (
    (format = 'doubles' AND posting_pair IS NOT NULL)
    OR (format = 'singles' AND posting_pair IS NULL AND accepting_pair IS NULL AND invited_player IS NOT NULL AND p2 = p1 AND (a1 IS NULL OR a2 = a1))
  );
