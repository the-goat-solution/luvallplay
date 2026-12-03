-- Community: tag people in posts and comments (build sheet items C4 and C5).
--
-- social_tags   one row per person tagged in one post or one comment. The
--               words of the post or comment carry the tag as a token of the
--               person's PUBLIC id; this row is what makes the token a tag:
--               the server parses the tokens when the words are written,
--               checks every person (they share a Social club with the
--               writer, are not blocked either way, suspended or banned), and
--               stores the account id here, server-side only. What a person is
--               sent carries the public id and a display name read at that
--               moment from the profile, never a name the writer typed.
--               removed_at: the tagged person took the tag off (the row
--               stays, so it can't be put back by the same words).
--               notified_at: the notice for the tag was sent (or claimed):
--               set once, so a tag notifies once however often it is looked
--               at, and a tag in held or hidden words waits (NULL) until the
--               words are shown.
--
-- Additive: one new, empty table. No row of any existing table changes, and
-- the app runs unchanged without it (nothing reads it until a tag is made).
--
-- Platform-wide, like social_posts and social_comments (0023): a tag belongs
-- to a person's account across clubs, so no tenant_id and no row-level
-- security (tests/tenant-id.test.ts, tenant-isolation.test.ts). The post or
-- comment it hangs on carries the club (social_posts.club_id); every query
-- reads a tag only through the same visibility rules as the words it is in.
-- It goes with its post or comment (ON DELETE CASCADE) and with the account
-- (forgetSocial, lib/social/data-rights.ts).
CREATE TABLE social_tags (
  id bigserial PRIMARY KEY,
  -- Exactly one of the two: a tag in a post, or a tag in a comment.
  post_id bigint,
  comment_id bigint,
  -- The person tagged. Never sent to anyone: people see their public id.
  tagged_id integer NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  removed_at timestamp with time zone,
  notified_at timestamp with time zone,
  CONSTRAINT social_tags_post_id_fkey FOREIGN KEY (post_id) REFERENCES social_posts(id) ON DELETE CASCADE,
  CONSTRAINT social_tags_comment_id_fkey FOREIGN KEY (comment_id) REFERENCES social_comments(id) ON DELETE CASCADE,
  CONSTRAINT social_tags_tagged_id_fkey FOREIGN KEY (tagged_id) REFERENCES players(id) ON DELETE RESTRICT,
  CONSTRAINT social_tags_one_target_check CHECK ((post_id IS NULL) <> (comment_id IS NULL))
);
--> statement-breakpoint
-- A person is tagged once in a post, and once in a comment: the same words can't tag (or notify) twice.
CREATE UNIQUE INDEX social_tags_post_tagged_key ON social_tags (post_id, tagged_id) WHERE post_id IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX social_tags_comment_tagged_key ON social_tags (comment_id, tagged_id) WHERE comment_id IS NOT NULL;
--> statement-breakpoint
CREATE INDEX social_tags_tagged_id_idx ON social_tags (tagged_id);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON social_tags TO luvallplay_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE social_tags_id_seq TO luvallplay_app;
