// The community rules (/community/rules), in plain words with their version
// and date. The same text opens over the Join screen (RulesText), so
// reading them doesn't lose what was typed. Platform-wide: one set for
// every club (packages/i18n "social", version = core's COMMUNITY_RULES_VERSION).
// After the ten rules: how fast reports are looked at, what moderators do,
// how to ask again (the safety contact, SAFETY_CONTACT_EMAIL, when the
// server gives one), and what happens when the rules change.
import { Link } from "@tanstack/react-router";
import { RULE_COUNT, RULES_DATE, RULES_VERSION, type SocialKey } from "@luvallplay/i18n/social";
import { SocialGate, SocialSkeleton } from "./Gate.tsx";
import { useSocialT } from "./words.ts";

export function RulesText({ headingLevel = 2, safetyContact }: { headingLevel?: 2 | 3; safetyContact?: string | null }) {
  const { t, locale } = useSocialT();
  const date = new Date(`${RULES_DATE}T12:00:00Z`).toLocaleDateString(locale, { day: "numeric", month: "long", year: "numeric" });
  const H = headingLevel === 2 ? "h2" : "h3";
  return (
    <div className="stack social-rules">
      <p className="muted small">{t("rules_version", { version: RULES_VERSION, date })}</p>
      <p>{t("rules_intro")}</p>
      <ol className="social-rules-list">
        {Array.from({ length: RULE_COUNT }, (_, i) => (
          <li key={i}>
            <H className="social-rule-title">{t(`rule_${i + 1}_title` as SocialKey)}</H>
            <p>{t(`rule_${i + 1}` as SocialKey)}</p>
          </li>
        ))}
      </ol>
      <p>{t("rules_times")}</p>
      <p>{t("rules_enforce")}</p>
      <p>{safetyContact ? t("rules_appeal", { email: safetyContact }) : t("rules_appeal_plain")}</p>
      <p>{t("rules_changes")}</p>
    </div>
  );
}

export default function CommunityRulesScreen() {
  const { t } = useSocialT();
  return (
    <SocialGate need="access" skeleton={<SocialSkeleton title={t("rules_title")} cards={1} />}>
      {(me) => (
        <section className="screen stack social" data-screen="nav_community" data-state="ready">
          <Link to={me.profile ? "/community" : "/community/join"} className="back">{me.profile ? t("back_to_feed") : t("join_title")}</Link>
          <div className="card stack">
            <h1 className="title">{t("rules_title")}</h1>
            <RulesText safetyContact={me.safetyContact} />
          </div>
        </section>
      )}
    </SocialGate>
  );
}
