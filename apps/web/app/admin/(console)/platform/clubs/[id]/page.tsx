import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import {
  Badge,
  DataTable,
  Field,
  Notice,
  PageHeader,
  Section,
  SelectField,
  StatGrid,
  StatTile,
  Tabs,
  TextField,
  kit,
} from "@/components/admin/kit";
import { AdminLink } from "@/components/admin/AdminLink";
import { SubmitButton } from "@/components/admin/SubmitButton";
import adminStyles from "@/components/admin/admin.module.css";
import { formatNz } from "@/components/admin/ui";
import { adminText } from "@/lib/admin-lang";
import {
  ONBOARDING_COUNTRIES,
  ONBOARDING_SPORTS,
  PRESETS,
  allTimeZones,
  DEFAULT_COUNTRY,
  WEEKDAYS,
  chosenModules,
  countryOf,
  draftProblems,
  type Draft,
} from "@luvallplay/core/onboarding";
import { ot, type OnboardingKey } from "@luvallplay/i18n/onboarding";
import type { Lang, Vars } from "@luvallplay/i18n";
import { creationGate } from "@/lib/onboarding/gate";
import { getOnboarding, type Onboarding } from "@/lib/onboarding/store";
import { WIZARD_MODULES, createdClubState, platformDb } from "@/lib/onboarding/service";
import { clubHost, vercelScript } from "@/lib/onboarding/launch";
import { createClubAction, emailOwnerAction, saveClubAction, saveLookAction } from "../actions";
import { LookPicker } from "./LookPicker";
import { PlayerImport } from "./PlayerImport";
import s from "../onboarding.module.css";

// Platform → New clubs → one club: the four steps (lane O; design in
// docs/superpowers/plans/2026-12-02-club-onboarding.md). Each step saves
// when you go on or back; nothing of the club exists until Create.

export const dynamic = "force-dynamic";

type T = (key: OnboardingKey, vars?: Vars) => string;

export default async function NewClubPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ step?: string }> }) {
  const { id: rawId } = await params;
  const { step: rawStep } = await searchParams;
  const o = await getOnboarding(platformDb, Number(rawId));
  // An applicant's draft is theirs until they submit it (onboarding plan O-4).
  if (!o || o.status === "abandoned" || (o.source === "self_serve" && o.status === "draft")) notFound();
  const { lang } = await adminText();
  const t: T = (key, vars) => ot(lang, key, vars);
  const step = Math.min(Math.max(Number(rawStep) || 1, 1), 4);
  const href = (n: number) => `/admin/platform/clubs/${o.id}?step=${n}`;
  const readOnly = o.status !== "draft";
  const steps = [
    { key: "1", label: t("step_club"), href: href(1) },
    { key: "2", label: t("step_look"), href: href(2) },
    { key: "3", label: t("step_players"), href: href(3) },
    { key: "4", label: t("step_launch"), href: href(4) },
  ];
  return (
    <div className={adminStyles.page}>
      <PageHeader title={o.draft.club.name || t("untitled")} subtitle={t("subtitle")} actions={<AdminLink href="/admin/platform/clubs" className={kit.btnSecondary}>{t("title")}</AdminLink>}>
        <Tabs items={steps} current={String(step)} label={t("steps_label")} />
      </PageHeader>
      {readOnly && step < 3 && <Notice>{t("read_only")}</Notice>}
      {step === 1 && <ClubStep o={o} t={t} lang={lang} readOnly={readOnly} />}
      {step === 2 && <LookStep o={o} t={t} lang={lang} readOnly={readOnly} />}
      {step === 3 && <PlayersStep o={o} t={t} lang={lang} />}
      {step === 4 && <LaunchStep o={o} t={t} />}
    </div>
  );
}

function StepButtons({ t, back, readOnly, nextHref }: { t: T; back?: boolean; readOnly: boolean; nextHref: string }) {
  if (readOnly) {
    return (
      <div className={s.actions}>
        <AdminLink href={nextHref} className={kit.btn}>
          {t("continue")}
        </AdminLink>
      </div>
    );
  }
  // "Save and continue" comes first in the form, so Enter in a field goes on (the
  // first submit button is the form's default); the row shows it last.
  return (
    <div className={`${s.actions} ${s.stepButtons}`}>
      <SubmitButton className={kit.btn} loadingText={t("saving")}>
        {t("save_continue")}
      </SubmitButton>
      <button className={kit.btnSecondary} type="submit" name="go" value="stay">
        {t("save")}
      </button>
      {back && (
        <button className={kit.btnSecondary} type="submit" name="go" value="back">
          {t("back")}
        </button>
      )}
      <input type="hidden" name="go" value="next" />
    </div>
  );
}

