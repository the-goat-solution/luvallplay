// The app's pure logic (no browser): theme → CSS variables, window classes,
// which tabs a club shows, storage and the persistent choices, the API host
// rule, and the messages in both languages.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { app } from "@luvallplay/i18n/app";
import { hostOfApiBase, trustedHost } from "../src/lib/api-host.ts";
import { langs, loadLang, pickLang, translator } from "../src/lib/messages.ts";
import { TABS, tabForPath, visibleTabs } from "../src/lib/nav.ts";
import { browserStorage, memoryStorage } from "../src/lib/storage.ts";
import { createStore } from "../src/lib/store.ts";
import { applyTheme, resolveMode, themeVars } from "../src/lib/theme.ts";
import { BREAKPOINTS, duoLandscape, navEdge, navFor, navKind, parseSeat, SIDE_MIN_ASPECT, seatName, seatOf, windowClass } from "../src/lib/window-class.ts";

const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");

describe("theme", () => {
  test("tokens become custom properties", () => {
    assert.deepEqual(themeVars({ primary: "#184467", "on-primary": "#ffffff", "font-display": "'Copperplate', 'Copperplate Gothic Light', serif" }), {
      "--primary": "#184467",
      "--on-primary": "#ffffff",
      "--font-display": "'Copperplate', 'Copperplate Gothic Light', serif",
    });
  });

  test("anything that isn't a plain colour or font value is dropped", () => {
    const vars = themeVars({
      primary: "red; background: url(https://evil.example/x)",
      accent: "url(https://evil.example/x)",
      surface: "#fff} body{display:none",
      ink: "expression(alert(1))<script>",
      "Bad Name": "#fff",
      "--double": "#fff",
      line: "rgba(10, 20, 30, 0.5)",
      focus: "x".repeat(300),
    });
    assert.deepEqual(vars, { "--line": "rgba(10, 20, 30, 0.5)" });
  });

  test("light or dark: the choice, or the device when the choice is 'system'", () => {
    assert.equal(resolveMode("system", true), "dark");
    assert.equal(resolveMode("system", false), "light");
    assert.equal(resolveMode("light", true), "light");
    assert.equal(resolveMode("dark", false), "dark");
  });

  function fakeRoot() {
    const props = new Map<string, string>();
    const attrs = new Map<string, string>();
    return {
      props,
      attrs,
      dataset: {} as Record<string, string | undefined>,
      style: { setProperty: (n: string, v: string) => void props.set(n, v), removeProperty: (n: string) => void props.delete(n) },
      setAttribute: (n: string, v: string) => void attrs.set(n, v),
    };
  }
  const club = { light: { primary: "#184467", accent: "#C4892A" }, dark: { primary: "#1e5a8a", accent: "#e2ae60" } };

  test("a club's look fills the page; switching mode switches its values", () => {
    const root = fakeRoot();
    assert.equal(applyTheme(root, club, "light"), "#184467");
    assert.equal(root.props.get("--primary"), "#184467");
    assert.equal(root.attrs.get("data-theme"), "light");
    assert.equal(root.dataset.look, "club");
    assert.equal(applyTheme(root, club, "dark"), "#1e5a8a");
    assert.equal(root.props.get("--accent"), "#e2ae60");
    assert.equal(root.attrs.get("data-theme"), "dark");
  });

  test("a club's fonts go to their own properties, never over the app's (--font-display, --font-text stay Luvallplay's)", () => {
    const root = fakeRoot();
    applyTheme(root, { light: { primary: "#184467", "font-display": "'Copperplate', serif", "font-text": "'Montserrat', sans-serif" }, dark: {} }, "light");
    assert.equal(root.props.get("--club-font-display"), "'Copperplate', serif");
    assert.equal(root.props.get("--club-font-text"), "'Montserrat', sans-serif");
    assert.equal(root.props.has("--font-display"), false);
    assert.equal(root.props.has("--font-text"), false);
    applyTheme(root, null, "light");
    assert.deepEqual([...root.props], [], "and they go with the club");
  });

  test("switching clubs leaves nothing of the last club; signing out leaves nothing at all", () => {
    const root = fakeRoot();
    applyTheme(root, club, "light");
    applyTheme(root, { light: { primary: "#0e6b4f" }, dark: { primary: "#2b7d64" } }, "light");
    assert.deepEqual([...root.props], [["--primary", "#0e6b4f"]]);
    assert.equal(applyTheme(root, null, "dark"), null);
    assert.deepEqual([...root.props], []);
    assert.equal(root.dataset.look, "luvallplay");
    assert.equal(root.attrs.get("data-theme"), "dark");
  });
});

