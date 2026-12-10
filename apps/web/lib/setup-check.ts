import { JWT } from "google-auth-library";
import { googleServiceAccount } from "./google-key.ts";
import { list } from "@vercel/blob";
import { getStripe } from "./stripe";
import { getSmsUsage, lookupRecaptchaSiteKey } from "./sms";
import { PUBLIC_BLOB_SETUP_HINT, publicBlobAuth } from "./public-blob";
import { getSiteUrl } from "./email-layout";
import { sql, unscopedPool } from "./database";
import journal from "@luvallplay/db/migrations/meta/_journal.json";
import { compareClubConfig } from "./club-config";
import { newestMigrationApplied } from "./migration-history";
import { cryptoCheckRows } from "./crypto-health";
import { getClubConfig } from "./club-config";
import { clubCutoverDeps, emailsStoppedReason, inspectCutover } from "./cutover-run";
import { defaultTenantSlug } from "./tenant-members";
import { moderationAlertCheck } from "./moderation/alerts.ts";
import { moderationAnywhere } from "./moderation/menu.ts";
import { clubHost } from "./onboarding/launch.ts";
import { BUILT_IN_CLUB } from "./tenant-settings.ts";

// Live checks behind Admin → Setup check: each piece the player accounts
// rely on, tested for real (no secrets are shown), with what to do if it
// isn't right. See docs/SETUP-player-accounts.md.

export type CheckStatus = "ok" | "warn" | "fail" | "off";
export type Check = { area: string; name: string; status: CheckStatus; detail: string; fix?: string };

const STRIPE_EVENTS = ["payment_intent.succeeded", "invoice.payment_succeeded", "customer.subscription.updated", "customer.subscription.deleted"];

const STAGE_NAMES = ["before the move", "invite", "redirect", "links", "closed"];

/** The address to set NEXT_PUBLIC_SITE_URL to: Three Wolves' own site, any other club's subdomain of the platform. */
export function siteAddressHint(slug: string, env: Record<string, string | undefined> = process.env): string {
  return slug === BUILT_IN_CLUB ? "https://threewolvesbadminton.org" : `https://${clubHost(slug, env)}`;
}

/**
 * The automatic cutover (lib/cutover-run.ts) as its daily job sees it today:
 * the stage, who decides it, the share of recently active members in the app,
 * and the next stage's day or what it waits for. Reads only.
 */
async function cutoverCheck(): Promise<Check> {
  const area = "App move";
  const name = "Members' pages → app";
  const { decision, pending, state } = await inspectCutover(clubCutoverDeps({ db: sql, clubSlug: defaultTenantSlug(), config: await getClubConfig(sql) }));
  const s = decision.share;
  const share = s.percent === null ? "no recently active members yet" : `${s.percent}% of ${s.active} recently active members use the app (${s.inApp}); stage 2 needs 60% of at least 10`;
  const who = { off: "off (PLAYER_APP_URL not set)", override: `set by hand (PLAYER_APP_STAGE=${decision.stage})`, hold: "frozen (PLAYER_APP_CUTOVER=hold)", auto: "automatic" }[decision.mode];
  const next = decision.next ? `Next: stage ${decision.next.stage} (${STAGE_NAMES[decision.next.stage]})${decision.next.earliest ? `, not before ${decision.next.earliest}` : ""}.` : "";
  const told = state.pagesMove ? ` Members were told My profile opens the app from ${state.pagesMove.date}.` : "";
  const emails = process.env.CUTOVER_EMAILS?.trim().toLowerCase() === "send" ? "Member emails: sent." : "Member emails: dry run (CUTOVER_EMAILS isn't \"send\").";
  const toGo = pending.invite || pending.pages_move ? ` Still to email: ${pending.invite} invitation(s), ${pending.pages_move} "pages move".` : "";
  const stopped = emailsStoppedReason(state.lastRun);
  if (stopped) {
    return {
      area,
      name,
      status: "warn",
      detail: `Member emails stopped: ${stopped}. Stage ${decision.stage} (${STAGE_NAMES[decision.stage]}), ${who}. ${share}.`,
      fix: "Fix the cause (EMAIL_FROM, RESEND_API_KEY, the email service); the job tries again each morning.",
    };
  }
  return {
    area,
    name,
    status: decision.mode === "off" ? "off" : decision.mode === "auto" ? "ok" : "warn",
    detail: `Stage ${decision.stage} (${STAGE_NAMES[decision.stage]}), ${who}. ${share}. ${next}${told} ${emails}${toGo}`.replace(/\s+/g, " ").trim(),
    ...(decision.waiting.length ? { fix: `Waiting: ${decision.waiting.join(" ")}` } : {}),
  };
}

