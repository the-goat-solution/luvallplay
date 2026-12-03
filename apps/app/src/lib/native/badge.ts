// The app icon's red count in the store app (iOS), through the shell's `Status` plugin (ShellViewController.swift
// setBadge). A module of its own, so the first screen loads only this and not the rest of the status code.
import { plugin } from "./platform.ts";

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
