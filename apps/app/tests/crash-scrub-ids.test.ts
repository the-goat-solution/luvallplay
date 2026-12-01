// Fix round 1 for the crash scrubbers: ids in paths, key matching, codes in messages.
import { test } from "node:test";
import assert from "node:assert/strict";
import { scrubEvent, scrubUrl } from "@luvallplay/core/crash-config";

test("a person's id in a path becomes :id: numeric segments and 12-character public ids, in every place a URL appears", () => {
  const PUBLIC = "aB3dE5gH7jK9";
  const out = scrubEvent({
    request: { url: `https://app.luvallplay.com/community/people/${PUBLIC}?x=1` },
    breadcrumbs: [
      { category: "navigation", data: { from: `/inbox/42`, to: `capacitor://localhost/clubs/3/players/17#frag` } },
      { category: "fetch", data: { url: `https://api.luvallplay.com/api/social/people/${PUBLIC}/posts` } },
    ],
    contexts: { nextjs: { request_path: `/clubs/9/players/12345` } },
    message: `Failed GET /api/inbox/812 and /community/people/${PUBLIC} then /home`,
    extra: { page: "/profile/settings" },
  });
  const text = JSON.stringify(out);
  assert.ok(!text.includes(PUBLIC), "the public id is gone");
  for (const id of ["/42", "/17", "/12345", "/812", "/3/", "/9/"]) assert.ok(!text.includes(id), `${id} is gone`);
  assert.ok(!text.includes("#frag"), "fragments are gone, capacitor:// included");
  assert.equal(out?.request?.url, "https://app.luvallplay.com/community/people/:id");
  assert.equal(out?.breadcrumbs?.[0].data?.from, "/inbox/:id");
  assert.equal(out?.breadcrumbs?.[0].data?.to, "capacitor://localhost/clubs/:id/players/:id");
  assert.equal(out?.contexts?.nextjs?.request_path, "/clubs/:id/players/:id");
  assert.match(String(out?.message), /\/api\/inbox\/:id and \/community\/people\/:id then \/home/);
  assert.equal(out?.extra?.page, "/profile/settings", "ordinary words are left alone");
});

test("words that are 12 letters long are not mistaken for ids", () => {
  assert.equal(scrubUrl("/community/organisation"), "/community/organisation");
  assert.equal(scrubUrl("/api/notifications"), "/api/notifications");
});

test("keys are matched without case, underscores or dashes, and by part: token, secret, password, email, phone, name, session", () => {
  const out = scrubEvent({
    extra: { accessToken: "v1", "X-Api-Secret": "v2", user_password_hash: "v3", ContactEmail: "v4", mobile_phone_no: "v5", deviceName: "v6", "session-id": "v7", sessionStart: "v8" },
    contexts: { device: { name: "Jo's iPhone", model: "iPhone15,2" } },
  });
  const text = JSON.stringify(out);
  for (const v of ["v1", "v2", "v3", "v4", "v5", "v6", "v7", "v8", "Jo's iPhone"]) assert.ok(!text.includes(v), `${v} leaked`);
  assert.ok(text.includes("iPhone15,2"), "the model stays");
});

test("a stack frame's filename is not taken for a name", () => {
  const out = scrubEvent({ exception: { values: [{ stacktrace: { frames: [{ filename: "https://app.luvallplay.com/assets/Home-abc.js", lineno: 1 }] } }] } });
  assert.equal(out?.exception?.values?.[0].stacktrace?.frames?.[0].filename, "https://app.luvallplay.com/assets/Home-abc.js");
});

test("a six-digit code next to the word code or mã is removed from messages", () => {
  const out = scrubEvent({ message: "Enter code 481516 now; mã xác nhận: 234567; 998877 is your code" });
  assert.ok(!/481516|234567|998877/.test(JSON.stringify(out)));
  assert.match(String(out?.message), /code/);
});

// Fix round 2
test("the crash library's install id and device_app_hash are dropped from contexts", () => {
  const out = scrubEvent({ contexts: { device: { id: "0b9f-install-id", model: "Pixel 8", family: "Pixel", name: "Jo's Pixel" }, app: { device_app_hash: "abcdef0123", app_version: "1.0", app_name: "Luvallplay" } } });
  const text = JSON.stringify(out);
  assert.ok(!text.includes("0b9f-install-id") && !text.includes("abcdef0123") && !text.includes("Jo's Pixel"));
  assert.ok(!text.includes("device_app_hash"));
  assert.equal(out?.contexts?.device?.model, "Pixel 8");
});

test("os, runtime, browser, device family and app names stay; the device's own name goes", () => {
  const out = scrubEvent({ contexts: { os: { name: "iOS", version: "26.1" }, runtime: { name: "WebKit" }, browser: { name: "Safari" }, device: { family: "iPhone", model: "iPhone15,2", name: "Jo's iPhone" }, app: { app_name: "Luvallplay" } } });
  assert.deepEqual(out?.contexts, { os: { name: "iOS", version: "26.1" }, runtime: { name: "WebKit" }, browser: { name: "Safari" }, device: { family: "iPhone", model: "iPhone15,2", name: "[Filtered]" }, app: { app_name: "Luvallplay" } });
});

test("dates and versions in text are not rewritten; ids in URL paths are, also before a dot, dash or underscore", () => {
  const out = scrubEvent({ message: "On 12/01/2026 the server said HTTP/2 500 for /players/123.json and /inbox/42_old" });
  assert.equal(out?.message, "On 12/01/2026 the server said HTTP/2 500 for /players/:id.json and /inbox/:id_old");
  assert.equal(scrubUrl("https://x.example/clubs/7"), "https://x.example/clubs/:id");
  assert.equal(scrubUrl("/players/123.json"), "/players/:id.json");
});
