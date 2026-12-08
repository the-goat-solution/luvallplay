import { clubClock } from "@/lib/club";
import { ExportButton } from "@/components/admin/finance/ExportButton";
import { AutoSubmitSelect } from "@/components/admin/AutoSubmitSelect";
import { PageHeader } from "@/components/admin/kit";
import { PrintButton } from "@/components/admin/finance/PrintButton";
import styles from "@/components/admin/finance/financials.module.css";
import { getClubToday } from "@/lib/dates";
import {
  FINANCE_CATEGORIES,
  categoryLabel,
  financeFiltersToSearchParams,
  financialYearLabel,
  financialYearOf,
  financialYearRange,
  formatCents,
  formatDateKey,
  monthsBetween,
  parseFinanceFilters,
  type CategoryBreakdown,
} from "@/lib/finance";
import { getCategoryBreakdown, getEarliestEntryDate, getMonthlyTotals } from "@/lib/finance-db";
import { getFundsAt, getOpeningBalances } from "@/lib/bank-db";
import { clubName } from "@/lib/club-brand";
import { adminText } from "@/lib/admin-lang";
import { admin, type AdminKey } from "@luvallplay/i18n/admin";

export const dynamic = "force-dynamic";

const NO_FILTERS = { kind: null, category: null, method: null, q: "" } as const;