// ── 1 Club ────────────────────────────────────────────────────────────────

function ClubStep({ o, t, lang, readOnly }: { o: Onboarding; t: T; lang: Lang; readOnly: boolean }) {
  const c = o.draft.club;
  const country = countryOf(c.country) ?? DEFAULT_COUNTRY;
  const names = new Intl.DisplayNames([lang], { type: "region" });
  const countryOptions = ONBOARDING_COUNTRIES.map((x) => ({ value: x.code, label: names.of(x.code) ?? x.code })).sort((a, b) => a.label.localeCompare(b.label, lang));
  // The club's own zone first (a saved one the runtime doesn't list stays pickable), then the world's.
  const zoneOptions = [...new Set([c.timezone, country.timezone, ...allTimeZones()])].map((z) => ({ value: z, label: z.replace(/_/g, " ") }));
  return (
    <form action={saveClubAction}>
      <input type="hidden" name="id" value={o.id} />
      <fieldset className={s.fieldset} disabled={readOnly}>
        <Section title={t("club_title")} id="club">
          <div className={s.grid}>
            <TextField label={t("f_name")} hint={t("f_name_hint")} name="name" defaultValue={c.name} required maxLength={80} autoComplete="off" />
            <TextField label={t("f_short")} hint={t("f_short_hint")} name="shortName" defaultValue={c.shortName} maxLength={40} autoComplete="off" />
            <TextField label={t("f_slug")} hint={t("f_slug_hint", { host: clubHost(c.slug || "your-club") })} name="slug" defaultValue={c.slug} maxLength={40} pattern="[a-z0-9]+(-[a-z0-9]+)*" autoComplete="off" />
            <SelectField label={t("f_sport")} name="sport" defaultValue={c.sport} options={ONBOARDING_SPORTS.map((x) => ({ value: x, label: t(`sport_${x}` as OnboardingKey) }))} />
            <SelectField label={t("f_country")} hint={t("f_country_hint", { code: country.currency })} name="country" defaultValue={c.country} options={countryOptions} />
            <SelectField label={t("f_timezone")} name="timezone" defaultValue={c.timezone} options={zoneOptions} />
            <TextField label={t("f_city")} name="city" defaultValue={c.city} maxLength={80} />
            <TextField label={t("f_contact")} hint={t("f_contact_hint")} name="contactEmail" type="email" defaultValue={c.contactEmail} maxLength={254} />
            <Field label={t("f_languages")}>
              <span className={s.checks}>
                {(["en", "vi"] as const).map((l) => (
                  <label key={l}>
                    <input type="checkbox" name="languages" value={l} defaultChecked={c.languages.includes(l)} /> {t(`lang_${l}`)}
                  </label>
                ))}
              </span>
            </Field>
          </div>
        </Section>
        <Section title={t("owner_title")} id="owner">
          <div className={s.grid}>
            <TextField label={t("f_owner_name")} name="ownerName" defaultValue={o.draft.owner.name} maxLength={80} autoComplete="off" />
            <TextField label={t("f_owner_email")} hint={t("f_owner_hint")} name="ownerEmail" type="email" defaultValue={o.draft.owner.email} required maxLength={254} autoComplete="off" />
          </div>
        </Section>
      </fieldset>
      <StepButtons t={t} readOnly={readOnly} nextHref={`/admin/platform/clubs/${o.id}?step=2`} />
    </form>
  );
}

// ── 2 Look & play ─────────────────────────────────────────────────────────

