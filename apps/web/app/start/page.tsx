import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { cookies } from "next/headers";
import Link from "next/link";
import { ONBOARDING_COUNTRIES, ONBOARDING_SPORTS, PRESETS, allTimeZones, countryOf, draftProblems, DEFAULT_COUNTRY, type Draft } from "@luvallplay/core/onboarding";
import { ot, isOnboardingKey, type OnboardingKey } from "@luvallplay/i18n/onboarding";
import { st, isStartKey, type StartKey } from "@luvallplay/i18n/start";
import type { Lang, Vars } from "@luvallplay/i18n";
import { getCurrentPlayer } from "@/lib/player-auth";
import { getApplicantOnboarding, RESERVED_SLUGS, type Onboarding } from "@/lib/onboarding/store";
import { platformDb } from "@/lib/onboarding/service";
import { clubHost } from "@/lib/onboarding/launch";
import { startGate } from "@/lib/onboarding/start";
import { LookPicker } from "@/app/admin/(console)/platform/clubs/[id]/LookPicker";
import p from "@/components/profile/profile.module.css";
import { Captcha, PendingButton } from "./StartClient";
import { START_EMAIL_COOKIE, startLang } from "./lang";
import {
  beginAction,
  changeEmailAction,
  saveClubAction,
  saveLookAction,
  sendCodeAction,
  setLangAction,
  signOutAction,
  submitAction,
  verifyCodeAction,
} from "./actions";
import s from "./start.module.css";

// The public "Start your club" pages (onboarding plan O-4, part 2), on the
// platform host. Closed (a neutral page, no form) unless selfServeGate says
// it is open. Sign in with an emailed code (no club is joined), then two
// steps (the club; its look and how it runs), then review and send. The
// applicant comes back here to edit their draft or see where it stands.

export const dynamic = "force-dynamic";

type T = (key: StartKey, vars?: Vars) => string;
type O = (key: OnboardingKey, vars?: Vars) => string;

export async function generateMetadata(): Promise<Metadata> {
  // Luvallplay's own words, never the host club's (the root layout's description and app title are the club's).
  const lang = await startLang();
  return { title: st(lang, "meta_title"), description: st(lang, "intro_lead"), robots: { index: false }, appleWebApp: { capable: true, title: st(lang, "brand") } };
}

export const viewport: Viewport = { themeColor: "#0a2a20", viewportFit: "cover" };

type Search = { step?: string; e?: string; m?: string; p?: string };

export default async function StartPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const lang = await startLang();
  const t: T = (key, vars) => st(lang, key, vars);
  const o: O = (key, vars) => ot(lang, key, vars);
  const dbReady = Boolean(process.env.POSTGRES_URL);
  const gate = dbReady ? await startGate({ db: platformDb, env: process.env }) : { allowed: false as const };
  const step = Math.min(Math.max(Number(sp.step) || 0, 0), 3);

  if (!gate.allowed) {
    return (
      <Frame lang={lang} t={t} step={step}>
        <h1 className={s.h1}>{t("closed_title")}</h1>
        <p className={s.lead}>{t("closed_body")}</p>
      </Frame>
    );
  }

  const player = await getCurrentPlayer();
  const messages = <Messages sp={sp} t={t} o={o} />;
  if (!player) {
    const pending = (await cookies()).get(START_EMAIL_COOKIE)?.value;
    return (
      <Frame lang={lang} t={t} step={step}>
        {pending ? <CodeForm t={t} email={pending} messages={messages} /> : <EmailForm t={t} messages={messages} />}
      </Frame>
    );
  }

  const email = player.email;
  const who = (
    <div className={s.who}>
      <span>{t("signed_in_as", { email })}</span>
      <form action={signOutAction}>
        <button type="submit" className={p.linkBtn}>
          {t("sign_out")}
        </button>
      </form>
    </div>
  );
  const app = await getApplicantOnboarding(platformDb, player.id);

  let body: ReactNode;
  if (!app) body = <Intro t={t} messages={messages} />;
  else if (app.status === "submitted") body = <Submitted t={t} app={app} email={email} lang={lang} />;
  else if (app.status === "declined") body = <Declined t={t} app={app} messages={messages} />;
  else if (app.status === "created") body = <Created t={t} app={app} email={email} />;
  else {
    const now = step || Math.min(Math.max(app.step, 1), 3);
    body = (
      <>
        <Steps t={t} now={now} reached={app.step} />
        {now === 1 && <ClubStep t={t} o={o} lang={lang} d={app.draft} email={email} messages={messages} problems={problemsOf(sp)} />}
        {now === 2 && <LookStep t={t} o={o} lang={lang} d={app.draft} messages={messages} />}
        {now === 3 && <ReviewStep t={t} o={o} lang={lang} d={app.draft} email={email} messages={messages} />}
      </>
    );
  }
  return (
    <Frame lang={lang} t={t} step={step}>
      {body}
      {who}
    </Frame>
  );
}