describe("window classes (build plan §4.4)", () => {
  test("compact, medium, expanded, large at the plan's widths", () => {
    const cases: [number, string, string][] = [[320, "compact", "bar"], [375, "compact", "bar"], [599, "compact", "bar"], [600, "medium", "rail"], [839, "medium", "rail"], [840, "expanded", "rail"], [1199, "expanded", "rail"], [1200, "large", "sidebar"], [1920, "large", "sidebar"]];
    for (const [width, cls, nav] of cases) {
      assert.equal(windowClass(width), cls, String(width));
      assert.equal(navKind(windowClass(width)), nav, String(width));
    }
  });

  test("iPhone Duo's outer display: the side bar; Split View, phones (keyboard up or not) and narrow windows keep the bottom bar", () => {
    const OUTER = { width: 466, height: 678 };
    assert.equal(navFor(466, OUTER), "side", "the outer display, upright");
    assert.equal(navFor(678, { width: 678, height: 466 }), "rail", "the outer display, sideways: a medium window, when the window's height isn't known");
    assert.equal(navFor(382, { width: 951, height: 669 }), "bar", "Split View on the inner display");
    assert.equal(navFor(951, { width: 951, height: 669 }), "rail", "the inner display, open: a medium window, when the window's height isn't known");
    for (const phone of [{ width: 375, height: 667 }, { width: 390, height: 844 }, { width: 440, height: 956 }]) {
      assert.equal(navFor(phone.width, phone), "bar", `${phone.width} × ${phone.height}`);
    }
    // The keyboard shortens the window, never the screen.
    assert.equal(navFor(390, { width: 390, height: 844 }), "bar");
    assert.equal(navFor(320, { width: 1024, height: 1366 }), "bar", "Slide Over on an iPad");
    assert.equal(navFor(500, { width: 1920, height: 1080 }), "bar", "a narrow window on a computer");
    assert.equal(navFor(0, { width: 0, height: 0 }), "bar", "no screen reported");
    assert.equal(SIDE_MIN_ASPECT, 0.6);
  });
  test("iPhone Duo held sideways (either display): the same side bar, on the trailing edge; a book, Split View and other screens keep theirs", () => {
    const at = (width: number, height: number, screen: { width: number; height: number }, folded = false) => navFor(width, screen, { height, folded });
    assert.equal(at(678, 466, { width: 678, height: 466 }), "side", "the outer display, sideways (a browser that turns the screen)");
    assert.equal(at(678, 466, { width: 466, height: 678 }), "side", "the outer display, sideways (iOS keeps the screen upright)");
    assert.equal(at(951, 669, { width: 951, height: 669 }), "side", "the inner display, open flat and sideways");
    assert.equal(at(951, 669, { width: 669, height: 951 }), "side", "the inner display, sideways (screen upright)");
    assert.equal(at(951, 669, { width: 951, height: 669 }, true), "rail", "opened like a book: nothing may sit across the hinge, so its own layout");
    assert.equal(at(669, 951, { width: 669, height: 951 }), "rail", "the inner display, upright: a medium window");
    assert.equal(at(951, 580, { width: 951, height: 669 }), "side", "the keyboard shortens the window, not the screen");
    assert.equal(at(382, 669, { width: 951, height: 669 }), "bar", "Split View, half the inner display");
    for (const ipad of [{ width: 1024, height: 768 }, { width: 1180, height: 820 }, { width: 1194, height: 834 }, { width: 1366, height: 1024 }]) {
      assert.equal(at(ipad.width, ipad.height, ipad), navKind(windowClass(ipad.width)), `an iPad ${ipad.width} × ${ipad.height} keeps its rail or sidebar`);
    }
    assert.equal(duoLandscape(951, 669, { width: 0, height: 0 }), false, "no screen reported");
  });
  test("where the window sits on a Duo display, from the shell's report: the whole screen, or the leading or trailing half", () => {
    const place = (screen: { width: number; height: number }, x: number, width: number) => ({ screen, window: { x, width } });
    const inner = { width: 951, height: 669 };
    assert.deepEqual(seatOf(place(inner, 0, 951)), { display: "inner", landscape: true, part: "full" });
    assert.deepEqual(seatOf(place(inner, 0, 475)), { display: "inner", landscape: true, part: "start" });
    assert.deepEqual(seatOf(place(inner, 476, 475)), { display: "inner", landscape: true, part: "end" });
    assert.deepEqual(seatOf(place({ width: 669, height: 951 }, 0, 669)), { display: "inner", landscape: false, part: "full" });
    assert.deepEqual(seatOf(place({ width: 678, height: 466 }, 0, 678)), { display: "outer", landscape: true, part: "full" });
    assert.equal(seatOf(place({ width: 1180, height: 820 }, 0, 1180)), null, "an iPad isn't a Duo");
    assert.equal(seatOf(place(inner, 0, 700)), null, "neither the whole screen nor a half");
    assert.equal(seatOf(null), null);
    for (const s of [seatOf(place(inner, 476, 475)), seatOf(place(inner, 0, 951))]) assert.deepEqual(parseSeat(seatName(s!)), s);
    assert.equal(parseSeat("nonsense"), null);
    assert.equal(navEdge({ display: "inner", landscape: true, part: "start" }), "start");
    assert.equal(navEdge({ display: "inner", landscape: true, part: "end" }), "end");
    assert.equal(navEdge(null), "end");
  });
  test("a Duo held sideways has the side bar on the inner display whole or in either half (and opened like a book), and on the outer one; upright and other screens keep theirs", () => {
    const inner = { width: 951, height: 669 };
    const seat = (x: number, width: number, screen = inner) => seatOf({ screen, window: { x, width } });
    const nav = (width: number, s: ReturnType<typeof seat>, folded = false) => navFor(width, inner, { height: 669, folded, seat: s });
    assert.equal(nav(951, seat(0, 951)), "side", "flat, sideways");
    assert.equal(nav(951, seat(0, 951), true), "side", "opened like a book: the bar leaves the first screen for the trailing edge");
    assert.equal(nav(475, seat(0, 475)), "side", "the leading half (Split View)");
    assert.equal(nav(475, seat(476, 475)), "side", "the trailing half");
    assert.equal(navFor(669, { width: 669, height: 951 }, { height: 951, folded: false, seat: seat(0, 669, { width: 669, height: 951 }) }), "rail", "upright: its rail");
    assert.equal(navFor(390, { width: 390, height: 844 }, { height: 844, folded: false, seat: null }), "bar");
  });
  test("the old rule still answers by width alone", () => {
    for (const width of [382, 466]) assert.equal(navKind(windowClass(width)), "bar", String(width));
  });

  test("the stylesheet uses the same breakpoints", () => {
    const css = read("../src/styles/app.css");
    const used = [...css.matchAll(/@media \(min-width: (\d+)px\)/g)].map((m) => Number(m[1]));
    const known: number[] = [BREAKPOINTS.medium, BREAKPOINTS.expanded, BREAKPOINTS.large];
    for (const w of used) assert.ok(known.includes(w), `${w}px is not a window class breakpoint`);
    assert.ok(used.includes(BREAKPOINTS.medium) && used.includes(BREAKPOINTS.large));
    assert.equal(BREAKPOINTS.expanded, 840);
  });
});

