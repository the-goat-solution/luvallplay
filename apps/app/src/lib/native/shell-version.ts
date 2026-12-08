// The store app's own version as installed from the store (the native shell's
// version, "2.1.3"): not the bundle's, which an update over the air replaces.
// Read once at start (main.tsx) from Capacitor's App plugin, so screens can ask
// synchronously. Null in a browser, or when the shell doesn't say: callers
// that gate on it treat null as "too old" (lib/modules.ts).
import { plugin } from "./platform.ts";

type AppInfoPlugin = { getInfo(): Promise<{ version?: unknown }> };

let known: string | null = null;

/** Reads the shell's version; never throws, gives up after `timeoutMs`. */
export async function loadShellVersion(app: AppInfoPlugin | undefined = plugin<AppInfoPlugin>("App"), timeoutMs = 1500): Promise<string | null> {
  if (!app?.getInfo) return (known = null);
  try {
    const info = await Promise.race([app.getInfo(), new Promise<null>((done) => setTimeout(() => done(null), timeoutMs))]);
    const v = info && typeof info.version === "string" && /^\d+\.\d+\.\d+$/.test(info.version) ? info.version : null;
    return (known = v);
  } catch {
    return (known = null);
  }
}

/** The shell's version as read at start, or null. */
export function shellVersion(): string | null {
  return known;
}

/** Whether `version` ("2.1.3") is at least `min` ("2.1.3"); false for anything that isn't a version. */
export function atLeast(version: string | null, min: string): boolean {
  const parse = (v: string | null) => (v && /^\d+\.\d+\.\d+$/.test(v) ? v.split(".").map(Number) : null);
  const a = parse(version);
  const b = parse(min);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return true;
}
