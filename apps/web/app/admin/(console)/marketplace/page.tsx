import { Badge, ConfirmButton, DataTable, FormPanel, Notice, PageHeader, Section, SelectField, TextAreaField, TextField, kit } from "@/components/admin/kit";
import adminStyles from "@/components/admin/admin.module.css";
import styles from "./marketplace.module.css";
import { CATEGORIES, CONDITIONS, DEFAULT_DELIVERY_OPTIONS, DELIVERY_OPTIONS, MARKET_LIMITS } from "@luvallplay/core/marketplace";
import { formatMoney, isCurrency, minorToDecimal } from "@luvallplay/core/money";
import type { Lang } from "@luvallplay/i18n";
import { mk, type MarketKey } from "@luvallplay/i18n/market";
import { currentAdmin } from "@/lib/admin-access";
import { adminLang } from "@/lib/admin-lang";
import { sql } from "@/lib/database";
import { clubListings, clubTradeRatings, sparePhotos, type ClubListing, type ClubTradeRating, type SparePhoto } from "@/lib/marketplace/club";
import { clubHasContact } from "@/lib/marketplace/listings";
import { defaultTenantSlug } from "@/lib/tenant-members";
import { deploymentClubId } from "../moderation/act";
import { ContactButton } from "./contact-button";
import { confirmAction, createAction, declineAction, releaseAction, removeAction, renewAction, soldAction, updateAction } from "./act";

// Admin → Club → Club listings (Marketplace plan, Task 6): the club's own
// listings on the Marketplace, with the "Club" badge.
//
// Every owner and admin of the club, now, sees and changes all of the
// club's listings, whoever listed them (a club's listing is the club's).
// They create, edit, renew, mark sold and remove listings, with photos;
// see the buyers waiting, confirm or decline them, release a confirmed one;
// and, once a buyer is confirmed, press Contact for the buyer's email (the
// buyer gets the club's contact email). Buyers are named by their
// marketplace name only. Every action needs a fresh sign-in code and writes
// an audit row with ids only (./act.ts).
//
// Below the listings, read-only: the ratings members gave each other after
// sales of listings filed under this club (Marketplace v2), as any member
// reads them on a profile, with those a moderator hid marked. Nothing is
// changed here: a rating is hidden through its report, in Moderation.
//
// The page stops while the Marketplace is off for the club (packages/
// modules/src/routes.ts); coaches can't open it (packages/auth
// adminPathAllowed). The library re-checks the person on every read and
// write (lib/marketplace/club.ts).

export const dynamic = "force-dynamic";

type Club = { currency: string; sports: string[]; contact: boolean };

async function clubOf(clubId: number): Promise<Club | null> {
  const r = (await sql.query(`SELECT currency, sports FROM tenants WHERE id = $1`, [clubId])).rows[0];
  if (!r) return null;
  // The same check createClubListing makes, so the form is shown exactly when a listing can be made.
  return { currency: String(r.currency), sports: Array.isArray(r.sports) ? r.sports.map(String) : [], contact: await clubHasContact(sql, clubId) };
}

function price(lang: Lang, minor: number, currency: string): string {
  if (minor === 0) return mk(lang, "free");
  return isCurrency(currency) ? formatMoney(minor, currency, { group: true, trimZeros: true }) : `${minor} ${currency}`;
}

const STATUS: Record<string, MarketKey> = { active: "status_active", committed: "status_committed", sold: "status_sold", expired: "status_expired", removed: "status_removed" };

