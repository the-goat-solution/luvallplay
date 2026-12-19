// Which API a club opened from the directory asks (Phase 3 step 11, lib/club-apis.ts): the `apiBase` the club list
// or the directory gave it, and only through a host the app trusts (lib/api-host.ts). A club no server gave an API
// for asks the app's own host, which says 404 for a club it doesn't serve, and the invite shows its website.
import { test } from "node:test";
import assert from "node:assert/strict";
import { clubApiBases, opensWebAdmin } from "../src/lib/club-apis.ts";
import { trustedHost } from "../src/lib/api-host.ts";

const PREFIX = "/api/v1/app";
const HOME = "https://app-api.example";
const TRUSTED = ["https://syd.example", HOME];

test("a club the directory gave an API for asks that API; a club it didn't asks the home host", () => {
  const apis = clubApiBases();
  apis.remember([
    { slug: "kea-shuttlers", apiBase: "https://syd.example/api/v1/app" },
    { slug: "hanoi-smash", apiBase: null },
    { slug: "harbour" },
  ]);
  assert.equal(apis.of("kea-shuttlers"), "https://syd.example/api/v1/app");
  assert.equal(apis.of("hanoi-smash"), undefined);
  assert.equal(apis.of("harbour"), undefined);
  assert.equal(apis.of(null), undefined);
  assert.equal(apis.of(undefined), undefined);
  assert.equal(apis.of("nobody"), undefined);
  // Through the trusted-host check, as apiForClub does.
  assert.equal(trustedHost(apis.of("kea-shuttlers"), PREFIX, HOME, "https://app.example", TRUSTED), "https://syd.example");
  assert.equal(trustedHost(apis.of("hanoi-smash"), PREFIX, HOME, "https://app.example", TRUSTED), HOME);
});

test("an answer without an API for a club doesn't forget the one a server gave before", () => {
  const apis = clubApiBases();
  apis.remember([{ slug: "kea-shuttlers", apiBase: "https://syd.example/api/v1/app" }]);
  apis.remember([{ slug: "kea-shuttlers", apiBase: null }, { slug: "kea-shuttlers" }, { slug: "kea-shuttlers", apiBase: "" }]);
  assert.equal(apis.of("kea-shuttlers"), "https://syd.example/api/v1/app");
  // A newer answer with an API replaces it.
  apis.remember([{ slug: "kea-shuttlers", apiBase: "https://syd2.example/api/v1/app" }]);
  assert.equal(apis.of("kea-shuttlers"), "https://syd2.example/api/v1/app");
});

test("an API base the app doesn't trust is never followed: the session stays with the home host", () => {
  const apis = clubApiBases();
  apis.remember([
    { slug: "evil", apiBase: "https://evil.example/api/v1/app" },
    { slug: "odd", apiBase: "https://syd.example/somewhere-else" },
    { slug: "script", apiBase: "javascript:alert(1)//api/v1/app" },
  ]);
  for (const slug of ["evil", "odd", "script"]) assert.equal(trustedHost(apis.of(slug), PREFIX, HOME, "https://app.example", TRUSTED), HOME, slug);
});

test("it is bounded: past its limit it starts again rather than grow", () => {
  const apis = clubApiBases(3);
  apis.remember(["a", "b", "c"].map((slug) => ({ slug, apiBase: `https://syd.example/api/v1/app` })));
  assert.equal(apis.of("a"), "https://syd.example/api/v1/app");
  apis.remember([{ slug: "d", apiBase: "https://syd.example/api/v1/app" }]);
  assert.equal(apis.of("d"), "https://syd.example/api/v1/app");
  assert.equal(apis.of("a"), undefined);
  // A club already known is updated in place, never clears the others.
  apis.remember([{ slug: "d", apiBase: "https://syd2.example/api/v1/app" }]);
  assert.equal(apis.of("d"), "https://syd2.example/api/v1/app");
});

test("the \"Club admin\" button: for a club the person runs whose web admin this server opens; never for one served only through the app", () => {
  assert.equal(opensWebAdmin({ canOpenAdmin: true }), true, "an older server says nothing: as before");
  assert.equal(opensWebAdmin({ canOpenAdmin: true, webAdmin: true }), true);
  assert.equal(opensWebAdmin({ canOpenAdmin: true, webAdmin: false }), false, "another club served here: its admin tools are in the app");
  assert.equal(opensWebAdmin({ canOpenAdmin: false, webAdmin: true }), false);
  assert.equal(opensWebAdmin({ canOpenAdmin: false }), false);
});
