import { requireFreshAdminActor } from "@/lib/admin-step-up";
import { requireAdminActor } from "@/lib/admin-access";
import { clubClock } from "@/lib/club";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { AdminLink } from "@/components/admin/AdminLink";
import { SubmitButton } from "@/components/admin/SubmitButton";
import styles from "@/components/admin/finance/financials.module.css";
import { InfoDisclosure, Notice, PageHeader, Tabs } from "@/components/admin/kit";
import { getClubToday } from "@/lib/dates";
import {
  categoryLabel,
  centsToInputValue,
  formatCents,
  formatDateKey,
  isDateKey,
  isFinanceCategory,
  lastDayOfMonth,
  methodLabel,
} from "@/lib/finance";
import type { Suggestion } from "@/lib/bank-match";
import { MatchManyPanel } from "@/components/admin/finance/MatchManyPanel";
import { akahuConfigured, getAkahuSyncState, syncAkahu } from "@/lib/bank-akahu";
import { CsvImportError, parseBankCsv, parseMoneyToCents } from "@/lib/bank-csv";
import {
  BANK_STATUS_LABELS,
  MatchError,
  applyBankRule,
  autoMatchBankTransactions,
  deleteBankRule,
  getBankSuggestions,
  getEntriesByIds,
  markStripePayout,
  getBankTransaction,
  learnBankRule,
  listBankRules,
  matchBankLine,
  setBankRuleAuto,
  findMatchCandidates,
  getFundsSummary,
  insertBankTransactions,
  isBankStatus,
  listBankTransactions,
  listEntriesMissingFromBank,
  setBankTransactionStatus,
  setOpeningBalances,
  type BankStatus,
} from "@/lib/bank-db";
import { getStripeBalanceCents } from "@/lib/finance-stripe";
import { clubRoundAmount } from "@/lib/club-brand";
import { adminText } from "@/lib/admin-lang";
import { admin, at, type AdminKey } from "@luvallplay/i18n/admin";

type T = Awaited<ReturnType<typeof adminText>>["t"];

// A match reason is stored in English (data, like the automatic reasons: lib/bank-db.ts) and worded in the
// admin's language only when shown.
function matchReasonText(t: T, reason: string | null): string {
  if (!reason) return "";
  if (reason === at("en", "bank_reason_by_hand")) return t("bank_reason_by_hand");
  const n = /^Matched to (\d+) entr(?:y|ies) by hand$/.exec(reason);
  return n ? t(Number(n[1]) === 1 ? "bank_reason_n_one" : "bank_reason_n_many", { n: Number(n[1]) }) : reason;
}

// The ledger's category and payment-method names, and the bank line statuses, in the admin's language
// (the English words in lib/finance.ts and lib/bank-db.ts stay the fallback for anything not listed).
const catName = (t: T, v: string) => (`fin_cat_${v}` in admin.en ? t(`fin_cat_${v}` as AdminKey) : categoryLabel(v));
const methName = (t: T, v: string | null | undefined) => (v && `fin_method_${v}` in admin.en ? t(`fin_method_${v}` as AdminKey) : methodLabel(v));
const statusName = (t: T, s: string) => (`bank_status_${s}` in admin.en ? t(`bank_status_${s}` as AdminKey) : (BANK_STATUS_LABELS[s as BankStatus] ?? s));

export const dynamic = "force-dynamic";

const PAGE = "/admin/financials/bank";

type BankTab = "reconcile" | "missing" | "history" | "rules" | "setup";

// Each action comes back to the tab it was started from.
function back(params: Record<string, string>, tab: BankTab = "reconcile"): never {
  const qs = new URLSearchParams(tab === "reconcile" ? params : { tab, ...params });
  redirect(`${PAGE}?${qs.toString()}`);
}

async function saveOpening(formData: FormData) {
  "use server";
  await requireFreshAdminActor("/admin/financials/bank", "bank.opening_saved");
  const { t } = await adminText();
  const date = String(formData.get("date") ?? "");
  const bank = parseMoneyToCents(String(formData.get("bank") ?? ""));
  const cash = parseMoneyToCents(String(formData.get("cash") ?? "0") || "0");
  if (!isDateKey(date)) back({ financeError: t("bank_err_opening_date") }, "setup");
  if (bank === null) back({ financeError: t("bank_err_opening_bank") }, "setup");
  if (cash === null || cash < 0) back({ financeError: t("bank_err_opening_cash", { zero: clubRoundAmount(0) }) }, "setup");
  await setOpeningBalances({ date, bankCents: bank, cashCents: cash });
  revalidatePath(PAGE);
  back({ notice: t("bank_done_opening") }, "setup");
}

