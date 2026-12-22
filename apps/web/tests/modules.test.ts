// The module registry (@luvallplay/modules, build plan §6.2, §6.2.1, §6.2.3)
// describes what the club runs today. These tests tie it to the real app so
// it can't drift: the admin menu and Today are generated from it (and match
// what admins saw before), every cron and webhook event belongs to exactly
// one module, and the switching rules hold.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import {
  MODULES,
  PLATFORM_CONSOLE_PAGES,
  THREE_WOLVES,
  adminMenu,
  allowedPaymentModes,
  blockedByModule,
  canTurnOff,
  canTurnOn,
  defineModule,
  routeOwner,
  validateRegistry,
  withRequirements,
  type ModuleManifest,
  type SwitchContext,
} from "@luvallplay/modules";
import { NAV_GROUPS } from "../components/admin/nav-registry.ts";
import { ATTENTION, COUNTERS } from "../lib/admin-attention.ts";

const APP = new URL("../", import.meta.url);
const read = (rel: string) => readFileSync(new URL(rel, APP), "utf8");

test("the registry is consistent: unique ids, known dependencies, no loops, sound payment rules, one owner each", () => {
  assert.deepEqual(validateRegistry(MODULES), []);
});

test("the core is exactly §6.2.3's: Home, Play days, People, Messages, Website, Settings, none needing payments", () => {
  const core = MODULES.filter((m) => m.core);
  assert.deepEqual(core.map((m) => m.id), ["home", "play-days", "people", "messages", "website", "settings"]);
  for (const m of core) assert.ok(allowedPaymentModes(m).includes("free"), `${m.id} works on Free play`);
});

// Track A step A1: the menu is generated from the registry. This is the menu
// Three Wolves' admins saw when it was a hand-written list
// (components/admin/nav-config.ts before A1): same groups, order, wording,
// badges and "also counts as this page" paths. A change here is a change
// admins see, so it needs the owner's OK.
const MENU_BEFORE_A1 = [
  { label: "", items: [{ href: "/admin", label: "Today", exact: true }] },
  {
    label: "Play",
    items: [
      { href: "/admin/play-days", label: "Play days" },
      { href: "/admin/play-days/schedule", label: "Schedule", badge: "dayRequests", match: ["/admin/day-requests"] },
      { href: "/admin/challenges", label: "Arena", badge: "disputes" },
      // Rotating-partner nights (build sheet item 2.3, module round-robin).
      { href: "/admin/rotation", label: "Rotating partners" },
    ],
  },
  {
    label: "People",
    items: [
      { href: "/admin/members", label: "Members", badge: "members" },
      { href: "/admin/players", label: "Players", badge: "checkins" },
      { href: "/admin/inbox", label: "Inbox", badge: "inbox" },
    ],
  },
  {
    label: "Money",
    items: [
      { href: "/admin/financials", label: "Ledger" },
      { href: "/admin/financials/bank", label: "Bank", badge: "bank" },
      { href: "/admin/financials/report", label: "Annual report" },
      { href: "/admin/shop", label: "Shop", badge: "shop" },
      { href: "/admin/settings", label: "Pricing & settings" },
    ],
  },
  {
    label: "Club",
    items: [
      { href: "/admin/photos", label: "Photos", badge: "photos" },
      { href: "/admin/people/admins", label: "Admins" },
      { href: "/admin/club-cover", label: "Club cover" },
      { href: "/admin/club-look", label: "Look & listing" },
      { href: "/admin/audit", label: "Audit log" },
    ],
  },
  // U8 (W7 7.2): the pages that aren't the club's own moved out of "Club" into a "Platform" group.
  {
    label: "Platform",
    items: [
      // Lane O: starting a new club, platform admins only.
      { href: "/admin/platform/clubs", label: "New clubs" },
      { href: "/admin/platform/admins", label: "Platform staff" },
      { href: "/admin/setup", label: "System check", match: ["/admin/device-check"] },
      { href: "/admin/platform/bug-reports", label: "Bug reports" },
    ],
  },
];

