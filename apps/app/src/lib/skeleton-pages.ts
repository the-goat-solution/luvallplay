// Each page's loading skeleton, block by block in the page's own order and sizes (measured on a 393 px wide
// phone), so the swap to the real page moves nothing (docs/design/loading-states.md says how to add one).
// Drawn by components/Skeleton.tsx, its own small chunk: the first screen carries none of this.
//
// A spec is words separated by spaces; a word is a letter, an optional number and optional .classes:
//   T     the page's heading (an h1, one line)        t   the same as h1.page-title (a focus page's, in the top bar)
//   H     a section heading (h2.section-title)        P2  two lines of text (P: one), in a p
//   C200  a card 200 px tall (a label and two lines)  R3  a card of three rows (a picture and two lines); r3 the rows alone
//   B120  a block 120 px tall                         O80 a circle 80 px across
//   K3    a row of three pills (chips, buttons)       G6  six tiles in a grid (listings, products)
//   S4    four stat tiles (.stats)                    X200 a centred title block 200 px tall (the stage's hero;
//                                                     a tall one, 220 px and more, has its three counts too)
//   .sk-btn on a block: a button's width; .sk-bubble: a message's
//   {cls  … }  a box with those classes (.home-lead, .greeting: the page's own spacing)
//   [ … | … ]  two columns (.me-grid: side by side on a wide screen, one under the other on a phone)

export type Piece = { k: string; n: number; cls: string; kids?: Piece[] };

/**
 * A page: the address it is for, its data-screen and classes (as the page's own root), its head (what the page draws
 * itself while its data loads: the route's skeleton has it, the page's own doesn't) and its body; `open`, Messages'
 * data-open (which of its two cards a phone shows).
 */
export type SkeletonPage = {
  path: RegExp;
  screen: string;
  cls: string;
  head: string;
  body: string;
  open?: string;
  /** On the floodlit stage (components/Stage.tsx), as the page itself is. */
  stage?: boolean;
  /** Other sizes from 600 px (measured at 1024), and under 360 px (measured at 320). */
  wide?: Partial<Pick<SkeletonPage, "head" | "body">>;
  narrow?: Partial<Pick<SkeletonPage, "head" | "body">>;
};

const page = (path: RegExp, screen: string, cls: string, head: string, body: string, open?: string): SkeletonPage => ({ path, screen, cls, head, body, open });
/** A page whose blocks are other sizes on a wider window (a tablet, a computer: from 600 px), measured at 1024 px. */
const wide = (p: SkeletonPage, w: SkeletonPage["wide"], narrow?: SkeletonPage["narrow"]): SkeletonPage => ({ ...p, wide: w, narrow });
const onStage = (p: SkeletonPage): SkeletonPage => ({ ...p, stage: true });