async function importCsv(formData: FormData) {
  "use server";
  await requireFreshAdminActor("/admin/financials/bank", "bank.csv_imported");
  const { t } = await adminText();
  const file = formData.get("statement");
  if (!(file instanceof File) || file.size === 0) back({ financeError: t("bank_err_csv_choose") }, "setup");
  if (file.size > 3 * 1024 * 1024) back({ financeError: t("bank_err_csv_big") }, "setup");
  let message: string;
  try {
    const rows = parseBankCsv(await file.text(), "ANZ (CSV import)");
    const { inserted, duplicates } = await insertBankTransactions("csv", rows);
    const matched = await autoMatchBankTransactions();
    message = `${t(inserted === 1 ? "bank_imported_one" : "bank_imported_many", { n: inserted })}${
      duplicates ? ` ${t("bank_imported_dupes", { n: duplicates })}` : ""
    }; ${t("bank_imported_matched", { n: matched })}`;
  } catch (err) {
    const msg =
      err instanceof CsvImportError ? err.message : err instanceof Error ? err.message : t("bank_err_import_failed");
    back({ financeError: t("bank_err_csv_failed", { error: msg }) }, "setup");
  }
  revalidatePath(PAGE);
  back({ notice: message }, "setup");
}

async function syncBank() {
  "use server";
  await requireAdminActor("/admin/financials/bank");
  const { t } = await adminText();
  let message: string;
  try {
    const r = await syncAkahu();
    message = t(r.inserted === 1 ? "bank_synced_one" : "bank_synced_many", { n: r.inserted, matched: r.matched });
  } catch (err) {
    back({ financeError: t("bank_err_sync", { error: err instanceof Error ? err.message : t("bank_unknown_error") }) }, "setup");
  }
  revalidatePath(PAGE);
  back({ notice: message }, "setup");
}

async function runAutoMatch() {
  "use server";
  await requireAdminActor("/admin/financials/bank");
  const matched = await autoMatchBankTransactions();
  revalidatePath(PAGE);
  const { t } = await adminText();
  back({ notice: matched ? t(matched === 1 ? "bank_auto_one" : "bank_auto_many", { n: matched }) : t("bank_auto_none") });
}

async function reconcile(formData: FormData) {
  "use server";
  await requireAdminActor("/admin/financials/bank");
  const { t } = await adminText();
  const id = Number(formData.get("id"));
  const choice = String(formData.get("choice") ?? "");
  if (!Number.isSafeInteger(id) || id <= 0) back({ financeError: t("bank_err_gone") });
  if (choice === "new") {
    redirect(`/admin/financials?fromBank=${id}`);
  }
  const entryId = choice.startsWith("entry:") ? Number(choice.slice(6)) : null;
  if (entryId === null && (!isBankStatus(choice) || choice === "matched" || choice === "unmatched")) {
    back({ financeError: t("bank_err_choose") });
  }
  let error: string | null = null;
  try {
    if (entryId !== null) {
      await matchBankLine(id, [entryId], { reason: at("en", "bank_reason_by_hand") });
    } else {
      const line = await getBankTransaction(id);
      await setBankTransactionStatus(id, choice as ClassifyStatus);
      // Remember the payee: next time it's suggested, or automatic once
      // the treasurer switches the rule on.
      if (line) await learnBankRule(line.description, line.amountCents, { action: "classify", status: choice as BankStatus });
    }
  } catch (err) {
    if (!(err instanceof MatchError)) throw err;
    error = err.message;
  }
  if (error) back({ financeError: error });
  revalidatePath(PAGE);
  back({ notice: t("bank_done_reconciled") });
}

// Accepts a smart suggestion: one entry, several entries that add up, or a
// learned bank rule.
async function acceptSuggestion(formData: FormData) {
  "use server";
  await requireAdminActor("/admin/financials/bank");
  const { t } = await adminText();
  const id = Number(formData.get("id"));
  const ruleId = Number(formData.get("ruleId"));
  const payoutId = String(formData.get("payoutId") ?? "");
  const status = String(formData.get("status") ?? "");
  const entryIds = formData.getAll("entryId").map(Number);
  const reason = String(formData.get("reason") ?? "").slice(0, 300) || null;
  let error: string | null = null;
  try {
    if (ruleId) await applyBankRule(id, ruleId);
    else if (payoutId) await markStripePayout(id, payoutId, { reason });
    else if (status === "cash_deposit" || status === "cash_withdrawal") {
      await setBankTransactionStatus(id, status);
    } else await matchBankLine(id, entryIds, { reason });
  } catch (err) {
    if (!(err instanceof MatchError)) throw err;
    error = err.message;
  }
  if (error) back({ financeError: error });
  revalidatePath(PAGE);
  back({
    notice: t(ruleId ? "bank_done_rule" : payoutId ? "bank_done_payout" : status ? "bank_done_reconciled" : "bank_done_matched"),
  });
}

