// Joining the club feed (/community/join), one screen and one button: the
// name others will see (first name and last initial to start with, changed
// right there), the community rules in short (their titles) with the full
// rules a tap away (over this screen, so what was typed stays), and "Agree
// and join" under the statement of what it agrees to: 18 or older, and the
// rules. Agreeing always takes that labelled button (Enter in the name only
// checks the name). The full rules end with the same statement and button,
// so reading them and agreeing is one step too. Who sees the posts starts as
// club members (changed later in the profile).
//
// Someone who joined under older rules comes here to agree to the new ones:
// the same screen without the name, unless their name no longer passes
// today's check, which is then theirs to fix here. The rules sent are the ones
// this app shows (RULES_VERSION); if the server has newer ones, the person is
// asked to update the app to read them.
//
// The button's bar keeps to the bottom of what can be seen, above the tab bar
// or, while typing, above the on-screen keyboard (lib/keyboard-inset.ts), so it
// can always be reached, and the field being typed in is kept above the bar.
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Navigate, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { RULE_COUNT, RULES_VERSION, type SocialKey } from "@luvallplay/i18n/social";
import { Dialog } from "../../components/Dialog.tsx";
import { useSession } from "../../hooks.tsx";
import { useKeyboardInset } from "../../lib/keyboard-inset.ts";
import { RulesText } from "./CommunityRules.tsx";
import { codeOf, useSocialActions, useSocialMe } from "./data.ts";
import { PageSkeleton } from "../../components/Skeleton.tsx";
import { SocialGate, Suspended } from "./Gate.tsx";
import { defaultDisplayName, errorKey, nameProblem, type SocialMe } from "./logic.ts";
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
  const queryClient = useQueryClient();
  const { join, updateProfile } = useSocialActions();
  const formRef = useRef<HTMLFormElement>(null);
  useKeyboardInset(formRef);
  const again = !!me.profile;
  const nameRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState<string | null>(null);
  const shownName = name ?? me.profile?.displayName ?? defaultDisplayName(session?.firstName ?? "", session?.lastName ?? "");
  // Agreeing again keeps the name, unless it no longer passes today's check (or the server refuses it): then it shows.
  const [askName, setAskName] = useState(() => !again || nameProblem(shownName, me.limits.displayName) !== null);
  const [nameError, setNameError] = useState<SocialKey | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [rules, setRules] = useState(false);
  // "Agree and join" under the full rules: the rules close first (focus goes back to the screen), then it joins.
  const [joinAfterRules, setJoinAfterRules] = useState(false);

  /** The name as it is now: said under it (and focused) when it won't do. */
  const checkName = (focus: boolean): boolean => {
    const wrong = nameProblem(shownName, me.limits.displayName);
    setNameError(wrong);
    if (wrong && focus) {
      setAskName(true);
      requestAnimationFrame(() => nameRef.current?.focus());
    }
    return !wrong;
  };

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (join.isPending) return;
    setProblem(null);
    if (!checkName(true)) return;
    join.mutate(
      { displayName: shownName.trim(), visibility: me.profile?.visibility ?? "club", adultConfirmed: true, rulesVersion: RULES_VERSION },
      {
        onSuccess: async () => {
          // Agreeing again keeps the stored name (the server only checks the one sent): a name fixed here is saved too.
          const fixed = shownName.trim();
          if (again && fixed !== me.profile?.displayName) await updateProfile.mutateAsync({ displayName: fixed }).catch(() => undefined);
          void navigate({ to: "/community", replace: true });
        },
        onError: (err) => {
          const code = codeOf(err);
          if (code === "name_required" || code === "name_too_long" || code === "not_allowed") {
            // The name's own refusals are said under the name (shown now, if it was hidden).
            setAskName(true);
            setNameError(errorKey(code));
            requestAnimationFrame(() => nameRef.current?.focus());
          } else if (code === "rules_outdated") {
            // The server has newer rules than this app shows: what the person agreed to isn't what is in force.
            void queryClient.invalidateQueries({ queryKey: ["social"] });
            setProblem(t("err_rules_app_old"));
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
  const statement = again ? t("join_again_consent") : t("join_consent");

  return (
    <section className="screen stack social" data-screen="nav_community" data-state="ready">
      <form ref={formRef} className="stack social-join" onSubmit={submit} noValidate aria-labelledby={`${id}-title`}>
        <div className="card stack">
          <h1 className="title" id={`${id}-title`}>{t("join_title")}</h1>
          <p>{again ? t("join_again_intro") : t("join_intro")}</p>
          {askName && (
            <label className="field">
              <span>{t("join_name")}</span>
              <input
                ref={nameRef}
                value={shownName}
                onChange={(e) => { setName(e.target.value); setNameError(null); }}
                onKeyDown={(e) => {
                  // Done (or Enter) checks the name and puts the keyboard away; joining is the labelled button's alone.
                  if (e.key !== "Enter") return;
                  e.preventDefault();
                  if (checkName(false)) e.currentTarget.blur();
                }}
                autoComplete="nickname"
                enterKeyHint="done"
                aria-invalid={!!nameError || undefined}
                aria-describedby={`${id}-name${nameError ? ` ${id}-name-err` : ""}`}
              />
              <span className="field-hint muted small" id={`${id}-name`}>{t("join_name_seen", { n: me.limits.displayName })}</span>
              {nameError && <span className="small social-over" id={`${id}-name-err`} role="alert">{t(nameError)}</span>}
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
        <div className="social-join-foot" data-keyboard-bar="">
          <p className="small" id={`${id}-consent`}>{statement}</p>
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
          <p className="small" id={`${id}-consent-rules`}>{statement}</p>
          <div className="actions">
            <button type="button" className="button button-primary" aria-describedby={`${id}-consent-rules`} disabled={join.isPending} onClick={() => { setJoinAfterRules(true); setRules(false); }}>{button}</button>
            <button type="button" className="button" onClick={() => setRules(false)}>{t("close")}</button>
          </div>
        </Dialog>
      )}
    </section>
  );
}
