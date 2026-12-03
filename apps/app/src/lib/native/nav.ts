// The system's own navigation controls on iPhone Duo, in the store app.
//
// On a Duo the iOS shell is a standard UITabBarController (the app's tabs, which
// the system places and adapts to the display and the fold) with standard
// UINavigationController bars (Back, the screen's title, the picture and the
// messages), instead of the page's own bar and top bar: the native `Nav` plugin builds them from what
// the page sends here, and tells the page when one is tapped. Everywhere else
// (a browser, Android, an ordinary iPhone or iPad, an older build of the shell)
// the plugin is missing or says `available: false`, and the page keeps its own.
//
// The room the native bars take is given to the page as `env(safe-area-inset-*)`
// (the shell adds it to the view controller's additional safe area), so the CSS
// that already pads for the safe area just works; `insets` repeats the part the
// bars add on top of the system's own, in points (CSS pixels), for code that
// wants the numbers. Don't add `insets` to `env()` again.
import { plugin } from "./platform.ts";

export type NavTab = {
  id: string;
  label: string;
  /** An SF Symbol name, e.g. "house". */
  symbol: string;
  /** An icon the shell bundles (the page's own, e.g. "nav-home"), drawn in place of `symbol` where it has it. */
  icon?: string;
  /** Draw the person's picture (`profile.avatarUrl`) in place of the icon, once it has loaded. */
  avatar?: boolean;
  badge?: number;
};
export type NavInsets = { top: number; bottom: number; leading: number; trailing: number };
export type NavReport = {
  available: boolean;
  insets: NavInsets;
  /** How tall the system's top bar is (points): the part of the safe area at the top that is the bar's, which the page's first heading shares. */
  barTop: number;
};
export type NavState = {
  tabs: NavTab[];
  /** The selected tab's id, or null when none is (a page that isn't a tab). */
  selected: string | null;
  /** The screen's name (spoken for the bar; the bar draws no title: the page's own heading is the title). */
  title: string;
  /** A page the top buttons open (Messages, My profile): the tab bar and the buttons step aside and only Back stays. */
  focus: boolean;
  /** Which of the top buttons is the screen being shown (search, Messages, My profile), so it reads as selected. */
  active: "search" | "messages" | "profile" | null;
  /** The page's own colours, so the system's bars and whatever shows under them match it: its main colour and its ground, as #rrggbb. */
  tint: string;
  background: string;
  /** Back's label (the screen it leads to), or null when this screen has none. */
  back: { label: string } | null;
  /** A third top button, beside the other two (the new navigation's search); without it there is none. */
  search?: { label: string; symbol: string; icon?: string };
  /** `symbol`: a system symbol to draw in place of the default (the message bubble; the person's picture); `icon`: a bundled one, first. */
  messages: { badge: number; label: string; symbol?: string; icon?: string };
  profile: { label: string; initials: string; avatarUrl?: string | null; symbol?: string; icon?: string };
  /** False hides both bars (a full-screen page) and frees their room. */
  visible: boolean;
};

type Handle = { remove(): Promise<void> } | Promise<{ remove(): Promise<void> }>;
export type NavPlugin = {
  get(): Promise<NavReport>;
  set(state: NavState): Promise<NavReport>;
  addListener(event: "tabSelected", listener: (e: { id: string }) => void): Handle;
  addListener(event: "searchTapped" | "messagesTapped" | "profileTapped" | "backTapped", listener: () => void): Handle;
  addListener(event: "navChange", listener: (report: NavReport) => void): Handle;
};

export type NavStore = {
  subscribe(listener: () => void): () => void;
  /** The same object until the report changes, so it can be a React `useSyncExternalStore` snapshot. */
  get(): NavReport;
};

export const NO_INSETS: NavInsets = { top: 0, bottom: 0, leading: 0, trailing: 0 };
export const NO_NAV: NavReport = { available: false, insets: NO_INSETS, barTop: 0 };

const num = (n: unknown): number => (typeof n === "number" && Number.isFinite(n) && n > 0 ? n : 0);