async function matchMany(formData: FormData) {
  "use server";
  await requireAdminActor("/admin/financials/bank");
  const { t } = await adminText();
  const id = Number(formData.get("id"));
  const entryIds = formData.getAll("entryId").map(Number);
  const adjust = formData.get("adjust") === "1";
  const category = String(formData.get("adjustCategory") ?? "");
  const name = String(formData.get("adjustName") ?? "").trim().slice(0, 200);
  if (adjust && (!isFinanceCategory(category) || !name)) {
    back({ financeError: t("bank_err_adjust") });
  }
  let error: string | null = null;
  try {
    await matchBankLine(id, entryIds, {
      reason: at("en", entryIds.length === 1 ? "bank_reason_n_one" : "bank_reason_n_many", { n: entryIds.length }),
      adjustment: adjust ? { category, name } : null,
    });
  } catch (err) {
    if (!(err instanceof MatchError)) throw err;
    error = err.message;
  }
  if (error) back({ financeError: error });
  revalidatePath(PAGE);
  back({ notice: t(adjust ? "bank_done_matched_diff" : "bank_done_matched") });
}

async function updateRule(formData: FormData) {
  "use server";
  await requireFreshAdminActor("/admin/financials/bank", "bank.rule_updated");
  const { t } = await adminText();
  const id = Number(formData.get("ruleId"));
  const op = formData.get("op");
  if (Number.isSafeInteger(id) && id > 0) {
    if (op === "delete") await deleteBankRule(id);
    else await setBankRuleAuto(id, op === "auto-on");
  }
  revalidatePath(PAGE);
  back({
    notice: t(op === "delete" ? "bank_done_rule_deleted" : op === "auto-on" ? "bank_done_rule_auto" : "bank_done_rule_suggest"),
  }, "rules");
}

async function unreconcile(formData: FormData) {
  "use server";
  await requireAdminActor("/admin/financials/bank");
  const id = Number(formData.get("id"));
  if (Number.isSafeInteger(id) && id > 0) await setBankTransactionStatus(id, "unmatched");
  revalidatePath(PAGE);
  const { t } = await adminText();
  back({ notice: t("bank_done_unreconciled") }, "history");
}

function timeAgo(date: Date, t: T): string {
  const minutes = Math.round((Date.now() - date.getTime()) / 60000);
  if (minutes < 1) return t("fin_ago_now");
  if (minutes < 60) return t("fin_ago_min", { n: minutes });
  const hours = Math.round(minutes / 60);
  if (hours < 48) return t(hours === 1 ? "fin_ago_hour_one" : "fin_ago_hour_many", { n: hours });
  return t("fin_ago_day_many", { n: Math.round(hours / 24) });
}

function Money({ cents, signed }: { cents: number; signed?: boolean }) {
  return (
    <span className={`${styles.num} ${cents < 0 ? styles.amountOut : signed && cents > 0 ? styles.amountIn : ""}`}>
      {formatCents(cents, { signed })}
    </span>
  );
}

function FundCard({
  label,
  cents,
  note,
  total,
}: {
  label: string;
  cents: number | null;
  note: string;
  total?: boolean;
}) {
  return (
    <section className={`${styles.card} ${total ? styles.fundsTotal : ""}`}>
      <div className={styles.statLabel}>{label}</div>
      <div className={styles.statValue}>{cents === null ? "—" : formatCents(cents)}</div>
      <div className={styles.statCount}>{note}</div>
    </section>
  );
}

type ClassifyStatus = Exclude<BankStatus, "matched" | "unmatched">;

// Opens the ledger on the month an entry is dated in, scrolled to and
// highlighting that entry — entries from a bank line are dated on the bank
// line, often outside the ledger's default "This month".
function ledgerLink(entryId: number, date: string): string {
  const month = date.slice(0, 7);
  const qs = new URLSearchParams({
    preset: "custom",
    from: `${month}-01`,
    to: lastDayOfMonth(month),
    focus: String(entryId),
  });
  return `/admin/financials?${qs.toString()}#entry-${entryId}`;
}

