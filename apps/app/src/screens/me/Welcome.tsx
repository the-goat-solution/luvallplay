// The welcome for a new account, until they press Done: a notice under the
// greeting (one hero per screen; no emoji for a missing name).
import { useDismissWelcome } from "./data.ts";
import { usePlace } from "./parts.tsx";

export function WelcomeNotice({ firstName }: { firstName: string }) {
  const { t } = usePlace();
  const dismiss = useDismissWelcome();
  return (
    <section className="notice stack-tight welcome" aria-labelledby="welcome-title">
      <h2 className="label-title" id="welcome-title">{firstName ? t("welcome_title", { name: firstName }) : t("welcome_title_anon")}</h2>
      <p>{t("welcome_body")}</p>
      <ol>
        <li>{t("welcome_check_name")}</li>
        <li>{t("welcome_confirm_phone")}</li>
        <li>{t("welcome_leaderboard")}</li>
      </ol>
      <div>
        <button type="button" className="button button-small" onClick={() => dismiss.mutate()}>
          {t("welcome_dismiss")}
        </button>
      </div>
    </section>
  );
}
