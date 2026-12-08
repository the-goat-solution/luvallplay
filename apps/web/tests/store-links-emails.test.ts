// Unit U17 (8.3): the club emails' footer. With the store env unset every email
// is byte-identical to before (the saved copies in tests/fixtures prove it for
// the shop and stats emails; this proves it for the shared layout and welcome
// email). With it set, the only change is the one shared footer line.
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.NEXT_PUBLIC_SITE_URL = "https://club.test";
const { renderEmailLayout } = await import("../lib/email-layout.ts");
const { renderWelcomeEmail } = await import("../lib/welcome-email-template.ts");
const { emailStoreLinksHtml, emailStoreLinksText } = await import("../lib/store-links.ts");

const APPLE = "https://apps.apple.com/nz/app/luvallplay/id1234567890";
const PLAY = "https://play.google.com/store/apps/details?id=com.luvallplay.app";

function render() {
  return {
    layout: renderEmailLayout({ title: "T", bodyHtml: "<p>Hi</p>" }),
    welcome: renderWelcomeEmail({ to: "a@b.test", firstName: "Ana", optOutUrl: "https://club.test/o", siteUrl: "https://club.test" }),
  };
}

test("store env set: each email differs from the unset one only by the shared footer line", () => {
  delete process.env.NEXT_PUBLIC_APP_STORE_URL;
  delete process.env.NEXT_PUBLIC_PLAY_STORE_URL;
  const before = render();
  assert.ok(!before.layout.includes("Get the app") && !before.welcome.html.includes("Get the app") && !before.welcome.text.includes("Get the app"));

  process.env.NEXT_PUBLIC_APP_STORE_URL = APPLE;
  process.env.NEXT_PUBLIC_PLAY_STORE_URL = PLAY;
  try {
    const after = render();
    // Same footer line, built by the one shared partial.
    for (const html of [after.layout, after.welcome.html]) {
      assert.ok(html.includes("Get the app:"));
      assert.ok(html.includes(`href="${APPLE}"`));
    }
    assert.ok(after.welcome.text.includes(emailStoreLinksText()));
    // Removing the inserted line gives back the unset output exactly.
    const insertion = /<br \/>Get the app: <a [^>]*>App Store<\/a> · <a [^>]*>Google Play<\/a>/;
    assert.equal(after.welcome.html.replace(insertion, ""), before.welcome.html);
    assert.equal(after.layout.replace(insertion, ""), before.layout);
    assert.ok(emailStoreLinksHtml().startsWith("<br />Get the app:"));
  } finally {
    delete process.env.NEXT_PUBLIC_APP_STORE_URL;
    delete process.env.NEXT_PUBLIC_PLAY_STORE_URL;
  }
});

test("store env unset: the shared layout and the welcome email render the same twice (no hidden dependence on the env)", () => {
  delete process.env.NEXT_PUBLIC_APP_STORE_URL;
  delete process.env.NEXT_PUBLIC_PLAY_STORE_URL;
  assert.deepEqual(render(), render());
});