function SuggestionBox({
  lineId,
  suggestion,
  entryInfo,
  lineAmount,
  t,
}: {
  t: T;
  lineId: number;
  suggestion: Suggestion;
  entryInfo: Map<number, { name: string; entryDate: string; amountCents: number; kind: string }>;
  lineAmount: number;
}) {
  let title: string;
  if (suggestion.kind === "payout") {
    title = t("bank_sug_payout", { amount: formatCents(lineAmount) });
  } else if (suggestion.kind === "classify") {
    title = t("bank_sug_mark", { status: statusName(t, suggestion.status) });
  } else if (suggestion.kind === "rule") {
    const r = suggestion.rule;
    title =
      r.action === "classify" && r.status
        ? t("bank_sug_mark", { status: statusName(t, r.status) })
        : t("bank_sug_record", { name: r.name ?? "", category: catName(t, r.category ?? ""), amount: formatCents(Math.abs(lineAmount)) });
  } else {
    const names = suggestion.entryIds.map((id) => entryInfo.get(id)?.name ?? t("bank_entry_n", { id }));
    const shown = names.slice(0, 3).join(" + ") + (names.length > 3 ? ` + ${t("bank_n_more", { n: names.length - 3 })}` : "");
    title = names.length === 1 ? t("bank_sug_match_one", { name: names[0] }) : t("bank_sug_match_many", { n: names.length, list: shown });
  }
  const confidence =
    suggestion.kind === "entries"
      ? suggestion.score >= 0.8
        ? t("bank_conf_high")
        : suggestion.score >= 0.6
          ? t("bank_conf_medium")
          : t("bank_conf_low")
      : suggestion.kind === "payout"
        ? t("bank_conf_high")
        : suggestion.kind === "classify"
          ? t("bank_conf_low")
          : t("bank_conf_rule");
  return (
    <form action={acceptSuggestion} className={styles.suggestion}>
      <input type="hidden" name="id" value={lineId} />
      <input type="hidden" name="reason" value={suggestion.reasons.join(" · ")} />
      {suggestion.kind === "rule" ? (
        <input type="hidden" name="ruleId" value={suggestion.rule.id} />
      ) : suggestion.kind === "payout" ? (
        <input type="hidden" name="payoutId" value={suggestion.payoutId} />
      ) : suggestion.kind === "classify" ? (
        <input type="hidden" name="status" value={suggestion.status} />
      ) : (
        suggestion.entryIds.map((id) => <input key={id} type="hidden" name="entryId" value={id} />)
      )}
      <span className={styles.confidence}>{confidence}</span>
      <span className={styles.suggestionTitle}>{t("bank_suggested", { title })}</span>
      <span className={styles.reasons}>{suggestion.reasons.join(" · ")}</span>
      <SubmitButton loadingText={t("bank_accepting")} className={styles.button}>
        {t("bank_accept")}
      </SubmitButton>
    </form>
  );
}

const CLASSIFY_FOR_CREDIT: ClassifyStatus[] = ["stripe_payout", "cash_deposit", "internal", "ignored"];
const CLASSIFY_FOR_DEBIT: ClassifyStatus[] = ["cash_withdrawal", "internal", "ignored"];

