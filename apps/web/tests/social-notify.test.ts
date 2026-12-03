// Notices for Community (lib/social/notify.ts): who is told, what the banner
// says, and the cases where nobody is. The database is a small fake that
// answers by the shape of the query, so this runs anywhere; the blocking and
// visibility rules themselves are the SQL helpers' (commentVisibleSql,
// kudosCountedSql, notBlockedSql), tested against Postgres in
// social-feed.test.ts and moderation.test.ts. Here: that the notice asks them,
// for the person who would receive it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { namesLine, snippet, socialNotice, tellAboutSocial, type Db, type SocialEvent } from "../lib/social/notify.ts";
import type { NotifyInput } from "../lib/notify-player.ts";

type Answers = { social?: boolean; comment?: string | null; kudos?: { post: string | null; others: number } | null; follow?: boolean };

function fakeDb(a: Answers = {}): Db & { queries: { text: string; params?: unknown[] }[] } {
  const queries: { text: string; params?: unknown[] }[] = [];
  return {
    queries,
    query: async (text, params) => {
      queries.push({ text, params });
      // socialAccess: the person's clubs (and their profile).
      if (text.includes("social_clubs_of")) return { rows: a.social === false ? [] : [{ email: "p@example.com", phone: null, clubs: [1], public_id: "pid", display_name: "Pat", bio: null, visibility: "club", created_at: "2026-01-01T00:00:00Z", rules_version: "x" }] };
      if (text.includes("FROM social_comments c JOIN social_posts p")) return { rows: a.comment === null ? [] : [{ comment: a.comment ?? "See you Friday!", post: "Good game" }] };
      if (text.includes("FROM social_posts p") && text.includes("social_kudos")) return { rows: a.kudos === null ? [] : [{ post: a.kudos?.post === undefined ? "Great rally today" : a.kudos.post, others: a.kudos?.others ?? 0 }] };
      if (text.includes("FROM social_follows f")) return { rows: a.follow === false ? [] : [{ ok: 1 }] };
      return { rows: [] };
    },
  };
}

const ENV = { SOCIAL_PILOT_TENANTS: "1" };
const opts = { clubName: () => "Three Wolves", env: ENV };
const COMMENT: SocialEvent = { type: "comment", commentId: 5, postId: 7, postAuthorId: 1, actorId: 2, actorName: "Linh" };
const KUDOS: SocialEvent = { type: "kudos", postId: 7, postAuthorId: 1, actorId: 2, actorName: "Linh" };
const FOLLOW: SocialEvent = { type: "follow", followeeId: 1, actorId: 2, actorName: "Linh", actorPublicId: "abc123" };

test("snippet and names stay short and plain", () => {
  assert.equal(snippet("  hello \n  world ", 50), "hello world");
  assert.equal(snippet("x".repeat(200), 10), `${"x".repeat(9)}…`);
  assert.equal(snippet(null, 10), "");
  assert.equal(namesLine("Linh", 0), "Linh");
  assert.equal(namesLine("Linh", 1), "Linh and 1 other");
  assert.equal(namesLine("Linh", 3), "Linh and 3 others");
});

test("a comment tells the post's author: who, what they wrote, and where it opens", async () => {
  const db = fakeDb({ comment: "See you   Friday!" });
  const n = await socialNotice(db, COMMENT, opts);
  assert.equal(n?.to, 1);
  assert.deepEqual(n?.input, {
    kind: "social",
    type: "comment",
    clubName: "Three Wolves",
    title: "Linh commented on your post",
    body: "See you Friday!",
    preview: "See you Friday!",
    actor: "Linh",
    path: "/community/posts/7",
  });
  // Asked as the person who would receive it, so a block, a suspension or a ban either way hides it.
  const q = db.queries.find((x) => x.text.includes("FROM social_comments c"));
  assert.deepEqual(q?.params, [1, 5, 7]);
  assert.match(q!.text, /user_blocks/);
  assert.match(q!.text, /player_suspensions/);
  assert.match(q!.text, /social_club_bans/);
});

test("kudos: 'and N others', the post's start, replacing earlier kudos on the same post, and no Inbox message", async () => {
  const n = await socialNotice(fakeDb({ kudos: { post: "Great rally today", others: 2 } }), KUDOS, opts);
  assert.equal(n?.input.title, "Linh and 2 others gave kudos to your post");
  assert.equal(n?.input.body, "“Great rally today”");
  assert.equal(n?.input.group, "kudos:post:7");
  assert.equal(n?.input.inapp, false);
  assert.equal(n?.input.type, "kudos");
  // A photo-only post has no words to quote.
  assert.equal((await socialNotice(fakeDb({ kudos: { post: null, others: 0 } }), KUDOS, opts))?.input.body, "Tap to see your post");
  assert.equal((await socialNotice(fakeDb({ kudos: { post: null, others: 0 } }), KUDOS, opts))?.input.title, "Linh gave kudos to your post");
});

test("a new follower opens their profile", async () => {
  const n = await socialNotice(fakeDb(), FOLLOW, opts);
  assert.equal(n?.to, 1);
  assert.equal(n?.input.title, "Linh started following you");
  assert.equal(n?.input.path, "/community/people/abc123");
  assert.equal(n?.input.type, "follow");
});

test("nobody is told: about their own action, without Social, or when the comment, kudos or follow isn't visible to them", async () => {
  assert.equal(await socialNotice(fakeDb(), { ...COMMENT, actorId: 1 }, opts), null);
  assert.equal(await socialNotice(fakeDb(), { ...FOLLOW, actorId: 1 }, opts), null);
  assert.equal(await socialNotice(fakeDb({ social: false }), COMMENT, opts), null);
  assert.equal(await socialNotice(fakeDb({ comment: null }), COMMENT, opts), null, "a blocked, held, removed or hidden comment");
  assert.equal(await socialNotice(fakeDb({ kudos: null }), KUDOS, opts), null);
  assert.equal(await socialNotice(fakeDb({ follow: false }), FOLLOW, opts), null, "blocked, or the follower is suspended");
});

test("sending is best effort: it reports whether a notice went, and never throws", async () => {
  const sent: { to: number; input: NotifyInput }[] = [];
  assert.equal(await tellAboutSocial(fakeDb(), COMMENT, { ...opts, notify: async (to, input) => void sent.push({ to, input }) }), true);
  assert.equal(sent[0].to, 1);
  assert.equal(await tellAboutSocial(fakeDb({ comment: null }), COMMENT, { ...opts, notify: async () => assert.fail("must not send") }), false);
  const broken: Db = { query: async () => { throw new Error("db down"); } };
  assert.equal(await tellAboutSocial(broken, COMMENT, { ...opts, notify: async () => undefined }), false);
  assert.equal(await tellAboutSocial(fakeDb(), COMMENT, { ...opts, notify: async () => { throw new Error("push down"); } }), false);
});
