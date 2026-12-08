// The iPhone app's text-message check (lib/recaptcha.ts). Firebase refuses a
// reCAPTCHA solved on capacitor://localhost, so there the check runs in the
// API server's own https page, in a frame, and its token comes back by message.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { frameCheck, frameCheckUrl, needsFrameCheck } from "../src/lib/recaptcha.ts";

const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");

test("only a page that isn't on http or https (the iPhone app) uses the server's page", () => {
  assert.equal(needsFrameCheck("capacitor:"), true);
  assert.equal(needsFrameCheck("ionic:"), true);
  assert.equal(needsFrameCheck("https:"), false, "Android's https://localhost and the web keep the direct check");
  assert.equal(needsFrameCheck("http:"), false);
});

test("the server's page is on the app's https home host, never anywhere else", () => {
  assert.equal(frameCheckUrl("https://www.threewolvesbadminton.org"), "https://www.threewolvesbadminton.org/app-check/recaptcha");
  assert.equal(frameCheckUrl(""), null, "no home host: nothing to ask");
  assert.equal(frameCheckUrl("http://example.com"), null);
  assert.equal(frameCheckUrl("https://x.example/path"), null);
});

// A page with just enough of the browser for the frame: a body to hold it, and window messages.
function fakePage() {
  const win = new EventTarget() as EventTarget & Record<string, unknown>;
  const sent: { msg: unknown; origin: string }[] = [];
  const frames: { el: Record<string, unknown>; removed: boolean }[] = [];
  const contentWindow = { postMessage: (msg: unknown, origin: string) => sent.push({ msg, origin }) };
  const document = {
    createElement: () => {
      const el: Record<string, unknown> = { setAttribute() {}, contentWindow };
      const entry = { el, removed: false };
      el.remove = () => (entry.removed = true);
      frames.push(entry);
      return el;
    },
    body: { appendChild: () => {} },
  };
  const g = globalThis as unknown as Record<string, unknown>;
  const saved = { window: g.window, document: g.document };
  g.window = win;
  g.document = document;
  const message = (data: unknown, origin = "https://www.threewolvesbadminton.org", source: unknown = contentWindow) =>
    win.dispatchEvent(Object.assign(new Event("message"), { data, origin, source }));
  const restore = () => Object.assign(g, saved);
  return { sent, frames, message, restore, contentWindow };
}

test("the check: start once the page is ready, take only this check's token from that page, then remove the frame", async () => {
  const page = fakePage();
  try {
    const result = frameCheck("https://www.threewolvesbadminton.org/app-check/recaptcha");
    page.message({ type: "lp-recaptcha:ready" });
    assert.equal(page.sent.length, 1);
    const start = page.sent[0] as { msg: { type: string; id: string }; origin: string };
    assert.equal(start.msg.type, "lp-recaptcha:start");
    assert.equal(start.origin, "https://www.threewolvesbadminton.org", "sent to the server's origin only");
    // Ignored: another origin, another window, another check's answer.
    page.message({ type: "lp-recaptcha:token", id: start.msg.id, token: "evil" }, "https://evil.example");
    page.message({ type: "lp-recaptcha:token", id: start.msg.id, token: "evil" }, undefined, {});
    page.message({ type: "lp-recaptcha:token", id: "other", token: "evil" });
    assert.equal(page.frames[0].removed, false);
    page.message({ type: "lp-recaptcha:token", id: start.msg.id, token: "tok-123" });
    assert.equal(await result, "tok-123");
    assert.equal(page.frames[0].removed, true);
  } finally {
    page.restore();
  }
});

test("a refused check, or no answer in time, is the usual 'recaptcha' error, and the frame goes", async () => {
  const page = fakePage();
  try {
    const refused = frameCheck("https://www.threewolvesbadminton.org/app-check/recaptcha");
    page.message({ type: "lp-recaptcha:ready" });
    const id = (page.sent[0].msg as { id: string }).id;
    page.message({ type: "lp-recaptcha:error", id });
    await assert.rejects(refused, /recaptcha/);
    assert.equal(page.frames[0].removed, true);
    await assert.rejects(frameCheck("https://www.threewolvesbadminton.org/app-check/recaptcha", 10), /recaptcha/);
    assert.equal(page.frames[1].removed, true);
  } finally {
    page.restore();
  }
});

test("sign-in passes the home host, so the iPhone app asks its own server", () => {
  assert.match(read("../src/screens/SignIn.tsx"), /useRecaptcha\(method === "phone" \? siteKey : null, HOME_HOST\)/);
});
