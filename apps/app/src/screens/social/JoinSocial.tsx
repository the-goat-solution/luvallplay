// Joining the club feed (/community/join), one screen: a display name
// (first name and last initial to start with), who sees my posts, "I'm 18
// or older" and "I agree" to the community rules (readable here without
// leaving the form). Neither box can be skipped. Someone who joined under
// older rules comes here to agree to the new ones.
import { useId, useState, type FormEvent } from "react";
import { Navigate, useNavigate } from "@tanstack/react-router";
import { Dialog } from "../../components/Dialog.tsx";
import { useSession } from "../../hooks.tsx";
import { RulesText } from "./CommunityRules.tsx";
import { codeOf, useSocialActions, useSocialMe } from "./data.ts";
import { SocialGate, SocialSkeleton, Suspended } from "./Gate.tsx";
import { defaultDisplayName, errorKey, textLength, type SocialMe } from "./logic.ts";
import { useSocialT } from "./words.ts";

export default function JoinSocialScreen() {
  const { t } = useSocialT();
  const state = useSocialMe().state;
  return (
    <SocialGate need="access" skeleton={<SocialSkeleton title={t("join_title")} cards={1} />}>
      {(me) => (state === "on" ? <Navigate to="/community" replace /> : state === "suspended" ? <Suspended me={me} /> : <Join me={me} />)}
    </SocialGate>
  );
}

function Join({ me }: { me: SocialMe }) {
  const { t } = useSocialT();
  const id = useId();
  const session = useSession().data?.player;
  const navigate = useNavigate();
  const { join } = useSocialActions();
  const again = !!me.profile;
  const [name, setName] = useState<string | null>(null);
  const [visibility, setVisibility] = useState<"club" | "everyone">(me.profile?.visibility ?? "club");
  const [adult, setAdult] = useState(false);
  const [agree, setAgree] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [rules, setRules] = useState(false);
  const shownName = name ?? me.profile?.displayName ?? defaultDisplayName(session?.firstName ?? "", session?.lastName ?? "");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const displayName = shownName.trim();
    const missing = !displayName ? "err_name_required" : textLength(displayName) > me.limits.displayName ? "err_name_too_long" : !adult ? "err_adult_required" : !agree ? "err_rules_required" : null;
    if (missing) return setProblem(t(missing));
    setProblem(null);
    join.mutate(
      { displayName, visibility, adultConfirmed: adult, rulesVersion: me.rulesVersion },
      { onSuccess: () => void navigate({ to: "/community", replace: true }), onError: (err) => setProblem(t(errorKey(codeOf(err)))) },
    );
  };

  return (
    <section className="screen stack social" data-screen="nav_community" data-state="ready">
      <form className="card stack social-join" onSubmit={submit} noValidate>
        <h1 className="title">{t("join_title")}</h1>
        <p>{again ? t("join_again_intro") : t("join_intro")}</p>
        {!again && (
          <>
            <label className="field">
              <span>{t("join_name")}</span>
              <input value={shownName} onChange={(e) => setName(e.target.value)} autoComplete="nickname" aria-describedby={`${id}-name`} />
              <span className="field-hint muted small" id={`${id}-name`}>{t("join_name_hint", { n: me.limits.displayName })}</span>
            </label>
            <fieldset className="stack-tight">
              <legend>{t("join_who")}</legend>
              {(["club", "everyone"] as const).map((v) => (
                <label key={v} className="choice choice-card">
                  <input type="radio" name="visibility" value={v} checked={visibility === v} onChange={() => setVisibility(v)} />
                  <span className="row-text">
                    <span>{t(v === "club" ? "visibility_club" : "visibility_everyone")}</span>
                    <span className="muted small">{t(v === "club" ? "visibility_club_hint" : "visibility_everyone_hint")}</span>
                  </span>
                </label>
              ))}
            </fieldset>
          </>
        )}
        <label className="choice">
          <input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} />
          <span>{t("join_adult")}</span>
        </label>
        <div className="stack-tight">
          <button type="button" className="button button-quiet button-small social-rules-open" aria-haspopup="dialog" onClick={() => setRules(true)}>
            {t("join_read_rules")}
          </button>
          <label className="choice">
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
            <span>{t("join_agree")}</span>
          </label>
        </div>
        {problem && <p className="notice notice-error" role="alert">{problem}</p>}
        <div>
          <button type="submit" className="button button-primary" disabled={join.isPending}>
            {join.isPending ? t("joining") : again ? t("join_again_button") : t("join_button")}
          </button>
        </div>
      </form>
      {rules && (
        <Dialog label={t("rules_title")} onClose={() => setRules(false)} className="social-rules-dialog">
          <h2>{t("rules_title")}</h2>
          <RulesText headingLevel={3} safetyContact={me.safetyContact} />
          <div className="actions">
            <button type="button" className="button button-primary" onClick={() => { setAgree(true); setRules(false); }}>{t("join_agree")}</button>
            <button type="button" className="button" onClick={() => setRules(false)}>{t("close")}</button>
          </div>
        </Dialog>
      )}
    </section>
  );
}