// The semantic tokens (packages/ui semantic.ts), and the custom properties a component sets on its own element.
const SEMANTIC = ["primary", "on-primary", "accent", "on-accent", "surface", "surface-raised", "ink", "ink-muted", "line", "control-border", "focus", "danger", "font-display", "font-text", "club-font-display", "club-font-text", "brand-font-display", "brand-font-text"];
// nav-size and head-size: the shell's. club and on-club: components/ClubTag.tsx. The rest: per-element values set
// inline by components/Stage.tsx and the stage screens (a confetti piece's place and colour, a meter's value, a stagger index),
// and the fold's width on a foldable opened like a book (styles/stage.css). keyboard-inset: the on-screen keyboard's room
// and lift (lib/keyboard-inset.ts); join-gap, photo-cap and photo-ratio: the Join screen's bar and a post's photo (styles/social.css).
// dialog-*: the sides every dialog and sheet keeps clear of (the safe area, and the Duo's capsules' column), set on .dialog.
const DIALOG_SIDES = ["dialog-top", "dialog-right", "dialog-bottom", "dialog-left"];
const LOCAL = ["keyboard-inset", "keyboard-lift", "join-gap", "photo-cap", "photo-ratio", "nav-size", "head-size", "club", "on-club", "x", "delay", "turn", "drift", "c", "v", "i", "h", "fold", "seg-0-left", "seg-0-right", "seg-0-width", "seg-1-left", "seg-1-right", "seg-1-width", "side-item", "side-pad", "side-w", "side-safe", "side-edge", "side-column", "side-bottom", "side-nav-h", "bleed-l", "bleed-r", "pull", "pull-n", "ptr", "ptr-top", "status-bottom", "native-bar-h", "native-pill-w", "vs-size", "vs-overlap", "vs-later-top", ...DIALOG_SIDES];