test("A1: the generated admin menu is exactly the hand-written one it replaced", () => {
  // The menu every club has today. Modules added since, and still hidden platform-wide (Juniors), are checked below.
  const hidden = new Set(MODULES.filter((m) => m.availability === "hidden").map((m) => m.id as string));
  // Moderation's platform queue is a platform console page that shows only while Moderation can be on somewhere (hidden today).
  const hiddenPlatformPages = new Set(["/admin/platform/moderation"]);
  const generated = NAV_GROUPS.map((g) => ({ label: g.label, items: g.items.filter((i) => !hidden.has(i.module) && !hiddenPlatformPages.has(i.href)).map((i) => ({ ...i, module: undefined })) }));
  assert.deepEqual(JSON.parse(JSON.stringify(generated)), MENU_BEFORE_A1);
});

test("a hidden module's menu page: Juniors has one under People, after the pages that were there, and only for a club with Juniors on", () => {
  const people = NAV_GROUPS.find((g) => g.label === "People")!;
  const juniors = people.items.filter((i) => i.module === "juniors");
  assert.deepEqual(juniors.map((i) => [i.href, i.label]), [["/admin/juniors", "Juniors"]]);
  const hidden = new Set(MODULES.filter((m) => m.availability === "hidden").map((m) => m.id as string));
  assert.ok(people.items.findIndex((i) => i.module === "juniors") > people.items.findLastIndex((i) => !hidden.has(i.module)), "it comes after the pages that were there");
  assert.deepEqual(people.items.slice(-2).map((i) => i.module), ["juniors", "moderation"], "then Moderation's queue (order 50)");
  assert.equal(routeOwner("/admin/juniors"), "juniors");
  assert.equal(routeOwner("/admin/juniors/setup"), "core", "the page that switches Juniors on is served while it is off");
});

test("A1: the generated Today list is exactly the hand-written one it replaced, and every line has a counter", () => {
  const s = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const before: [string, string, (n: number) => string, string][] = [
    ["inbox", "/admin/inbox", (n) => s(n, "unread message", "unread messages"), "Open inbox"],
    ["members", "/admin/members", (n) => `${s(n, "member's payment", "members' payments")} failed`, "See members"],
    ["disputes", "/admin/challenges", (n) => `${s(n, "Arena score is", "Arena scores are")} disputed`, "Settle"],
    ["shop", "/admin/shop", (n) => `${s(n, "shop order", "shop orders")} to hand over`, "See orders"],
    ["photos", "/admin/photos", (n) => `${s(n, "photo", "photos")} waiting for review`, "Review"],
    ["dayRequests", "/admin/play-days/schedule", (n) => `${s(n, "person is", "people are")} waiting for a paused day to reopen`, "See schedule"],
    ["checkins", "/admin/players", (n) => `${s(n, "check-in", "check-ins")} from connected apps to confirm`, "Confirm"],
    ["bank", "/admin/financials/bank", (n) => `${s(n, "bank line", "bank lines")} to reconcile`, "Reconcile"],
  ];
  const flat = (rows: { key: string; href: string; sentence: (n: number) => string; action: string }[]) =>
    rows.map((a) => [a.key, a.href, a.sentence(1), a.sentence(3), a.action]);
  // What every club has today. A line added by a module still hidden platform-wide isn't part of it.
  const hidden = new Set(MODULES.filter((m) => m.availability === "hidden").map((m) => m.id as string));
  assert.deepEqual(flat(ATTENTION.filter((a) => !hidden.has(a.module))), flat(before.map(([key, href, sentence, action]) => ({ key, href, sentence, action }))));
  assert.deepEqual(Object.keys(COUNTERS).sort(), ATTENTION.map((a) => a.key).sort());
});

