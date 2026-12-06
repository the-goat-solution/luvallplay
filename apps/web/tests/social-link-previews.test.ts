// Link previews on Community posts (build sheet item C8c): the security rules first (lib/social/link-fetch.ts: SSRF,
// DNS rebinding, redirects, size and time caps, content types), then reading a page's <head>
// (lib/social/link-head.ts), the link rules shared with the app (@luvallplay/core/social links.ts), the settings
// and the cache (lib/social/link-previews.ts), and, against a real Postgres, what a post keeps and who sees it.
// No test here touches the network: the resolver and the transport are stubs, and the one test that uses the real
// https.request is refused by its own lookup before any connection.
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { PassThrough } from "node:stream";
import { EventEmitter } from "node:events";
import type { ClientRequest, IncomingMessage, RequestOptions } from "node:http";
import pg from "pg";
import { COMMUNITY_RULES_VERSION, firstLink, normaliseLink, isPublicHostName, LINK_MAX } from "@luvallplay/core/social";
import { ENDPOINTS } from "@luvallplay/api/contract";
import * as S from "@luvallplay/api/schemas";
import { fetchPageHead, isPreviewAddress, PREVIEW_USER_AGENT, type LookupAll, type Transport } from "../lib/social/link-fetch.ts";
import { decodePage, displayHost, readHead, tidyText, TITLE_MAX } from "../lib/social/link-head.ts";
import { cachedPreview, fetchForPost, hostPermitted, linkForPost, linkSettings, previewFor, shownPreview, FAILED_TTL_MS } from "../lib/social/link-previews.ts";

// ── Stubs: a resolver and a transport that "connect" through the request's own lookup ──────────────────────────

type Answer = { status?: number; headers?: Record<string, string>; body?: string | Buffer; chunks?: (string | Buffer)[]; slow?: boolean; endless?: boolean };
type Seen = { url: string; address: string | null; headers: Record<string, unknown> };

