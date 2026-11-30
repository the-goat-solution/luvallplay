// The app couldn't open (lib/startup.ts): said out loud, with Try again and
// Sign out. Sign out is there because a session the server doesn't take in a
// way the app can't read (another server's, a broken one) must never leave
// the person stuck: signing in again starts clean.
import { useQueryClient } from "@tanstack/react-query";
import { store } from "../app.ts";
import { LuvallplayMark } from "../Frame.tsx";
import { useT } from "../hooks.tsx";

export function StartupError({ onRetry }: { onRetry: () => void }) {
  const t = useT();
  const queryClient = useQueryClient();
  return (
    <div className="splash startup-error" role="alert" data-testid="startup-error">
      <LuvallplayMark size={56} brand />
      <p>{t("startup_error")}</p>
      <div className="actions">
        <button type="button" className="button button-primary" onClick={onRetry}>{t("retry")}</button>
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
      </div>
    </div>
  );
}