export default async function BankPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab: tabParam } = await searchParams;
  const { t } = await adminText();
  const tr = t; // `t` is also the name of a bank line in the loops below
  const tab: BankTab = (["missing", "history", "rules", "setup"] as const).find((t) => t === tabParam) ?? "reconcile";
  const header = (
    <PageHeader title={t("nav_bank")} subtitle={t("bank_subtitle")} />
  );

  if (!process.env.POSTGRES_URL) {
    return (
      <div className={styles.page}>
        {header}
        <p>{t("play_no_db")}</p>
      </div>
    );
  }

  const { dateKey: today } = getClubToday(new Date(), await clubClock());
  const stripeConfigured = Boolean(process.env.STRIPE_SECRET_KEY);
  const [funds, akahuState, stripeBalance] = await Promise.all([
    getFundsSummary(),
    akahuConfigured() ? getAkahuSyncState() : Promise.resolve(null),
    stripeConfigured ? getStripeBalanceCents().catch(() => null) : Promise.resolve(null),
  ]);
  const from = funds.opening?.date ?? null;
  const [unmatched, missing, recent] = await Promise.all([
    listBankTransactions({ status: "unmatched", from, limit: 150 }),
    listEntriesMissingFromBank(from),
    listBankTransactions({ reconciled: true, from, limit: 40 }),
  ]);
  const [candidates, suggestions, rules] = await Promise.all([
    Promise.all(unmatched.map((t) => findMatchCandidates(t.amountCents, t.date))),
    getBankSuggestions(),
    listBankRules(),
  ]);
  // Names of every entry a suggestion mentions (a cash deposit can cover
  // more takings than the candidate lists show).
  const suggestedIds = [...suggestions.values()].flatMap((s) => (s.kind === "entries" ? s.entryIds : []));
  const entryInfo = new Map(
    [...candidates.flat(), ...(await getEntriesByIds(suggestedIds))].map((c) => [c.id, c]),
  );

  // The bank figure to trust: the bank's own reported balance (Akahu /
  // webhook), else the running balance on the latest statement line, else
  // opening + every imported line.
  const bankActual =
    funds.bankReported?.cents ?? funds.latestStatementBalance?.cents ?? funds.bankComputedCents;
  const bankNote = funds.bankReported
    ? `${funds.bankReported.source} · ${timeAgo(new Date(funds.bankReported.asOf), t)}`
    : funds.latestStatementBalance
      ? t("bank_note_statement", { date: formatDateKey(funds.latestStatementBalance.date) })
      : funds.opening
        ? t("bank_note_opening_plus")
        : t("bank_note_set_opening");
  const reportedForCheck = funds.bankReported?.cents ?? funds.latestStatementBalance?.cents ?? null;
  const difference =
    reportedForCheck !== null && funds.bankComputedCents !== null
      ? reportedForCheck - funds.bankComputedCents
      : null;
  const total =
    bankActual !== null ? bankActual + (stripeBalance ?? 0) + (funds.cashOnHandCents ?? 0) : null;

  const host = (await headers()).get("host") ?? "your-domain";
  const proto = host.startsWith("localhost") ? "http" : "https";
  const webhookUrl = `${proto}://${host}/api/bank/webhook`;

  return (
    <div className={styles.page}>
      {header}

      <div className={styles.fundsGrid}>
        <FundCard label={t("bank_fund_bank")} cents={bankActual} note={bankNote} />
        <FundCard
          label={t("bank_fund_stripe")}
          cents={stripeBalance}
          note={stripeConfigured ? t("bank_fund_stripe_note") : t("bank_fund_stripe_off")}
        />
        <FundCard
          label={t("bank_fund_cash")}
          cents={funds.cashOnHandCents}
          note={funds.opening ? t("bank_fund_cash_note") : t("bank_fund_cash_set")}
        />
        <FundCard label={t("bank_fund_total")} cents={total} note={t("bank_as_of", { date: formatDateKey(today) })} total />
      </div>

      {funds.opening ? (
        difference === null ? null : difference === 0 ? (
          <div className={styles.checkOk}>
            {t("bank_check_ok", { n: funds.bankLines, amount: formatCents(funds.bankComputedCents!) })}
          </div>
        ) : (
          <div className={styles.checkWarn}>
            {t("bank_check_warn", { reported: formatCents(reportedForCheck!), computed: formatCents(funds.bankComputedCents!), diff: formatCents(difference, { signed: true }) })}
          </div>
        )
      ) : null}

      {funds.opening ? (
        <div className={funds.unreconciledLines ? styles.checkWarn : styles.checkOk}>
          {funds.unreconciledLines
            ? t("bank_unreconciled", { n: funds.unreconciledLines, total: funds.bankLines, date: formatDateKey(funds.opening.date), amount: formatCents(funds.unreconciledCents) })
            : t("bank_all_reconciled", { total: funds.bankLines, date: formatDateKey(funds.opening.date) })}
        </div>
      ) : null}

      {!funds.opening && tab !== "setup" ? (
        <Notice>
          {t("bank_start_a")}<a href={`${PAGE}?tab=setup`}>{t("bank_tab_setup")}</a>{t("bank_start_b")}
        </Notice>
      ) : null}

      <Tabs
        label={t("nav_bank")}
        current={tab}
        items={[
          { key: "reconcile", label: t("bank_tab_reconcile"), href: PAGE, count: unmatched.length },
          { key: "missing", label: t("bank_tab_missing"), href: `${PAGE}?tab=missing`, count: missing.length },
          { key: "history", label: t("bank_tab_history"), href: `${PAGE}?tab=history` },
          { key: "rules", label: t("bank_tab_rules"), href: `${PAGE}?tab=rules`, count: rules.length },
          { key: "setup", label: t("bank_tab_setup"), href: `${PAGE}?tab=setup` },
        ]}
      />

      {tab === "setup" && (
      <>
      <h2 className={styles.sectionTitle}>
        {t("bank_opening_title")}
        <span className={styles.sectionCount}>
          {funds.opening
            ? t("bank_opening_set", { bank: formatCents(funds.opening.bankCents), cash: formatCents(funds.opening.cashCents), date: formatDateKey(funds.opening.date) })
            : t("bank_opening_unset")}
        </span>
      </h2>
      <form action={saveOpening} className={`${styles.card} ${styles.inlineForm}`}>
        <label className={styles.field}>
          <span className={styles.label}>{t("bank_f_start")}</span>
          <input
            type="date"
            name="date"
            required
            className={styles.input}
            defaultValue={funds.opening?.date ?? `${Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) >= 4 ? 0 : 1)}-04-01`}
          />
        </label>
        <label className={styles.field}>
          <span className={styles.label}>{t("bank_f_bank")}</span>
          <input
            name="bank"
            required
            inputMode="decimal"
            placeholder="0.00"
            className={`${styles.input} ${styles.num}`}
            defaultValue={
              funds.opening
                ? `${funds.opening.bankCents < 0 ? "-" : ""}${centsToInputValue(Math.abs(funds.opening.bankCents))}`
                : ""
            }
          />
        </label>
        <label className={styles.field}>
          <span className={styles.label}>{t("bank_f_cash")}</span>
          <input
            name="cash"
            inputMode="decimal"
            placeholder="0.00"
            className={`${styles.input} ${styles.num}`}
            defaultValue={funds.opening ? centsToInputValue(funds.opening.cashCents) : ""}
          />
        </label>
        <SubmitButton className={styles.buttonPrimary} loadingText={t("common_saving")}>{t("bank_save_opening")}</SubmitButton>
        <span className={styles.hint} style={{ flexBasis: "100%" }}>
          {t("bank_opening_hint")}
        </span>
      </form>

      <h2 className={styles.sectionTitle}>{t("bank_feed")}</h2>
      <div className={styles.setupGrid}>
        <section className={styles.setupCard}>
          <h3>
            {t("bank_akahu")}{" "}
            <span className={`${styles.statusPill} ${akahuConfigured() ? styles.statusOn : ""}`}>
              {akahuConfigured() ? t("bank_connected") : t("bank_not_set_up")}
            </span>
          </h3>
          {akahuConfigured() ? (
            <>
              <span className={styles.hint}>
                {akahuState?.lastFinishedAt ? t("bank_last_synced", { ago: timeAgo(akahuState.lastFinishedAt, t) }) : t("bank_not_synced")}
                {" · "}{t("bank_syncs_nightly")}
              </span>
              {akahuState?.lastError ? <span className={styles.hint}>{t("bank_last_error", { error: akahuState.lastError })}</span> : null}
              <form action={syncBank}>
                <SubmitButton loadingText={t("fin_syncing")} className={styles.button}>
                  {t("bank_sync_now")}
                </SubmitButton>
              </form>
            </>
          ) : (
            <>
              <span className={styles.hint}>{t("bank_akahu_blurb")}</span>
              <InfoDisclosure summary={t("bank_tech")}>
                <p>
                  {t("bank_akahu_tech_a")} <code>AKAHU_APP_TOKEN</code> {t("bank_and")}{" "}
                  <code>AKAHU_USER_TOKEN</code> {t("bank_akahu_tech_b")}
                </p>
              </InfoDisclosure>
            </>
          )}
        </section>

        <section className={styles.setupCard}>
          <h3>{t("bank_csv_title")}</h3>
          <span className={styles.hint}>
            {t("bank_csv_hint")}
          </span>
          <form action={importCsv} className={styles.inlineForm}>
            <input type="file" name="statement" accept=".csv,text/csv" required />
            <SubmitButton loadingText={t("bank_importing")} className={styles.button}>
              {t("bank_import")}
            </SubmitButton>
          </form>
        </section>

        <section className={styles.setupCard}>
          <h3>
            {t("bank_webhook")}{" "}
            <span className={`${styles.statusPill} ${process.env.BANK_WEBHOOK_SECRET ? styles.statusOn : ""}`}>
              {process.env.BANK_WEBHOOK_SECRET ? t("bank_ready") : t("bank_not_set_up")}
            </span>
          </h3>
          <span className={styles.hint}>
            {t("bank_webhook_hint")}
          </span>
          <div className={styles.code}>POST {webhookUrl}</div>
          {!process.env.BANK_WEBHOOK_SECRET ? (
            <InfoDisclosure summary={t("bank_tech")}>
              <p>
                {t("bank_webhook_tech_a")} <code>BANK_WEBHOOK_SECRET</code> {t("bank_webhook_tech_b")}
              </p>
            </InfoDisclosure>
          ) : null}
        </section>
      </div>

      </>
      )}

      {tab === "reconcile" && (
      <>
      <h2 className={styles.sectionTitle}>
        {t("bank_tab_reconcile")}
        <span className={styles.sectionCount}>
          {t(unmatched.length === 1 ? "bank_lines_one" : "bank_lines_many", { n: unmatched.length })}
          {from ? ` ${t("bank_since", { date: formatDateKey(from) })}` : ""}
        </span>
        <form action={runAutoMatch} style={{ marginLeft: "auto" }}>
          <SubmitButton loadingText={t("matchmany_matching")} className={styles.buttonGhost}>
            {t("bank_auto_again")}
          </SubmitButton>
        </form>
      </h2>
      <div className={styles.tableWrap}>
        <table className={`${styles.table} ${styles.stackTable}`}>
          <thead>
            <tr>
              <th>{t("fin_sort_date")}</th>
              <th>{t("bank_col_desc")}</th>
              <th className={styles.right}>{t("fin_sort_amount")}</th>
              <th className={styles.right}>{t("bank_col_reconcile_as")}</th>
            </tr>
          </thead>
          <tbody>
            {unmatched.length === 0 ? (
              <tr>
                <td colSpan={4} className={styles.empty}>
                  {funds.bankLines === 0 ? t("bank_none_lines") : t("bank_nothing_to_reconcile")}
                </td>
              </tr>
            ) : (
              unmatched.map((t, i) => {
                const options = candidates[i];
                const statuses = t.amountCents > 0 ? CLASSIFY_FOR_CREDIT : CLASSIFY_FOR_DEBIT;
                const singles = options.filter((o) => o.kind === (t.amountCents > 0 ? "received" : "spent"));
                const suggestion = suggestions.get(t.id) ?? null;
                return (
                  <tr key={t.id}>
                    <td className={styles.num}>{formatDateKey(t.date)}</td>
                    <td>
                      <div className={styles.entryName}>{t.description}</div>
                      {t.reference ? <div className={styles.entryNotes}>{t.reference}</div> : null}
                      {suggestion ? (
                        <SuggestionBox
                          lineId={t.id}
                          suggestion={suggestion}
                          entryInfo={entryInfo}
                          lineAmount={t.amountCents}
                          t={tr}
                        />
                      ) : null}
                    </td>
                    <td className={`${styles.right}`}>
                      <Money cents={t.amountCents} signed />
                    </td>
                    <td>
                      <form action={reconcile} className={styles.reconcileForm}>
                        <input type="hidden" name="id" value={t.id} />
                        <select
                          name="choice"
                          className={styles.select}
                          defaultValue="new"
                        >
                          <option value="new">
                            {tr(t.amountCents > 0 ? "bank_record_income" : "bank_record_expense")}
                          </option>
                          {singles.length ? (
                            <optgroup label={tr("bank_opt_match")}>
                              {singles.slice(0, 10).map((o) => (
                                <option key={o.id} value={`entry:${o.id}`} disabled={!o.exact}>
                                  {formatDateKey(o.entryDate)} · {o.name} · {formatCents(o.amountCents)}
                                  {o.exact ? "" : ` ${tr("bank_diff_amount")}`}
                                </option>
                              ))}
                            </optgroup>
                          ) : null}
                          <optgroup label={tr("bank_opt_not_income")}>
                            {statuses.map((s) => (
                              <option key={s} value={s}>
                                {statusName(tr, s)}
                              </option>
                            ))}
                          </optgroup>
                        </select>
                        <SubmitButton loadingText={tr("common_saving")} className={styles.button}>
                          {tr("common_save")}
                        </SubmitButton>
                      </form>
                      <div style={{ textAlign: "right" }}>
                        <MatchManyPanel
                          bankTxnId={t.id}
                          bankAmountCents={t.amountCents}
                          description={t.description}
                          candidates={options.map((o) => ({
                            id: o.id,
                            name: o.name,
                            date: o.entryDate,
                            signedCents: o.kind === "received" ? o.amountCents : -o.amountCents,
                            exact: o.exact,
                            method: o.method,
                          }))}
                          preselected={
                            suggestion?.kind === "entries"
                              ? suggestion.entryIds.filter((id) => options.some((o) => o.id === id))
                              : []
                          }
                          action={matchMany}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      <p className={styles.hint} style={{ marginTop: 8 }}>
        {t("bank_reconcile_hint")}
      </p>

      </>
      )}

      {tab === "missing" && (
      <>
      <h2 className={styles.sectionTitle}>
        {t("bank_missing_title")}
        <span className={styles.sectionCount}>
          {t(missing.length === 1 ? "bank_missing_one" : "bank_missing_many", { n: missing.length })}
        </span>
      </h2>
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>{t("fin_sort_date")}</th>
              <th>{t("fin_col_name")}</th>
              <th>{t("fin_col_category")}</th>
              <th className={styles.right}>{t("fin_sort_amount")}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {missing.length === 0 ? (
              <tr>
                <td colSpan={5} className={styles.empty}>
                  {t("bank_missing_none")}
                </td>
              </tr>
            ) : (
              missing.map((e) => (
                <tr key={e.id}>
                  <td className={styles.num}>{formatDateKey(e.entryDate)}</td>
                  <td className={styles.entryName}>{e.name}</td>
                  <td>
                    {catName(t, e.category)}
                    <span className={styles.method}>{methName(t, e.method)}</span>
                  </td>
                  <td className={styles.right}>
                    <Money cents={e.kind === "received" ? e.amountCents : -e.amountCents} signed />
                  </td>
                  <td className={styles.right}>
                    <AdminLink className={styles.actionLink} href={`/admin/financials?preset=all&edit=${e.id}`}>
                      {t("common_edit")}
                    </AdminLink>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <p className={styles.hint} style={{ marginTop: 8 }}>
        {t("bank_missing_hint")}
      </p>

      </>
      )}

      {tab === "history" && (
      <>
      <h2 className={styles.sectionTitle}>
        {t("bank_recent")} <span className={styles.sectionCount}>{t("bank_latest", { n: recent.length })}</span>
      </h2>
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>{t("fin_sort_date")}</th>
              <th>{t("bank_col_desc")}</th>
              <th className={styles.right}>{t("fin_sort_amount")}</th>
              <th>{t("bank_col_reconciled_as")}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {recent.length === 0 ? (
              <tr>
                <td colSpan={5} className={styles.empty}>
                  {t("bank_none_reconciled")}
                </td>
              </tr>
            ) : (
              recent.map((t) => (
                <tr key={t.id}>
                  <td className={styles.num}>{formatDateKey(t.date)}</td>
                  <td>{t.description}</td>
                  <td className={styles.right}>
                    <Money cents={t.amountCents} signed />
                  </td>
                  <td>
                    {t.status === "matched" && t.entries.length ? (
                      t.entries.map((e) => (
                        <div key={e.id}>
                          ↔{" "}
                          <AdminLink className={styles.sortLink} href={ledgerLink(e.id, e.date)}>
                            {e.name}
                          </AdminLink>{" "}
                          <span className={styles.hint}>({formatDateKey(e.date)})</span>
                        </div>
                      ))
                    ) : (
                      statusName(tr, t.status)
                    )}
                    <span className={styles.method}>
                      {t.autoMatched ? `${tr("bank_automatic")} · ` : ""}
                      {matchReasonText(tr, t.matchReason)}
                    </span>
                  </td>
                  <td className={styles.right}>
                    <form action={unreconcile}>
                      <input type="hidden" name="id" value={t.id} />
                      <SubmitButton loadingText={tr("bank_undoing")} className={styles.actionLink} confirmMessage={tr("bank_undo_confirm")}>
                        {tr("bank_undo")}
                      </SubmitButton>
                    </form>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      </>
      )}

      {tab === "rules" && (
      <>
      <h2 className={styles.sectionTitle}>
        {t("bank_rules_title")}
        <span className={styles.sectionCount}>{t("bank_rules_count", { n: rules.length })}</span>
      </h2>
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>{t("bank_rule_when")}</th>
              <th>{t("bank_rule_do")}</th>
              <th className={styles.right}>{t("bank_rule_used")}</th>
              <th>{t("bank_rule_mode")}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rules.length === 0 ? (
              <tr>
                <td colSpan={5} className={styles.empty}>
                  {t("bank_rules_none")}
                </td>
              </tr>
            ) : (
              rules.map((r) => (
                <tr key={r.id}>
                  <td>
                    <span className={styles.entryName}>“{r.pattern}”</span>
                    <span className={styles.method}>{r.direction === "in" ? t("bank_money_in") : t("bank_money_out")}</span>
                  </td>
                  <td>
                    {r.action === "classify" && r.status
                      ? t("bank_sug_mark", { status: statusName(t, r.status) })
                      : t("bank_rule_record_as", { name: r.name ?? "", category: catName(t, r.category ?? "") })}
                    {r.action === "create" && r.method ? (
                      <span className={styles.method}>
                        {methName(t, r.method)}
                        {r.person ? ` · ${r.person}` : ""}
                      </span>
                    ) : null}
                  </td>
                  <td className={`${styles.right} ${styles.num}`}>{r.hits}×</td>
                  <td>
                    <span className={`${styles.statusPill} ${r.auto ? styles.ruleAuto : ""}`}>
                      {r.auto ? t("bank_automatic") : t("bank_suggest_only")}
                    </span>
                  </td>
                  <td>
                    <div className={styles.actions}>
                      <form action={updateRule}>
                        <input type="hidden" name="ruleId" value={r.id} />
                        <input type="hidden" name="op" value={r.auto ? "auto-off" : "auto-on"} />
                        <SubmitButton loadingText={t("common_saving")} className={styles.actionLink}>
                          {r.auto ? t("bank_make_suggest") : t("bank_make_auto")}
                        </SubmitButton>
                      </form>
                      <form action={updateRule}>
                        <input type="hidden" name="ruleId" value={r.id} />
                        <input type="hidden" name="op" value="delete" />
                        <SubmitButton loadingText={t("fin_deleting")} className={`${styles.actionLink} ${styles.actionDanger}`} confirmMessage={t("bank_rule_delete_confirm", { pattern: r.pattern })}>
                          {t("common_delete")}
                        </SubmitButton>
                      </form>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <p className={styles.hint} style={{ marginTop: 8 }}>
        {t("bank_rules_hint")}
      </p>
      </>
      )}
    </div>
  );
}
