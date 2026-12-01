// Joining the Marketplace (/market/join), one screen: a Marketplace name
// (empty uses the club feed name, where the person has one), "I'm 18 or
// older" and "I agree" to the Marketplace rules (readable here without
// leaving the form). Neither box can be skipped. Someone who joined under
// older rules comes here to agree to the new ones. Then on to the page that
// sent them (?next=), else Browse.
import { useId, useState, type FormEvent } from "react";
import { Navigate, useNavigate, useSearch } from "@tanstack/react-router";
import { Dialog } from "../../components/Dialog.tsx";
import { MARKET_RULE_COUNT, type MarketKey } from "@luvallplay/i18n/market";
import { codeOf, useMarketActions, useMarketMe } from "./data.ts";
import { MarketGate, MarketSkeleton } from "./Gate.tsx";
import { errorKey, marketNext, textLength, type MarketMe } from "./logic.ts";
import { useMarketT, type MarketT } from "./words.ts";

export default function JoinMarketScreen() {
  const { t } = useMarketT();
  const state = useMarketMe().state;
  const { next } = marketNext(useSearch({ strict: false }) as Record<string, unknown>);
  return (
    <MarketGate need="access" skeleton={<MarketSkeleton title={t("join_title")} kind="card" />}>
      {(me) => (state === "on" ? <Navigate to={next ?? "/market"} replace /> : <Join me={me} next={next} />)}
    </MarketGate>
  );
}

/** The Marketplace rules, numbered, each with its title. */
export function RulesText({ t }: { t: MarketT }) {
  return (
    <ol className="market-rules">
      {Array.from({ length: MARKET_RULE_COUNT }, (_, i) => (
        <li key={i}>
          <h3 className="market-rule-title">{t(`rule_${i + 1}_title` as MarketKey)}</h3>
          <p>{t(`rule_${i + 1}` as MarketKey)}</p>
        </li>
      ))}
    </ol>
  );
}

function Join({ me, next }: { me: MarketMe; next?: string }) {
  const { t } = useMarketT();
  const id = useId();
  const navigate = useNavigate();
  const { join } = useMarketActions();
  const again = !!me.member;
  const [name, setName] = useState("");
  const [adult, setAdult] = useState(false);
  const [agree, setAgree] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [rules, setRules] = useState(false);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const displayName = name.trim();
    const missing = displayName && textLength(displayName) > me.limits.displayName ? "err_name_too_long" : !adult ? "err_adult_required" : !agree ? "err_rules_required" : null;
    if (missing) return setProblem(t(missing));
    setProblem(null);
    join.mutate(
      { adultConfirmed: adult, rulesVersion: me.rulesVersion, ...(displayName && !again ? { displayName } : {}) },
      { onSuccess: () => void navigate({ to: next ?? "/market", replace: true }), onError: (err) => setProblem(t(errorKey(codeOf(err)))) },
    );
  };

  return (
    <section className="screen stack market" data-screen="nav_market" data-state="ready">
      <form className="card stack market-join" onSubmit={submit} noValidate>
        <h1 className="title">{t("join_title")}</h1>
        <p>{again ? t("join_again_intro") : t("join_intro")}</p>
        {!again && (
          <label className="field">
            <span>{t("join_name")}</span>
            <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="nickname" aria-describedby={`${id}-name`} />
            <span className="field-hint muted small" id={`${id}-name`}>
              {t("join_name_hint", { n: me.limits.displayName })} {t("join_name_social")}
            </span>
          </label>
        )}
        <label className="choice">
          <input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} />
          <span>{t("join_adult")}</span>
        </label>
        <div className="stack-tight">
          <button type="button" className="button button-quiet button-small market-rules-open" aria-haspopup="dialog" onClick={() => setRules(true)}>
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
        <Dialog label={t("rules_title")} onClose={() => setRules(false)} className="market-rules-dialog">
          <h2>{t("rules_title")}</h2>
          <RulesText t={t} />
          <div className="actions">
            <button type="button" className="button button-primary" onClick={() => { setAgree(true); setRules(false); }}>{t("join_agree")}</button>
            <button type="button" className="button" onClick={() => setRules(false)}>{t("close")}</button>
          </div>
        </Dialog>
      )}
    </section>
  );
}