export default async function MarketplacePage() {
  const lang = await adminLang();
  const t = (key: MarketKey, vars?: Record<string, string | number>) => mk(lang, key, vars);
  const ctx = await currentAdmin();
  const clubId = await deploymentClubId(defaultTenantSlug());
  const actorId = ctx?.player.id ?? 0;
  const [page, spare, club, rated] =
    clubId === null ? [null, [], null, null] : await Promise.all([clubListings(sql, actorId, clubId), sparePhotos(sql, actorId, clubId), clubOf(clubId), clubTradeRatings(sql, actorId, clubId)]);
  if (!page || !page.ok || !club) {
    return (
      <div className={adminStyles.page}>
        <PageHeader title={t("admin_title")} subtitle={t("admin_subtitle")} />
        <Notice>{t("admin_forbidden")}</Notice>
      </div>
    );
  }
  const listings = page.value;
  const ratings: ClubTradeRating[] = rated && rated.ok ? rated.value : [];
  return (
    <div className={adminStyles.page}>
      <PageHeader title={t("admin_title")} subtitle={t("admin_subtitle")} />
      {!club.contact && <Notice>{t("admin_no_contact")}</Notice>}
      {club.contact && (
        <FormPanel summary={t("admin_new")} title={t("admin_new_title")} id="new">
          <ListingForm lang={lang} club={club} spare={spare} action={createAction} submit={t("act_list")} />
        </FormPanel>
      )}
      <Section title={t("admin_listings", { n: listings.length })} id="listings">
        <DataTable
          rows={listings}
          rowKey={(l) => l.id}
          empty={t("admin_empty")}
          columns={[
            { key: "item", label: t("col_item"), render: (l) => <Item listing={l} lang={lang} /> },
            { key: "buyers", label: t("col_buyers"), render: (l) => <Buyers listing={l} lang={lang} /> },
            { key: "actions", label: t("col_actions"), render: (l) => <Actions listing={l} lang={lang} club={club} spare={spare} /> },
          ]}
        />
      </Section>
      <Section title={t("admin_ratings", { n: ratings.length })} id="ratings">
        <p className={kit.sub}>{t("admin_ratings_hint")}</p>
        <DataTable
          rows={ratings}
          rowKey={(r) => r.id}
          empty={t("admin_ratings_empty")}
          columns={[
            { key: "when", label: t("col_when"), render: (r) => r.at.slice(0, 10) },
            {
              key: "about",
              label: t("col_about"),
              render: (r) => (
                <div className={styles.stack}>
                  <strong>{r.about}</strong>
                  <span className={kit.sub}>{t(r.as === "seller" ? "rated_as_seller" : "rated_as_buyer")}</span>
                </div>
              ),
            },
            {
              key: "rating",
              label: t("col_rating"),
              render: (r) => (
                <div className={styles.stack}>
                  <span>
                    {t("stars_of_5", { n: r.stars })} {r.state === "hidden" && <Badge tone="warn">{t("rating_hidden")}</Badge>}
                  </span>
                  {r.comment && <span className={kit.sub}>{r.comment}</span>}
                </div>
              ),
            },
            { key: "by", label: t("col_by"), render: (r) => r.by ?? <span className={kit.muted}>{t("former_member")}</span> },
          ]}
        />
      </Section>
    </div>
  );
}

function Item({ listing: l, lang }: { listing: ClubListing; lang: Lang }) {
  const t = (key: MarketKey, vars?: Record<string, string | number>) => mk(lang, key, vars);
  const own = l.own;
  const cover = l.photos.find((p) => p.url)?.url ?? null;
  return (
    <div className={styles.item}>
      {cover && <img src={cover} alt="" width={64} height={64} className={styles.thumb} />}
      <div>
        <strong>{l.title}</strong> · {price(lang, l.priceMinor, l.currency)}
        <span className={kit.sub}>
          {t(`category_${l.category}` as MarketKey)} · {t(`condition_${l.condition}` as MarketKey)} · {l.sport}
          {l.city ? ` · ${l.city}` : ""}
        </span>
        <span className={kit.sub}>{l.deliveryOptions.map((o) => t(`delivery_${o}` as MarketKey)).join(" · ")}</span>
        {own && <Badge tone={own.status === "active" ? "good" : own.status === "committed" ? "warn" : "default"}>{t(STATUS[own.status] ?? "status_active")}</Badge>}{" "}
        {own?.hidden && <Badge tone="bad">{t("hidden")}</Badge>}
        {own?.photoCheck === "waiting" && <span className={kit.sub}>{t("photo_waiting")}</span>}
        {own?.photoCheck === "refused" && <span className={kit.sub}>{t("photo_refused")}</span>}
        <span className={kit.sub}>
          {t("expires", { date: l.expiresAt.slice(0, 10) })} · {t("renewals", { n: own?.renewals ?? 0, max: MARKET_LIMITS.renewals })}
        </span>
      </div>
    </div>
  );
}

