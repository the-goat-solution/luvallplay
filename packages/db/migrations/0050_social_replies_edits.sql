-- Community: one level of replies, and editing your own words (build sheet item C6).
--
-- social_comments
--   parent_id         the TOP-LEVEL comment a reply hangs under: NULL for a comment on the post itself. A reply to a
--                     reply hangs under the same top-level comment, so a thread is one level deep. The server sets it
--                     (from a comment id on the same post it checked), never the client's own words.
--   reply_to_id       the comment the person actually answered (the top-level one, or another reply): who the reply is
--                     "to", and who is told. NULL for a comment on the post itself.
--                     Both are ON DELETE SET NULL: a comment is only ever removed for good when its author's account
--                     is deleted (forgetSocial), and the replies of other people must stay (they become comments on the
--                     post) rather than go with it. Taking a comment down is a state (`removed`): the row, and the shape
--                     of its thread, stay.
--   edited_at         when the words were last changed by their author; NULL = never. Shown as "edited". No history is
--                     kept: the words as they were are not stored (a report copies the words it was filed about).
--   reply_notified_at the notice for a reply was sent (or claimed): set once, so a reply notifies once however often
--                     it is looked at, and a reply in held or hidden words waits (NULL) until they are shown.
-- social_posts
--   edited_at         as above.
-- social_tags
--   dropped_by_edit   the tag was taken out of the words by an edit (removed_at is set too). A tag whose notice was
--                     already sent is kept this way, not deleted, so putting the same person back later in the words
--                     brings the tag back without a second notice; one never told is simply deleted.
--
-- Additive: new nullable columns (and one NOT NULL boolean with a constant default), no existing row changes. Locks:
-- ADD COLUMN with a constant default needs no table rewrite (PG 11+); the two foreign keys take a short SHARE ROW
-- EXCLUSIVE lock on social_comments while it checks that every parent_id / reply_to_id is NULL (all are); the runner's
-- lock_timeout of 3 s makes it give up, changing nothing, if a long query holds the table. The app before this change
-- never names a new column, so it runs unchanged against the new schema.
--
-- To undo (before any reply is written): drop the constraints, indexes and columns added here and remove 0050 from
-- drizzle.__drizzle_migrations.
ALTER TABLE social_comments
  ADD COLUMN parent_id bigint,
  ADD COLUMN reply_to_id bigint,
  ADD COLUMN edited_at timestamp with time zone,
  ADD COLUMN reply_notified_at timestamp with time zone,
  ADD CONSTRAINT social_comments_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES social_comments(id) ON DELETE SET NULL,
  ADD CONSTRAINT social_comments_reply_to_id_fkey FOREIGN KEY (reply_to_id) REFERENCES social_comments(id) ON DELETE SET NULL,
  ADD CONSTRAINT social_comments_parent_not_self_check CHECK ((parent_id <> id));
--> statement-breakpoint
CREATE INDEX social_comments_parent_id_idx ON social_comments (parent_id) WHERE parent_id IS NOT NULL;
--> statement-breakpoint
CREATE INDEX social_comments_reply_to_id_idx ON social_comments (reply_to_id) WHERE reply_to_id IS NOT NULL;
--> statement-breakpoint
ALTER TABLE social_posts ADD COLUMN edited_at timestamp with time zone;
--> statement-breakpoint
ALTER TABLE social_tags ADD COLUMN dropped_by_edit boolean DEFAULT false NOT NULL;
