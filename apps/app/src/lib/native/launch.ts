// Handing a place or a calendar to another app: the next play day's place in
// Apple Maps or Google Maps, one play day or the club's whole schedule in the
// phone's calendar.
//
// - iPhone (the store app): the shell's `Launcher` plugin opens the link
//   through the system, so Maps, Google Maps and Calendar open themselves;
//   `canOpen` says whether Google Maps is installed (comgooglemaps://).
// - Android (the store app): the page navigates to the link and the shell
//   hands it to the app that claims it (Google Maps, the calendar).
// - A browser: a new tab for a map, the link itself for a calendar file.
import { platform, plugin } from "./platform.ts";

type LauncherPlugin = { canOpen(o: { url: string }): Promise<{ value: boolean }>; open(o: { url: string }): Promise<unknown> };

const launcher = () => plugin<LauncherPlugin>("Launcher");

export type MapApp = "apple" | "google";

/** A place's link in a maps app, searched by its address (or its name, which is what a play day carries). */
export function mapLink(app: MapApp, place: string, opts: { googleApp?: boolean } = {}): string {
  const q = encodeURIComponent(place.trim());
  if (app === "apple") return `https://maps.apple.com/?q=${q}`;
  return opts.googleApp ? `comgooglemaps://?q=${q}` : `https://www.google.com/maps/search/?api=1&query=${q}`;
}

/** Which maps apps to offer here: Apple Maps on Apple's devices and the web, Google Maps where it is (always on the web and Android). */
export async function mapApps(native: LauncherPlugin | undefined = launcher(), os = platform()): Promise<MapApp[]> {
  if (os === "android") return ["google"];
  if (os === "ios") {
    const google = native ? await native.canOpen({ url: "comgooglemaps://" }).then((r) => r.value, () => false) : false;
    return google ? ["apple", "google"] : ["apple"];
  }
  return ["google", "apple"];
}

/** Opens a place in a maps app. */
export function openMap(app: MapApp, place: string, native: LauncherPlugin | undefined = launcher(), os = platform()): void {
  if (os === "ios" && native) {
    const url = mapLink(app, place, { googleApp: app === "google" });
    void native.open({ url }).catch(() => window.open(mapLink(app, place), "_blank", "noopener"));
  } else if (os === "android") {
    window.location.assign(mapLink(app, place));
  } else {
    window.open(mapLink(app, place), "_blank", "noopener");
  }
}

/** The club's play days as a calendar on its website: one day (?date=) or the whole schedule. */
export function calendarLink(webUrl: string, date?: string): string {
  const base = `${webUrl.replace(/\/+$/, "")}/api/sessions/calendar.ics`;
  return date ? `${base}?date=${date}` : base;
}

/** The schedule as a subscription: webcal:// opens the phone's calendar (or the computer's) and asks to subscribe. */
export function subscribeLink(webUrl: string): string {
  return calendarLink(webUrl).replace(/^https?:/, "webcal:");
}

/** Google Calendar on the web, subscribing to the same feed (it reads webcal links). */
export function googleSubscribeLink(webUrl: string): string {
  return `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(subscribeLink(webUrl))}`;
}

/** Google Calendar's "new event" page, filled in with one play day. */
export function googleEventLink(day: { date: string; start?: string | null; end?: string | null; location?: string | null }, title: string): string {
  const stamp = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  const allDay = day.date.replace(/-/g, "");
  const next = new Date(`${day.date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  const dates = day.start ? `${stamp(day.start)}/${stamp(day.end ?? day.start)}` : `${allDay}/${next.toISOString().slice(0, 10).replace(/-/g, "")}`;
  const q = new URLSearchParams({ action: "TEMPLATE", text: title, dates });
  if (day.location) q.set("location", day.location);
  return `https://calendar.google.com/calendar/render?${q.toString()}`;
}

/** Opens a calendar link (a .ics file, a webcal:// subscription or Google Calendar). */
export function openCalendar(url: string, native: LauncherPlugin | undefined = launcher(), os = platform()): void {
  if (os === "ios" && native) void native.open({ url }).catch(() => window.location.assign(url));
  else if (url.startsWith("https://calendar.google.com")) window.open(url, "_blank", "noopener");
  else window.location.assign(url);
}