export const PAGES = {
  home: wide(page(/^\/(home)?$/, "nav_home", "stack", "", "{home-lead {greeting P.greeting-date T} B362.sk-hero-card {quick-links B88 B88 B88}} {home-area H.section-title.home-area-head C364 C439 C253}"), {
    body: "{home-lead {greeting P.greeting-date T} B295.sk-hero-card {quick-links B66 B66 B66}} {home-area H.section-title.home-area-head [ C491 | C455 C253 ]}",
    // Under 360 px its status card and the feed's card wrap onto more lines.
  }, { body: "{home-lead {greeting P.greeting-date T} B414.sk-hero-card {quick-links B88 B88 B88}} {home-area H.section-title.home-area-head C389 C439 C253}" }),
  player: wide(page(/^\/player$/, "nav_player", "player", "T", "[ C692 C540 C209 S4 C214 | C121 C99 C135 C874 ]"), { body: "[ C690 C420 C222 S4 C198 | C128 C136 C143 C882 ]" }),
  // The rank card holds the kit bag now (one strip), then the achievements grid: its height measured at 393 px (APP81);
  // the wide layout's is still estimated.
  // Without the Arena: no rank, kit bag or achievements at the top (the Player tab picks it; an address can't tell).
  playerPlain: page(/^$/, "nav_player", "player", "T", "[ C209 S4 C214 | C121 C99 C135 C874 ]"),
  arena: onStage(wide(page(/^\/arena$/, "nav_arena", "arena", "X231", "[ C386 | C278 ]"), { head: "X201", body: "[ C394 | C294 ]" })),
  leaderboard: onStage(wide(page(/^\/leaderboard$/, "nav_leaderboard", "leaderboard", "X161", "{stack B44 B289.sk-mt {stack-tight P.small K5} C104 r4}"), { head: "X180", body: "{stack B44 B289.sk-mt {stack-tight P.small K5} C112 r4}" })),
  vision: onStage(wide(page(/^\/vision$/, "nav_vision", "vision", "X251", "C222 [ C235 | C214 ]"), { head: "X309", body: "C170 [ C222 | C222 ]" })),
  profile: page(/^\/(profile|settings)$/, "nav_profile", "stack profile", "{profile-head O80.avatar-large {profile-who T P B26.sk-pill}}", "{stack.profile-section H {panes C218 C135}} C68 C98 {stack.profile-section H {settings-cards C132 C511 C218}}"),
  membership: page(/^\/membership$/, "membership", "", "t", "C398"),
  family: page(/^\/family$/, "family", "stack", "t", "P2 C240 B44"),
  inbox: page(/^\/inbox$/, "msg_title", "stack", "t", "{inbox {inbox-list.card.stack P.small B44.sk-btn r3} {inbox-detail.card.stack P}}", "list"),
  thread: page(/^\/inbox\//, "msg_title", "stack", "t", "{inbox {inbox-list.card.stack P.small B44.sk-btn r3} {inbox-detail.card.stack H B96.sk-bubble B98 B44.sk-btn}}", "detail"),
  shop: wide(page(/^\/shop$/, "shop", "", "t P.small", "{stack C756 C535}"), { body: "{stack C979 C788}" }),
  calendar: page(/^\/calendar$/, "calendar", "", "t P2.small", "C787 C242"),
  day: page(/^\/day\//, "day", "", "t", "C325"),
  polls: page(/^\/polls$/, "polls", "stack", "t P.small", "C150 C150"),
  pollNew: page(/^\/polls\/new$/, "poll-new", "stack", "t", "C620"),
  poll: page(/^\/polls\/\d+$/, "poll", "stack", "t", "C420 C300"),
  welcome: page(/^\/welcome$/, "welcome", "", "", "C452.narrow"),
  visionLabel: page(/^\/vision\/label$/, "vision-label", "vision-label", "T", "C289"),
  feed: page(/^\/community$/, "nav_community", "stack social", "{card-head.social-head T K2}", "C226 C201 C201 C223"),
  post: page(/^\/community\/posts\//, "nav_community", "stack social", "T", "C260 R2"),
  communityClub: page(/^\/community\/clubs\//, "club_group", "stack social club-group", "B184 B44.sk-btn", "B48 C201 C201"),
  // The new navigation's Home and Community (pageFor picks them; no address of their own).
  homeV2: wide(page(/^$/, "nav_home", "stack", "", "{home-lead {greeting P.greeting-date T} B362.sk-hero-card {quick-links B88 B88 B88}} {home-area H.section-title B96 C439 C253}"), {
    body: "{home-lead {greeting P.greeting-date T} B295.sk-hero-card {quick-links B66 B66 B66}} {home-area [ H.section-title B96 C491 | C455 C253 ]}",
  }),
  feedV2: page(/^$/, "nav_community", "stack social", "{social-title T O44}", "B48 B44 C201 C201 C223"),
  person: page(/^\/community\/people\//, "nav_community", "stack social", "{profile-head O80.avatar-large {profile-who T P}}", "C201 C201"),
  communityCard: page(/^\/community\/(join|rules)$/, "nav_community", "stack social", "", "C640"),
  market: page(/^\/market$/, "nav_market", "stack market", "{sk-split T K2} B48", "K4 G6"),
  listing: page(/^\/market\/\d+$/, "nav_market", "stack market", "T", "B320 C220"),
  marketCard: page(/^\/market\//, "nav_market", "stack market", "T", "C480"),
} satisfies Record<string, SkeletonPage>;

export type PageName = keyof typeof PAGES;

/** The page an address shows (vision/track, a camera screen, has none: the stage is its own). */
/** `v2`: the new navigation (lib/nav-flag.ts), whose Home and Community are laid out differently. */
export function pageFor(pathname: string, v2 = false): SkeletonPage | null {
  const p = pathname.replace(/\/+$/, "") || "/";
  const found = Object.values(PAGES).find((x) => x.path.test(p)) ?? null;
  return v2 ? asV2(found) : found;
}

export function asV2(p: SkeletonPage | null): SkeletonPage | null {
  return p === PAGES.home ? PAGES.homeV2 : p === PAGES.feed ? PAGES.feedV2 : p;
}

/** A spec's pieces (see the top of this file). Unknown words are skipped, never thrown on. */
export function parseSpec(spec: string): Piece[] {
  const root: Piece[] = [];
  const open: Piece[][] = [root];
  const into = (p: Piece) => {
    open[open.length - 1].push(p);
    open.push((p.kids = []));
  };
  // Words; a brace or bracket is a word of its own even when written against another ("{greeting T}").
  for (const word of spec.match(/\{[\w.-]*|[}[\]|]|[^\s{}[\]|]+/g) ?? []) {
    if (word === "}" || word === "|" || word === "]") {
      if (open.length > 1) open.pop();
      if (word === "|") into({ k: "col", n: 0, cls: "stack" });
      if (word === "]" && open.length > 1) open.pop();
    } else if (word[0] === "{") into({ k: "box", n: 0, cls: word.slice(1).replace(/\./g, " ") });
    else if (word === "[") {
      into({ k: "grid", n: 0, cls: "me-grid" });
      into({ k: "col", n: 0, cls: "stack" });
    } else {
      const m = /^([A-Za-z])(\d*)((?:\.[\w-]+)*)$/.exec(word);
      if (m) open[open.length - 1].push({ k: m[1], n: Number(m[2] || 0), cls: m[3].slice(1).replace(/\./g, " ") });
    }
  }
  return root;
}
