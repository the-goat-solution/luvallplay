// Fetching the top of a web page for a link preview (build sheet item C8c). The server fetches an address a person
// typed, so this is the place an attacker would use to reach inside our network (SSRF) or to make us fetch
// something huge or slow. Every rule below is about that; docs/plans/build-sheet/c8c-security-notes.md has the
// reasoning.
//
// - https only, a public host NAME (normaliseLink, @luvallplay/core/social), port 443, no name and password.
// - The connection's own DNS lookup is the check: every address the name resolves to must be public (not private,
//   loopback, link-local or cloud metadata, carrier NAT, multicast, documentation, NAT64, 6to4, Teredo, IPv4-mapped
//   IPv6, …), and the connection is made to exactly the address that was checked (pinned), so a name can't answer
//   "public" to the check and "internal" a moment later (DNS rebinding). Asked once per connection.
// - At most 3 redirects, and every one is checked as the first address was (shape, deny and allow lists, then the
//   addresses again on its own connection).
// - One deadline for everything (3 s by default: lookups, redirects and the body), and at most 512 KB read; reading
//   stops at the end of <head>. Only text/html or application/xhtml+xml is read at all; nothing is ever run.
// - Nothing about the person or the server goes with the request: no cookies, no Referer, no Authorization, a
//   generic User-Agent, and no compression (the bytes read are the bytes counted).
// - A failure is one of a few fixed words, never the network's own message, so a preview can't be used to map what
//   is reachable from inside.
import dns from "node:dns";
import https from "node:https";
import net from "node:net";
import type { ClientRequest, IncomingMessage, RequestOptions } from "node:http";
import { normaliseLink } from "@luvallplay/core/social";
import { isPrivateAddress } from "../webhook-target.ts";

/** What the request says it is. Nobody's name, address or account: the same for every request. */
export const PREVIEW_USER_AGENT = "Mozilla/5.0 (compatible; LuvallplayLinkPreview/1.0)";
export const PREVIEW_TIMEOUT_MS = 3000;
export const PREVIEW_MAX_BYTES = 512 * 1024;
export const PREVIEW_MAX_REDIRECTS = 3;

const HTML_TYPES = new Set(["text/html", "application/xhtml+xml"]);

// Beyond lib/webhook-target.ts's list: ranges a link preview never needs, refused outright.
const extra = new net.BlockList();
for (const [prefix, bits] of [
  ["::ffff:0:0", 96], // IPv4-mapped: refused whatever address it wraps
  ["::", 96], // IPv4-compatible (deprecated)
  ["2001::", 32], // Teredo (wraps an IPv4 address)
  ["2001:10::", 28], // ORCHID
  ["2001:20::", 28], // ORCHIDv2
  ["fec0::", 10], // site-local (deprecated)
] as const) extra.addSubnet(prefix, bits, "ipv6");
const globalUnicast = new net.BlockList();
globalUnicast.addSubnet("2000::", 3, "ipv6");

/** True only for a public, routable address a preview may connect to. */
export function isPreviewAddress(address: string): boolean {
  const family = net.isIP(address);
  if (family === 0 || isPrivateAddress(address)) return false;
  if (family === 6) {
    if (/^::ffff:/i.test(address) || extra.check(address, "ipv6")) return false;
    // Only global unicast (2000::/3) is the public IPv6 internet.
    if (!globalUnicast.check(address, "ipv6")) return false;
  }
  return true;
}

export type LookupAll = (hostname: string, options: dns.LookupAllOptions, callback: (err: NodeJS.ErrnoException | null, addresses: dns.LookupAddress[]) => void) => void;
/** Makes the request (https.request in production; tests pass their own, which must use `options.lookup` to "connect"). */
export type Transport = (url: URL, options: RequestOptions, onResponse: (res: IncomingMessage) => void) => ClientRequest;

export type FetchFailure = "blocked" | "redirects" | "http" | "not_html" | "timeout" | "unreachable";
export type FetchedPage = { ok: true; url: string; contentType: string; bytes: Buffer } | { ok: false; reason: FetchFailure };

export type FetchOptions = {
  /** May this host be fetched (the deny and allow lists, lib/social/link-previews.ts)? Asked for every hop. */
  hostAllowed?: (host: string) => boolean;
  lookup?: LookupAll;
  transport?: Transport;
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
};

class Refused extends Error {}

const defaultTransport: Transport = (url, options, onResponse) => https.request(url, options, onResponse);

/**
 * The first `maxBytes` of an https page's HTML (up to the end of its <head>), or why not. Never throws.
 */
