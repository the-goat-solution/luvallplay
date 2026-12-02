// Joining the club feed (/community/join), one screen and one button: the
// name others will see (first name and last initial to start with, changed
// right there), the community rules in short (their titles) with the full
// rules a tap away (over this screen, so what was typed stays), and "Agree
// and join", which says what it agrees to: 18 or older, and the rules. The
// full rules end with the same button, so reading them and agreeing is one
// step too. Who sees the posts starts as club members (changed later in the
// profile). Someone who joined under older rules comes here to agree to the
// new ones: the same screen without the name.
//
// The button's bar keeps to the bottom of what can be seen, above the tab bar
// or, while typing, above the on-screen keyboard (lib/keyboard-inset.ts), so it
// can always be reached.
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Navigate, useNavigate } from "@tanstack/react-router";
import { RULE_COUNT, type SocialKey } from "@luvallplay/i18n/social";
import { Dialog } from "../../components/Dialog.tsx";
import { useSession } from "../../hooks.tsx";
import { useKeyboardInset } from "../../lib/keyboard-inset.ts";
import { RulesText } from "./CommunityRules.tsx";
import { codeOf, useSocialActions, useSocialMe } from "./data.ts";
import { PageSkeleton } from "../../components/Skeleton.tsx";
import { SocialGate, Suspended } from "./Gate.tsx";
import { defaultDisplayName, errorKey, textLength, type SocialMe } from "./logic.ts";
import { useSocialT } from "./words.ts";

export default function JoinSocialScreen() {
  const state = useSocialMe().state;
  return (
    <SocialGate need="access" skeleton={<PageSkeleton />}>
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
  const formRef = useRef<HTMLFormElement>(null);
  useKeyboardInset(formRef);
  const again = !!me.profile;
  const nameRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState<string | null>(null);
  const [nameProblem, setNameProblem] = useState<SocialKey | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [rules, setRules] = useState(false);
  // "Agree and join" under the full rules: the rules close first (focus goes back to the screen), then it joins.
  const [joinAfterRules, setJoinAfterRules] = useState(false);
  const shownName = name ?? me.profile?.displayName ?? defaultDisplayName(session?.firstName ?? "", session?.lastName ?? "");

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    const displayName = shownName.trim();
    const wrong = !displayName ? "err_name_required" : textLength(displayName) > me.limits.displayName ? "err_name_too_long" : null;
    setNameProblem(wrong);
    setProblem(null);
    if (wrong) return nameRef.current?.focus();
    join.mutate(
      { displayName, visibility: me.profile?.visibility ?? "club", adultConfirmed: true, rulesVersion: me.rulesVersion },
      {
        onSuccess: () => void navigate({ to: "/community", replace: true }),
        onError: (err) => {
          const code = codeOf(err);
          // The name's own refusals are said under the name; anything else under the button.
          if (!again && (code === "name_required" || code === "name_too_long" || code === "not_allowed")) {
            setNameProblem(errorKey(code));
            nameRef.current?.focus();
          } else setProblem(t(errorKey(code)));
        },
      },
    );
  };
  useEffect(() => {
    if (!joinAfterRules || rules) return;
    setJoinAfterRules(false);
    submit();
  });
  const button = join.isPending ? t("joining") : again ? t("join_again_button") : t("join_agree_button");

  return (
    <section className="screen stack social" data-screen="nav_community" data-state="ready">
      <form ref={formRef} className="stack social-join" onSubmit={submit} noValidate aria-labelledby={`${id}-title`}>
        <div className="card stack">
          <h1 className="title" id={`${id}-title`}>{t("join_title")}</h1>
          <p>{again ? t("join_again_intro") : t("join_intro")}</p>
          {!again && (
            <label className="field">
              <span>{t("join_name")}</span>
              <input
                ref={nameRef}
                value={shownName}
                onChange={(e) => { setName(e.target.value); setNameProblem(null); }}
                autoComplete="nickname"
                enterKeyHint="go"
                aria-invalid={!!nameProblem || undefined}
                aria-describedby={`${id}-name${nameProblem ? ` ${id}-name-err` : ""}`}
              />
              <span className="field-hint muted small" id={`${id}-name`}>{t("join_name_seen", { n: me.limits.displayName })}</span>
              {nameProblem && <span className="small social-over" id={`${id}-name-err`}>{t(nameProblem)}</span>}
            </label>
          )}
        </div>
        <section className="card stack" aria-labelledby={`${id}-rules`}>
          <h2 id={`${id}-rules`}>{t("join_rules_short")}</h2>
          <ul className="social-rules-short">
            {Array.from({ length: RULE_COUNT }, (_, i) => <li key={i}>{t(`rule_${i + 1}_title` as SocialKey)}</li>)}
          </ul>
          <button type="button" className="button button-quiet button-small social-rules-open" aria-haspopup="dialog" onClick={() => setRules(true)}>
            {t("join_read_rules")}
          </button>
        </section>
        <div className="social-join-foot">
          <p className="small" id={`${id}-consent`}>{again ? t("join_again_consent") : t("join_consent")}</p>
          {problem && <p className="notice notice-error" role="alert">{problem}</p>}
          <button type="submit" className="button button-primary" aria-describedby={`${id}-consent`} disabled={join.isPending}>
            {button}
          </button>
        </div>
      </form>
      {rules && (
        <Dialog label={t("rules_title")} onClose={() => setRules(false)} className="social-rules-dialog">
          <h2>{t("rules_title")}</h2>
          <RulesText headingLevel={3} safetyContact={me.safetyContact} />
          <p className="small">{again ? t("join_again_consent") : t("join_consent")}</p>
          <div className="actions">
            <button type="button" className="button button-primary" onClick={() => { setJoinAfterRules(true); setRules(false); }}>{button}</button>
            <button type="button" className="button" onClick={() => setRules(false)}>{t("close")}</button>
          </div>
        </Dialog>
      )}
    </section>
  );
}