async function safe(area: string, name: string, fn: () => Promise<Check>): Promise<Check> {
  try {
    return await fn();
  } catch (err) {
    return { area, name, status: "fail", detail: (err as Error).message.slice(0, 300) };
  }
}

export async function runSetupChecks(): Promise<Check[]> {
  const checks: Check[] = [];

  // --- Basics -------------------------------------------------------------
  checks.push(
    process.env.PLAYER_SESSION_SECRET
      ? { area: "Basics", name: "Sign-in secret", status: "ok", detail: "PLAYER_SESSION_SECRET is set." }
      : {
          area: "Basics",
          name: "Sign-in secret",
          status: "fail",
          detail: "Not set: sign-in codes can't be checked, so nobody can sign in.",
          fix: "Add PLAYER_SESSION_SECRET (any long random string) in Vercel → Settings → Environment Variables, then redeploy.",
        },
  );
  const site = getSiteUrl();
  checks.push(
    process.env.NEXT_PUBLIC_SITE_URL && !site.includes("localhost")
      ? { area: "Basics", name: "Site address in emails", status: "ok", detail: site }
      : { area: "Basics", name: "Site address in emails", status: "warn", detail: `Emails link to ${site}.`, fix: `Set NEXT_PUBLIC_SITE_URL to ${siteAddressHint(defaultTenantSlug())} (no trailing slash).` },
  );
  checks.push(
    await safe("Basics", "Database schema", async () => {
      // Tables come from the versioned migrations (db/migrations), never
      // from a page load. Compare the newest one applied with the newest in
      // this build.
      const latest = journal.entries[journal.entries.length - 1];
      const applied = await newestMigrationApplied(unscopedPool());
      if (applied === "unreadable") {
        return { area: "Basics", name: "Database schema", status: "warn", detail: "The app's database login isn't allowed to read the migration history, so this page can't tell.", fix: "Check from a terminal: npm run db:migrate -- --status (db/README.md)." };
      }
      if (applied === null) {
        return { area: "Basics", name: "Database schema", status: "warn", detail: "No migration history yet (the database predates versioned migrations).", fix: "Mark it as at the baseline: npm run db:migrate -- --baseline (see db/README.md)." };
      }
      if (applied < latest.when) {
        return { area: "Basics", name: "Database schema", status: "fail", detail: `Migrations waiting to run; this build expects ${latest.tag}.`, fix: "Run the pending migrations after their rehearsal (db/README.md, test plan §4.4)." };
      }
      return { area: "Basics", name: "Database schema", status: "ok", detail: `Up to date (${latest.tag}).` };
    }),
  );
  checks.push(
    await safe("Basics", "Club settings", async () => {
      // Phase 3 step 4: the settings stored for the club beside the values
      // built into the code (the shadow read).
      const r = await compareClubConfig(sql);
      const using = r.source === "database" ? "The stored settings are in use." : r.source === "shadow" ? "The built-in values are in use; the stored ones are compared on every read." : "The built-in values are in use.";
      if (!r.stored) return { area: "Basics", name: "Club settings", status: "warn", detail: `The club has no stored settings yet. ${using}`, fix: "Run the pending migrations (0003_tenants)." };
      if (r.problems.length) return { area: "Basics", name: "Club settings", status: "fail", detail: `Stored values that can't be used: ${r.problems.join("; ")}`.slice(0, 600), fix: "Correct the value in tenants or tenant_modules.settings; the built-in value is used for that field meanwhile." };
      if (r.differences.length) {
        return {
          area: "Basics",
          name: "Club settings",
          status: r.source === "database" ? "ok" : "warn",
          detail: `${r.differences.length} stored setting(s) differ from the built-in values: ${r.differences.join("; ")}. ${using}`.slice(0, 600),
          ...(r.source === "database" ? {} : { fix: "Expected only after a deliberate change to the stored settings. Otherwise make the two agree before switching CLUB_SETTINGS_SOURCE to database." }),
        };
      }
      return { area: "Basics", name: "Club settings", status: "ok", detail: `Stored settings match the built-in values. ${using}` };
    }),
  );
  checks.push(
    process.env.RESEND_API_KEY && process.env.EMAIL_FROM
      ? { area: "Basics", name: "Email (Resend)", status: "ok", detail: `Sign-in codes and notices are sent from ${process.env.EMAIL_FROM}.` }
      : { area: "Basics", name: "Email (Resend)", status: "fail", detail: "Sign-in codes can't be emailed.", fix: "Set RESEND_API_KEY and EMAIL_FROM (already used by the roster email)." },
  );
  checks.push(
    process.env.ALERT_ADMIN_EMAILS
      ? { area: "Basics", name: "Admin alert recipients", status: "ok", detail: process.env.ALERT_ADMIN_EMAILS }
      : { area: "Basics", name: "Admin alert recipients", status: "warn", detail: "Alerts go to the club inbox (CLUB_ROSTER_EMAIL).", fix: "Optional: set ALERT_ADMIN_EMAILS (comma-separated)." },
  );

  // --- Stripe ---------------------------------------------------------------
  if (!process.env.STRIPE_SECRET_KEY) {
    checks.push({ area: "Stripe", name: "Stripe", status: "fail", detail: "STRIPE_SECRET_KEY is missing." });
  } else {
    const live = process.env.STRIPE_SECRET_KEY.startsWith("sk_live");
    checks.push({ area: "Stripe", name: "Mode", status: live ? "ok" : "warn", detail: live ? "Live keys." : "Test keys: no real money moves." });
    checks.push(
      await safe("Stripe", "Customer portal (Update card)", async () => {
        const stripe = getStripe();
        const id = process.env.STRIPE_PORTAL_CONFIGURATION_ID;
        const config = id
          ? await stripe.billingPortal.configurations.retrieve(id)
          : (await stripe.billingPortal.configurations.list({ is_default: true, limit: 1 })).data[0];
        if (!config) {
          return {
            area: "Stripe",
            name: "Customer portal (Update card)",
            status: "fail",
            detail: "No customer portal settings saved yet, so “Update card” can't open.",
            fix: "Stripe Dashboard → Settings → Billing → Customer portal: turn on “Customers can update payment methods”, turn off cancellations and plan switching, then Save.",
          };
        }
        const problems: string[] = [];
        if (!config.features.payment_method_update.enabled) problems.push("payment method updates are off");
        if (config.features.subscription_cancel.enabled) problems.push("cancellations are on (players could skip the profile's cancel steps)");
        if (config.features.subscription_update.enabled) problems.push("plan switching is on (it would bypass change-at-renewal)");
        return problems.length
          ? { area: "Stripe", name: "Customer portal (Update card)", status: problems[0].startsWith("payment") ? "fail" : "warn", detail: `Portal settings: ${problems.join("; ")}.`, fix: "Stripe Dashboard → Settings → Billing → Customer portal: payment methods on, cancellations off, plan switching off. Save." }
          : { area: "Stripe", name: "Customer portal (Update card)", status: "ok", detail: "Players can update their card; cancelling stays in the profile." };
      }),
    );
    checks.push(
      await safe("Stripe", "Webhook events", async () => {
        const endpoints = await getStripe().webhookEndpoints.list({ limit: 100 });
        const ours = endpoints.data.filter((e) => e.url.includes("/api/stripe-webhook") && e.status === "enabled");
        if (ours.length === 0) {
          return { area: "Stripe", name: "Webhook events", status: "fail", detail: "No enabled webhook pointing at /api/stripe-webhook.", fix: `Stripe Dashboard → Developers → Webhooks → Add endpoint: ${site}/api/stripe-webhook with the events listed in the setup guide.` };
        }
        const events = new Set(ours.flatMap((e) => e.enabled_events));
        const missing = events.has("*") ? [] : STRIPE_EVENTS.filter((e) => !events.has(e));
        return missing.length
          ? { area: "Stripe", name: "Webhook events", status: "fail", detail: `Missing: ${missing.join(", ")}.`, fix: "Add those events to the /api/stripe-webhook endpoint in Stripe." }
          : { area: "Stripe", name: "Webhook events", status: "ok", detail: `${ours[0].url} receives all the events the site needs.` };
      }),
    );
  }

  // --- Photos ---------------------------------------------------------------
  const blobAuth = publicBlobAuth();
  checks.push(
    !blobAuth
      ? { area: "Photos", name: "Photo storage", status: "off", detail: "Photo sharing is switched off (players see “not set up yet”). Shop photo uploads need it too.", fix: PUBLIC_BLOB_SETUP_HINT }
      : await safe("Photos", "Photo storage", async () => {
          await list({ ...blobAuth, limit: 1 });
          const how = "token" in blobAuth ? "with PHOTO_BLOB_READ_WRITE_TOKEN" : "through the project connection (PHOTO_STORE_ID)";
          return { area: "Photos", name: "Photo storage", status: "ok", detail: `Connected to the photo Blob store ${how}. (It must be a Public store: a Private one fails on the first upload.)` };
        }),
  );
  checks.push(
    process.env.GOOGLE_VISION_ENABLED !== "1"
      ? { area: "Photos", name: "Safety check (SafeSearch)", status: "off", detail: "Off: every shared photo waits for an admin on Admin → Photos.", fix: "Enable the Cloud Vision API on the Google Cloud project and set GOOGLE_VISION_ENABLED=1 (setup guide, step 4)." }
      : await safe("Photos", "Safety check (SafeSearch)", async () => {
          const account = googleServiceAccount();
          if (!account.ok) return { area: "Photos", name: "Safety check (SafeSearch)", status: "fail", detail: account.problem, fix: "Paste the private_key value from the service account's JSON file, from -----BEGIN to -----END PRIVATE KEY----- (setup guide, step 4)." };
          const jwt = new JWT({ email: account.email, key: account.key, scopes: ["https://www.googleapis.com/auth/cloud-vision"] });
          // A 1×1 white PNG: proves the API is enabled and billing is attached.
          const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=";
          const res = await jwt.request<{ responses: { safeSearchAnnotation?: object; error?: { message: string } }[] }>({
            url: "https://vision.googleapis.com/v1/images:annotate",
            method: "POST",
            data: { requests: [{ image: { content: png }, features: [{ type: "SAFE_SEARCH_DETECTION" }] }] },
          });
          const r = res.data.responses?.[0];
          return r?.safeSearchAnnotation
            ? { area: "Photos", name: "Safety check (SafeSearch)", status: "ok", detail: "Google Cloud Vision answered. Photos are checked automatically." }
            : { area: "Photos", name: "Safety check (SafeSearch)", status: "fail", detail: r?.error?.message ?? "No answer from Vision." };
        }),
  );

  // --- SMS ------------------------------------------------------------------
  if (!process.env.FIREBASE_API_KEY) {
    checks.push({ area: "SMS", name: "Text-message codes", status: "off", detail: "Off: players sign in with email codes only.", fix: "Set up Firebase phone sign-in and FIREBASE_API_KEY (setup guide, step 5)." });
  } else {
    checks.push(
      await safe("SMS", "Firebase key and reCAPTCHA", async () => {
        const result = await lookupRecaptchaSiteKey();
        if (result.siteKey !== null) {
          return { area: "SMS", name: "Firebase key and reCAPTCHA", status: "ok", detail: "Google accepted the key and returned the reCAPTCHA site key." };
        }
        const r = result.reason.toLowerCase();
        const fix = r.includes("not valid") || r.includes("api_key_invalid")
          ? "The key in Vercel isn't a valid key. Copy the Web API Key again from Firebase → Project settings → General, update FIREBASE_API_KEY in Vercel, then redeploy."
          : r.includes("referer") || r.includes("referrer") || r.includes("ip address") || r.includes("android") || r.includes("ios")
            ? "The key has an application restriction. Google Cloud → APIs & Services → Credentials → the key → Application restrictions: None → Save (takes up to 5 minutes)."
            : r.includes("has not been used") || r.includes("disabled") || r.includes("service_disabled")
              ? "Enable the Identity Toolkit API: Google Cloud → APIs & Services → Library → “Identity Toolkit API” → Enable (on the same project as the key), wait a few minutes."
              : r.includes("blocked") || r.includes("api_key_service_blocked")
                ? "The key's API restrictions don't include Identity Toolkit. Credentials → the key → API restrictions → tick Identity Toolkit API → Save."
                : "Check the key (Firebase → Project settings → Web API Key), that Identity Toolkit API is allowed for it, and that Phone sign-in is enabled.";
        return { area: "SMS", name: "Firebase key and reCAPTCHA", status: "fail", detail: `Google said: ${result.reason}`, fix };
      }),
    );
    const usage = await getSmsUsage().catch(() => null);
    if (usage) {
      checks.push({
        area: "SMS",
        name: "Free-text cap",
        status: usage.switchedOn ? "ok" : "off",
        detail: `${usage.used} / ${usage.limit} texts in the last 24 hours${usage.switchedOn ? "" : " · switched off on Admin → Players"}.`,
      });
    }
  }

  // --- Cron -----------------------------------------------------------------
  checks.push(
    process.env.CRON_SECRET
      ? { area: "Basics", name: "Daily jobs", status: "ok", detail: "CRON_SECRET is set (shop reminders, releasing lapsed holds and webhook retries run with the daily reminders job)." }
      : { area: "Basics", name: "Daily jobs", status: "warn", detail: "CRON_SECRET isn't set.", fix: "Vercel sets it automatically for projects with cron jobs; check Settings → Environment Variables." },
  );

  // --- The members' move to the app (the sunset plan) ------------------------
  checks.push(await safe("App move", "Members' pages → app", cutoverCheck));

  // --- Moderation -----------------------------------------------------------
  // The moderators' emails (lib/moderation/alerts.ts) need three settings. Without them a report is filed and
  // nobody is told: red where Social or the Marketplace is on, a warning elsewhere.
  checks.push(moderationAlertCheck(moderationAnywhere()));

  // --- Encryption keys ------------------------------------------------------
  // One row per key list (lib/crypto-health.ts): its state and its key ids,
  // never a key. A list that isn't set is red: that purpose is unavailable.
  checks.push(...cryptoCheckRows());

  return checks;
}
