// The club shop on Me, as on the website: pick a fit and size, then pay by
// card (Stripe, the item held 15 minutes meanwhile) or reserve and pay cash
// at your next play day; your orders below. It is the /shop page (opened from
// Home's ShopStrip, at the end of this file).
import { lazy, Suspense, useId, useMemo, useState } from "react";
import { ScopeTag } from "../../components/ClubTag.tsx";
import { useCurrentClub, useLang, useUiLang, useT } from "../../hooks.tsx";
import { dayLabel, localeOf, money } from "../../lib/format.ts";
import { CardPayment } from "../../components/CardPayment.tsx";
import { Dialog } from "../../components/Dialog.tsx";
import { useShop, useShopActions, type Order, type Product } from "./data.ts";
import { LoadError } from "../../components/LoadError.tsx";
import { Bones } from "../../components/Skeleton.tsx";
import { InfoTip } from "../../components/InfoTip.tsx";
import { ProductPhotos } from "./ProductPhotos.tsx";

// The full-screen photo viewer (pinch, double-tap, swipe) loads when a photo is opened.
const PhotoViewer = lazy(() => import("../../components/PhotoViewer.tsx").then((m) => ({ default: m.PhotoViewer })));

const SIZE_ORDER = ["XS", "S", "M", "L", "XL", "2XL", "3XL"];

