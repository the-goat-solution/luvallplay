
import { test } from "node:test";
import assert from "node:assert/strict";
import { platformHostRedirects } from "../lib/redirects.ts";

test("the sign-up host sends every page but /start to /start, and only that host", () => {
  const [r] = platformHostRedirects({});
  assert.equal(r.destination, "/start");
  assert.equal(r.permanent, false);
  assert.deepEqual(r.has, [{ type: "host", value: "start.luvallplay.com" }]);
  // The pattern leaves /start, its sub-pages, the framework's files and the icons alone, and takes the rest.
  const re = new RegExp(`^${r.source.replace("/:path", "/").replace(/^\/\(/, "/(")}$`);
  for (const ok of ["/start", "/start/terms", "/_next/static/a.js", "/api/health", "/icon.png", "/apple-icon.png", "/manifest.webmanifest"]) assert.equal(re.test(ok), false, ok);
  for (const gone of ["/", "/schedule", "/admin", "/profile", "/starter", "/api/profile/delete"]) assert.equal(re.test(gone), true, gone);
  assert.deepEqual(platformHostRedirects({ PLATFORM_START_HOST: "not a host" }), []);
  assert.equal(platformHostRedirects({ PLATFORM_START_HOST: "go.example.org" })[0].has[0].value, "go.example.org");
});