/** A report from the shell, made safe: anything missing or odd is "not available" / no inset. */
export function normalizeNav(raw: unknown): NavReport {
  const r = (raw ?? {}) as { available?: unknown; insets?: Partial<Record<keyof NavInsets, unknown>> };
  if (r.available !== true) return NO_NAV;
  const i = r.insets ?? {};
  return { available: true, insets: { top: num(i.top), bottom: num(i.bottom), leading: num(i.leading), trailing: num(i.trailing) }, barTop: num((raw as { barTop?: unknown })?.barTop) };
}

const same = (a: NavReport, b: NavReport) =>
  a.available === b.available && a.barTop === b.barTop && (Object.keys(NO_INSETS) as (keyof NavInsets)[]).every((k) => a.insets[k] === b.insets[k]);

const remove = (handle: Handle) => void Promise.resolve(handle).then((h) => h.remove()).catch(() => {});

/**
 * Follows the shell's `Nav` plugin. The store says whether the system bars are
 * there and how much room they take. Without the plugin it never changes from
 * "not available".
 */
export function startNav(native: NavPlugin | undefined = plugin<NavPlugin>("Nav")): NavStore {
  let current: NavReport = NO_NAV;
  const listeners = new Set<() => void>();
  const show = (raw: unknown) => {
    const next = normalizeNav(raw);
    if (same(next, current)) return;
    current = next;
    for (const l of [...listeners]) l();
  };
  if (native) {
    void Promise.resolve(native.addListener("navChange", show)).catch(() => {});
    void native.get().then(show).catch(() => {});
  }
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    get: () => current,
  };
}

// The last state sent to each plugin, so a render that changes nothing sends nothing.
const sent = new WeakMap<object, string>();

/** Sends the bars' content. Does nothing without the plugin, and nothing when it's what was sent last. */
export async function pushNav(state: NavState, native: NavPlugin | undefined = plugin<NavPlugin>("Nav")): Promise<void> {
  if (!native) return;
  const key = JSON.stringify(state);
  if (sent.get(native) === key) return;
  sent.set(native, key);
  try {
    await native.set(state);
  } catch {
    // Send it again next time.
    sent.delete(native);
  }
}

/**
 * Nothing to show: no tabs, no Back, both bars hidden. What the signed-out screens (sign-in, an invite) send, so the
 * system's bars that the signed-in app raised don't stay over them after a sign-out (a stale "My profile" title with
 * Back): the first launch never raised them, and a sign-out has to look the same.
 */
export const HIDDEN_NAV: NavState = {
  tabs: [],
  selected: null,
  title: "",
  focus: false,
  active: null,
  tint: "",
  background: "",
  back: null,
  messages: { badge: 0, label: "" },
  profile: { label: "", initials: "", avatarUrl: null },
  visible: false,
};

/** Takes the system's bars away (see HIDDEN_NAV). Does nothing without the plugin, or when they are already hidden. */
export function hideNav(native: NavPlugin | undefined = plugin<NavPlugin>("Nav")): Promise<void> {
  return pushNav(HIDDEN_NAV, native);
}

/** Calls back when a system bar is tapped. Returns a function that stops listening. */
export function onNavEvents(
  handlers: { onTab?: (id: string) => void; onSearch?: () => void; onMessages?: () => void; onProfile?: () => void; onBack?: () => void },
  native: NavPlugin | undefined = plugin<NavPlugin>("Nav"),
): () => void {
  if (!native) return () => {};
  const handles: Handle[] = [
    native.addListener("tabSelected", (e) => {
      if (typeof e?.id === "string") handlers.onTab?.(e.id);
    }),
    native.addListener("searchTapped", () => handlers.onSearch?.()),
    native.addListener("messagesTapped", () => handlers.onMessages?.()),
    native.addListener("profileTapped", () => handlers.onProfile?.()),
    native.addListener("backTapped", () => handlers.onBack?.()),
  ];
  return () => handles.forEach(remove);
}

/** A CSS colour as "#rrggbb" (what the native bars take), or "" when it isn't a plain colour. */
export function cssToHex(value: string, doc: Pick<Document, "createElement"> = document): string {
  const text = value.trim();
  if (!text) return "";
  const ctx = (doc.createElement("canvas") as HTMLCanvasElement).getContext("2d");
  if (!ctx) return "";
  ctx.fillStyle = "#000000";
  ctx.fillStyle = text;
  const out = String(ctx.fillStyle);
  return /^#[0-9a-f]{6}$/i.test(out) ? out.toLowerCase() : "";
}