test("Moderation: its deadlines job, the club's queue under People with its Today line, and the platform's queue in the platform console", () => {
  const m = MODULES.find((x) => x.id === "moderation")!;
  assert.deepEqual(m.crons, [{ id: "moderation-deadlines", schedule: "*/30 * * * *", path: "/api/cron/moderation-deadlines" }]);
  // The job is the platform's: reports are filed in every club (Arena notes, pair names, player and Gallery photos),
  // so their deadlines and emails run also where the Moderation module is off.
  assert.equal(routeOwner("/api/cron/moderation-deadlines"), "platform");
  const without = new Set(MODULES.map((x) => x.id as string).filter((id) => id !== "moderation"));
  assert.equal(blockedByModule("/api/cron/moderation-deadlines", without), null, "the job runs where Moderation is off");
  assert.equal(blockedByModule("/api/cron/moderation-deadlines", new Set()), null);
  assert.deepEqual(m.admin?.nav, [{ group: "People", href: "/admin/moderation", label: "Moderation", order: 50, badge: "moderationOpen" }]);
  assert.deepEqual(m.admin?.attention?.map((a) => [a.key, a.href, a.urgency, a.sentence(1), a.sentence(3), a.action]), [
    ["moderationOpen", "/admin/moderation", 25, "1 report to review", "3 reports to review", "Review"],
  ]);
  assert.equal(blockedByModule("/admin/moderation", without), "moderation", "the club's queue stops where Moderation is off");
  // The platform's queue: platform staff only, never switched off by one club's module (it covers every club).
  assert.deepEqual(PLATFORM_CONSOLE_PAGES.find((p) => p.href === "/admin/platform/moderation"), { group: "Platform", href: "/admin/platform/moderation", label: "Moderation (all clubs)", order: 50 });
  assert.equal(routeOwner("/admin/platform/moderation"), "platform");
  assert.deepEqual(MODULES.find((x) => x.id === "social")?.admin, undefined);
});

test("registry agreement: each menu page, badge and Today line is served by the module that declares it", () => {
  const ownerOf = (id: string) => (id === "platform" ? "platform" : MODULES.find((m) => m.id === id)?.core ? "core" : id);
  for (const item of NAV_GROUPS.flatMap((g) => g.items)) {
    assert.equal(routeOwner(item.href), ownerOf(item.module), `${item.href} is declared by ${item.module}`);
    if (item.badge) assert.equal(ATTENTION.find((a) => a.key === item.badge)?.href, item.href, `the ${item.badge} badge sits on the page where it gets done`);
  }
  for (const a of ATTENTION) assert.equal(routeOwner(a.href), ownerOf(a.module), `Today's "${a.key}" line is declared by ${a.module}`);
  // A club with only the core sees §6.2.3's short menu and nothing on Today from a module.
  const coreOnly = new Set(MODULES.filter((m) => m.core).map((m) => m.id as string));
  const menu = adminMenu(MODULES, [], (i) => !blockedByModule(i.href, coreOnly)).flatMap((g) => g.items.map((i) => i.label));
  assert.deepEqual(menu, ["Today", "Play days", "Players", "Inbox", "Pricing & settings", "Admins", "Club cover", "Look & listing", "Audit log"]);
  assert.deepEqual(ATTENTION.filter((a) => !blockedByModule(a.href, coreOnly)).map((a) => a.key), ["inbox", "checkins"]);
});

test("every cron in vercel.json belongs to exactly one module, with the same schedule", () => {
  const crons = (JSON.parse(read("vercel.json")).crons as { path: string; schedule: string }[]).map((c) => `${c.path} ${c.schedule}`).sort();
  const declared = MODULES.flatMap((m) => (m.crons ?? []).map((c) => `${c.path} ${c.schedule}`)).sort();
  assert.deepEqual(declared, crons);
  for (const m of MODULES) for (const c of m.crons ?? []) assert.equal(c.path, `/api/cron/${c.id}`);
});

test("every webhook event belongs to exactly one module", () => {
  const src = read("lib/webhooks.ts");
  const events = JSON.parse(`[${src.match(/export const EVENTS = \[([^\]]*)\]/)?.[1] ?? ""}]`) as string[];
  assert.ok(events.length > 0);
  assert.deepEqual(MODULES.flatMap((m) => m.webhooks ?? []).sort(), [...events].sort());
});