/** Each `animation:` (other than none) that isn't inside an @media (prefers-reduced-motion: no-preference) block. */
function unguardedAnimations(css: string): string[] {
  const out: string[] = [];
  const stack: boolean[] = [];
  let guarded = 0;
  for (let i = 0; i < css.length; i++) {
    const ch = css[i];
    if (ch === "{") {
      const head = css.slice(css.lastIndexOf("}", i - 1) + 1, i);
      const isGuard = /@media[^{]*prefers-reduced-motion:\s*no-preference/.test(head);
      stack.push(isGuard);
      if (isGuard) guarded++;
    } else if (ch === "}") {
      if (stack.pop()) guarded--;
    } else if (css.startsWith("animation:", i) && !/[-\w]/.test(css[i - 1] ?? "")) {
      const decl = css.slice(i, css.indexOf(";", i));
      if (!/animation:\s*none/.test(decl) && guarded === 0 && !css.slice(css.lastIndexOf("{", i), i).includes("@keyframes")) out.push(decl);
    }
  }
  return out;
}

describe("the stylesheet's rules", () => {
  const css = read("../src/styles/app.css");
  // Every stylesheet the app ships: app.css, and the stage's (styles/stage.css, loaded with the Arena, Leaderboard and Vision).
  const sheets = readdirSync(new URL("../src/styles/", import.meta.url)).filter((f) => f.endsWith(".css")).map((f) => [f, read(`../src/styles/${f}`)] as const);
  test("every stylesheet: only semantic and design-system tokens, no brand names, no colour literals, no px type", () => {
    assert.ok(sheets.length >= 2);
    for (const [name, sheet] of sheets) {
      assert.doesNotMatch(sheet, /navy|bronze|cream|court-green|smash-lime|wolf/i, name);
      assert.deepEqual(sheet.match(/#[0-9a-f]{3,8}\b/gi) ?? [], [], name);
      assert.deepEqual(sheet.match(/font-size:\s*[\d.]+px/g) ?? [], [], name);
      assert.doesNotMatch(sheet, /100vh/, name);
      const tokens = new Set([...sheet.matchAll(/var\(--([a-z0-9-]+)/g)].map((m) => m[1]));
      const system = [...read("../../../packages/ui/src/system.css").matchAll(/^\s*--([a-z0-9-]+):/gm)].map((m) => m[1]);
      for (const t of tokens) assert.ok(SEMANTIC.includes(t) || system.includes(t) || LOCAL.includes(t), `${name}: --${t} is not a semantic or system token`);
      // Animations only ever run when motion is welcome.
      for (const at of unguardedAnimations(sheet)) assert.fail(`${name}: an animation outside @media (prefers-reduced-motion: no-preference): ${at}`);
    }
  });
  test("every block is closed: an unclosed @media would swallow the rules after it", () => {
    for (const [name, sheet] of sheets) {
      let depth = 0;
      for (const ch of sheet.replace(/\/\*[\s\S]*?\*\//g, "").replace(/"[^"\n]*"|'[^'\n]*'/g, "")) {
        if (ch === "{") depth++;
        else if (ch === "}") depth--;
        assert.ok(depth >= 0, `${name}: a closing brace too many`);
      }
      assert.equal(depth, 0, `${name}: ${depth} block(s) never closed`);
    }
  });
  test("only semantic and design-system tokens: no brand names, no colour literals", () => {
    assert.doesNotMatch(css, /navy|bronze|cream|court-green|smash-lime|wolf/i);
    const hex = css.match(/#[0-9a-f]{3,8}\b/gi) ?? [];
    assert.deepEqual(hex, []);
    const tokens = new Set([...css.matchAll(/var\(--([a-z0-9-]+)/g)].map((m) => m[1]));
    const semantic = ["primary", "on-primary", "accent", "on-accent", "surface", "surface-raised", "ink", "ink-muted", "line", "control-border", "focus", "danger", "font-display", "font-text", "club-font-display", "club-font-text", "brand-font-display", "brand-font-text"];
    // packages/ui/src/system.css: the design system's derived tokens, scale, elevation and motion.
    const system = [...read("../../../packages/ui/src/system.css").matchAll(/^\s*--([a-z0-9-]+):/gm)].map((m) => m[1]);
    // Set on an element by components/ClubTag.tsx: a club's own colour, beside the page's theme.
    // The side capsules on iPhone Duo's outer display: their sizes and the column they float in.
    // The versus splash (screens/arena/Versus.tsx): the VS's size, the stage's overlap of its two halves, where "Later" sits.
    const local = ["nav-size", "head-size", "club", "on-club", "side-item", "side-pad", "side-w", "side-safe", "side-edge", "side-column", "side-bottom", "side-nav-h", "pull", "pull-n", "ptr", "ptr-top", "status-bottom", "native-bar-h", "native-pill-w", "vs-size", "vs-overlap", "vs-later-top", ...DIALOG_SIDES];
    for (const t of tokens) assert.ok(semantic.includes(t) || system.includes(t) || local.includes(t), `--${t} is not a semantic or system token`);
  });
  test("the design system's colours are derived from the semantic tokens (bar the brand mark's coral, the text on it, the court line and the success green)", () => {
    const sys = read("../../../packages/ui/src/system.css");
    const hex = [...new Set(sys.match(/#[0-9a-f]{3,8}\b/gi) ?? [])].sort();
    // #0b1b2b is the brand's on-rally-coral (--on-brand-heart), #fafaf7 its court-line (--court-line).
    assert.deepEqual(hex, ["#0b1b2b", "#18683b", "#6fd39a", "#fafaf7", "#ff6b4a"]);
  });
  test("safe areas on every edge, dynamic viewport height, reduced motion, container queries, foldables", () => {
    for (const edge of ["top", "right", "bottom", "left"]) assert.match(css, new RegExp(`env\\(safe-area-inset-${edge}\\)`), edge);
    assert.match(css, /100dvh/);
    assert.doesNotMatch(css, /100vh/);
    assert.match(css, /prefers-reduced-motion: reduce/);
    assert.match(css, /@container screen/);
    assert.match(css, /horizontal-viewport-segments: 2/);
  });
  test("type is in rem (so it scales to 200%), touch targets are 44px", () => {
    assert.deepEqual(css.match(/font-size:\s*[\d.]+px/g) ?? [], []);
    const minHeight = (rule: RegExp) => Number(css.match(rule)?.[1]);
    assert.ok(minHeight(/\.button \{[^}]*min-height: ([\d.]+)rem/) >= 2.75);
    assert.ok(minHeight(/\.choice \{[^}]*min-height: ([\d.]+)rem/) >= 2.75);
    assert.ok(minHeight(/\.field input, \.field select \{[^}]*min-height: ([\d.]+)rem/) >= 2.75);
  });
  test("no screen names a brand colour in code either", () => {
    for (const f of ["Shell", "SignIn", "Invite", "Settings", "Home", "Profile", "Placeholder", "Arena", "Leaderboard", "Vision", "arena/Board", "arena/Dialogs", "arena/Versus", "arena/Stats", "leaderboard/PlayerCard", "../components/Stage"]) {
      const src = read(`../src/screens/${f}.tsx`);
      assert.doesNotMatch(src, /#[0-9a-f]{6}\b|navy|bronze|three.?wolves/i, f);
    }
  });
});

describe("tabs and modules", () => {
  const ids = (modules: string[] | null) => visibleTabs(modules).map((t) => t.id);
  test("every module on: all five tabs, in the website's order", () => {
    assert.deepEqual(ids(["arena", "vision", "memberships"]), ["home", "player", "arena", "leaderboard", "vision"]);
  });
  test("a module that is off takes its tabs away (the Arena takes the Leaderboard with it); Home and Player are always there", () => {
    assert.deepEqual(ids(["vision"]), ["home", "player", "vision"]);
    assert.deepEqual(ids(["arena"]), ["home", "player", "arena", "leaderboard"]);
    assert.deepEqual(ids([]), ["home", "player"]);
  });
  test("before the club's modules are known, a module's tab isn't shown", () => {
    assert.deepEqual(ids(null), ["home", "player"]);
  });
  test("Settings is not a tab (it is the header's ⚙)", () => {
    assert.equal(tabForPath("/settings"), null);
  });
  test("a path maps to its tab", () => {
    assert.equal(tabForPath("/arena")?.id, "arena");
    assert.equal(tabForPath("/arena/challenges")?.id, "arena");
    assert.equal(tabForPath("/arenas"), null);
    assert.equal(tabForPath("/leaderboard")?.id, "leaderboard");
    assert.equal(tabForPath("/signin"), null);
  });
  test("every tab's label exists in both languages", () => {
    for (const tab of TABS) for (const lang of ["en", "vi"] as const) assert.ok(app[lang][tab.label], `${lang} ${tab.label}`);
  });
});

describe("storage and the persistent choices", () => {
  test("browser storage reads and writes under a prefix", () => {
    const backing = new Map<string, string>();
    const s = browserStorage("lp.", { getItem: (k) => backing.get(k) ?? null, setItem: (k, v) => void backing.set(k, v), removeItem: (k) => void backing.delete(k) });
    s.set("token", "abc");
    assert.equal(backing.get("lp.token"), "abc");
    assert.equal(s.get("token"), "abc");
    s.remove("token");
    assert.equal(s.get("token"), null);
    assert.equal(backing.size, 0);
  });

  test("storage that throws (private mode, full) falls back to memory", () => {
    const boom = () => {
      throw new Error("denied");
    };
    const s = browserStorage("lp.", { getItem: boom, setItem: boom, removeItem: boom });
    s.set("token", "abc");
    assert.equal(s.get("token"), "abc");
    s.remove("token");
    assert.equal(s.get("token"), null);
    assert.equal(browserStorage("lp.", undefined).get("x"), null);
  });

  test("choices survive a restart; junk in storage is ignored", () => {
    const storage = memoryStorage();
    const a = createStore(storage);
    a.set({ token: "t1", club: "three-wolves", lang: "vi", theme: "dark", needsDetails: true, homeClub: "harbour-smash", calView: "list", calOpen: true });
    assert.deepEqual(createStore(storage).get(), { token: "t1", club: "three-wolves", lang: "vi", theme: "dark", needsDetails: true, homeClub: "harbour-smash", calView: "list", calOpen: true });
    storage.set("lang", "fr");
    storage.set("theme", "neon");
    storage.set("club", "../etc");
    storage.set("homeClub", "<x>");
    storage.set("calView", "week");
    assert.deepEqual(createStore(storage).get(), { token: "t1", club: null, lang: null, theme: "system", needsDetails: true, homeClub: null, calView: "week", calOpen: true });
    // The calendar's strip was first called the month view: a choice stored then is still the strip.
    storage.set("calView", "month");
    assert.equal(createStore(storage).get().calView, "week");
    storage.set("calView", "list");
    assert.equal(createStore(storage).get().calView, "list");
  });

  test("signing out removes the token and the person's club, and keeps language and appearance", () => {
    const storage = memoryStorage();
    const s = createStore(storage);
    s.set({ token: "t1", club: "three-wolves", lang: "vi", theme: "dark", needsDetails: true, homeClub: "three-wolves", calView: "list" });
    s.signOut();
    assert.deepEqual(s.get(), { token: null, club: null, lang: "vi", theme: "dark", needsDetails: false, homeClub: null, calView: "list", calOpen: false });
    assert.equal(storage.get("token"), null);
    assert.equal(storage.get("club"), null);
  });

  test("listeners hear real changes only", () => {
    const s = createStore(memoryStorage());
    let calls = 0;
    const stop = s.subscribe(() => calls++);
    s.set({ theme: "dark" });
    s.set({ theme: "dark" });
    assert.equal(calls, 1);
    stop();
    s.set({ theme: "light" });
    assert.equal(calls, 1);
  });
});

describe("which host gets the session token", () => {
  const PREFIX = "/api/v1/app";
  test("an API base is a host plus the API prefix, nothing else", () => {
    assert.equal(hostOfApiBase("https://api.luvallplay.com/api/v1/app", PREFIX), "https://api.luvallplay.com");
    assert.equal(hostOfApiBase("http://localhost:3100/api/v1/app", PREFIX), "http://localhost:3100");
    for (const bad of ["https://api.luvallplay.com", "https://x.example/evil/api/v1/app", "javascript:alert(1)/api/v1/app", "/api/v1/app", "https://a b/api/v1/app"]) assert.equal(hostOfApiBase(bad, PREFIX), null, bad);
  });
  test("a club's own host is used only when the app trusts it", () => {
    const trusted = ["https://api.luvallplay.com", "https://han.luvallplay.com"];
    const home = "https://api.luvallplay.com";
    assert.equal(trustedHost("https://han.luvallplay.com/api/v1/app", PREFIX, home, "https://app.luvallplay.com", trusted), "https://han.luvallplay.com");
    assert.equal(trustedHost("https://evil.example/api/v1/app", PREFIX, home, "https://app.luvallplay.com", trusted), home);
    assert.equal(trustedHost(undefined, PREFIX, home, "https://app.luvallplay.com", trusted), home);
    assert.equal(trustedHost("nonsense", PREFIX, home, "https://app.luvallplay.com", trusted), home);
    // The API on the app's own origin (dev proxy): stay same-origin.
    assert.equal(trustedHost("http://localhost:5173/api/v1/app", PREFIX, "", "http://localhost:5173", []), "");
    assert.equal(trustedHost("https://evil.example/api/v1/app", PREFIX, "", "http://localhost:5173", []), "");
  });
});

describe("messages", () => {
  test("English and Vietnamese have the same keys, none empty, with the same placeholders", () => {
    assert.deepEqual(Object.keys(app.vi).sort(), Object.keys(app.en).sort());
    const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const key of Object.keys(app.en) as (keyof typeof app.en)[]) {
      assert.ok(app.en[key].trim() && app.vi[key].trim(), key);
      assert.deepEqual(holes(app.vi[key]), holes(app.en[key]), key);
    }
  });
  test("sport-neutral: no sport, club or brand-specific word in the app's own text", () => {
    for (const lang of ["en", "vi"] as const) {
      for (const [key, text] of Object.entries(app[lang])) assert.doesNotMatch(text, /badminton|shuttle|racket|wolf|wolves|cầu lông/i, `${lang} ${key}`);
    }
  });
  test("the club's own words fill the text, per language; without a club, the neutral ones", async () => {
    // Vietnamese is its own file, fetched when it is shown: English until then.
    assert.equal(langs.ready("vi"), false);
    assert.equal(translator("vi", null)("signin_title"), "Sign in");
    await loadLang("vi");
    assert.equal(langs.ready("vi"), true);
    const terms = { pointsName: "Wolf Points", visionName: "Wolf Vision", localized: { vi: { visionName: "Mắt Sói" } } };
    assert.equal(translator("en", terms)("nav_vision"), "Wolf Vision");
    assert.equal(translator("vi", terms)("nav_vision"), "Mắt Sói");
    assert.equal(translator("en", null)("nav_vision"), "Vision");
    assert.equal(translator("vi", null)("signin_code_lead", { email: "a@b.co" }), "Chúng tôi đã gửi mã 6 chữ số tới a@b.co.");
  });
  test("language: the choice, then the account, then the device, then English", () => {
    assert.equal(pickLang("vi", "en", "en-NZ"), "vi");
    assert.equal(pickLang(null, "vi", "en-NZ"), "vi");
    assert.equal(pickLang(null, undefined, "vi-VN"), "vi");
    assert.equal(pickLang(null, "fr", "fr-FR"), "en");
    assert.equal(pickLang(null, null, null), "en");
  });
});

describe("the built page's rules", () => {
  test("index.html: no inline script, viewport-fit=cover, a theme colour, a place for the CSP", () => {
    const html = read("../index.html");
    assert.doesNotMatch(html, /<script(?![^>]+src=)[^>]*>/);
    assert.match(html, /viewport-fit=cover/);
    assert.match(html, /name="theme-color"/);
    assert.match(html, /<!--csp-->/);
    assert.doesNotMatch(html, /user-scalable=no|maximum-scale/);
  });
  test("the CSP lets in Cloudflare's bot check only in a build with its site key (script and frame, nothing else)", () => {
    const vite = read("../vite.config.ts");
    assert.match(vite, /const turnstile = env\.VITE_TURNSTILE_SITE_KEY \? ` \$\{TURNSTILE\}` : "";/);
    assert.match(vite, /`script-src 'self' 'wasm-unsafe-eval' \$\{STRIPE\.script\} \$\{RECAPTCHA\.script\}\$\{turnstile\}`/);
    // The API hosts too: the iPhone app's text-message check runs in their page (lib/recaptcha.ts).
    assert.match(vite, /`frame-src \$\{STRIPE\.frame\} \$\{RECAPTCHA\.frame\} \$\{hosts\}\$\{turnstile\}`/);
    assert.equal(vite.match(/\$\{turnstile\}/g)?.length, 2);
  });
  test("vercel.json: the ignore rule, SPA fallback, no framing, long cache for hashed assets", () => {
    const v = JSON.parse(read("../vercel.json"));
    assert.equal(v.ignoreCommand, "bash ../../scripts/vercel-ignore.sh app");
    assert.equal(v.framework, "vite");
    assert.equal(v.rewrites[0].destination, "/index.html");
    const all = Object.fromEntries(v.headers[0].headers.map((h: { key: string; value: string }) => [h.key, h.value]));
    assert.equal(all["X-Frame-Options"], "DENY");
    assert.match(all["Content-Security-Policy"], /frame-ancestors 'none'/);
    assert.match(v.headers[1].headers[0].value, /immutable/);
  });
});

describe("a club's words for the tracker", async () => {
  const { clubWords } = await import("../src/lib/club-words.ts");
  test("Three Wolves' terms: Wolf, wolves, Pack; Sói and Bầy in Vietnamese", () => {
    const words = clubWords({ playerName: "Wolf", playersName: "Wolves", pairName: "Pack", localized: { vi: { playerName: "Sói", pairName: "Bầy" } } });
    assert.deepEqual(words, {
      en: { Player: "Wolf", player: "wolf", players: "wolves", Pair: "Pack" },
      vi: { Player: "Sói", player: "sói", players: "sói", Pair: "Bầy" },
    });
  });
  test("no words of its own: the tracker's plain ones; only a name and no pair: plain too", () => {
    assert.equal(clubWords({}), undefined);
    assert.equal(clubWords(null), undefined);
    assert.equal(clubWords({ playerName: "Hawk" }), undefined);
    assert.deepEqual(clubWords({ playerName: "Hawk", pairName: "Nest" })?.en, { Player: "Hawk", player: "hawk", players: "hawks", Pair: "Nest" });
  });
});
