// The one helper that tells a player something by the channels they chose
// (lib/notify-player.ts): never throws, the Inbox and push follow the person's
// choices, push never goes out where side effects are off, and the call site
// learns whether to send its email. No database: the pieces are replaced.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createNotifier, inAppText, type NotifyDeps } from "../lib/notify-player.ts";
import { pushSeal } from "../lib/push/seal.ts";
import type { PushNotification, PushSendResult } from "../lib/push/fcm.ts";

const ENV = { PUSH_KEKS: `p1:${randomBytes(32).toString("base64")}` };
const TOKEN = `fcm-test-device-001:APA91b${"x".repeat(60)}`;
const INPUT = { kind: "reminder" as const, clubName: "Three Wolves", title: "You're playing tomorrow", body: "Friday 7pm", path: "/arena" };

type Setup = { channels?: { email: boolean; inapp: boolean } | null; pushAllowed?: boolean; withPush?: boolean; failInApp?: boolean; failChannels?: boolean };

function setup(o: Setup = {}) {
  const inapp: { playerId: number; text: string }[] = [];
  const pushes: PushNotification[] = [];
  const queries: string[] = [];
  const deps: NotifyDeps = {
    db: {
      query: async (text, params) => {
        queries.push(text);
        if (text.includes("FROM notify_channels")) {
          if (o.failChannels) throw new Error("db down");
          return { rows: o.channels ? [o.channels as unknown as Record<string, unknown>] : [] };
        }
        if (text.includes("FROM push_devices")) {
          const playerId = Number(params?.[0]);
          return { rows: [{ id: 5, sealed: pushSeal(ENV).seal({ playerId, deviceId: 5 }, TOKEN) }] };
        }
        // The app icon's count: two unread conversations.
        if (text.includes("FROM message_threads")) return { rows: [{ n: 2 }] };
        if (text.includes("FROM players")) return { rows: params?.[0] === "mia@example.com" ? [{ id: 3 }] : [] };
        return { rows: [] };
      },
    },
    appendInApp: async (playerId, text) => {
      if (o.failInApp) throw new Error("db down");
      inapp.push({ playerId, text });
      return true;
    },
    pushSender: () =>
      o.withPush === false
        ? null
        : async (n): Promise<PushSendResult> => {
            pushes.push(n);
            return { ok: true };
          },
    pushAllowed: () => o.pushAllowed ?? true,
    env: ENV,
  };
  return { notifier: createNotifier(deps), inapp, pushes, queries };
}

test("by default: Inbox message, push to the device, and the email is wanted", async () => {
  const { notifier, inapp, pushes } = setup();
  assert.deepEqual(await notifier.notifyPlayer(3, INPUT), { email: true, inapp: true, push: 1 });
  assert.deepEqual(inapp, [{ playerId: 3, text: "You're playing tomorrow\nFriday 7pm\n/arena" }]);
  assert.deepEqual(pushes, [{ tokens: [TOKEN], title: "Three Wolves", body: "You're playing tomorrow", path: "/arena", badge: 2 }]);
});

test("the person's choices: email off tells the call site not to send; in-app off adds no message", async () => {
  const a = setup({ channels: { email: false, inapp: true } });
  assert.deepEqual(await a.notifier.notifyPlayer(3, INPUT), { email: false, inapp: true, push: 1 });
  const b = setup({ channels: { email: true, inapp: false } });
  assert.deepEqual(await b.notifier.notifyPlayer(3, INPUT), { email: true, inapp: false, push: 1 });
  assert.equal(b.inapp.length, 0);
  assert.equal(await b.notifier.emailAllowed(3), true);
  assert.equal(await a.notifier.emailAllowed(3), false);
});

test("a reply from the club is already in the Inbox: only push and email", async () => {
  const { notifier, inapp, pushes } = setup();
  assert.deepEqual(await notifier.notifyPlayer(3, { ...INPUT, kind: "message" }), { email: true, inapp: false, push: 1 });
  assert.equal(inapp.length, 0);
  assert.equal(pushes.length, 1);
});

