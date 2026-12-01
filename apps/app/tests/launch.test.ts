// The next play day's place in a maps app, and play days in a calendar
// (src/lib/native/launch.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { calendarLink, googleEventLink, googleSubscribeLink, mapApps, mapLink, openMap, subscribeLink } from "../src/lib/native/launch.ts";

test("map links: Apple Maps, Google Maps on the web, and the Google Maps app", () => {
  assert.equal(mapLink("apple", "Hall 2, Thao Dien"), "https://maps.apple.com/?q=Hall%202%2C%20Thao%20Dien");
  assert.equal(mapLink("google", "Hall 2"), "https://www.google.com/maps/search/?api=1&query=Hall%202");
  assert.equal(mapLink("google", "Hall 2", { googleApp: true }), "comgooglemaps://?q=Hall%202");
});

test("which maps apps are offered: Google Maps on an iPhone only when it is installed", async () => {
  const has = (value: boolean) => ({ canOpen: async () => ({ value }), open: async () => undefined });
  assert.deepEqual(await mapApps(has(true), "ios"), ["apple", "google"]);
  assert.deepEqual(await mapApps(has(false), "ios"), ["apple"]);
  assert.deepEqual(await mapApps({ canOpen: async () => { throw new Error("x"); }, open: async () => undefined }, "ios"), ["apple"]);
  assert.deepEqual(await mapApps(undefined, "android"), ["google"]);
  assert.deepEqual(await mapApps(undefined, "web"), ["google", "apple"]);
});

test("on an iPhone the place opens through the system, in the app itself", () => {
  const opened: string[] = [];
  openMap("google", "Hall 2", { canOpen: async () => ({ value: true }), open: async ({ url }) => void opened.push(url) }, "ios");
  openMap("apple", "Hall 2", { canOpen: async () => ({ value: true }), open: async ({ url }) => void opened.push(url) }, "ios");
  assert.deepEqual(opened, ["comgooglemaps://?q=Hall%202", "https://maps.apple.com/?q=Hall%202"]);
});

test("calendar links: one play day, the club's feed as a subscription, Google Calendar", () => {
  assert.equal(calendarLink("https://wolves.example/", "2026-12-04"), "https://wolves.example/api/sessions/calendar.ics?date=2026-12-04");
  assert.equal(subscribeLink("https://wolves.example"), "webcal://wolves.example/api/sessions/calendar.ics");
  assert.equal(googleSubscribeLink("https://wolves.example"), `https://calendar.google.com/calendar/render?cid=${encodeURIComponent("webcal://wolves.example/api/sessions/calendar.ics")}`);
  const timed = new URL(googleEventLink({ date: "2026-12-04", start: "2026-12-04T11:00:00.000Z", end: "2026-12-04T13:00:00.000Z", location: "Hall 2" }, "Wolves play day"));
  assert.equal(timed.searchParams.get("dates"), "20261204T110000Z/20261204T130000Z");
  assert.equal(timed.searchParams.get("location"), "Hall 2");
  assert.equal(timed.searchParams.get("text"), "Wolves play day");
  const allDay = new URL(googleEventLink({ date: "2026-12-31" }, "x"));
  assert.equal(allDay.searchParams.get("dates"), "20261231/20270101");
});
