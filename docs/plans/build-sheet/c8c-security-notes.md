# C8c link previews: security notes

A post's first https link gets a small card (site name, page title, host). To make it, the server fetches a page from
an address a person typed. That makes it the easiest place in the app to attack our own network (SSRF), and a way to
make the server do slow or heavy work. This note covers what the code does about each risk, and why.

Code: `packages/core/src/social/links.ts` (which link, and its normal form), `apps/web/lib/social/link-fetch.ts` (the
fetch), `apps/web/lib/social/link-head.ts` (reading the words), `apps/web/lib/social/link-previews.ts` (settings, cache,
limits, posts), `apps/web/app/api/v1/app/social/link-preview/route.ts`. Tests: `apps/web/tests/social-link-previews.test.ts`.

## What is fetched, and when

- **Server only.** The app never fetches the page. It asks `POST /api/v1/app/social/link-preview`, and posts carry the
  server's result.
- **Fetched only when a post is written or edited, never when it is viewed.** On a cache miss when posting, the post
  goes out at once with a pending marker `{url}`. The fetch runs after the response (`after()`). It updates the post
  only if the post still has that same pending link.
- **Only the author's own link.** The URL is taken from the post's own words (`firstLink`), never from a separate field.
  The composer endpoint previews what the person typed, behind a sign-in, the Social gate and rate limits.
- **No preview for comments.**

## The address

- `normaliseLink` applies these rules:
  - https only, port 443, no user name or password, at most 2048 characters;
  - a host *name* only: no IP literals, at least two labels, and no internal TLDs (`local`, `internal`, `test`,
    `example`, `localhost`, `home.arpa`, …);
  - the fragment and common tracking parameters (`utm_*`, `fbclid`, `gclid`, …) are removed. The result is also the
    cache key.
- Host lists (`hostPermitted`), checked on every hop:
  - a built-in deny list of rebinding helpers and request collectors (nip.io, sslip.io, rbndr.us, interact.sh, …);
  - `LINK_PREVIEW_DENY_HOSTS`;
  - `LINK_PREVIEW_ALLOW_HOSTS`: when set, only those hosts get previews.

## The connection (SSRF)

- **The lookup is the check, and the connection is pinned.** The https request gets its own `lookup`. That lookup
  resolves the name, refuses unless *every* address is public, and hands the socket the first checked address. The
  same name can't answer "public" to a check and "internal" to the connection (DNS rebinding). The two-answer test
  stub covers both the mixed-answer and the flipped-answer cases. A lookup for any other host name is refused.
- **Refused ranges.** These are `lib/webhook-target.ts`'s list (private, loopback, link-local and cloud metadata
  169.254.169.254, carrier NAT, multicast, documentation, benchmarking, reserved, NAT64, 6to4, ULA, …) plus:
  - IPv4-mapped (`::ffff:0:0/96`) whatever it wraps;
  - IPv4-compatible `::/96`;
  - Teredo;
  - ORCHID;
  - site-local `fec0::/10`;
  - any IPv6 outside global unicast `2000::/3`.
- **Redirects.** At most 3, followed by hand. Each one goes through the full check again (shape, lists, its own guarded
  lookup on a fresh connection).