test("push is never sent where side effects are off, with no sender, or without a registered kind", async () => {
  const off = setup({ pushAllowed: false });
  assert.deepEqual(await off.notifier.notifyPlayer(3, INPUT), { email: true, inapp: true, push: 0 });
  assert.equal(off.pushes.length, 0);
  assert.ok(!off.queries.some((q) => q.includes("push_devices")), "no addresses are even opened");
  const none = setup({ withPush: false });
  assert.equal((await none.notifier.notifyPlayer(3, INPUT)).push, 0);
});

test("no account: nothing is added and email is wanted; an email address finds its account", async () => {
  const { notifier, inapp } = setup();
  assert.deepEqual(await notifier.notifyPlayer(null, INPUT), { email: true, inapp: false, push: 0 });
  assert.deepEqual(await notifier.notifyByEmail("guest@example.com", INPUT), { email: true, inapp: false, push: 0 });
  assert.equal(await notifier.emailAllowed(undefined), true);
  assert.equal(inapp.length, 0);
  assert.deepEqual(await notifier.notifyByEmail(" Mia@Example.com ", INPUT), { email: true, inapp: true, push: 1 });
  assert.equal(inapp[0].playerId, 3);
});

test("it never throws: a broken database leaves email on, and one channel failing doesn't stop another", async () => {
  const down = setup({ failChannels: true });
  assert.deepEqual(await down.notifier.notifyPlayer(3, INPUT), { email: true, inapp: true, push: 1 });
  const noInbox = setup({ failInApp: true });
  assert.deepEqual(await noInbox.notifier.notifyPlayer(3, INPUT), { email: true, inapp: false, push: 1 });
});

test("the Inbox text is the line, then the detail; a push line stays short", async () => {
  assert.equal(inAppText({ title: "A", body: "" }), "A");
  assert.equal(inAppText({ title: "A", body: "A" }), "A");
  assert.equal(inAppText({ title: " A ", body: " B " }), "A\nB");
  assert.equal(inAppText({ title: "A", body: "B", path: "/community/posts/4" }), "A\nB\n/community/posts/4");
  assert.equal(inAppText({ title: "A", body: "", path: "/inbox/3" }), "A\n/inbox/3");
  assert.equal(inAppText({ title: "A", body: "B", path: "//evil.example" }), "A\nB");
  assert.equal(inAppText({ title: "A", body: "B", path: "https://x.example" }), "A\nB");
  const { notifier, pushes } = setup();
  await notifier.notifyPlayer(3, { ...INPUT, title: "x".repeat(300) });
  assert.equal(pushes[0].body.length, 118);
});

test("a typed notice makes a rich push: its headline, the club as subtitle, what happened and who; a plain one is unchanged", async () => {
  const { notifier, pushes, inapp } = setup();
  const rich = { kind: "social" as const, type: "comment" as const, clubName: "Three Wolves", title: "Linh commented on your post", body: "See you Friday!", actor: "Linh", path: "/community/posts/7", group: "g1" };
  assert.deepEqual(await notifier.notifyPlayer(3, rich), { email: true, inapp: true, push: 1 });
  assert.deepEqual(pushes[0], {
    tokens: [TOKEN],
    title: "Linh commented on your post",
    body: "See you Friday!",
    subtitle: "Three Wolves",
    kind: "social",
    type: "comment",
    actor: "Linh",
    group: "g1",
    path: "/community/posts/7",
    badge: 2,
  });
  assert.equal(inapp.length, 1);
  // `preview` is what the banner quotes, kept short for a lock screen.
  await notifier.notifyPlayer(3, { ...rich, preview: "y".repeat(300) });
  assert.equal(pushes[1].body.length, 118);
});

test("inapp: false keeps a chatty notice out of the Inbox but still pushes", async () => {
  const { notifier, pushes, inapp } = setup();
  assert.deepEqual(await notifier.notifyPlayer(3, { kind: "social", type: "kudos", clubName: "Three Wolves", title: "Linh gave kudos to your post", body: "", inapp: false }), { email: true, inapp: false, push: 1 });
  assert.equal(inapp.length, 0);
  assert.equal(pushes.length, 1);
});

test("push: false keeps a notice that needs no answer in the Inbox only", async () => {
  const { notifier, inapp, pushes } = setup();
  assert.deepEqual(await notifier.notifyPlayer(3, { ...INPUT, push: false }), { email: true, inapp: true, push: 0 });
  assert.equal(inapp.length, 1);
  assert.equal(pushes.length, 0);
});
