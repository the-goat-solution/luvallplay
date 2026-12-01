// The system's status area on iPhone Duo's displays, in the store app's web view.
//
// On the outer display (and either display held sideways) iOS keeps a column
// on the trailing edge for its status: the time, signal and battery, and what
// grows there (a live activity, a call, a connection in progress). A web view
// can't see how far that column runs, and it changes while the page is open,
// so the shell tells the page: the native `Status` plugin sends the frame
// UIKit reports for the status bar (`UIWindowScene.statusBarManager`), in
// points (CSS pixels). A frame that is a column on the trailing side becomes
// `data-status="rail"` and `--status-bottom` on <html>, and the shell's
// capsules (styles/app.css) stand just under it, whatever its height is now.
// With no such column (an ordinary iPhone, a browser, an older build of the
// shell) nothing is set and the capsules keep to their fixed places.
import { plugin } from "./platform.ts";
import { seatName, seatOf, type Seat } from "../window-class.ts";

export type StatusReport = {
  frame: { x: number; y: number; width: number; height: number };
  width: number;
  height: number;
  /** The screen as it is turned now, and the app's window in it (points): where on a Duo display the window sits (lib/window-class.ts seatOf). */
  screen?: { width: number; height: number };
  window?: { x: number; y: number; width: number; height: number };
};
export type Status = { bottom: number | null; seat?: Seat | null };

/** The bottom of the status column (px from the top), or null when the status isn't a column on the trailing side. */
export function statusFrom(report: StatusReport): Status {
  const { frame: f, width, height } = report;
  const seat = seatOf(report.screen && report.window ? { screen: report.screen, window: report.window } : null);
  if (!(width > 0) || !(height > 0) || !(f.width > 0) || !(f.height > 0)) return { bottom: null, seat };
  // A column: on the trailing half of this window (so not in the leading half of a shared screen), narrow and shorter than it. (A bar across the top is an ordinary iPhone's.)
  const column = f.x >= width / 2 && f.x + f.width <= width + 2 && f.width < width / 2 && f.height < height * 0.9;
  return column ? { bottom: Math.round((f.y + f.height) * 100) / 100, seat } : { bottom: null, seat };
}

type Root = Pick<HTMLElement, "style" | "removeAttribute" | "setAttribute">;

/** Puts the status on <html>, taking away what an earlier one left. */
export function applyStatus(status: Status, root: Root = document.documentElement): void {
  // Where the window sits on a Duo display ("inner-land-end": the trailing half of the inner display held sideways).
  if (status.seat) root.setAttribute("data-seat", seatName(status.seat));
  else root.removeAttribute("data-seat");
  if (status.bottom === null) {
    root.style.removeProperty("--status-bottom");
    root.removeAttribute("data-status");
    return;
  }
  root.style.setProperty("--status-bottom", `${status.bottom}px`);
  root.setAttribute("data-status", "rail");
}

type Handle = { remove(): Promise<void> } | Promise<{ remove(): Promise<void> }>;
export type StatusPlugin = {
  get(): Promise<StatusReport>;
  addListener(event: "statusChange", listener: (report: StatusReport) => void): Handle;
};

/** Follows the shell's status report. Does nothing where the shell has no `Status` plugin (a browser, Android, an older build). */
export function startStatus(root: Root = document.documentElement, native: StatusPlugin | undefined = plugin<StatusPlugin>("Status")): void {
  if (!native) return;
  const show = (report: StatusReport) => applyStatus(statusFrom(report), root);
  void native.addListener("statusChange", show);
  void native.get().then(show).catch(() => {});
}

/**
 * The app icon's red count in the store app (iOS): what the person has unread, kept in step while the app is open, so
 * reading a message takes it down (a push sets it while the app is closed). Nothing happens in a browser, on a shell
 * without the method, or when the count can't be set.
 */
export function setAppBadge(count: number, native = plugin<{ setBadge(o: { count: number }): Promise<void> }>("Status")): void {
  if (!native || typeof native.setBadge !== "function") return;
  const n = Number.isFinite(count) && count > 0 ? Math.min(Math.floor(count), 9999) : 0;
  void Promise.resolve(native.setBadge({ count: n })).catch(() => {});
}
