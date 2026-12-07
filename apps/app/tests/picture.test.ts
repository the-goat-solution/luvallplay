// A person's picture (components/Picture.tsx): only an https photo is used; anything else is the initials.
import { test } from "node:test";
import assert from "node:assert/strict";
import { pictureUrl } from "../src/lib/picture-url.ts";

test("an https address is a picture", () => {
  assert.equal(pictureUrl("https://x.public.blob.vercel-storage.com/a.jpg"), "https://x.public.blob.vercel-storage.com/a.jpg");
});
test("no address, plain http, a script or nonsense is no picture", () => {
  for (const bad of [null, undefined, "", "http://x.test/a.jpg", "javascript:alert(1)", "data:image/png;base64,AAAA", "not a url"]) assert.equal(pictureUrl(bad), null);
});
