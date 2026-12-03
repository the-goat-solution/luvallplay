// The app's own banner for a notification that arrives while it is open
// (lib/notice.ts): reading what the server sent, its picture and colour, the one
// waiting place, and the listener on the phone's push plugin.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { NOTICE_TYPES } from "@luvallplay/core/notices";
import { initialOf, noticeFrom, noticeStore, showIncoming, styleOf } from "../src/lib/notice.ts";
import { onPushReceived, type PushPlugin } from "../src/lib/native/push.ts";

test("a rich notification: headline, club, who, what happened, and where it opens", () => {
  const n = noticeFrom({
    title: "Linh commented on your post",
    body: "See you Friday!",
    data: { path: "/community/posts/7", kind: "social", type: "comment", actor: "Linh", subtitle: "Three Wolves", group: "post:7" },
  });
  assert.ok(n);
  assert.deepEqual({ ...n, id: 0 }, { id: 0, title: "Linh commented on your post", body: "See you Friday!", subtitle: "Three Wolves", type: "comment", kind: "social", actor: "Linh", group: "post:7", path: "/community/posts/7" });
});

test("an old-style notification still shows: the club's name over one line, a bell, no person", () => {
  const n = noticeFrom({ title: "Three Wolves", body: "You're playing tomorrow", data: { path: "/" } });
  assert.ok(n);
  assert.equal(n.type, null);
  assert.equal(n.actor, null);
  assert.deepEqual(styleOf(n), { icon: "bell", tone: "primary" });
  // A kind alone (an older server) still picks its picture.
  assert.deepEqual(styleOf({ type: null, kind: "payment" }), NOTICE_TYPES.payment);
});

test("a title or body is enough; nothing to say shows nothing; an unknown type is ignored", () => {
  assert.deepEqual(noticeFrom({ body: "Only a body" }) && { title: noticeFrom({ body: "Only a body" })!.title, body: noticeFrom({ body: "Only a body" })!.body }, { title: "Only a body", body: "" });
  assert.equal(noticeFrom({}), null);
  assert.equal(noticeFrom({ title: "  ", body: "" }), null);
  assert.equal(noticeFrom({ title: "x", data: { type: "from_the_future", kind: "social" } })?.type, null);
  assert.equal(noticeFrom({ title: "x", data: { type: "toString" } })?.type, null);
});

test("a notification can only open a screen of the app", () => {
  for (const path of ["https://evil.example", "//evil.example", "\\evil", "relative"]) assert.equal(noticeFrom({ title: "x", data: { path } })?.path, null, path);
  assert.equal(noticeFrom({ title: "x", data: { path: "/inbox/3?club=a" } })?.path, "/inbox/3?club=a");
});

test("words are cut to a sensible length", () => {
  const n = noticeFrom({ title: "t".repeat(500), body: "b".repeat(900), data: { actor: "a".repeat(200) } });
  assert.equal(n?.title.length, 160);
  assert.equal(n?.body.length, 400);
  assert.equal(n?.actor?.length, 60);
});

test("the person's initial, whatever the script", () => {
  assert.equal(initialOf("linh"), "L");
  assert.equal(initialOf("  Ánh"), "Á");
  assert.equal(initialOf("😀 Fun"), "😀");
  assert.equal(initialOf(null), "");
  assert.equal(initialOf("  "), "");
});

test("one banner at a time: a newer one replaces it, and dismissing an older one leaves the newer", () => {
  noticeStore.dismiss();
  const seen: (number | undefined)[] = [];
  const stop = noticeStore.subscribe(() => seen.push(noticeStore.get()?.id));
  showIncoming({ title: "first" });
  const first = noticeStore.get()!;
  showIncoming({ title: "second" });
  const second = noticeStore.get()!;
  assert.equal(second.title, "second");
  noticeStore.dismiss(first.id);
  assert.equal(noticeStore.get(), second, "the old one's timer can't close the new one");
  noticeStore.dismiss(second.id);
  assert.equal(noticeStore.get(), null);
  showIncoming({});
  assert.equal(noticeStore.get(), null, "nothing to say: nothing shown");
  stop();
  assert.equal(seen.length, 3);
});

test("the phone's plugin is listened to for notifications that arrive while the app is open, and not at all without it", () => {
  const events: string[] = [];
  let listener: ((n: { title?: string }) => void) | undefined;
  const native = { addListener: (event: string, l: (n: { title?: string }) => void) => (events.push(event), (listener = l), { remove: async () => {} }) } as unknown as PushPlugin;
  const got: unknown[] = [];
  onPushReceived((n) => got.push(n), native);
  assert.deepEqual(events, ["pushNotificationReceived"]);
  listener?.({ title: "hi" });
  assert.deepEqual(got, [{ title: "hi" }]);
  onPushReceived(() => assert.fail("no plugin"), undefined);
});

test("every banner type has an icon the app draws", () => {
  const icons = fs.readFileSync(new URL("../src/components/Icon.tsx", import.meta.url), "utf8");
  for (const [type, style] of Object.entries(NOTICE_TYPES)) assert.ok(new RegExp(`^  "?${style.icon}"?: \\[`, "m").test(icons), `${type}: no "${style.icon}" icon`);
  assert.ok(/^  bell: \[/m.test(icons), "the fallback bell");
});
