// Reads the store app's own version as installed from the store (the native
// shell's, "3.0.0"), not the bundle's, which an update over the air replaces,
// from Capacitor's App plugin, and hands it to lib/modules.ts. Loaded at start
// in the store app only (main.tsx), as a chunk of its own, so the first
// screen in a browser carries none of it. Gives up after `ms`: null, which
// modules.ts treats as "too old".
import { plugin } from "./platform.ts";
import { setShellVersion } from "../modules.ts";

type AppInfo = { getInfo(): Promise<{ version?: unknown }> };

export async function loadShellVersion(app = plugin<AppInfo>("App"), ms = 1500): Promise<string | null> {
  const v = await Promise.race([app?.getInfo().then((i) => i.version, () => null), new Promise((done) => setTimeout(done, ms))]);
  return setShellVersion(typeof v === "string" && /^\d+\.\d+\.\d+$/.test(v) ? v : null);
}