function LookStep({ o, t, lang, readOnly }: { o: Onboarding; t: T; lang: Lang; readOnly: boolean }) {
  const { look, setup } = o.draft;
  const rows = [...setup.playDays, ...Array.from({ length: Math.max(0, 4 - setup.playDays.length) }, () => null)].slice(0, 4);
  return (
    <form action={saveLookAction}>
      <input type="hidden" name="id" value={o.id} />
      <fieldset className={s.fieldset} disabled={readOnly}>
        <Section title={t("look_title")} id="look">
          <div className={s.grid}>
            <Field label={t("f_logo")} hint={t("f_logo_hint")}>
              <span className={s.actions}>
                {look.logoUrl && <img className={s.logo} src={look.logoUrl} alt={t("logo_current")} />}
                <input className={kit.input} type="file" name="logo" accept="image/png,image/jpeg,image/webp" />
              </span>
            </Field>
            {look.logoUrl && (
              <label className={s.inline}>
                <input type="checkbox" name="removeLogo" /> {t("logo_remove")}
              </label>
            )}
            <Field label={t("f_font")} hint={look.font ? t("font_current", { family: look.font.family }) : t("f_font_hint")}>
              <input className={kit.input} type="file" name="font" accept=".woff2,.woff,.ttf,.otf" />
            </Field>
            <TextField label={t("f_font_family")} name="fontFamily" defaultValue={look.font?.family ?? ""} maxLength={60} pattern="[A-Za-z0-9 \-]{1,60}" />
            {look.font && (
              <label className={s.inline}>
                <input type="checkbox" name="removeFont" /> {t("font_remove")}
              </label>
            )}
          </div>
          <LookPicker lang={lang} scheme={look.scheme} primary={look.primary} accent={look.accent} clubName={o.draft.club.shortName || o.draft.club.name} logoUrl={look.logoUrl} disabled={readOnly} />
        </Section>

        <Section title={t("run_title")} id="run">
          <p className={kit.sub}>{t("f_preset")}</p>
          <div className={s.presets}>
            {PRESETS.map((p) => (
              <label key={p} className={s.choice}>
                <input type="radio" name="preset" value={p} defaultChecked={setup.preset === p} />
                <span className={s.choiceText}>
                  <strong>{t(`preset_${p}` as OnboardingKey)}</strong>
                  <span className={kit.sub}>{t(`preset_${p}_d` as OnboardingKey)}</span>
                </span>
              </label>
            ))}
          </div>
          <p className={kit.sub}>{t("f_payment")}</p>
          <div className={s.presets}>
            {(["free", "offline"] as const).map((m) => (
              <label key={m} className={s.choice}>
                <input type="radio" name="paymentMode" value={m} defaultChecked={setup.paymentMode === m} />
                {t(m === "free" ? "pay_free" : "pay_offline")}
              </label>
            ))}
          </div>
          <p className={kit.sub}>{t("pay_cards_later")}</p>
          <label className={`${s.inline} ${s.text}`}>
            <input type="checkbox" name="memberships" defaultChecked={setup.memberships} /> {t("f_memberships")}
          </label>
          <span className={kit.sub}>{t("f_memberships_hint")}</span>
          <div className={s.grid}>
            <TextField label={t("f_bank_name")} hint={t("f_bank_hint")} name="bankAccountName" defaultValue={setup.bankAccountName} maxLength={80} autoComplete="off" />
            <TextField label={t("f_bank_number")} name="bankAccountNumber" defaultValue={setup.bankAccountNumber} maxLength={40} autoComplete="off" />
          </div>
        </Section>

        <Section title={t("play_title")} id="play">
          <p className={kit.sub}>{t("play_hint")}</p>
          <div className={s.dayRows}>
            {rows.map((p, i) => (
              <div key={i} className={s.dayRow}>
                <SelectField label={t("f_day")} name={`day${i}`} defaultValue={p?.day ?? ""} options={[{ value: "", label: t("day_none") }, ...WEEKDAYS.map((d) => ({ value: d, label: t(`day_${d}` as OnboardingKey) }))]} />
                <TextField label={t("f_start")} name={`start${i}`} type="time" defaultValue={p?.start ?? ""} />
                <TextField label={t("f_end")} name={`end${i}`} type="time" defaultValue={p?.end ?? ""} />
                <TextField label={t("f_venue")} name={`venue${i}`} defaultValue={p?.venue ?? ""} maxLength={120} />
                <TextField label={t("f_courts")} name={`courts${i}`} type="number" min={1} max={40} defaultValue={p?.courts ?? 2} />
              </div>
            ))}
          </div>
        </Section>
      </fieldset>
      <StepButtons t={t} back readOnly={readOnly} nextHref={`/admin/platform/clubs/${o.id}?step=3`} />
    </form>
  );
}

// ── 3 Players ─────────────────────────────────────────────────────────────

function PlayersStep({ o, t, lang }: { o: Onboarding; t: T; lang: Lang }) {
  const last = o.lastImport;
  return (
    <Section title={t("players_title")} id="players">
      <p className={kit.sub}>{t("players_hint")}</p>
      {last && <p className={kit.notice}>{t("last_import", { date: formatNz(last.at, true), accounts: last.newAccounts, joined: last.joined, memberships: last.memberships })}</p>}
      <PlayerImport
        id={o.id}
        lang={lang}
        clubName={o.draft.club.name}
        created={o.status === "created"}
        gateAllowed={creationGate().allowed}
        blockers={draftProblems(o.draft).map((p) => p.key as OnboardingKey)}
        launchHref={`/admin/platform/clubs/${o.id}?step=4`}
      />
      <div className={s.actions}>
        <AdminLink href={`/admin/platform/clubs/${o.id}?step=4`} className={kit.btnSecondary}>
          {t("skip_players")}
        </AdminLink>
      </div>
    </Section>
  );
}