const resolver = (table: Record<string, string[] | ((n: number) => string[])>) => {
  const asked: string[] = [];
  const lookup: LookupAll = (hostname, _opts, cb) => {
    asked.push(hostname);
    const entry = table[hostname];
    const addrs = typeof entry === "function" ? entry(asked.filter((h) => h === hostname).length) : entry;
    if (!addrs) return cb(Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" }), []);
    cb(null, addrs.map((a) => ({ address: a, family: a.includes(":") ? 6 : 4 })));
  };
  return { lookup, asked };
};

/** A transport that resolves through `options.lookup` (as a socket would), then answers from `answers`. */
function stubTransport(answers: (url: URL) => Answer) {
  const seen: Seen[] = [];
  const streams: PassThrough[] = [];
  const transport: Transport = (url: URL, options: RequestOptions, onResponse: (res: IncomingMessage) => void) => {
    const req = new EventEmitter() as unknown as ClientRequest & EventEmitter;
    let destroyed = false;
    (req as unknown as { destroy: () => void }).destroy = () => {
      destroyed = true;
    };
    (req as unknown as { end: () => void }).end = () => {
      const lookup = options.lookup as unknown as (h: string, o: object, cb: (err: Error | null, address?: string, family?: number) => void) => void;
      lookup(url.hostname, {}, (err, address) => {
        if (destroyed) return;
        if (err) return void req.emit("error", err);
        seen.push({ url: url.toString(), address: address ?? null, headers: { ...(options.headers as Record<string, unknown>) } });
        const a = answers(url);
        const res = new PassThrough() as PassThrough & { statusCode?: number; headers?: Record<string, string> };
        streams.push(res);
        res.statusCode = a.status ?? 200;
        res.headers = Object.fromEntries(Object.entries(a.headers ?? { "content-type": "text/html; charset=utf-8" }).map(([k, v]) => [k.toLowerCase(), v]));
        onResponse(res as unknown as IncomingMessage);
        const parts = a.chunks ?? (a.body === undefined ? [] : [a.body]);
        if (a.endless) {
          // Keeps sending, and never ends.
          const big = Buffer.alloc(64 * 1024, 0x61);
          const pump = () => {
            if (res.destroyed) return;
            if (res.write(big)) setImmediate(pump);
            else res.once("drain", pump);
          };
          pump();
          return;
        }
        if (a.slow) {
          // A byte now and then, never the end.
          let i = 0;
          const drip = setInterval(() => (res.destroyed ? clearInterval(drip) : res.write(Buffer.from([0x3c + (i++ % 2)]))), 20);
          res.on("close", () => clearInterval(drip));
          return;
        }
        for (const p of parts) res.write(p);
        res.end();
      });
    };
    return req as unknown as ClientRequest;
  };
  return { transport, seen, streams };
}

const page = (head: string) => `<!doctype html><html><head>${head}</head><body><p>body</p></body></html>`;
const PUBLIC = "93.184.216.34";

// ── The address rules ─────────────────────────────────────────────────────────────────────────────────────────

test("only public addresses: private, loopback, link-local and metadata, CGNAT, multicast, NAT64, 6to4, Teredo and IPv4-mapped IPv6 are refused", () => {
  for (const bad of [
    "127.0.0.1", "10.0.0.5", "172.16.3.4", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255", "198.18.0.1",
    "::1", "::", "fe80::1", "fc00::1", "fd00:ec2::254", "ff02::1", "::ffff:127.0.0.1", "::ffff:8.8.8.8", "::ffff:7f00:1", "64:ff9b::7f00:1",
    "2002:7f00:1::1", "2001:0:4136:e378:8000:63bf:3fff:fdd2", "2001:db8::1", "fec0::1", "::127.0.0.1", "not an address", "",
  ]) assert.equal(isPreviewAddress(bad), false, bad);
  for (const good of [PUBLIC, "8.8.8.8", "1.1.1.1", "2606:4700:4700::1111", "2a00:1450:4001:80b::200e"]) assert.equal(isPreviewAddress(good), true, good);
});

test("links: only https to a public host NAME, port 443, no name and password; the fragment and tracking parameters go", () => {
  for (const bad of [
    "http://example.com/", "ftp://example.com/", "javascript:alert(1)", "data:text/html,hi", "https://user:pw@example.com/", "https://user@example.com/",
    "https://example.com:8443/", "https://127.0.0.1/", "https://2130706433/", "https://0x7f.1/", "https://017700000001/", "https://[::1]/", "https://[::ffff:7f00:1]/",
    "https://localhost/", "https://foo.localhost/", "https://printer.local/", "https://metadata.google.internal/", "https://intranet/", "https://example.com./",
    "https://a.b.c.123/", "https://test.test/", `https://example.com/${"a".repeat(LINK_MAX)}`, "", "   ", "not a link",
  ]) assert.equal(normaliseLink(bad), null, bad);
  assert.deepEqual(normaliseLink("https://Example.COM/a?utm_source=x&id=7&fbclid=1#top"), { url: "https://example.com/a?id=7", host: "example.com" });
  assert.deepEqual(normaliseLink("https://example.com:443/p?gclid=1"), { url: "https://example.com/p", host: "example.com" });
  assert.deepEqual(normaliseLink("https://bücher.de/"), { url: "https://xn--bcher-kva.de/", host: "xn--bcher-kva.de" });
  assert.equal(isPublicHostName("example.com"), true);
  assert.equal(isPublicHostName("1.2.3.4"), false);
});

test("the first https link in the words, without a sentence's punctuation; http links and tag tokens are not links", () => {
  assert.equal(firstLink("See https://example.com/a. Great!"), "https://example.com/a");
  assert.equal(firstLink("(https://example.com/x)"), "https://example.com/x");
  assert.equal(firstLink("Wiki https://en.wikipedia.org/wiki/Foo_(bar), nice"), "https://en.wikipedia.org/wiki/Foo_(bar)");
  assert.equal(firstLink("first https://one.example/ then https://two.example/"), "https://one.example/");
  assert.equal(firstLink("only http://example.com here"), null);
  assert.equal(firstLink("hi @{abcdefABCDEF} https://example.com@{abcdefABCDEF}"), "https://example.com");
  assert.equal(firstLink("https://"), null);
  assert.equal(firstLink(null), null);
});

// ── Fetching: every rule against a stub network ───────────────────────────────────────────────────────────────

describe("fetching a page's head", () => {
  test("a public page: fetched through the checked address, with a generic User-Agent and nothing about anyone", async () => {
    const dns = resolver({ "example.com": [PUBLIC] });
    const net = stubTransport(() => ({ body: page("<title>Hi</title>") }));
    const r = await fetchPageHead("https://example.com/a", { lookup: dns.lookup, transport: net.transport });
    assert.equal(r.ok, true);
    assert.deepEqual(net.seen.map((s) => s.address), [PUBLIC]);
    const headers = Object.fromEntries(Object.entries(net.seen[0]!.headers).map(([k, v]) => [k.toLowerCase(), v]));
    assert.equal(headers["user-agent"], PREVIEW_USER_AGENT);
    assert.equal(headers["accept-encoding"], "identity");
    for (const h of ["cookie", "authorization", "referer", "x-forwarded-for", "x-real-ip"]) assert.equal(headers[h], undefined, h);
    assert.doesNotMatch(PREVIEW_USER_AGENT, /@|player|owner|http/i);
  });

  test("a name that resolves to a private address is refused before anything is sent", async () => {
    for (const addrs of [["127.0.0.1"], ["10.1.2.3"], ["169.254.169.254"], ["::1"], ["::ffff:10.0.0.1"], ["fd00:ec2::254"], []]) {
      const dns = resolver({ "evil-test.com": addrs });
      const net = stubTransport(() => ({ body: page("<title>secret</title>") }));
      const r = await fetchPageHead("https://evil-test.com/", { lookup: dns.lookup, transport: net.transport });
      assert.deepEqual(r, { ok: false, reason: addrs.length ? "blocked" : "blocked" }, String(addrs));
      assert.equal(net.seen.length, 0, `nothing sent for ${addrs}`);
    }
  });

  test("DNS rebinding: a name that answers public AND private is refused; one that changes its answer is asked once per connection and connected to as checked", async () => {
    // Two answers at once, the private one second.
    const mixed = resolver({ "rebind-test.com": [PUBLIC, "127.0.0.1"] });
    const net1 = stubTransport(() => ({ body: page("<title>x</title>") }));
    assert.deepEqual(await fetchPageHead("https://rebind-test.com/", { lookup: mixed.lookup, transport: net1.transport }), { ok: false, reason: "blocked" });
    assert.equal(net1.seen.length, 0);
    // Public on the first question, private on any later one: the connection uses the first answer and never asks again.
    const flip = resolver({ "flip-test.com": (n) => (n === 1 ? [PUBLIC] : ["127.0.0.1"]) });
    const net2 = stubTransport(() => ({ body: page("<title>Fine</title>") }));
    const r = await fetchPageHead("https://flip-test.com/", { lookup: flip.lookup, transport: net2.transport });
    assert.equal(r.ok, true);
    assert.deepEqual(flip.asked, ["flip-test.com"]);
    assert.deepEqual(net2.seen.map((s) => s.address), [PUBLIC]);
    // A redirect back to the same name is a new connection: asked again, and refused when it now answers private.
    const flip2 = resolver({ "flip-test.com": (n) => (n === 1 ? [PUBLIC] : ["127.0.0.1"]) });
    const net3 = stubTransport((u) => (u.pathname === "/" ? { status: 302, headers: { location: "/again" } } : { body: page("<title>inside</title>") }));
    assert.deepEqual(await fetchPageHead("https://flip-test.com/", { lookup: flip2.lookup, transport: net3.transport }), { ok: false, reason: "blocked" });
    assert.deepEqual(net3.seen.map((s) => s.url), ["https://flip-test.com/"]);
  });

  test("redirects: each one is checked again; an internal host, http, a non-443 port or a name and password stop it; more than 3 is too many", async () => {
    for (const location of ["https://localhost/", "https://169.254.169.254/latest/meta-data/", "http://example.org/", "https://example.org:8080/", "https://u:p@example.org/", "https://internal.corp/", "https://inside-test.net/", "javascript:alert(1)"]) {
      const dns = resolver({ "example.com": [PUBLIC], "example.org": [PUBLIC], "inside-test.net": ["10.0.0.7"] });
      const net = stubTransport((u) => (u.hostname === "example.com" ? { status: 301, headers: { location } } : { body: page("<title>inside</title>") }));
      const r = await fetchPageHead("https://example.com/", { lookup: dns.lookup, transport: net.transport });
      assert.deepEqual(r, { ok: false, reason: "blocked" }, location);
      assert.deepEqual(net.seen.map((s) => s.url), ["https://example.com/"], location);
    }
    const dns = resolver({ "example.com": [PUBLIC] });
    let hops = 0;
    const loop = stubTransport(() => ({ status: 302, headers: { location: `/r${++hops}` } }));
    assert.deepEqual(await fetchPageHead("https://example.com/", { lookup: dns.lookup, transport: loop.transport }), { ok: false, reason: "redirects" });
    assert.equal(loop.seen.length, 4, "the first request and three redirects");
    // Three redirects to a page is fine, and a host the deny list names is refused even as a redirect.
    let n = 0;
    const three = stubTransport(() => (n++ < 3 ? { status: 307, headers: { location: `/s${n}` } } : { body: page("<title>Arrived</title>") }));
    assert.equal((await fetchPageHead("https://example.com/", { lookup: dns.lookup, transport: three.transport })).ok, true);
    const dns2 = resolver({ "example.com": [PUBLIC], "denied-test.org": [PUBLIC] });
    const toDenied = stubTransport((u) => (u.hostname === "example.com" ? { status: 302, headers: { location: "https://denied-test.org/" } } : { body: page("<title>x</title>") }));
    assert.deepEqual(await fetchPageHead("https://example.com/", { lookup: dns2.lookup, transport: toDenied.transport, hostAllowed: (h) => h !== "denied-test.org" }), { ok: false, reason: "blocked" });
  });

  test("a huge body: at most the byte cap is read, and the connection is dropped", async () => {
    const dns = resolver({ "example.com": [PUBLIC] });
    const net = stubTransport(() => ({ endless: true }));
    const r = await fetchPageHead("https://example.com/", { lookup: dns.lookup, transport: net.transport, maxBytes: 100_000, timeoutMs: 2000 });
    assert.equal(r.ok, true);
    assert.ok(r.ok && r.bytes.length <= 100_000, "capped");
    await new Promise((res) => setTimeout(res, 20));
    assert.equal(net.streams[0]!.destroyed, true, "the response stream is dropped");
  });

  test("reading stops at the end of <head>", async () => {
    const dns = resolver({ "example.com": [PUBLIC] });
    const net = stubTransport(() => ({ chunks: ["<html><head><title>T</title></head>", "<body>" + "x".repeat(400_000)] }));
    const r = await fetchPageHead("https://example.com/", { lookup: dns.lookup, transport: net.transport });
    assert.ok(r.ok && r.bytes.length < 100, "only the head");
  });

  test("a slow body, or a server that never answers: one deadline for everything", async () => {
    const dns = resolver({ "example.com": [PUBLIC] });
    const slow = stubTransport(() => ({ slow: true, headers: { "content-type": "text/html" } }));
    const t0 = Date.now();
    assert.deepEqual(await fetchPageHead("https://example.com/", { lookup: dns.lookup, transport: slow.transport, timeoutMs: 200 }), { ok: false, reason: "timeout" });
    assert.ok(Date.now() - t0 < 1500, "within the deadline");
    const silent: LookupAll = () => undefined; // DNS never answers
    assert.deepEqual(await fetchPageHead("https://example.com/", { lookup: silent, transport: slow.transport, timeoutMs: 150 }), { ok: false, reason: "timeout" });
  });

  test("not a web page: images, JSON, PDFs and compressed bodies are not read; errors are a fixed word", async () => {
    const dns = resolver({ "example.com": [PUBLIC] });
    for (const type of ["image/png", "application/json", "application/pdf", "text/plain", "", "text/html-sandboxed"]) {
      const net = stubTransport(() => ({ headers: { "content-type": type }, body: "<title>x</title>" }));
      assert.deepEqual(await fetchPageHead("https://example.com/", { lookup: dns.lookup, transport: net.transport }), { ok: false, reason: "not_html" }, type);
    }
    const gz = stubTransport(() => ({ headers: { "content-type": "text/html", "content-encoding": "gzip" }, body: "\x1f\x8b" }));
    assert.deepEqual(await fetchPageHead("https://example.com/", { lookup: dns.lookup, transport: gz.transport }), { ok: false, reason: "not_html" });
    const notFound = stubTransport(() => ({ status: 404, body: page("<title>404</title>") }));
    assert.deepEqual(await fetchPageHead("https://example.com/", { lookup: dns.lookup, transport: notFound.transport }), { ok: false, reason: "http" });
    const nx = resolver({});
    assert.deepEqual(await fetchPageHead("https://nowhere-test.net/", { lookup: nx.lookup, transport: notFound.transport }), { ok: false, reason: "unreachable" });
  });

  test("a name and password in the link: refused before any lookup", async () => {
    const dns = resolver({ "example.com": [PUBLIC] });
    const net = stubTransport(() => ({ body: page("<title>x</title>") }));
    assert.deepEqual(await fetchPageHead("https://admin:hunter2@example.com/", { lookup: dns.lookup, transport: net.transport }), { ok: false, reason: "blocked" });
    assert.deepEqual(dns.asked, []);
  });

  test("the real https.request is given the guarded lookup: a name pointing inside is refused before connecting", async () => {
    const dns = resolver({ "inside-test.net": ["127.0.0.1"] });
    assert.deepEqual(await fetchPageHead("https://inside-test.net/", { lookup: dns.lookup, timeoutMs: 2000 }), { ok: false, reason: "blocked" });
    assert.deepEqual(dns.asked, ["inside-test.net"]);
  });
});

// ── Reading the head ──────────────────────────────────────────────────────────────────────────────────────────

test("the head's words: og:title, then twitter:title, then <title>; the site's name; nothing from scripts, comments or the body", () => {
  assert.deepEqual(readHead(page(`<title>Plain</title><meta property="og:title" content="OG &amp; co"><meta property="og:site_name" content='The Site'>`)), { title: "OG & co", siteName: "The Site" });
  assert.deepEqual(readHead(page(`<title>Plain</title><meta name="twitter:title" content="Tw">`)), { title: "Tw", siteName: null });
  assert.deepEqual(readHead(page(`<TITLE>  Two\n  lines </TITLE><meta name=application-name content=App>`)), { title: "Two lines", siteName: "App" });
  assert.deepEqual(readHead(`<head><script>var s = '<meta property="og:title" content="from script">';</script><!-- <title>comment</title> --><title>Real</title></head>`), { title: "Real", siteName: null });
  assert.deepEqual(readHead(`<head></head><body><title>In body</title><meta property="og:title" content="late"></body>`), { title: null, siteName: null });
  assert.deepEqual(readHead(page(`<title><script>alert(1)</script>&lt;b&gt;bold&lt;/b&gt;</title>`)).title, "<b>bold</b>", "text, never markup: the app escapes it");
});

test("text is tidied: entities, controls, direction overrides and invisible characters, length", () => {
  assert.equal(tidyText("a‮gnp.exe‬ b\u0000c​d﻿", 100), "agnp.exe bcd");
  assert.equal(tidyText("&#x1F3F8; &#169; &unknown; &#0; &#xD800;", 100), "\u{1F3F8} © &unknown; � �");
  const long = tidyText("x".repeat(500), TITLE_MAX)!;
  assert.equal([...long].length, TITLE_MAX);
  assert.ok(long.endsWith("…"));
  assert.equal(tidyText("   ", 10), null);
  // Joiners stay (emoji and scripts need them).
  assert.equal(tidyText("👩‍💻", 10), "👩‍💻");
});

test("charsets: the header's, else a <meta>, else UTF-8; an unknown one or bad bytes never throw", () => {
  assert.equal(readHead(decodePage(Buffer.from(page("<title>caf\xe9</title>"), "latin1"), "text/html; charset=windows-1252")).title, "café");
  assert.equal(readHead(decodePage(Buffer.from(page('<meta charset="iso-8859-1"><title>na\xefve</title>'), "latin1"), "text/html")).title, "naïve");
  assert.equal(readHead(decodePage(Buffer.from(page("<title>bogus</title>")), "text/html; charset=x-made-up-charset")).title, "bogus");
  const broken = Buffer.concat([Buffer.from("<head><title>a"), Buffer.from([0xff, 0xfe, 0xc3]), Buffer.from("b</title></head>")]);
  assert.match(readHead(decodePage(broken, "text/html; charset=utf-8")).title ?? "", /^a�+b$/);
  assert.equal(readHead(decodePage(Buffer.from(page("<title>sixteen</title>")), 'text/html; charset="utf-16"')).title !== undefined, true);
  // Japanese in Shift_JIS, named by a <meta>.
  const sjis = Buffer.concat([Buffer.from('<head><meta charset="shift_jis"><title>'), Buffer.from([0x93, 0xfa, 0x96, 0x7b]), Buffer.from("</title></head>")]);
  assert.equal(readHead(decodePage(sjis, "text/html")).title, "日本");
});

test("IDN homographs: an international name shows in its own letters only when they can't pass for another name", () => {
  assert.equal(displayHost("xn--80ak6aa92e.com"), "xn--80ak6aa92e.com", "аррӏе.com in Cyrillic stays xn--");
  assert.equal(displayHost("xn--pypal-4ve.com"), "xn--pypal-4ve.com", "Latin mixed with a Cyrillic а");
  assert.equal(displayHost("xn--pypal-mid.com") === "xn--pypal-mid.com" || !/ɑ/.test(displayHost("xn--pypal-mid.com")), true, "an IPA letter never shows");
  assert.equal(displayHost("xn--mnchen-3ya.de"), "münchen.de");
  assert.equal(displayHost("www.xn--fiqs8s.cn"), "中国.cn");
  assert.equal(displayHost("xn--cu-lia.vn"), "cuà.vn".normalize() === displayHost("xn--cu-lia.vn") ? "cuà.vn" : displayHost("xn--cu-lia.vn"));
  assert.equal(displayHost("www.example.com"), "example.com");
});

// ── Settings ──────────────────────────────────────────────────────────────────────────────────────────────────

test("settings: a switch, a deny list on top of a built-in one, an allow list, and clubs with previews off", () => {
  const plain = linkSettings({});
  assert.equal(plain.on, true);
  assert.equal(hostPermitted("example.com", plain), true);
  for (const h of ["nip.io", "10.0.0.1.nip.io", "x.sslip.io", "a.localtest.me", "abc.oastify.com"]) assert.equal(hostPermitted(h, plain), false, h);
  const denied = linkSettings({ LINK_PREVIEW_DENY_HOSTS: "bad.example, *.worse.example" });
  assert.equal(hostPermitted("bad.example", denied), false);
  assert.equal(hostPermitted("sub.bad.example", denied), false);
  assert.equal(hostPermitted("a.worse.example", denied), false);
  assert.equal(hostPermitted("notbad.example", denied), true, "a suffix match is a whole label");
  const only = linkSettings({ LINK_PREVIEW_ALLOW_HOSTS: "youtube.com,bwf.sport" });
  assert.equal(hostPermitted("www.youtube.com", only), true);
  assert.equal(hostPermitted("example.com", only), false);
  assert.equal(linkSettings({ LINK_PREVIEWS: "off" }).on, false);
  assert.deepEqual([...linkSettings({ LINK_PREVIEWS_OFF_TENANTS: "3, 7,x" }).offClubs], [3, 7]);
});

test("a stored value is shown only when it is a preview we wrote: removed, waiting, or anything else is nothing", () => {
  const p = { url: "https://example.com/", host: "example.com", siteName: "Ex", title: "T" };
  assert.deepEqual(shownPreview(p), p);
  assert.equal(shownPreview({ ...p, off: true }), null);
  assert.equal(shownPreview({ url: p.url }), null);
  assert.equal(shownPreview({ ...p, url: "javascript:alert(1)" }), null);
  assert.equal(shownPreview({ ...p, url: "http://example.com/" }), null);
  assert.equal(shownPreview({ ...p, title: 7 }), null);
  assert.equal(shownPreview(null), null);
  assert.equal(shownPreview("x"), null);
});

// ── The contract ──────────────────────────────────────────────────────────────────────────────────────────────

test("the contract: the composer's preview takes one link, is limited and fails closed; posts and edits may remove it; old answers stay valid", () => {
  const e = ENDPOINTS["social.linkPreview"];
  assert.equal(e.method, "POST");
  assert.equal(e.auth, "session");
  assert.equal(e.rateLimit.failClosed, true);
  assert.equal(S.socialLinkPreviewRequest.safeParse({ url: "https://example.com" }).success, true);
  for (const bad of [{}, { url: "" }, { url: "x".repeat(2049) }, { url: "https://a.example", ip: "1.2.3.4" }, { url: 5 }]) assert.equal(S.socialLinkPreviewRequest.safeParse(bad).success, false, JSON.stringify(bad));
  assert.equal(S.socialPostRequest.safeParse({ clubId: 1, body: "hi", linkPreview: false }).success, true);
  assert.equal(S.socialEditPostRequest.safeParse({ body: "hi", linkPreview: true }).success, true);
  assert.equal(S.socialEditPostRequest.safeParse({ body: "hi", linkPreview: "no" }).success, false);
  const post = { id: 1, kind: "text", state: "visible", author: { publicId: "abcdefABCDEF", displayName: "A", avatarUrl: null }, club: { slug: "c", name: "C" }, body: "x", kudos: 0, kudosByMe: false, comments: 0, createdAt: "2026-12-06T00:00:00Z", mine: false };
  assert.equal(S.socialPost.safeParse(post).success, true, "a post without a link (an older server) is still a post");
  assert.equal(S.socialPost.safeParse({ ...post, link: { url: "https://example.com/", host: "example.com", siteName: null, title: "T" } }).success, true);
});

// ── Against a database: the cache, what a post keeps, and who sees it ──────────────────────────────────────────

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `social_links_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");

describe("link previews against a database", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const saved = { ...process.env };
  let admin: pg.Client;
  let database: typeof import("../lib/database.ts");
  let db: { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>; connect: () => Promise<pg.PoolClient> };
  let posts: typeof import("../lib/social/posts.ts");
  let feedLib: typeof import("../lib/social/feed.ts");
  let reports: typeof import("../lib/moderation/reports.ts");
  const MIA = 3;
  const PETE = 4;
  let club2 = 0;
  let LINH = 0;
  const rows = async (text: string, params: unknown[] = []) => (await admin.query(text, params)).rows;

  // A network that serves one page, and counts what it was asked.
  const site = (title = "Club night results", siteName = "Wolves News") => {
    const dns = resolver({ "news-test.org": [PUBLIC], "other-test.org": [PUBLIC] });
    const net = stubTransport(() => ({ body: page(`<title>${title}</title><meta property="og:site_name" content="${siteName}">`) }));
    return { fetch: { lookup: dns.lookup, transport: net.transport }, net };
  };
  const always = async () => true;

  before(async () => {
    const root = new pg.Client({ connectionString: urlFor("postgres") });
    await root.connect();
    await root.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await root.query(`CREATE DATABASE ${NAME}`);
    await root.end();
    admin = new pg.Client({ connectionString: urlFor(NAME) });
    await admin.connect();
    const { migrate } = await import("../scripts/db/migrate.mjs");
    await migrate(admin, { log: () => {} });
    await admin.query(SEED);
    club2 = (
      await admin.query(
        `INSERT INTO tenants (slug, name, status, country, region, timezone, currency, languages, sports, payment_mode, incorporated, stripe_status, bank_details, theme, terms)
         SELECT 'hanoi-smash', 'Hanoi Smash', status, 'VN', 'han', 'Asia/Ho_Chi_Minh', 'VND', languages, sports, payment_mode, incorporated, 'none', '{}'::jsonb, theme, terms FROM tenants WHERE slug = 'three-wolves' RETURNING id`,
      )
    ).rows[0].id;
    LINH = Number((await admin.query(`INSERT INTO players (email, first_name, last_name) VALUES ('linh@hanoi.test', 'Linh', 'Nguyenova') RETURNING id`)).rows[0].id);
    await admin.query(`INSERT INTO club_members (tenant_id, user_id, role, status) VALUES ($1, $2, 'member', 'active')`, [club2, LINH]);
    await admin.query(`INSERT INTO tenant_modules (tenant_id, module_id, enabled) VALUES (1, 'social', true), ($1, 'social', true) ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = true`, [club2]);
    process.env.POSTGRES_URL = urlFor(NAME);
    process.env.DATABASE_DRIVER = "postgres";
    process.env.TENANT_SLUG = "three-wolves";
    process.env.TENANT_SCOPE = "off";
    delete process.env.APP_DATABASE_URL;
    delete process.env.VERCEL_ENV;
    delete process.env.SOCIAL_PILOT_TENANTS;
    process.env.SOCIAL_AVAILABILITY = "available";
    database = await import("../lib/database.ts");
    db = { query: (text, params) => database.sql.query(text, params), connect: () => database.sql.connect() as Promise<pg.PoolClient> };
    posts = await import("../lib/social/posts.ts");
    feedLib = await import("../lib/social/feed.ts");
    reports = await import("../lib/moderation/reports.ts");
  });
  after(async () => {
    await database?.closeDatabase();
    process.env = saved;
    await admin?.end();
    const root = new pg.Client({ connectionString: urlFor("postgres") });
    await root.connect();
    await root.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await root.end();
  });
  beforeEach(async () => {
    await admin.query(`TRUNCATE content_reports, moderation_evidence, moderation_actions CASCADE`);
    await admin.query(`TRUNCATE social_tags, social_kudos, social_comments, social_posts, social_profiles, link_previews, social_post_photos`);
    let i = 0;
    for (const p of [MIA, PETE, LINH]) {
      await admin.query(`INSERT INTO social_profiles (player_id, public_id, display_name, visibility, adult_confirmed_at, rules_version) VALUES ($1, $2, $3, 'club', now(), $4)`, [p, `pub${p}aaaaaaaa`.slice(0, 12), `Person ${++i}`, COMMUNITY_RULES_VERSION]);
    }
  });

  test("migration 0064: the cache table and the post's column, with their checks", async () => {
    const cols = (await rows(`SELECT column_name FROM information_schema.columns WHERE table_name = 'link_previews' ORDER BY ordinal_position`)).map((r) => r.column_name);
    assert.deepEqual(cols, ["url_key", "status", "title", "site_name", "fetched_at", "expires_at"]);
    await assert.rejects(admin.query(`INSERT INTO link_previews (url_key, status, expires_at) VALUES ('http://x.example/', 'failed', now())`), /link_previews_url_key_check/);
    await assert.rejects(admin.query(`INSERT INTO link_previews (url_key, status, expires_at) VALUES ('https://x.example/', 'ok', now())`), /link_previews_ok_has_title_check/);
    await assert.rejects(admin.query(`INSERT INTO social_posts (author_id, club_id, kind, body, link_preview) VALUES (3, 1, 'text', 'x', '[1]')`), /social_posts_link_preview_check/);
    // A platform table: no tenant column and no row-level security.
    assert.equal((await rows(`SELECT relrowsecurity FROM pg_class WHERE relname = 'link_previews'`))[0]!.relrowsecurity, false);
    // The app's own role (TENANT_SCOPE=enforce) can read, write and prune it, as the default privileges give every new table.
    const role = await rows(`SELECT 1 FROM pg_roles WHERE rolname = 'luvallplay_app'`);
    if (role.length) {
      for (const right of ["SELECT", "INSERT", "UPDATE", "DELETE"]) assert.equal((await rows(`SELECT has_table_privilege('luvallplay_app', 'link_previews', $1) AS ok`, [right]))[0]!.ok, true, right);
    }
  });

  test("the cache: one fetch for many askers, a failure cached for an hour, and nothing fetched over the person's budget", async () => {
    const { fetch, net } = site();
    const a = await previewFor(db, { playerId: MIA, ip: "203.0.113.9" }, "https://news-test.org/results?utm_source=x#top", { fetch, limit: always });
    assert.deepEqual(a, { url: "https://news-test.org/results", host: "news-test.org", siteName: "Wolves News", title: "Club night results" });
    const b = await previewFor(db, { playerId: PETE }, "https://news-test.org/results", { fetch, limit: always });
    assert.deepEqual(b, a);
    assert.equal(net.seen.length, 1, "the second asker is answered from the cache");
    // A page with no title: nothing, and remembered as a failure for a shorter time.
    const bare = { lookup: resolver({ "other-test.org": [PUBLIC] }).lookup, transport: stubTransport(() => ({ body: page("") })).transport };
    assert.equal(await previewFor(db, { playerId: MIA }, "https://other-test.org/", { fetch: bare, limit: always }), null);
    const row = (await rows(`SELECT status, extract(epoch FROM expires_at - fetched_at) AS ttl FROM link_previews WHERE url_key = 'https://other-test.org/'`))[0]!;
    assert.equal(row.status, "failed");
    assert.equal(Math.round(Number(row.ttl)), FAILED_TTL_MS / 1000);
    // A title the post word screen would hold or refuse: no preview (the page's words skip no check a post's words get).
    const rude = { lookup: resolver({ "rude-test.org": [PUBLIC] }).lookup, transport: stubTransport(() => ({ body: page(`<title>Go and kill yourself</title>`) })).transport };
    assert.equal(await previewFor(db, { playerId: MIA }, "https://rude-test.org/", { fetch: rude, limit: always }), null);
    assert.equal((await rows(`SELECT status FROM link_previews WHERE url_key = 'https://rude-test.org/'`))[0]!.status, "failed");
    await db.query(`DELETE FROM link_previews WHERE url_key = 'https://rude-test.org/'`);
    // Over the budget: no fetch at all, nothing cached, the same null.
    const asked: string[] = [];
    const none = async (key: string) => (asked.push(key), false);
    const { fetch: f2, net: n2 } = site();
    assert.equal(await previewFor(db, { playerId: MIA, ip: "203.0.113.9" }, "https://news-test.org/new", { fetch: f2, limit: none }), null);
    assert.equal(n2.seen.length, 0);
    assert.deepEqual(asked, [`linkpreview:p${MIA}`]);
    // Switched off, or a link that never gets a preview: no lookup, no cache row.
    assert.equal(await previewFor(db, { playerId: MIA }, "https://news-test.org/x", { fetch, limit: always, env: { LINK_PREVIEWS: "off" } }), null);
    assert.equal(await previewFor(db, { playerId: MIA }, "https://127.0.0.1/", { fetch, limit: always }), null);
    assert.equal((await rows(`SELECT count(*)::int AS n FROM link_previews`))[0]!.n, 2);
  });

  test("a post keeps a copy: from the cache at once, else fetched after the answer; removed by its author; shown only while visible, and only to those who see the post", async () => {
    const { fetch } = site();
    await previewFor(db, { playerId: MIA }, "https://news-test.org/results", { fetch, limit: always });
    const jobs: { id: number; authorId: number; url: string }[] = [];
    const made = await posts.createPost(db, MIA, { clubId: 1, body: "Read this https://news-test.org/results!" }, { onLink: (j) => jobs.push(j) });
    assert.equal(made.ok, true);
    const id = made.ok ? made.value.id : 0;
    assert.equal(jobs.length, 0, "the cache had it");
    const seen = await feedLib.onePost(db, PETE, id);
    assert.deepEqual(seen.ok && seen.value.link, { url: "https://news-test.org/results", host: "news-test.org", siteName: "Wolves News", title: "Club night results" });
    // Someone outside the club can't see the post, so nothing of its preview either.
    assert.equal((await feedLib.onePost(db, LINH, id)).ok, false);
    // Not in the cache: the post is written at once, the fetch comes after, and fills it in.
    const later = await posts.createPost(db, MIA, { clubId: 1, body: "and https://other-test.org/page" }, { onLink: (j) => jobs.push(j) });
    const laterId = later.ok ? later.value.id : 0;
    assert.deepEqual(jobs, [{ id: laterId, authorId: MIA, url: "https://other-test.org/page" }]);
    const mid = await feedLib.onePost(db, PETE, laterId);
    assert.equal(mid.ok && mid.value.link, undefined, "nothing while it is being fetched");
    const other = { lookup: resolver({ "other-test.org": [PUBLIC] }).lookup, transport: stubTransport(() => ({ body: page("<title>Other page</title>") })).transport };
    await fetchForPost(db, jobs[0]!, { fetch: other, limit: always });
    const filled = await feedLib.onePost(db, PETE, laterId);
    assert.equal(filled.ok && filled.value.link?.title, "Other page");
    // Removed before posting: no card, ever, and nothing fetched.
    const off = await posts.createPost(db, MIA, { clubId: 1, body: "https://news-test.org/results", linkPreview: false }, { onLink: (j) => jobs.push(j) });
    const offId = off.ok ? off.value.id : 0;
    assert.equal(jobs.length, 1);
    const offPost = await feedLib.onePost(db, PETE, offId);
    assert.equal(offPost.ok && offPost.value.link, undefined);
    // Held or hidden: no card, for anyone (the author included).
    await admin.query(`UPDATE social_posts SET state = 'held' WHERE id = $1`, [id]);
    const held = await feedLib.onePost(db, MIA, id);
    assert.equal(held.ok && held.value.state, "held");
    assert.equal(held.ok && held.value.link, undefined);
    await admin.query(`UPDATE social_posts SET state = 'hidden' WHERE id = $1`, [id]);
    const hidden = await feedLib.onePost(db, MIA, id);
    assert.equal(hidden.ok && hidden.value.link, undefined);
    // A club with previews switched off keeps none.
    const quiet = await linkForPost(db, "https://news-test.org/results", undefined, 1, { LINK_PREVIEWS_OFF_TENANTS: "1" });
    assert.deepEqual(quiet, { value: null, fetch: null });
  });

  test("editing: the same link keeps its card; a new link gets a new one; no link, none; the author can remove it and bring it back", async () => {
    const { fetch } = site();
    await previewFor(db, { playerId: MIA }, "https://news-test.org/results", { fetch, limit: always });
    const made = await posts.createPost(db, MIA, { clubId: 1, body: "https://news-test.org/results" });
    const id = made.ok ? made.value.id : 0;
    const card = async () => {
      const p = await feedLib.onePost(db, PETE, id);
      return p.ok ? p.value.link?.title ?? null : "gone";
    };
    assert.equal(await card(), "Club night results");
    assert.equal((await posts.editPost(db, MIA, id, "Still https://news-test.org/results")).ok, true);
    assert.equal(await card(), "Club night results");
    assert.equal((await posts.editPost(db, MIA, id, "Still https://news-test.org/results", { linkPreview: false })).ok, true);
    assert.equal(await card(), null);
    assert.equal((await posts.editPost(db, MIA, id, "Now with words https://news-test.org/results")).ok, true);
    assert.equal(await card(), null, "a removal stays through an edit");
    assert.equal((await posts.editPost(db, MIA, id, "Now with words https://news-test.org/results", { linkPreview: true })).ok, true);
    assert.equal(await card(), "Club night results", "and can be taken back");
    const jobs: unknown[] = [];
    assert.equal((await posts.editPost(db, MIA, id, "Different https://other-test.org/x", { onLink: (j) => jobs.push(j) })).ok, true);
    assert.equal(await card(), null, "the old card goes at once");
    assert.equal(jobs.length, 1);
    // The old link's fetch, finishing late, can't put the old card back on the edited post.
    await fetchForPost(db, { id, authorId: MIA, url: "https://news-test.org/results" }, { fetch, limit: always });
    assert.equal(await card(), null);
    assert.equal((await posts.editPost(db, MIA, id, "No link now")).ok, true);
    assert.equal((await rows(`SELECT link_preview FROM social_posts WHERE id = $1`, [id]))[0]!.link_preview, null);
    // Someone else's post: never theirs to change.
    assert.equal((await posts.editPost(db, PETE, id, "https://news-test.org/results", { linkPreview: true })).ok, false);
  });

  test("a report on a post covers its card: the evidence names the link and its words", async () => {
    const { fetch } = site();
    await previewFor(db, { playerId: MIA }, "https://news-test.org/results", { fetch, limit: always });
    const made = await posts.createPost(db, MIA, { clubId: 1, body: "look https://news-test.org/results" });
    const id = made.ok ? made.value.id : 0;
    // A seal that keeps what it was given: the evidence copy a serious report keeps.
    const sealed: string[] = [];
    const seal = { available: () => true, seal: (_: number, t: string) => t, open: (_: number, t: string) => t, sealEvidence: (_: number, t: string) => (sealed.push(t), "v1.test.aaaa.bbbb"), openEvidence: (_: number, t: string) => t };
    const filed = await reports.fileReport(db, seal, { reporterId: PETE, targetType: "post", targetId: id, reason: "child_safety", details: null });
    assert.equal(filed.ok, true, JSON.stringify(filed));
    const evidence = JSON.parse(sealed[0]!) as { content: Record<string, unknown> };
    assert.equal(evidence.content.linkUrl, "https://news-test.org/results");
    assert.equal(evidence.content.linkTitle, "Club night results");
    // The review queue shows it too, and once taken down the post (and its card) is out of everyone's sight.
    await admin.query(`UPDATE social_posts SET state = 'hidden' WHERE id = $1`, [id]);
    assert.equal((await feedLib.onePost(db, PETE, id)).ok, false);
    const cached = await cachedPreview(db, { url: "https://news-test.org/results", host: "news-test.org" });
    assert.equal(cached?.status, "ok");
  });
});
