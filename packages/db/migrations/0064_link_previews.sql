-- Community: link previews on posts (build sheet item C8, part c). A link in a post's words shows a small card: the
-- site's name, the page's title and its host. No image (docs/plans/build-sheet/c8c-security-notes.md says why).
--
-- link_previews: one new PLATFORM table (PLATFORM_TABLES in packages/db/tenancy.ts: no tenant_id, no row-level
-- security). A cache of public web pages' metadata, shared by every club, keyed by the link in its one normalised
-- form (https, no fragment, no tracking parameters: @luvallplay/core/social normaliseLink). It names no person, no
-- post and no club: which post shows which link is the post's own data (social_posts.link_preview, below), so the
-- cache can't tell anyone who posted what, or where.
--   status      ok: the page answered with a title; failed: it didn't (refused, unreachable, not a web page, no
--               title). A failure is cached too, for a shorter time, so a bad link isn't fetched again and again.
--   title       the page's title (og:title, twitter:title or <title>), plain text, at most 200 characters.
--   site_name   og:site_name or application-name, plain text, at most 60 characters; NULL when the page has none.
--   fetched_at  when it was fetched; expires_at when it must be fetched again (7 days for ok, 1 hour for failed).
-- Rows past expires_at are deleted by the app now and then (lib/social/link-previews.ts); nothing else reads them.
--
-- social_posts.link_preview: the preview a post shows, copied from the cache when the post is written or its words
-- are edited (never fetched again when someone looks at it). An object: {url, host, siteName, title}; {url, off:
-- true} when the author removed the preview; {url} while it is being fetched or when the page had none. NULL: the
-- words have no link that gets a preview. It goes with the post: deleted with it (account deletion deletes posts),
-- and the feed shows it only on a post that is visible (never on a held or hidden one).
--
-- Additive: one new, empty table and one new nullable column (no table rewrite; PG 11+). The CHECK on the new column
-- is added NOT VALID and validated in its own statement, so the scan (every row is NULL) holds only a SHARE UPDATE
-- EXCLUSIVE lock and writes keep going. The runner's lock_timeout of 3 s makes it give up, changing nothing, if a
-- long query holds social_posts. The app before this change never names either, so it runs unchanged.
--
-- To undo (before any preview is written): ALTER TABLE social_posts DROP COLUMN link_preview; DROP TABLE
-- link_previews; and remove 0064 from drizzle.__drizzle_migrations.
CREATE TABLE link_previews (
  url_key text NOT NULL,
  status text NOT NULL,
  title text,
  site_name text,
  fetched_at timestamp with time zone DEFAULT now() NOT NULL,
  expires_at timestamp with time zone NOT NULL,
  CONSTRAINT link_previews_pkey PRIMARY KEY (url_key),
  CONSTRAINT link_previews_url_key_check CHECK ((url_key ~ '^https://'::text) AND (char_length(url_key) <= 2048)),
  CONSTRAINT link_previews_status_check CHECK (status = ANY (ARRAY['ok'::text, 'failed'::text])),
  CONSTRAINT link_previews_ok_has_title_check CHECK ((status <> 'ok'::text) OR (title IS NOT NULL)),
  CONSTRAINT link_previews_title_check CHECK ((title IS NULL) OR ((char_length(title) >= 1) AND (char_length(title) <= 200))),
  CONSTRAINT link_previews_site_name_check CHECK ((site_name IS NULL) OR ((char_length(site_name) >= 1) AND (char_length(site_name) <= 60)))
);
--> statement-breakpoint
CREATE INDEX link_previews_expires_idx ON link_previews (expires_at);
--> statement-breakpoint
ALTER TABLE social_posts ADD COLUMN link_preview jsonb;
--> statement-breakpoint
ALTER TABLE social_posts ADD CONSTRAINT social_posts_link_preview_check CHECK ((link_preview IS NULL) OR ((jsonb_typeof(link_preview) = 'object'::text) AND (octet_length((link_preview)::text) <= 4000))) NOT VALID;
--> statement-breakpoint
ALTER TABLE social_posts VALIDATE CONSTRAINT social_posts_link_preview_check;
