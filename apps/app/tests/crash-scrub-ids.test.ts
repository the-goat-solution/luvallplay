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
