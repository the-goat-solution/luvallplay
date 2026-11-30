-- Lane S (Social and Marketplace), Marketplace plan, the security review of
-- the whole branch. 0028-0031 were already applied to a copy of production,
-- so they are not edited. Two columns, nothing else.
--
-- 1. user_blocks.blocked_via: which public id the block was made with,
--    'social' (social_profiles.public_id) or 'market'
--    (market_members.public_id). The list of blocked people
--    (lib/moderation/blocks.ts, listBlocked) shows the person by that
--    identity only: someone blocked by their Marketplace id is never listed
--    by their Social name and id, even when the blocker can reach their
--    Social profile, so the list can't link the two. Existing rows are
--    'social' (every block before the Marketplace was made on Social), apart
--    from blocks of someone who has a Marketplace identity and no Social
--    profile, which can only have been made by the Marketplace id: those are
--    'market'. (Production has no market_members row yet, so none.)
-- 2. market_listings.terms_changed_at: when the listing's terms_version last
--    went up (NULL: never since it was listed). After a moderator restores
--    a listing, the people who had reported it no longer count towards the
--    three-report hide (lib/marketplace/visible.ts); once the seller changes
--    the terms after that restore, they count again.
--
-- Additive: two columns with defaults (no table rewrite on Postgres 11+),
-- one check, and the backfill above. The app's role already has UPDATE on
-- both tables (0023, 0028), which covers the new columns.
ALTER TABLE user_blocks ADD COLUMN blocked_via text DEFAULT 'social' NOT NULL;
--> statement-breakpoint
ALTER TABLE user_blocks ADD CONSTRAINT user_blocks_blocked_via_check CHECK (blocked_via IN ('social', 'market'));
--> statement-breakpoint
UPDATE user_blocks b SET blocked_via = 'market'
WHERE NOT EXISTS (SELECT 1 FROM social_profiles sp WHERE sp.player_id = b.blocked_id)
  AND EXISTS (SELECT 1 FROM market_members mm WHERE mm.player_id = b.blocked_id);
--> statement-breakpoint
ALTER TABLE market_listings ADD COLUMN terms_changed_at timestamp with time zone;