function Buyers({ listing: l, lang }: { listing: ClubListing; lang: Lang }) {
  const t = (key: MarketKey, vars?: Record<string, string | number>) => mk(lang, key, vars);
  if (l.commitments.length === 0) return <span className={kit.muted}>{t("no_buyers")}</span>;
  return (
    <>
      {l.commitments.map((c) => (
        <div key={c.id} className={kit.rowActions}>
          <span>
            <strong>{c.buyer.displayName}</strong> {c.state === "confirmed" ? <Badge tone="good">{t("buyer_confirmed")}</Badge> : <span className={kit.sub}>{t("buyer_waiting")}</span>}
            {!c.currentTerms && <span className={kit.sub}>{t("buyer_old_terms")}</span>}
          </span>
          {c.state === "requested" && (
            <form action={confirmAction} className={kit.rowActions}>
              <input type="hidden" name="id" value={l.id} />
              <input type="hidden" name="commitmentId" value={c.id} />
              <ConfirmButton tone="primary" confirm={t("act_confirm_confirm", { name: c.buyer.displayName })}>
                {t("act_confirm")}
              </ConfirmButton>
              <button type="submit" formAction={declineAction} className={kit.btnSecondary}>
                {t("act_decline")}
              </button>
            </form>
          )}
          {c.state === "confirmed" && (
            <>
              <ContactButton listingId={l.id} label={t("act_contact")} writeTo={t("contact_write", { name: "{name}" })} />
              <form action={releaseAction}>
                <input type="hidden" name="id" value={l.id} />
                <ConfirmButton tone="secondary" confirm={t("act_release_confirm", { name: c.buyer.displayName })}>
                  {t("act_release")}
                </ConfirmButton>
              </form>
            </>
          )}
        </div>
      ))}
    </>
  );
}

function Actions({ listing: l, lang, club, spare }: { listing: ClubListing; lang: Lang; club: Club; spare: SparePhoto[] }) {
  const t = (key: MarketKey, vars?: Record<string, string | number>) => mk(lang, key, vars);
  const status = l.own?.status;
  const hidden = l.own?.hidden === true;
  if (hidden || !status) return null;
  return (
    <div className={kit.rowActions}>
      {(status === "active" || status === "expired") && (
        <FormPanel summary={t("act_edit")} title={l.title} id={`edit-${l.id}`}>
          <ListingForm lang={lang} club={club} spare={spare} action={updateAction} submit={t("act_save")} listing={l} />
        </FormPanel>
      )}
      {(status === "active" || status === "expired") && (l.own?.renewals ?? 0) < MARKET_LIMITS.renewals && (
        <form action={renewAction}>
          <input type="hidden" name="id" value={l.id} />
          <button type="submit" className={kit.btnSecondary}>
            {t("act_renew")}
          </button>
        </form>
      )}
      {(status === "active" || status === "committed") && (
        <form action={soldAction}>
          <input type="hidden" name="id" value={l.id} />
          <ConfirmButton tone="secondary" confirm={t("act_sold_confirm")}>
            {t("act_sold")}
          </ConfirmButton>
        </form>
      )}
      <form action={removeAction}>
        <input type="hidden" name="id" value={l.id} />
        <ConfirmButton confirm={t("act_remove_confirm")}>{t("act_remove")}</ConfirmButton>
      </form>
    </div>
  );
}