test("routes, admin pages and API paths named by modules exist in the app", () => {
  const page = (route: string) => (route === "/" ? "app/page.tsx" : `app${route}/page.tsx`);
  const adminPage = (href: string) => (href === "/admin" ? "app/admin/(console)/page.tsx" : `app/admin/(console)${href.slice("/admin".length)}/page.tsx`);
  for (const m of MODULES) {
    for (const r of [...(m.app?.routes ?? []), ...(m.site?.routes ?? [])]) assert.ok(existsSync(new URL(page(r), APP)), `${m.id}: ${r}`);
    for (const h of [...(m.admin?.nav ?? []).map((n) => n.href), ...(m.admin?.pages ?? [])]) assert.ok(existsSync(new URL(adminPage(h), APP)), `${m.id}: ${h}`);
    for (const r of m.api ?? []) assert.ok(existsSync(new URL(`app${r}/route.ts`, APP)), `${m.id}: ${r}`);
  }
});

test("every module has an English and a Vietnamese name and is on the Free plan; the only global modules are the hidden Social, Moderation and Marketplace", () => {
  for (const m of MODULES) {
    assert.ok(m.name.en && m.name.vi, m.id);
    assert.equal(m.plan, "free");
    assert.equal(m.scope === "global", m.group === "global", `${m.id}: a global module is in the global group, and nothing else is`);
    if (m.scope === "global") assert.equal(m.availability, "hidden", `${m.id}: global modules are built hidden (decision AQ)`);
  }
  assert.deepEqual(MODULES.filter((m) => m.scope === "global").map((m) => m.id), ["moderation", "social", "marketplace"]);
});