function nextDay(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

// Accounting style: negatives in brackets, as statements are usually shown.
function acct(cents: number): string {
  return cents < 0 ? `(${formatCents(-cents)})` : formatCents(cents);
}

// Category order on the statement follows the master list (income first),
// with anything unknown at the end.
const ORDER = new Map(FINANCE_CATEGORIES.map((c, i) => [c.value, i]));

function lines(
  current: CategoryBreakdown[],
  prior: CategoryBreakdown[],
  pick: (b: CategoryBreakdown) => number,
) {
  const cats = new Set<string>();
  for (const b of [...current, ...prior]) if (pick(b) !== 0) cats.add(b.category);
  const get = (list: CategoryBreakdown[], c: string) => {
    const b = list.find((x) => x.category === c);
    return b ? pick(b) : 0;
  };
  return [...cats]
    .sort((a, b) => (ORDER.get(a) ?? 99) - (ORDER.get(b) ?? 99))
    .map((c) => ({ category: c, current: get(current, c), prior: get(prior, c) }));
}

const sum = (list: CategoryBreakdown[], pick: (b: CategoryBreakdown) => number) =>
  list.reduce((t, b) => t + pick(b), 0);

// Annual financial report for the AGM, in the shape NZ's Tier 4 not-for-
// profit standard (PBE SFR-C) uses for small cash-basis clubs: a Statement
// of Receipts and Payments with last year alongside, then the club's cash
// and bank position at the start and end of the year.
export default async function AnnualReportPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const { t } = await adminText();
  const catName = (v: string) => (`fin_cat_${v}` in admin.en ? t(`fin_cat_${v}` as AdminKey) : categoryLabel(v));
  const monthName = (month: string) => `${t(`fin_month_${Number(month.slice(5, 7))}` as AdminKey)} ${month.slice(0, 4)}`;
  const { dateKey: today } = getClubToday(new Date(), await clubClock());
  const currentFy = financialYearOf(today);

  if (!process.env.POSTGRES_URL) {
    return (
      <div className={styles.page}>
        <PageHeader title={t("nav_annual_report")} subtitle={t("rep_subtitle")} />
        <p>{t("play_no_db")}</p>
      </div>
    );
  }

  const earliest = await getEarliestEntryDate();
  const firstFy = earliest ? Math.min(financialYearOf(earliest), currentFy) : currentFy;
  const fyOptions: number[] = [];
  for (let fy = currentFy; fy >= firstFy; fy--) fyOptions.push(fy);

  // Default to the last COMPLETED financial year — what an AGM reports on —
  // unless the club has no history before this one.
  const rawFy = Number(Array.isArray(params.fy) ? params.fy[0] : params.fy);
  const fy = fyOptions.includes(rawFy) ? rawFy : fyOptions.includes(currentFy - 1) ? currentFy - 1 : currentFy;
  const inProgress = fy === currentFy;

  const range = financialYearRange(fy);
  const to = inProgress ? today : range.to;
  const prior = financialYearRange(fy - 1);
  const priorTo = inProgress ? sameDayLastYear(today) : prior.to;

  const [current, previous, monthly, opening, fundsStart, fundsEnd] = await Promise.all([
    getCategoryBreakdown(parseFinanceFilters({ preset: "custom", from: range.from, to }, today)),
    getCategoryBreakdown(parseFinanceFilters({ preset: "custom", from: prior.from, to: priorTo }, today)),
    getMonthlyTotals(NO_FILTERS, { from: range.from, to }),
    getOpeningBalances(),
    getFundsAt(range.from),
    getFundsAt(nextDay(to)),
  ]);

  const receipts = lines(current, previous, (b) => b.receivedCents);
  const payments = lines(current, previous, (b) => b.spentCents);
  const totalIn = sum(current, (b) => b.receivedCents);
  const totalOut = sum(current, (b) => b.spentCents);
  const priorIn = sum(previous, (b) => b.receivedCents);
  const priorOut = sum(previous, (b) => b.spentCents);
  const surplus = totalIn - totalOut;
  const priorSurplus = priorIn - priorOut;

  const fundsTotal = (f: { bankCents: number; cashCents: number; stripeCents: number }) =>
    f.bankCents + f.cashCents + f.stripeCents;
  const expectedClose = fundsStart ? fundsTotal(fundsStart) + surplus : null;
  const difference = fundsEnd && expectedClose !== null ? fundsTotal(fundsEnd) - expectedClose : null;

  const byMonth = new Map(monthly.map((m) => [m.month, m]));
  const months = monthsBetween(range.from, to).map(
    (month) => byMonth.get(month) ?? { month, receivedCents: 0, spentCents: 0 },
  );

  const exportQs = financeFiltersToSearchParams(
    parseFinanceFilters({ preset: "custom", from: range.from, to }, today),
  ).toString();
  const periodTitle = inProgress
    ? t("rep_period_ytd", { fy, date: formatDateKey(today) })
    : t("rep_period_ended", { year: fy + 1 });
  const thisCol = `${t("rep_fy", { label: financialYearLabel(fy) })}${inProgress ? ` ${t("rep_to_date")}` : ""}`;
  const lastCol = `${t("rep_fy", { label: financialYearLabel(fy - 1) })}${inProgress ? ` ${t("rep_same_period")}` : ""}`;

  return (
    <div className={styles.page}>
      <div className={styles.noPrint}>
        <PageHeader
          title={t("nav_annual_report")}
          subtitle={t("rep_subtitle")}
          actions={
            <>
              <ExportButton href={`/api/admin/finance/export?${exportQs}`}>{t("rep_excel")}</ExportButton>
              <PrintButton />
            </>
          }
        />
        <form method="get" className={styles.toolbar} style={{ marginTop: 0 }}>
          <label className={styles.field}>
            <span className={styles.label}>{t("rep_financial_year")}</span>
            <AutoSubmitSelect name="fy" defaultValue={String(fy)} className={styles.select}>
              {fyOptions.map((o) => (
                <option key={o} value={o}>
                  {t("rep_fy_option", { label: financialYearLabel(o), from: o, to: o + 1 })}{o === currentFy ? ` — ${t("rep_in_progress")}` : ""}
                </option>
              ))}
            </AutoSubmitSelect>
          </label>
          <noscript>
            <button type="submit" className={styles.button} style={{ alignSelf: "flex-end" }}>
              {t("rep_show")}
            </button>
          </noscript>
        </form>
      </div>

      <article className={styles.report}>
        <header className={styles.reportHead}>
          <div className={styles.reportClub}>{clubName()}</div>
          <h2 className={styles.reportTitle}>{t("rep_title")}</h2>
          <div className={styles.cardSub}>{periodTitle}</div>
        </header>

        <table className={styles.statement}>
          <caption>{t("rep_stmt")}</caption>
          <thead>
            <tr>
              <th />
              <th>{thisCol}</th>
              <th>{lastCol}</th>
            </tr>
          </thead>
          <tbody>
            <tr className={styles.stmtGroup}>
              <td colSpan={3}>{t("rep_receipts")}</td>
            </tr>
            {receipts.length === 0 ? (
              <tr className={styles.stmtIndent}>
                <td>{t("rep_no_receipts")}</td>
                <td>{acct(0)}</td>
                <td>{acct(0)}</td>
              </tr>
            ) : (
              receipts.map((l) => (
                <tr key={`in-${l.category}`} className={styles.stmtIndent}>
                  <td>{catName(l.category)}</td>
                  <td>{acct(l.current)}</td>
                  <td>{acct(l.prior)}</td>
                </tr>
              ))
            )}
            <tr className={styles.stmtTotal}>
              <td>{t("rep_total_receipts")}</td>
              <td>{acct(totalIn)}</td>
              <td>{acct(priorIn)}</td>
            </tr>

            <tr className={styles.stmtGroup}>
              <td colSpan={3}>{t("rep_payments")}</td>
            </tr>
            {payments.length === 0 ? (
              <tr className={styles.stmtIndent}>
                <td>{t("rep_no_payments")}</td>
                <td>{acct(0)}</td>
                <td>{acct(0)}</td>
              </tr>
            ) : (
              payments.map((l) => (
                <tr key={`out-${l.category}`} className={styles.stmtIndent}>
                  <td>{catName(l.category)}</td>
                  <td>{acct(l.current)}</td>
                  <td>{acct(l.prior)}</td>
                </tr>
              ))
            )}
            <tr className={styles.stmtTotal}>
              <td>{t("rep_total_payments")}</td>
              <td>{acct(totalOut)}</td>
              <td>{acct(priorOut)}</td>
            </tr>
            <tr className={styles.stmtGrand}>
              <td>{t(surplus < 0 ? "rep_deficit_year" : "rep_surplus_year")}</td>
              <td>{acct(surplus)}</td>
              <td>{acct(priorSurplus)}</td>
            </tr>
          </tbody>
        </table>

        <table className={styles.statement}>
          <caption>{t("rep_cash_bank")}</caption>
          {fundsStart && fundsEnd ? (
            <>
              <thead>
                <tr>
                  <th />
                  <th>{t("rep_start", { date: formatDateKey(range.from) })}</th>
                  <th>{t("rep_end", { date: formatDateKey(to) })}</th>
                </tr>
              </thead>
              <tbody>
                <tr className={styles.stmtIndent}>
                  <td>{t("bank_fund_bank")}</td>
                  <td>{acct(fundsStart.bankCents)}</td>
                  <td>{acct(fundsEnd.bankCents)}</td>
                </tr>
                <tr className={styles.stmtIndent}>
                  <td>{t("rep_stripe_held")}</td>
                  <td>{acct(fundsStart.stripeCents)}</td>
                  <td>{acct(fundsEnd.stripeCents)}</td>
                </tr>
                <tr className={styles.stmtIndent}>
                  <td>{t("bank_fund_cash")}</td>
                  <td>{acct(fundsStart.cashCents)}</td>
                  <td>{acct(fundsEnd.cashCents)}</td>
                </tr>
                <tr className={styles.stmtGrand}>
                  <td>{t("rep_total_cash_bank")}</td>
                  <td>{acct(fundsTotal(fundsStart))}</td>
                  <td>{acct(fundsTotal(fundsEnd))}</td>
                </tr>
                <tr className={styles.stmtGroup}>
                  <td colSpan={3}>{t("rep_check")}</td>
                </tr>
                <tr className={styles.stmtIndent}>
                  <td>{t(surplus < 0 ? "rep_funds_plus_deficit" : "rep_funds_plus_surplus")}</td>
                  <td />
                  <td>{acct(expectedClose!)}</td>
                </tr>
                <tr className={styles.stmtIndent}>
                  <td>
                    {difference === 0 ? t("rep_agrees") : t("rep_unexplained")}
                  </td>
                  <td />
                  <td>{acct(difference ?? 0)}</td>
                </tr>
              </tbody>
            </>
          ) : (
            <tbody>
              <tr>
                <td className={styles.hint} style={{ textAlign: "left" }}>
                  {opening ? t("rep_opening_late", { date: formatDateKey(opening.date), fy }) : t("rep_opening_none")}
                </td>
              </tr>
            </tbody>
          )}
        </table>

        <table className={styles.statement}>
          <caption>{t("rep_by_month")}</caption>
          <thead>
            <tr>
              <th>{t("fin_chart_month")}</th>
              <th>{t("rep_receipts")}</th>
              <th>{t("rep_payments")}</th>
              <th>{t("fin_net")}</th>
            </tr>
          </thead>
          <tbody>
            {months.map((m) => (
              <tr key={m.month}>
                <td>{monthName(m.month)}</td>
                <td>{acct(m.receivedCents)}</td>
                <td>{acct(m.spentCents)}</td>
                <td>{acct(m.receivedCents - m.spentCents)}</td>
              </tr>
            ))}
            <tr className={styles.stmtTotal}>
              <td>{t("fin_total")}</td>
              <td>{acct(totalIn)}</td>
              <td>{acct(totalOut)}</td>
              <td>{acct(surplus)}</td>
            </tr>
          </tbody>
        </table>

        <ol className={styles.reportNotes}>
          <li>
            {t("rep_note_1")}
          </li>
          <li>
            {t("rep_note_2")}
          </li>
          <li>{t("rep_note_3")}</li>
          <li>{t("rep_note_4")}</li>
        </ol>
      </article>
    </div>
  );
}

// For an in-progress year, compare against the same stretch of last year
// (1 Apr → this date last year), not last year's whole 12 months.
function sameDayLastYear(today: string): string {
  const [y, m, d] = today.split("-").map(Number);
  const date = new Date(Date.UTC(y - 1, m - 1, d));
  // 29 Feb → 28 Feb last year.
  if (date.getUTCMonth() !== m - 1) date.setUTCDate(0);
  return date.toISOString().slice(0, 10);
}
