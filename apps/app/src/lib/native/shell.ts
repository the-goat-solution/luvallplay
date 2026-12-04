// What only the store app does, loaded only there (main.tsx): opening the
// screen a link or a notification asks for, and the Android back button.
import { catchOutsideLinks, closeOutside } from "./open.ts";
import { plugin } from "./platform.ts";
import { pathFromLink } from "./public-url.ts";
import { showIncoming } from "../notice.ts";
import { onPushReceived, onPushTap } from "./push.ts";
import { closeTopDialog } from "../top-dialog.ts";

// Closes the sheet or dialog on top first (lib/top-dialog.ts).
export { closeTopDialog };

type Handle = { remove(): Promise<void> } | Promise<{ remove(): Promise<void> }>;
type AppPlugin = {
  addListener(event: "appUrlOpen", listener: (data: { url: string }) => void): Handle;
  addListener(event: "backButton", listener: (data: { canGoBack: boolean }) => void): Handle;
  exitApp(): Promise<void>;
};

export type ShellHost = {
  go(path: string): void;
  back(): void;
  /** False once signed out: what is behind sign-in is signed-in screens, which Back must not walk into. */
  signedIn?(): boolean;
};

/**
 * Back on Android: the sheet on top closes first; otherwise one screen back;
 * on the first screen, the app goes to the background as any Android app does.
 */
export function onBack(data: { canGoBack: boolean }, host: ShellHost, exit: () => void, close: () => boolean = closeTopDialog): void {
  if (close()) return;
  // Signed out, sign-in is the first screen (as at launch): Back leaves the app, it doesn't step into the signed-in history.
  if (host.signedIn && !host.signedIn()) exit();
  else if (data.canGoBack) host.back();
  else exit();
}

export function startShell(host: ShellHost, app: AppPlugin | undefined = plugin<AppPlugin>("App")): void {
  if (!app) return;
  // Updates over the air (docs/OTA-UPDATES.md): says this bundle started well, and looks for a newer one. Its own chunk.
  void import("./ota.ts").then((m) => m.startOta()).catch(() => {});
  void app.addListener("appUrlOpen", ({ url }) => {
    const path = pathFromLink(url);
    if (!path) return;
    // Back from a page that was open over the app (Stripe's billing page): it goes away.
    closeOutside();
    host.go(path);
  });
  catchOutsideLinks();
  onPushTap((path) => host.go(path));
  // While the app is open the phone shows nothing: the app's own banner does (components/NoticeBanner.tsx).
  onPushReceived(showIncoming);
  void app.addListener("backButton", (data) => onBack(data, host, () => void app.exitApp()));
}