test("Social, Moderation and the Marketplace are hidden platform-wide: the ordinary switch refuses them, for owners and for Luvallplay staff", () => {
  const ctx: SwitchContext = { paymentMode: "online", enabled: [...THREE_WOLVES.modules], actor: "owner" };
  for (const id of ["social", "moderation", "marketplace"]) {
    assert.match((canTurnOn(MODULES, id, ctx) as { reason: string }).reason, /isn't available right now/);
    assert.equal(canTurnOn(MODULES, id, { ...ctx, actor: "platform-admin" }).ok, false, id);
    assert.ok(!(THREE_WOLVES.modules as readonly string[]).includes(id), `${id} ships dark`);
  }
  // Social needs the report queue, and nothing with a player's screen is declared for either yet.
  assert.deepEqual(withRequirements(MODULES, "social"), ["social", "moderation"]);
  assert.deepEqual(MODULES.find((m) => m.id === "social")?.requires, ["moderation"]);
  assert.match((canTurnOff(MODULES, "moderation", { ...ctx, enabled: ["social", "moderation"] }) as { reason: string }).reason, /Social needs Moderation/);
  // The Marketplace's reports and blocks go through the same queue.
  assert.deepEqual(withRequirements(MODULES, "marketplace"), ["marketplace", "moderation"]);
  assert.match((canTurnOff(MODULES, "moderation", { ...ctx, enabled: ["marketplace", "moderation"] }) as { reason: string }).reason, /Marketplace needs Moderation/);
});

test("the Marketplace: global and hidden, its daily expiry job, and the club's own listings under Club, only for a club with it on", () => {
  const m = MODULES.find((x) => x.id === "marketplace")!;
  assert.deepEqual([m.scope, m.group, m.availability, m.payments, m.plan], ["global", "global", "hidden", "none", "free"]);
  assert.deepEqual(m.name, { en: "Marketplace", vi: "Chợ đồ thể thao" });
  assert.deepEqual(m.crons, [{ id: "market-expire", schedule: "8 19 * * *", path: "/api/cron/market-expire" }]);
  assert.equal(routeOwner("/api/cron/market-expire"), "marketplace");
  const without = new Set(MODULES.map((x) => x.id as string).filter((id) => id !== "marketplace"));
  assert.equal(blockedByModule("/api/cron/market-expire", without), "marketplace", "the job stops where the Marketplace is off");
  // Task 6: the club's own listings, after the Club group's pages that were there.
  assert.deepEqual(m.admin?.nav, [{ group: "Club", href: "/admin/marketplace", label: "Club listings", order: 60 }]);
  assert.equal(m.admin?.attention, undefined, "no Today line");
  assert.equal(routeOwner("/admin/marketplace"), "marketplace");
  assert.equal(blockedByModule("/admin/marketplace", without), "marketplace", "the page stops where the Marketplace is off");
  const club = NAV_GROUPS.find((g) => g.label === "Club")!;
  assert.equal(club.items.at(-1)?.href, "/admin/marketplace", "last in Club");
});

test("Three Wolves: online payments, every optional module on (not the hidden ones), and every one of them allowed", () => {
  assert.equal(THREE_WOLVES.paymentMode, "online");
  assert.deepEqual([...THREE_WOLVES.modules].sort(), MODULES.filter((m) => !m.core && m.availability !== "hidden").map((m) => m.id).sort());
  assert.ok(!(THREE_WOLVES.modules as readonly string[]).includes("juniors"), "Juniors ships dark");
  for (const id of THREE_WOLVES.modules) {
    const ctx: SwitchContext = { paymentMode: "online", enabled: THREE_WOLVES.modules.filter((x) => x !== id), actor: "owner" };
    assert.deepEqual(canTurnOn(MODULES, id, ctx), { ok: true }, id);
  }
});

test("Free play: a core-only club works, and nothing that needs payments can be turned on (§6.2.1)", () => {
  const free: SwitchContext = { paymentMode: "free", enabled: [], actor: "owner" };
  for (const m of MODULES.filter((x) => !x.core && x.availability !== "hidden")) {
    const r = canTurnOn(MODULES, m.id, free);
    if (m.payments === "required") {
      assert.equal(r.ok, false, m.id);
      assert.match((r as { reason: string }).reason, /payment mode other than Free play/);
    } else if (!m.requires?.length) {
      assert.deepEqual(r, { ok: true }, m.id);
    }
  }
  // Card payments need online payments, not just cash or transfer.
  assert.equal(canTurnOn(MODULES, "card-payments", { ...free, paymentMode: "offline" }).ok, false);
  assert.equal(canTurnOn(MODULES, "card-payments", { ...free, paymentMode: "online" }).ok, true);
});

test("switching rules: core never switches, requirements first, dependents block, locks and availability", () => {
  const ctx: SwitchContext = { paymentMode: "offline", enabled: [], actor: "owner" };
  assert.equal(canTurnOff(MODULES, "play-days", ctx).ok, false);
  assert.equal(canTurnOn(MODULES, "home", ctx).ok, false);
  assert.match((canTurnOn(MODULES, "bank-matching", ctx) as { reason: string }).reason, /needs Finance & reports turned on first/);
  assert.equal(canTurnOn(MODULES, "bank-matching", { ...ctx, enabled: ["finance"] }).ok, true);
  assert.match((canTurnOff(MODULES, "finance", { ...ctx, enabled: ["finance", "bank-matching"] }) as { reason: string }).reason, /Bank matching .* needs Finance/);
  assert.equal(canTurnOff(MODULES, "finance", { ...ctx, enabled: ["finance"] }).ok, true);
  // Locked by a platform admin: owners can't change it, platform admins can.
  assert.match((canTurnOff(MODULES, "arena", { ...ctx, enabled: ["arena"], locked: ["arena"] }) as { reason: string }).reason, /locked/);
  assert.equal(canTurnOff(MODULES, "arena", { ...ctx, enabled: ["arena"], locked: ["arena"], actor: "platform-admin" }).ok, true);
  // Platform-wide availability.
  assert.equal(canTurnOn(MODULES, "vision", { ...ctx, availability: { vision: "hidden" } }).ok, false);
  assert.equal(canTurnOn(MODULES, "vision", { ...ctx, availability: { vision: "beta" } }).ok, false);
  assert.equal(canTurnOn(MODULES, "vision", { ...ctx, availability: { vision: "beta" }, inBeta: ["vision"] }).ok, true);
});

test("Juniors and Forms & waivers are hidden platform-wide: the ordinary switch refuses them (Phase 3b ships dark)", () => {
  const ctx: SwitchContext = { paymentMode: "online", enabled: [...THREE_WOLVES.modules], actor: "owner" };
  for (const id of ["juniors", "forms-waivers"]) {
    assert.equal(MODULES.find((m) => m.id === id)?.availability, "hidden", id);
    assert.match((canTurnOn(MODULES, id, ctx) as { reason: string }).reason, /isn't available right now/);
    assert.equal(canTurnOn(MODULES, id, { ...ctx, actor: "platform-admin" }).ok, false, "not for Luvallplay staff either");
  }
  // Once the platform opens them: Juniors needs Forms & waivers first, and works on Free play.
  const open = { ...ctx, availability: { juniors: "available", "forms-waivers": "available" } } as SwitchContext;
  assert.match((canTurnOn(MODULES, "juniors", open) as { reason: string }).reason, /needs Forms & waivers turned on first/);
  assert.deepEqual(canTurnOn(MODULES, "juniors", { ...open, enabled: ["forms-waivers"] }), { ok: true });
  assert.deepEqual(canTurnOn(MODULES, "juniors", { ...open, paymentMode: "free", enabled: ["forms-waivers"] }), { ok: true });
  assert.deepEqual(withRequirements(MODULES, "juniors"), ["juniors", "forms-waivers"]);
});

test("withRequirements follows requires transitively", () => {
  assert.deepEqual(withRequirements(MODULES, "bank-matching"), ["bank-matching", "finance"]);
  assert.deepEqual(withRequirements(MODULES, "arena"), ["arena"]);
});

test("defineModule and validateRegistry reject bad manifests", () => {
  const base = { scope: "club", group: "run", plan: "free", payments: "none", name: { en: "A", vi: "A" } } as const;
  assert.throws(() => defineModule({ ...base, id: "Bad Id" }), /kebab-case/);
  assert.throws(() => defineModule({ ...base, id: "x", name: { en: "X", vi: " " } }), /Vietnamese/);
  const a: ModuleManifest = { ...base, id: "a", requires: ["b"], admin: { nav: [{ group: "Play", href: "/admin/x", label: "X", order: 10 }] } };
  const b: ModuleManifest = { ...base, id: "b", requires: ["a"], admin: { nav: [{ group: "Play", href: "/admin/x", label: "X", order: 10 }] } };
  const c: ModuleManifest = { ...base, id: "c", recommends: ["nope"] };
  const paid: ModuleManifest = { ...base, id: "paid", payments: "required" };
  const free: ModuleManifest = { ...base, id: "free", requires: ["paid"] };
  const coreNeedsMoney: ModuleManifest = { ...base, id: "k", core: true, payments: "required" };
  const problems = validateRegistry([a, b, c, { ...c }, paid, free, coreNeedsMoney]);
  const has = (re: RegExp) => assert.ok(problems.some((p) => re.test(p)), `${re}\n${problems.join("\n")}`);
  has(/^duplicate module id c/);
  has(/unknown module nope/);
  has(/claimed by both a and b/);
  has(/^requires loop/);
  has(/free can be on in free but requires paid/);
  has(/core module k can't require payments/);
});

test("U8 7.2: the Platform group is for platform admins only, and each role sees one Moderation entry", async () => {
  const { menuShows } = await import("../lib/admin-menu.ts");
  const { navGroups } = await import("../components/admin/nav-registry.ts");
  type A = { role: "owner" | "admin" | "coach" | null; platformAdmin: boolean };
  const labels = (a: A) => navGroups((i) => menuShows(a, i)).flatMap((g) => g.items.filter((i) => /moderation/i.test(i.href)).map((i) => [g.label, i.label]));
  const platformGroup = (a: A) => navGroups((i) => menuShows(a, i)).find((g) => g.label === "Platform")?.items.map((i) => i.label);
  assert.equal(platformGroup({ role: "owner", platformAdmin: false }), undefined, "an owner has no Platform group");
  assert.equal(platformGroup({ role: "admin", platformAdmin: false }), undefined);
  assert.deepEqual(platformGroup({ role: null, platformAdmin: true }), ["New clubs", "Platform staff", "System check", "Moderation (all clubs)", "Bug reports"]);
  assert.deepEqual(labels({ role: "owner", platformAdmin: false }), [["People", "Moderation"]]);
  assert.deepEqual(labels({ role: null, platformAdmin: true }), [["Platform", "Moderation (all clubs)"]], "platform staff: one Moderation entry");
  assert.equal(menuShows(null, { href: "/admin", module: "home" }), false);
});