/** The create and edit form: the photos first, then the words, as the app's form (Task 7). */
function ListingForm({
  lang,
  club,
  spare,
  action,
  submit,
  listing,
}: {
  lang: Lang;
  club: Club;
  spare: SparePhoto[];
  action: (formData: FormData) => Promise<void>;
  submit: string;
  listing?: ClubListing;
}) {
  const t = (key: MarketKey, vars?: Record<string, string | number>) => mk(lang, key, vars);
  const current = listing ? listing.editPhotos : [];
  const priceText = listing && isCurrency(listing.currency) ? minorToDecimal(listing.priceMinor, listing.currency) : "";
  const delivery: readonly string[] = listing ? listing.deliveryOptions : DEFAULT_DELIVERY_OPTIONS;
  return (
    <form action={action} className={kit.formGrid} encType="multipart/form-data">
      {listing && <input type="hidden" name="id" value={listing.id} />}
      <fieldset className={styles.photos}>
        <legend>{t("field_photos")}</legend>
        <span className={kit.sub}>{t("field_photos_hint", { n: MARKET_LIMITS.photos[1] })}</span>
        <div className={styles.choices}>
          {[...current.map((p) => ({ ...p, checked: true, waiting: false })), ...spare.map((p) => ({ id: p.id, url: p.url, checked: false, waiting: p.waiting }))].map((p) => (
            <label key={p.id} className={styles.choice}>
              {p.url ? <img src={p.url} alt="" width={64} height={64} className={styles.thumb} /> : <span className={kit.muted}>#{p.id}</span>}
              <input type="checkbox" name="photo" value={p.id} defaultChecked={p.checked} aria-label={`#${p.id}`} />
              {p.waiting && <span className={kit.sub}>{t("photo_waiting")}</span>}
            </label>
          ))}
        </div>
        <TextField label={t("field_upload")} name="upload" type="file" accept="image/jpeg,image/png,image/webp,image/heic" multiple />
      </fieldset>
      <TextField label={t("field_title")} name="title" required minLength={MARKET_LIMITS.title[0]} maxLength={MARKET_LIMITS.title[1]} defaultValue={listing?.title} autoComplete="off" />
      <TextField label={t("field_price", { currency: club.currency })} hint={t("field_price_hint")} name="price" required inputMode="decimal" defaultValue={priceText} autoComplete="off" />
      <SelectField
        label={t("field_category")}
        name="category"
        defaultValue={listing?.category}
        options={CATEGORIES.map((c) => ({ value: c, label: t(`category_${c}` as MarketKey) }))}
      />
      <SelectField
        label={t("field_condition")}
        name="condition"
        defaultValue={listing?.condition}
        options={CONDITIONS.map((c) => ({ value: c, label: t(`condition_${c}` as MarketKey) }))}
      />
      <SelectField label={t("field_sport")} name="sport" defaultValue={listing?.sport} options={club.sports.map((s) => ({ value: s, label: s }))} />
      <TextField label={t("field_city")} hint={t("field_city_hint")} name="city" maxLength={40} defaultValue={listing?.city ?? ""} autoComplete="off" />
      <fieldset className={styles.photos}>
        <legend>{t("field_delivery")}</legend>
        <span className={kit.sub}>{t("field_delivery_hint")}</span>
        <div className={styles.choices}>
          {DELIVERY_OPTIONS.map((o) => (
            <label key={o} className={styles.option}>
              <input type="checkbox" name="delivery" value={o} defaultChecked={delivery.includes(o)} /> {t(`delivery_${o}` as MarketKey)}
            </label>
          ))}
        </div>
      </fieldset>
      <TextAreaField label={t("field_description")} name="description" rows={5} maxLength={MARKET_LIMITS.description} defaultValue={listing?.description} />
      <p className={kit.sub}>{t("admin_rules")}</p>
      <button type="submit" className={kit.btn}>
        {submit}
      </button>
    </form>
  );
}