function ProductCard({ p, cash }: { p: Product; cash: boolean }) {
  const { config } = useCurrentClub();
  const t = useT(config);
  const lang = useLang();
  const dateLang = useUiLang();
  const { order, confirm, cancel } = useShopActions();
  const currency = config?.club.currency ?? "";
  const fits = p.hasFit ? (["men", "women"] as const) : (["unisex"] as const);
  const [fit, setFit] = useState<(typeof fits)[number]>(fits[0]);
  const sizes = useMemo(() => p.variants.filter((v) => v.fit === fit).sort((a, b) => SIZE_ORDER.indexOf(a.size) - SIZE_ORDER.indexOf(b.size)), [p, fit]);
  const [variantId, setVariantId] = useState<number | null>(!p.hasFit && !p.hasSizes ? (p.variants[0]?.id ?? null) : null);
  const [checkout, setCheckout] = useState<{ id: number; clientSecret: string } | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [paying, setPaying] = useState(false);
  // A photo full screen (its index), and the size guide for the fit chosen.
  const [viewing, setViewing] = useState<number | null>(null);
  const [sizeGuide, setSizeGuide] = useState(false);
  const web = config?.club.webUrl ?? "";
  const src = (u: string) => (u.startsWith("/") ? `${web}${u}` : u);
  const name = lang === "vi" ? p.nameVi || p.nameEn : p.nameEn;
  const desc = lang === "vi" ? p.descVi || p.descEn : p.descEn;
  const price = money(p.priceCents, currency);
  const chart = fit === "women" ? p.sizeChartWomen : fit === "men" ? p.sizeChartMen : p.sizeChartMen ?? p.sizeChartWomen;
  const photoAlt = (i: number) => `${name} — ${t("shop_photo", { n: i + 1 })}`;
  const failed = (e: unknown) => setMessage({ ok: false, text: (e as { code?: string }).code === "sold_out" ? t("shop_sold_out_now") : t("shop_failed") });

  const buy = (method: "card" | "cash") => {
    if (!variantId) return;
    setMessage(null);
    order.mutate(
      { variantId, method },
      {
        onSuccess: (r) => {
          if (method === "card") {
            if (r.clientSecret) setCheckout({ id: r.order.id, clientSecret: r.clientSecret });
            else setMessage({ ok: false, text: t("card_unavailable") });
          } else {
            setMessage({ ok: true, text: t("shop_reserved", { price, date: r.playDay ? dayLabel(r.playDay, localeOf(dateLang, config?.club.country ?? "")) : "" }) });
            setVariantId(!p.hasFit && !p.hasSizes ? variantId : null);
          }
        },
        onError: failed,
      },
    );
  };
  const abandon = () => {
    if (paying) return;
    if (checkout) cancel.mutate(checkout.id);
    setCheckout(null);
  };

  return (
    <article className="card stack product" aria-labelledby={`product-${p.id}`}>
      {p.images.length > 0 && <ProductPhotos images={p.images.map(src)} alt={photoAlt} label={(i) => t("shop_view_photo", { n: i + 1 })} missing={t("shop_photo_failed")} onOpen={setViewing} />}
      <div className="card-head">
        <div className="card-title-line">
          <h3 id={`product-${p.id}`}>{name}</h3>
          {desc && <InfoTip label={t("info_label")}>{desc}</InfoTip>}
        </div>
        <strong className="product-price">{price}</strong>
      </div>
      {p.hasFit && (
        <div className="segmented" role="group" aria-label={t("shop_size")}>
          {fits.map((f) => (
            <button key={f} type="button" aria-pressed={fit === f} onClick={() => { setFit(f); setVariantId(null); }}>
              {t(f === "men" ? "shop_men" : "shop_women")}
            </button>
          ))}
        </div>
      )}
      {p.hasSizes && (
        <fieldset className="stack-tight">
          <div className="legend-row">
            <legend className="small">{t("shop_size")}</legend>
            <button type="button" className="button button-quiet size-guide-button" aria-haspopup="dialog" onClick={() => setSizeGuide(true)}>{t("shop_size_guide")}</button>
          </div>
          <div className="chips">
            {sizes.map((v) => (
              <button key={v.id} type="button" className="chip-button" aria-pressed={variantId === v.id} disabled={v.available <= 0} onClick={() => setVariantId(v.id)}>
                {v.size}
                {v.available <= 0 ? ` · ${t("shop_sold_out")}` : v.available <= 3 ? ` · ${t("shop_left", { n: v.available })}` : ""}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      <div className="actions">
        <button type="button" className="button button-primary" disabled={!variantId || order.isPending} onClick={() => buy("card")}>
          {variantId ? t("shop_pay_card", { price }) : t("shop_pick_size")}
        </button>
        {cash && (
          <button type="button" className="button" disabled={!variantId || order.isPending} onClick={() => buy("cash")}>
            {t("shop_pay_cash")}
          </button>
        )}
      </div>
      {viewing !== null && (
        <Suspense fallback={null}>
          <PhotoViewer images={p.images.map(src)} start={viewing} alt={photoAlt} onClose={() => setViewing(null)} t={t} />
        </Suspense>
      )}
      {sizeGuide && (
        <Dialog label={t("shop_size_guide")} onClose={() => setSizeGuide(false)}>
          <h2>{t("shop_size_guide")}{p.hasFit ? ` · ${t(fit === "women" ? "shop_women" : "shop_men")}` : ""}</h2>
          {chart ? <img className="size-chart" src={src(chart)} alt={t("shop_size_guide")} /> : <p className="muted">{t("shop_size_guide_soon")}</p>}
          <div><button type="button" className="button" onClick={() => setSizeGuide(false)}>{t("close")}</button></div>
        </Dialog>
      )}
      {message && <p className={`notice${message.ok ? "" : " notice-error"}`} role={message.ok ? "status" : "alert"}>{message.text}</p>}
      {checkout && (
        <Dialog label={t("shop_card_title")} onClose={abandon} dismissOutside={false}>
          <h2>{t("shop_card_title")}</h2>
          <p className="muted">{name} · {price}</p>
          <CardPayment
            clientSecret={checkout.clientSecret}
            label={t("shop_pay_card", { price })}
            returnPath="/home"
            onBusy={setPaying}
            onDone={() => {
              const id = checkout.id;
              setCheckout(null);
              confirm.mutate(id, {
                onSuccess: () => setMessage({ ok: true, text: t("shop_paid") }),
                // The webhook marks it paid even if this answer is slow.
                onError: () => setMessage({ ok: true, text: t("shop_paid") }),
              });
            }}
          />
          <div><button type="button" className="button button-quiet" disabled={paying} onClick={abandon}>{t("cancel")}</button></div>
        </Dialog>
      )}
    </article>
  );
}

function OrderRow({ o }: { o: Order }) {
  const { config } = useCurrentClub();
  const t = useT(config);
  const lang = useLang();
  const dateLang = useUiLang();
  const { cancel } = useShopActions();
  const price = money(o.totalCents, config?.club.currency ?? "");
  const until = o.holdExpiresAt ? new Date(o.holdExpiresAt).toLocaleDateString(localeOf(dateLang, config?.club.country ?? ""), { weekday: "short", day: "numeric", month: "short" }) : "";
  return (
    <li className="row">
      <span className="row-text">
        {/* A dot or dash stays with the words before it, so a wrapped line never starts with "·" or "—". */}
        <strong>{o.items.map((i) => i.label.replace(/ ([·—]) /g, " $1 ")).join(", ")}</strong>
        <span className="muted small">
          {o.status === "reserved_cash" ? t("shop_status_reserved", { price, date: until }) : o.status === "collected" ? t("shop_status_collected") : t("shop_status_paid")}
        </span>
      </span>
      {o.status === "reserved_cash" && (
        <button type="button" className="button button-quiet button-small" disabled={cancel.isPending} onClick={() => cancel.mutate(o.id)}>
          {t("shop_cancel_reservation")}
        </button>
      )}
    </li>
  );
}

/** `head`: its own heading (off on /shop with one club, where the page's title says it). */
export function ShopSection({ head = true }: { head?: boolean } = {}) {
  const titleId = useId();
  const { config } = useCurrentClub();
  const t = useT(config);
  const shop = useShop();
  const s = shop.data;
  if (config?.modules.includes("shop") && !s && shop.isError) return <LoadError compact onRetry={() => void shop.refetch()} />;
  if (!config?.modules.includes("shop")) return null;
  // Its products' blocks while they load (one club's section on /shop; with several, each its own).
  if (!s) return head ? <Bones spec="{stack {stack-tight B26.sk-pill H} C535}" /> : <Bones page="shop" />;
  // Nothing to sell yet: say so, rather than a title over a blank page.
  if (s.products.length === 0 && s.orders.length === 0) return <p className="muted" role="status">{t("shop_empty")}</p>;
  return (
    <section className="stack" aria-labelledby={head ? titleId : undefined}>
      {head && (
        <div className="stack-tight">
          <ScopeTag />
          <div className="card-title-line">
            <h2 id={titleId}>{t("shop_title")}</h2>
            <InfoTip label={t("info_label")}>{t("shop_sub")}</InfoTip>
          </div>
        </div>
      )}
      {s.products.map((p) => <ProductCard key={p.id} p={p} cash={s.cash} />)}
      {s.orders.length > 0 && (
        <div className="card stack">
          <h3>{t("shop_my_orders")}</h3>
          <ul className="rows">{s.orders.map((o) => <OrderRow key={o.id} o={o} />)}</ul>
        </div>
      )}
    </section>
  );
}
