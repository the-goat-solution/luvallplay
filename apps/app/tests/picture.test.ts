// A person's picture (components/Picture.tsx): only an https photo is used; anything else is the initials.
import { test } from "node:test";
import assert from "node:assert/strict";
import { pictureUrl } from "../src/lib/picture-url.ts";

test("an https address is a picture", () => {
  assert.equal(pictureUrl("https://x.public.blob.vercel-storage.com/a.jpg"), "https://x.public.blob.vercel-storage.com/a.jpg");
});
test("an inline image is a picture (it can't run anything)", () => {
  assert.equal(pictureUrl("data:image/png;base64,AAAA"), "data:image/png;base64,AAAA");
});
test("no address, plain http, a script, an inline page or nonsense is no picture", () => {
  for (const bad of [null, undefined, "", "http://x.test/a.jpg", "javascript:alert(1)", "data:text/html;base64,AAAA", "data:image/svg+xml;base64,AAAA", "not a url"]) assert.equal(pictureUrl(bad), null);
});
