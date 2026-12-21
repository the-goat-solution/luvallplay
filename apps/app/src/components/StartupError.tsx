// The app couldn't open (lib/startup.ts): said out loud, with Try again and
// Sign out. Sign out is there because a session the server doesn't take in a
// way the app can't read (another server's, a broken one) must never leave
// the person stuck: signing in again starts clean.
//
// `unavailable`: the server answered "temporarily unavailable" (503). Then it
// says so (the club and the account are fine, try again later), and Sign out
// is not offered: the session isn't the problem, and signing in again can't
// work until the server is back.
import { useQueryClient } from "@tanstack/react-query";
import { store } from "../app.ts";
import { LuvallplayMark } from "../Frame.tsx";
import { useT } from "../hooks.tsx";

export function StartupError({ onRetry, unavailable = false }: { onRetry: () => void; unavailable?: boolean }) {
  const t = useT();
  const queryClient = useQueryClient();
  return (
    <div className="splash startup-error" role="alert" data-testid="startup-error" data-unavailable={unavailable ? "" : undefined}>
      <LuvallplayMark size={56} brand />
      <p>{t(unavailable ? "startup_unavailable" : "startup_error")}</p>
      <div className="actions">
        <button type="button" className="button button-primary" onClick={onRetry}>{t("retry")}</button>
        {!unavailable && (
          <button
            type="button"
            className="button button-quiet"
            onClick={() => {
              store.signOut();
              queryClient.clear();
            }}
          >
            {t("settings_sign_out")}
          </button>
        )}
      </div>
    </div>
  );
}