export function fetchPageHead(link: string, opts: FetchOptions = {}): Promise<FetchedPage> {
  const {
    hostAllowed = () => true,
    lookup = dns.lookup as unknown as LookupAll,
    transport = defaultTransport,
    timeoutMs = PREVIEW_TIMEOUT_MS,
    maxBytes = PREVIEW_MAX_BYTES,
    maxRedirects = PREVIEW_MAX_REDIRECTS,
  } = opts;
  return new Promise((resolve) => {
    let settled = false;
    let current: ClientRequest | null = null;
    let reading: IncomingMessage | null = null;
    const done = (outcome: FetchedPage) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      // Whatever is still open is dropped: nothing more is read or waited for.
      reading?.destroy();
      current?.destroy();
      resolve(outcome);
    };
    // One deadline for the whole fetch, redirects and a slow body included.
    const timer = setTimeout(() => done({ ok: false, reason: "timeout" }), timeoutMs);

    const hop = (raw: string, redirectsLeft: number) => {
      const link = normaliseLink(raw);
      if (!link || !hostAllowed(link.host)) return done({ ok: false, reason: "blocked" });
      const url = new URL(link.url);
      // The connection's own lookup: every address must be public, and the one connected to is the first of them,
      // the one that was checked. Never asked twice for one connection.
      const guarded = ((hostname: string, options: unknown, callback: (err: NodeJS.ErrnoException | null, address?: string | dns.LookupAddress[], family?: number) => void) => {
        if (hostname !== url.hostname) return callback(new Refused("another host"));
        lookup(hostname, { all: true }, (err, addresses) => {
          if (err) return callback(err);
          if (!Array.isArray(addresses) || addresses.length === 0 || !addresses.every((a) => isPreviewAddress(a.address))) return callback(new Refused("not a public address"));
          const pinned = addresses[0]!;
          if ((options as { all?: boolean } | null)?.all) return callback(null, [pinned]);
          callback(null, pinned.address, pinned.family);
        });
      }) as unknown as net.LookupFunction;
      let req: ClientRequest;
      try {
        req = transport(
          url,
          {
            method: "GET",
            headers: {
              "User-Agent": PREVIEW_USER_AGENT,
              Accept: "text/html,application/xhtml+xml;q=0.9",
              "Accept-Language": "en",
              "Accept-Encoding": "identity",
            },
            lookup: guarded,
            // A fresh connection every time: no pooled socket to another address is ever reused.
            agent: false,
            // Our own deadline is the one that counts; this only stops a socket that never connects.
            timeout: timeoutMs,
          },
          (res) => {
            if (settled) return void res.destroy();
            reading = res;
            const status = res.statusCode ?? 0;
            if (status >= 300 && status < 400 && status !== 304) {
              const location = res.headers.location;
              res.destroy();
              if (!location) return done({ ok: false, reason: "http" });
              if (redirectsLeft <= 0) return done({ ok: false, reason: "redirects" });
              let next: string;
              try {
                next = new URL(location, url).toString();
              } catch {
                return done({ ok: false, reason: "blocked" });
              }
              return hop(next, redirectsLeft - 1);
            }
            if (status !== 200) {
              res.destroy();
              return done({ ok: false, reason: "http" });
            }
            const contentType = String(res.headers["content-type"] ?? "");
            const mime = contentType.split(";")[0]!.trim().toLowerCase();
            if (!HTML_TYPES.has(mime)) {
              res.destroy();
              return done({ ok: false, reason: "not_html" });
            }
            const encoding = String(res.headers["content-encoding"] ?? "identity").trim().toLowerCase();
            if (encoding !== "" && encoding !== "identity") {
              // We asked for none: a compressed body could be anything once unpacked.
              res.destroy();
              return done({ ok: false, reason: "not_html" });
            }
            const chunks: Buffer[] = [];
            let read = 0;
            const finish = () => done({ ok: true, url: url.toString(), contentType, bytes: Buffer.concat(chunks, read) });
            res.on("data", (chunk: Buffer) => {
              if (settled) return;
              const room = maxBytes - read;
              const piece = chunk.length > room ? chunk.subarray(0, room) : chunk;
              chunks.push(piece);
              read += piece.length;
              // Enough: the end of <head> (or the start of <body>) has arrived, or the cap is reached.
              if (read >= maxBytes || endOfHead(piece)) finish();
            });
            res.on("end", finish);
            res.on("error", () => done({ ok: false, reason: "unreachable" }));
          },
        );
      } catch {
        return done({ ok: false, reason: "unreachable" });
      }
      current = req;
      req.on("timeout", () => done({ ok: false, reason: "timeout" }));
      req.on("error", (err) => done({ ok: false, reason: err instanceof Refused ? "blocked" : "unreachable" }));
      req.end();
    };
    hop(link, maxRedirects);
  });
}

// Seen in one chunk; a tag split across two chunks only means reading on, up to the cap.
const endOfHead = (chunk: Buffer) => /<\/head\s*>|<body[\s>]/i.test(chunk.toString("latin1"));
