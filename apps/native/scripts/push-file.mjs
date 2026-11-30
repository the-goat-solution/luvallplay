// Which Firebase file turns push notifications on for the platform being built.
// The web build runs once per platform (NATIVE_PLATFORM=ios|android, default
// android), and each looks for its own file: a build for iOS must not turn push
// on because the Android file happens to be there, nor the other way round.
import path from "node:path";

const native = path.resolve(import.meta.dirname, "..");

export const PUSH_FILES = {
  android: path.join(native, "android", "app", "google-services.json"),
  ios: path.join(native, "ios", "App", "App", "GoogleService-Info.plist"),
};

/** "ios" or "android" (the default when unset); anything else is an error string. */
export function platformOf(value) {
  const v = (value ?? "").trim().toLowerCase();
  if (v === "") return { platform: "android" };
  if (v === "ios" || v === "android") return { platform: v };
  return { error: `NATIVE_PLATFORM must be ios or android, not "${value}".` };
}