// ── The frame ─────────────────────────────────────────────────────────────

function Frame({ lang, t, step, children }: { lang: Lang; t: T; step: number; children: ReactNode }) {
  return (
    <main className={`${p.authPage} ${s.page}`} lang={lang}>
      <div className={s.brand}>{t("brand")}</div>
      <div className={`${p.authCard} ${s.card}`}>{children}</div>
      <form action={setLangAction} className={`${p.authFoot} ${s.langs}`} aria-label={t("lang_label")}>
        {step > 0 && <input type="hidden" name="step" value={step} />}
        {(["en", "vi"] as const).map((l) => (
          <button key={l} type="submit" name="lang" value={l} className={s.langBtn} aria-pressed={lang === l} lang={l}>
            {l.toUpperCase()}
          </button>
        ))}
      </form>
    </main>
  );
}

/** The problem keys the last save left in the address (known keys only). */
function problemsOf(sp: Search): OnboardingKey[] {
  return (sp.p ?? "").split(",").filter((k): k is OnboardingKey => isOnboardingKey(k));
}

/** The message the last action left in the address (?e= an error, ?m= a note, ?p= the problems), from known keys only. */
function Messages({ sp, t, o }: { sp: Search; t: T; o: O }) {
  const problems = problemsOf(sp);
  const error = sp.e && isStartKey(sp.e) ? sp.e : null;
  const note = sp.m && isStartKey(sp.m) ? sp.m : null;
  return (
    <>
      {error && (
        <div className={p.error} role="alert">
          {t(error)}
          {problems.length > 0 && (
            <ul className={s.problems}>
              {problems.map((k) => (
                <li key={k}>{o(k)}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      {!error && note && (
        <div className={p.success} role="status">
          {t(note)}
          {problems.length > 0 && ` ${problems.map((k) => o(k)).join(" ")}`}
        </div>
      )}
    </>
  );
}

// ── Signing in ────────────────────────────────────────────────────────────

function EmailForm({ t, messages }: { t: T; messages: ReactNode }) {
  return (
    <>
      <h1 className={s.h1}>{t("intro_title")}</h1>
      <p className={s.lead}>{t("intro_lead")}</p>
      {messages}
      <h2 className={s.section}>{t("signin_title")}</h2>
      <p className={`${p.hint} ${s.note}`}>{t("signin_lead")}</p>
      <form action={sendCodeAction}>
        <div className={p.field}>
          <label htmlFor="start-email">{t("f_email")}</label>
          <input id="start-email" className={p.input} type="email" name="email" required maxLength={254} autoComplete="email" inputMode="email" />
        </div>
        <PendingButton className={`${p.btn} ${p.primary} ${p.btnBlock}`} pendingText={t("submitting")}>
          {t("send_code")}
        </PendingButton>
      </form>
      <p className={p.hint} style={{ marginTop: 14 }}>
        {t("intro_free")}
      </p>
    </>
  );
}

function CodeForm({ t, email, messages }: { t: T; email: string; messages: ReactNode }) {
  return (
    <>
      <h1 className={s.h1}>{t("code_title")}</h1>
      <p className={s.lead}>{t("code_lead", { email })}</p>
      {messages}
      <form action={verifyCodeAction}>
        <div className={p.field}>
          <label htmlFor="start-code">{t("f_code")}</label>
          <input id="start-code" className={`${p.input} ${p.codeInput}`} name="code" required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} />
        </div>
        <PendingButton className={`${p.btn} ${p.primary} ${p.btnBlock}`} pendingText={t("submitting")}>
          {t("verify")}
        </PendingButton>
      </form>
      <form action={changeEmailAction} style={{ marginTop: 8, textAlign: "center" }}>
        <button type="submit" className={p.linkBtn}>
          {t("change_email")}
        </button>
      </form>
    </>
  );
}

// ── Where the application stands ──────────────────────────────────────────

function Intro({ t, messages }: { t: T; messages: ReactNode }) {
  return (
    <>
      <h1 className={s.h1}>{t("intro_title")}</h1>
      <p className={s.lead}>{t("intro_lead")}</p>
      {messages}
      <form action={beginAction}>
        <PendingButton className={`${p.btn} ${p.primary} ${p.btnBlock}`} pendingText={t("submitting")}>
          {t("start_button")}
        </PendingButton>
      </form>
      <p className={p.hint} style={{ marginTop: 14 }}>
        {t("intro_free")}
      </p>
    </>
  );
}

function Submitted({ t, app, email, lang }: { t: T; app: Onboarding; email: string; lang: Lang }) {
  const when = app.submittedAt ? new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeZone: app.draft.club.timezone }).format(new Date(app.submittedAt)) : null;
  return (
    <>
      <h1 className={s.h1}>{t("submitted_title")}</h1>
      <p className={s.lead}>{t("submitted_body", { club: app.draft.club.name, email })}</p>
      {when && <p className={p.hint}>{t("submitted_when", { date: when })}</p>}
    </>
  );
}

function Declined({ t, app, messages }: { t: T; app: Onboarding; messages: ReactNode }) {
  return (
    <>
      <h1 className={s.h1}>{t("declined_title")}</h1>
      <p className={s.lead}>{app.draft.club.name}</p>
      {app.reviewNote && (
        <>
          <p className={p.hint}>{t("declined_reason")}</p>
          <p className={s.reason}>{app.reviewNote}</p>
        </>
      )}
      {messages}
      <form action={beginAction}>
        <PendingButton className={`${p.btn} ${p.secondary} ${p.btnBlock}`} pendingText={t("submitting")}>
          {t("declined_again")}
        </PendingButton>
      </form>
    </>
  );
}

function Created({ t, app, email }: { t: T; app: Onboarding; email: string }) {
  const host = clubHost(app.draft.club.slug);
  return (
    <>
      <h1 className={s.h1}>{t("created_title")}</h1>
      <p className={s.lead}>{t("created_body", { club: app.draft.club.name, email })}</p>
      <a className={`${p.btn} ${p.primary} ${p.btnBlock}`} href={`https://${host}/login?next=%2Fadmin`}>
        {t("created_open")}
      </a>
    </>
  );
}

// ── The steps ─────────────────────────────────────────────────────────────

function Steps({ t, now, reached }: { t: T; now: number; reached: number }) {
  const items: [number, StartKey][] = [
    [1, "step_club"],
    [2, "step_look"],
    [3, "step_review"],
  ];
  return (
    <>
      <p className={s.stepOf}>{t("step_of", { n: now })}</p>
      <ol className={s.steps} aria-label={t("steps_label")}>
        {items.map(([n, key]) => (
          <li key={n}>
            <Link href={`/start?step=${n}`} className={`${s.stepLink} ${n === now ? s.stepNow : n <= reached ? s.stepDone : ""}`} aria-current={n === now ? "step" : undefined}>
              {t(key)}
            </Link>
          </li>
        ))}
      </ol>
    </>
  );
}

function Field({ id, label, hint, error, children }: { id: string; label: string; hint?: string; error?: string; children: ReactNode }) {
  return (
    <div className={p.field}>
      <label htmlFor={id}>{label}</label>
      {children}
      {error && (
        <span className={s.fieldError} id={`${id}-error`}>
          {error}
        </span>
      )}
      {hint && (
        <span className={p.hint} id={`${id}-hint`}>
          {hint}
        </span>
      )}
    </div>
  );
}

/** Save and continue first in the form (Enter goes on); Back shows after it. A hidden go=next answers for Enter. */
function StepButtons({ o, back }: { o: O; back: boolean }) {
  return (
    <div className={s.buttons}>
      <PendingButton className={`${p.btn} ${p.primary}`} pendingText={o("saving")}>
        {o("save_continue")}
      </PendingButton>
      {back && (
        <PendingButton className={`${p.btn} ${p.secondary}`} pendingText={o("saving")} name="go" value="back">
          {o("back")}
        </PendingButton>
      )}
      <input type="hidden" name="go" value="next" />
    </div>
  );
}

function ClubStep({ t, o, lang, d, email, messages, problems }: { t: T; o: O; lang: Lang; d: Draft; email: string; messages: ReactNode; problems: OnboardingKey[] }) {
  const c = d.club;
  const nameError = problems.find((k) => k === "err_name");
  const slugError = problems.find((k) => k.startsWith("err_slug"));
  const country = countryOf(c.country) ?? DEFAULT_COUNTRY;
  const names = new Intl.DisplayNames([lang], { type: "region" });
  const countries = ONBOARDING_COUNTRIES.map((x) => ({ value: x.code, label: names.of(x.code) ?? x.code })).sort((a, b) => a.label.localeCompare(b.label, lang));
  const zones = [...new Set([c.timezone, country.timezone, ...allTimeZones()])];
  return (
    <form action={saveClubAction}>
      <h1 className={s.h1}>{o("club_title")}</h1>
      <Field id="f-name" label={o("f_name")} hint={o("f_name_hint")} error={nameError && o(nameError)}>
        <input id="f-name" className={p.input} name="name" defaultValue={c.name} required maxLength={80} autoComplete="organization" aria-invalid={nameError ? true : undefined} aria-describedby={nameError ? "f-name-error f-name-hint" : "f-name-hint"} />
      </Field>
      <Field id="f-short" label={o("f_short")} hint={o("f_short_hint")}>
        <input id="f-short" className={p.input} name="shortName" defaultValue={c.shortName} maxLength={40} autoComplete="off" aria-describedby="f-short-hint" />
      </Field>
      <Field id="f-slug" label={o("f_slug")} hint={o("f_slug_hint", { host: clubHost(c.slug || "your-club") })} error={slugError && o(slugError)}>
        <input id="f-slug" className={p.input} name="slug" defaultValue={c.slug} maxLength={40} pattern="[a-z0-9]+(-[a-z0-9]+)*" autoComplete="off" autoCapitalize="none" spellCheck={false} aria-invalid={slugError ? true : undefined} aria-describedby={slugError ? "f-slug-error f-slug-hint" : "f-slug-hint"} />
      </Field>
      <Field id="f-sport" label={o("f_sport")}>
        <select id="f-sport" className={p.select} name="sport" defaultValue={c.sport}>
          {ONBOARDING_SPORTS.map((x) => (
            <option key={x} value={x}>
              {o(`sport_${x}` as OnboardingKey)}
            </option>
          ))}
        </select>
      </Field>
      <Field id="f-city" label={o("f_city")}>
        <input id="f-city" className={p.input} name="city" defaultValue={c.city} maxLength={80} autoComplete="address-level2" />
      </Field>
      <Field id="f-country" label={o("f_country")}>
        <select id="f-country" className={p.select} name="country" defaultValue={c.country}>
          {countries.map((x) => (
            <option key={x.value} value={x.value}>
              {x.label}
            </option>
          ))}
        </select>
      </Field>
      <Field id="f-tz" label={o("f_timezone")}>
        <select id="f-tz" className={p.select} name="timezone" defaultValue={c.timezone}>
          {zones.map((z) => (
            <option key={z} value={z}>
              {z.replace(/_/g, " ")}
            </option>
          ))}
        </select>
      </Field>
      <fieldset className={p.field} style={{ border: 0, padding: 0, margin: "0 0 14px" }}>
        <legend className={p.label}>{o("f_languages")}</legend>
        <div className={s.checks}>
          {(["en", "vi"] as const).map((l) => (
            <label key={l} className={s.check}>
              <input type="checkbox" name="languages" value={l} defaultChecked={c.languages.includes(l)} /> {o(`lang_${l}`)}
            </label>
          ))}
        </div>
      </fieldset>

      <h2 className={s.section}>{o("owner_title")}</h2>
      <Field id="f-owner" label={o("f_owner_name")}>
        <input id="f-owner" className={p.input} name="ownerName" defaultValue={d.owner.name} maxLength={80} autoComplete="name" />
      </Field>
      <Field id="f-owner-email" label={t("owner_email_label")} hint={t("owner_email_note")}>
        <input id="f-owner-email" className={p.input} value={email} readOnly aria-describedby="f-owner-email-hint" />
      </Field>
      {messages}
      <StepButtons o={o} back={false} />
    </form>
  );
}

function LookStep({ t, o, lang, d, messages }: { t: T; o: O; lang: Lang; d: Draft; messages: ReactNode }) {
  const { look, setup } = d;
  return (
    <form action={saveLookAction}>
      <h1 className={s.h1}>{o("look_title")}</h1>
      <p className={`${p.hint} ${s.note}`}>{t("look_lead")}</p>
      <div className={s.look}>
        <LookPicker lang={lang} scheme={look.scheme} primary={look.primary} accent={look.accent} clubName={d.club.shortName || d.club.name} logoUrl={null} disabled={false} />
      </div>

      <h2 className={s.section}>{o("run_title")}</h2>
      <p className={p.label}>{o("f_preset")}</p>
      <div className={s.choices} role="radiogroup" aria-label={o("f_preset")}>
        {PRESETS.map((x) => (
          <label key={x} className={s.choice}>
            <input type="radio" name="preset" value={x} defaultChecked={setup.preset === x} />
            <span className={s.choiceText}>
              <strong>{o(`preset_${x}` as OnboardingKey)}</strong>
              <span>{o(`preset_${x}_d` as OnboardingKey)}</span>
            </span>
          </label>
        ))}
      </div>
      <p className={p.label}>{o("f_payment")}</p>
      <div className={s.choices} role="radiogroup" aria-label={o("f_payment")}>
        {(["free", "offline"] as const).map((m) => (
          <label key={m} className={s.choice}>
            <input type="radio" name="paymentMode" value={m} defaultChecked={setup.paymentMode === m} />
            <span>{o(m === "free" ? "pay_free" : "pay_offline")}</span>
          </label>
        ))}
      </div>
      <p className={p.hint}>{o("pay_cards_later")}</p>
      {messages}
      <StepButtons o={o} back />
    </form>
  );
}

function ReviewStep({ t, o, lang, d, email, messages }: { t: T; o: O; lang: Lang; d: Draft; email: string; messages: ReactNode }) {
  const c = d.club;
  const names = new Intl.DisplayNames([lang], { type: "region" });
  const termsUrl = process.env.NEXT_PUBLIC_CLUB_TERMS_URL?.trim() || "/start/terms";
  // What the answers already show is missing (submit checks again, with the addresses taken).
  const known = draftProblems({ ...d, owner: { ...d.owner, email } }).map((x) => x.key as OnboardingKey);
  if (!known.some((k) => k.startsWith("err_slug")) && RESERVED_SLUGS.has(c.slug)) known.push("err_slug_reserved");
  const rows: [StartKey, string][] = [
    ["r_name", c.shortName && c.shortName !== c.name ? `${c.name} (${c.shortName})` : c.name || o("untitled")],
    ["r_address", clubHost(c.slug || "your-club")],
    ["r_sport", o(`sport_${c.sport}` as OnboardingKey)],
    ["r_place", [c.city, names.of(c.country) ?? c.country].filter(Boolean).join(", ")],
    ["r_timezone", c.timezone.replace(/_/g, " ")],
    ["r_languages", c.languages.map((l) => o(`lang_${l}`)).join(", ")],
    ["r_colours", d.look.scheme ? o(`scheme_${d.look.scheme}` as OnboardingKey) : `${o("own_colours")} ${d.look.primary} ${d.look.accent}`],
    ["r_preset", o(`preset_${d.setup.preset}` as OnboardingKey)],
    ["r_payment", o(d.setup.paymentMode === "free" ? "pay_free" : "pay_offline")],
    ["r_owner", [d.owner.name, email].filter(Boolean).join(", ")],
  ];
  return (
    <form action={submitAction}>
      <h1 className={s.h1}>{t("review_title")}</h1>
      <p className={s.lead}>{t("review_lead", { email })}</p>
      <dl className={s.summary}>
        {rows.map(([k, v]) => (
          <div key={k} style={{ display: "contents" }}>
            <dt>{t(k)}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      {known.length > 0 && (
        <div className={p.notice} role="status">
          {t("fix_first")}
          <ul className={s.problems}>
            {known.map((k) => (
              <li key={k}>{o(k)}</li>
            ))}
          </ul>
        </div>
      )}
      <div className={s.editRow}>
        <Link href="/start?step=1">
          {t("edit")}: {t("step_club")}
        </Link>
        <Link href="/start?step=2">
          {t("edit")}: {t("step_look")}
        </Link>
      </div>
      <label className={s.check}>
        <input type="checkbox" name="terms" required />
        <span>{t("terms_label")}</span>
      </label>
      {termsUrl && (
        <a className={s.textLink} href={termsUrl} target="_blank" rel="noreferrer">
          {t("terms_read")}
        </a>
      )}
      <Captcha />
      {messages}
      <div className={s.buttons}>
        <PendingButton className={`${p.btn} ${p.primary}`} pendingText={t("submitting")}>
          {t("submit")}
        </PendingButton>
      </div>
    </form>
  );
}