// ── 4 Launch ──────────────────────────────────────────────────────────────

/** The settings the club's own Vercel project needs (design §2, Ruling R5). */
function projectSettings(d: Draft, t: T): { setting: string; value: string }[] {
  const host = clubHost(d.club.slug || "your-club");
  return [
    { setting: "TENANT_SLUG", value: d.club.slug },
    { setting: "CLUB_SETTINGS_SOURCE", value: "database" },
    { setting: "TENANT_SCOPE", value: "enforce" },
    { setting: "APP_DATABASE_URL, POSTGRES_URL", value: t("value_copy") },
    { setting: "NEXT_PUBLIC_SITE_URL", value: `https://${host}` },
    { setting: "REGION", value: countryOf(d.club.country)?.region ?? "syd" },
    { setting: "DEPLOYMENT_HOSTS", value: host },
    { setting: "CRON_SECRET", value: t("value_unset") },
  ];
}

async function LaunchStep({ o, t }: { o: Onboarding; t: T }) {
  const d = o.draft;
  const host = clubHost(d.club.slug || "your-club");
  const problems = draftProblems(d);
  const gate = creationGate();
  const created = o.status === "created";
  // A Create that stopped part way is pressed again to finish; a complete club has no button.
  const state = created && o.clubId ? await createdClubState(d.club.slug, o.clubId).catch(() => null) : null;
  const showCreate = !created || !state?.complete;
  // A waiting or declined application is approved or declined from the list, never created here.
  const application = o.source === "self_serve" && !created;
  const item = (children: ReactNode) => <li>{children}</li>;
  return (
    <>
      <Section title={t("summary_title")} id="summary">
        <StatGrid>
          <StatTile label={t("stat_status")} value={<Badge tone={created ? "good" : "default"}>{t(created ? "status_setup" : "status_not_created")}</Badge>} />
          <StatTile label={t("stat_modules")} value={chosenModules(d, WIZARD_MODULES).size} />
          <StatTile label={t("stat_play_days")} value={d.setup.playDays.length} />
          <StatTile label={t("stat_players")} value={state?.members ?? 0} />
        </StatGrid>
        {!gate.allowed && <Notice>{t("gate_off")}</Notice>}
        {problems.length > 0 && (
          <Notice tone="error">
            {t("fix_first")} {problems.map((p) => t(p.key as OnboardingKey)).join(" ")}
          </Notice>
        )}
        {application && <Notice>{o.status === "declined" ? `${t("status_declined")}: ${o.reviewNote ?? ""}` : t("err_is_application")}</Notice>}
        {showCreate && !application && (
        <form action={createClubAction} className={s.actions}>
          <input type="hidden" name="id" value={o.id} />
          <SubmitButton className={kit.btn} loadingText={t("saving")} disabled={!gate.allowed || problems.length > 0} confirmMessage={created ? undefined : t("create_confirm", { club: d.club.name })}>
            {t(created ? "finish_button" : "create_button")}
          </SubmitButton>
        </form>
        )}
      </Section>

      <Section title={t("checklist_title")} id="checklist">
        <ol className={s.checklist}>
          {item(
            <>
              {t("check_project")}
              <DataTable
                rows={projectSettings(d, t)}
                rowKey={(r) => r.setting}
                columns={[
                  { key: "s", label: t("col_setting"), render: (r) => <span className={s.code}>{r.setting}</span> },
                  { key: "v", label: t("col_value"), render: (r) => <span className={s.code}>{r.value}</span> },
                ]}
              />
            </>,
          )}
          {item(t("check_domain", { host, slug: d.club.slug || "your-club" }))}
          {item(t("check_crons"))}
          {item(
            <>
              {t("check_owner", { host })}
              <form action={emailOwnerAction} className={s.actions}>
                <input type="hidden" name="id" value={o.id} />
                <SubmitButton className={kit.btnSecondary} loadingText={t("saving")} disabled={!created} confirmMessage={t("owner_confirm", { email: d.owner.email, club: d.club.name })}>
                  {t("owner_button")}
                </SubmitButton>
              </form>
            </>,
          )}
          {item(t("check_welcome"))}
          {item(t("check_app", { host }))}
          {item(t("check_live"))}
        </ol>
        <h3 className={`${kit.panelTitle} ${s.scriptTitle}`}>{t("script_title")}</h3>
        <pre className={s.script}>{vercelScript(d)}</pre>
      </Section>
    </>
  );
}