- **`agent: false`.** No pooled socket is ever reused.
- **TLS is verified** (Node's default). SNI and certificate checks use the host name, not the pinned IP.

## Size, time and content

- **One overall 3 s deadline** covers lookups, redirects and the body. A slow drip ends at the deadline.
- **At most 512 KB is read.** Reading stops at `</head>` or `<body`. `Accept-Encoding: identity` is sent, and any
  `Content-Encoding` is refused, so a compression bomb can't happen and the bytes counted are the bytes read.
- **Content types.** Only `text/html` and `application/xhtml+xml` are read; anything else is a failure.
- **Parsing.**
  - Only `<head>` is read, after comments, scripts, styles and noscript are removed.
  - Only `og:title`, `twitter:title`, `<title>`, `og:site_name` and `application-name` are taken.
  - No JavaScript runs and no DOM is built.
  - Charset comes from the header, then `<meta charset>`, then UTF-8. An unknown charset is read as UTF-8, and bad
    bytes become U+FFFD.
- **Text handling.**
  - Entities are decoded.
  - Control characters, bidi overrides and isolates, and invisible characters are removed.
  - Text is cut to 200 characters (title) and 60 (site).
  - The database checks the same limits.
  - The app renders the text as text (React escapes it), with `dir="auto"`.
- **The page's words go through the post word screen** (`screenText`). A title or site name that would be refused or
  held gives no preview at all, cached as a failure. Without this, a link to one's own page would get past the screen
  every post's words go through. (Found in the security pass and fixed.)
- **Display host (IDN homographs).** A label is shown in Unicode only when it is all Latin (Vietnamese letters
  included) or all CJK. Otherwise it stays `xn--`. For example, Cyrillic `аррӏе.com` is shown as punycode.

## Nothing about anyone goes out

- The request carries only `User-Agent: Mozilla/5.0 (compatible; LuvallplayLinkPreview/1.0)`, `Accept`,
  `Accept-Language: en` and `Accept-Encoding: identity`.
- No cookies, no Referer, no Authorization. Nothing about the owner, the person or the club.
- Failures are a fixed word (`blocked`, `timeout`, …) and are never shown or logged with the network's message. The
  endpoint answers `preview: null` for every failure, so it can't be used to map what is reachable from inside.
- The one log line, for a background fetch that throws, has only the error's name.

## Images: none (decision)

No image is shown, and none is fetched. A preview image would be:

- a second fetch, of an address the *page* chooses;
- a hotlink that tells a third party who is looking at a club's feed, unless it is proxied;
- one more decoder for hostile input;
- a picture of anything, put next to a post with none of the SafeSearch and approval checks every other photo in
  Community passes.

Proxying and re-encoding would have to route each image through the photo pipeline and SafeSearch, with its cost and
delay. Until the owner wants that, a globe mark stands in for the image ("skip", not "SafeSearch").

## Abuse limits

- Per person: 30 fetches per 10 minutes (`linkpreview:p{id}`). Per IP: 60 per 10 minutes (`linkpreview:ip:{ip}`).
- Both use `rateLimit` with `failClosed`, so with `RATE_LIMIT_STORE` down, nothing is fetched.
- A cache hit costs nothing.
- The endpoint also has the contract's write limit (30 per 10 minutes).
- Over the limit returns the same `preview: null` and caches nothing.
- **Cache.**
  - The `link_previews` table, keyed by the normalised URL.
  - A good result is kept 7 days; a failure 1 hour (negative cache).
  - Writes prune at most 200 expired rows, 2% of the time.
  - The table is platform-wide with no tenant and no RLS. It holds no person, post or club, only public page words.

## Visibility, moderation, edits

- **What the post keeps.** The post keeps its own copy (`social_posts.link_preview`). The feed returns it only when the
  post is `visible` (`CASE WHEN p.state = 'visible'`), inside the existing `postVisibleSql` query. A held or hidden post
  shows no preview. `shownPreview` checks the stored link again before it is sent.
- **Reports.** A report on a post covers its preview. The report's sealed evidence and the moderation queue's post
  preview include the link's title, site and URL.
- **Edits (C6).**
  - Changing the link drops the old preview and fetches the new one.
  - Keeping the link keeps the preview.
  - An author's "remove" (`linkPreview: false`) is stored as `{url, off: true}` and survives further edits of the same
    link. Only `linkPreview: true` asks again.
- **Deletion and export.**
  - The preview is a column on the post, so it goes when the post is deleted (including account deletion's cascade).
  - The cache holds nothing personal.
  - The export carries the post's words, link included. The preview's words (a third party's) are not exported.

## Settings (env, no admin screen yet)

- `LINK_PREVIEWS=off`: no previews anywhere.
- `LINK_PREVIEW_DENY_HOSTS` and `LINK_PREVIEW_ALLOW_HOSTS`: comma-separated hosts; each also covers names under it.
- `LINK_PREVIEWS_OFF_TENANTS`: club ids, read as the pilot lists are. Posts in those clubs never get a preview.

## Known limits

- The composer endpoint has no club, so `LINK_PREVIEWS_OFF_TENANTS` doesn't stop the composer's preview. The post
  itself stores none, and the card disappears once it is posted.
- `isPrivateAddress` is shared with webhooks. A range added there helps both.
- A site could serve a different title to our User-Agent. The words are a snapshot taken at post time, reports cover
  them, and the author can remove them.
