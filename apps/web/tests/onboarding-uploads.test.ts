// Club onboarding (lane O): the logo and font uploads (what a file really is,
// by its first bytes; sizes; only this draft's files in our store are ever
// accepted back; a removed draft's files are deleted), and the launch
// screen's command-line script quoting every value.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { memoryStorage } from "../lib/storage.ts";
import { FONT_MAX_BYTES, LOGO_MAX_BYTES, UploadError, deleteClubFiles, ownClubFile, sniffFont, sniffImage, uploadClubFile } from "../lib/onboarding/uploads.ts";
import { shellQuote, vercelScript } from "../lib/onboarding/launch.ts";
import { readDraft } from "@luvallplay/core/onboarding";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
const WEBP = new TextEncoder().encode("RIFF\u0000\u0000\u0000\u0000WEBPVP8 ");
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
const fileOf = (bytes: Uint8Array, size = bytes.length) => ({ size, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer });

describe("what a file really is", () => {
  test("images by their first bytes: PNG, JPEG, WebP; never SVG, HTML or a renamed file", () => {
    assert.equal(sniffImage(PNG)?.type, "image/png");
    assert.equal(sniffImage(JPEG)?.type, "image/jpeg");
    assert.equal(sniffImage(WEBP)?.type, "image/webp");
    for (const bad of [SVG, new TextEncoder().encode("<html>"), new TextEncoder().encode("GIF89a"), new Uint8Array([])]) assert.equal(sniffImage(bad), null);
  });
  test("fonts by their first bytes: WOFF2, WOFF, OpenType, TrueType", () => {
    const tag = (s: string) => new TextEncoder().encode(`${s}rest-of-font`);
    assert.equal(sniffFont(tag("wOF2"))?.ext, "woff2");
    assert.equal(sniffFont(tag("wOFF"))?.ext, "woff");
    assert.equal(sniffFont(tag("OTTO"))?.ext, "otf");
    assert.equal(sniffFont(new Uint8Array([0, 1, 0, 0, 9, 9]))?.ext, "ttf");
    assert.equal(sniffFont(tag("true"))?.ext, "ttf");
    assert.equal(sniffFont(PNG), null);
    assert.equal(sniffFont(SVG), null);
  });
});

describe("uploading", () => {
  test("stored under the draft's folder with the type its bytes say; refused when it isn't one", async () => {
    const storage = memoryStorage();
    const url = await uploadClubFile("logo", fileOf(PNG), 7, storage);
    assert.match(url, /\/clubs\/new-7\/logo[^/]*\.png$/);
    assert.equal([...storage.objects.values()][0].contentType, "image/png");
    await assert.rejects(uploadClubFile("logo", fileOf(SVG), 7, storage), (e: unknown) => e instanceof UploadError && e.code === "bad_type");
    await assert.rejects(uploadClubFile("font", fileOf(PNG), 7, storage), (e: unknown) => e instanceof UploadError && e.code === "bad_type");
    await assert.rejects(uploadClubFile("logo", fileOf(PNG, LOGO_MAX_BYTES + 1), 7, storage), (e: unknown) => e instanceof UploadError && e.code === "bad_type");
    await assert.rejects(uploadClubFile("font", fileOf(new TextEncoder().encode("wOF2x"), FONT_MAX_BYTES + 1), 7, storage), (e: unknown) => e instanceof UploadError && e.code === "bad_type");
    assert.equal(storage.objects.size, 1, "nothing else was stored");
  });

  test("with no store connected nothing is stored, and the wizard says so", async () => {
    const off = { ...memoryStorage(), configured: () => false };
    await assert.rejects(uploadClubFile("logo", fileOf(PNG), 7, off), (e: unknown) => e instanceof UploadError && e.code === "storage_off");
  });

  test("only this draft's files in our store are accepted back, by exact host and folder", () => {
    const host = "abc123.public.blob.vercel-storage.com";
    assert.ok(ownClubFile(`https://${host}/clubs/new-7/logo-x1y2.png`, 7, host));
    for (const bad of [
      `https://${host}/clubs/new-8/logo.png`,
      `https://${host}/players/1/photo.png`,
      `https://evil.example/clubs/new-7/logo.png`,
      `https://${host}.evil.example/clubs/new-7/logo.png`,
      `http://${host}/clubs/new-7/logo.png`,
      `https://${host}/clubs/new-7/logo.png?x=1`,
      `https://user@${host}/clubs/new-7/logo.png`,
      "javascript:alert(1)",
      null,
    ]) assert.equal(ownClubFile(bad, 7, host), false, String(bad));
    assert.equal(ownClubFile(`https://${host}/clubs/new-7/logo.png`, 7, null), false, "no store: nothing is ours");
  });

  test("removing a draft deletes its files, and only its files", async () => {
    const storage = memoryStorage("https://abc123.public.blob.vercel-storage.com");
    const mine = await uploadClubFile("logo", fileOf(PNG), 7, storage);
    const other = await uploadClubFile("logo", fileOf(PNG), 8, storage);
    await deleteClubFiles([mine, other, "https://evil.example/x.png", null], 7, storage, "abc123.public.blob.vercel-storage.com");
    assert.deepEqual([...storage.objects.keys()].map((k) => k.split("/")[1]), ["new-8"]);
  });
});

test("the launch script quotes every value", () => {
  assert.equal(shellQuote("kea"), "'kea'");
  assert.equal(shellQuote("a'b; rm -rf ~"), `'a'\\''b; rm -rf ~'`);
  const script = vercelScript(readDraft({ club: { slug: "kea-shuttlers", country: "NZ" } }), {});
  assert.match(script, /printf '%s' 'kea-shuttlers' \| vercel env add TENANT_SLUG production/);
  assert.match(script, /vercel domains add 'kea-shuttlers\.luvallplay\.com' 'luvallplay-club-kea-shuttlers'/);
  assert.ok(!/\$\(|`/.test(script), "no command substitution anywhere");
});
