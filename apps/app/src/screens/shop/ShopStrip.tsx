// Home's "Club shop" card, a strip of the shop (the full shop, with sizes
// and paying, is /shop: ShopSection.tsx). Its own file, so Home's first
// screen carries none of the full shop's code.
import { useId } from "react";
import { Link } from "@tanstack/react-router";
import { useQueries } from "@tanstack/react-query";
import { ClubTag } from "../../components/ClubTag.tsx";
import { ClubSurface } from "../../components/club-look.ts";
import { Icon } from "../../components/Icon.tsx";
import { LoadError } from "../../components/LoadError.tsx";
import { apiForClub } from "../../app.ts";
import { useLang, useUiLang, useT, useWho, type Club, type ClubConfig } from "../../hooks.tsx";
import { localeOf, money } from "../../lib/format.ts";
import { openOrders, stripTiles } from "../../lib/home.ts";

type ShopClub = { club: Club; config: ClubConfig | null };

/**
 * Home's "Club shop" card (docs/design/home-makeover.md §4): a row of tiles
 * (first photo, name, price) that scrolls sideways, each opening the product
 * on /shop, where sizes are chosen and paid for; open orders in one line.
 * Several clubs: one strip, each tile with its club's quiet tag. Nothing at
 * all when no club shown has a shop with something in it (as ShopSection).
 */
export function ShopStrip({ clubs }: { clubs: ShopClub[] }) {
  const who = useWho();
  const lang = useLang();
  const dateLang = useUiLang();
  const titleId = useId();
  const several = clubs.length > 1;
  const t = useT(several ? null : (clubs[0]?.config ?? null));
  const open = clubs.filter((c) => !!c.config?.modules.includes("shop"));
  const results = useQueries({
    queries: open.map(({ club }) => ({
      queryKey: ["shop", club.slug, who] as const,
      queryFn: ({ signal }: { signal: AbortSignal }) => apiForClub(club.apiBase).shop.list({ club: club.slug }, { signal }),
      enabled: !!who,
      staleTime: 30_000,
    })),
  });
  if (open.length === 0) return null;
  const loaded = open.flatMap((c, i) => (results[i].data ? [{ ...c, shop: results[i].data }] : []));
  const failed = open.filter((_, i) => !results[i].data && results[i].isError);
  const waiting = open.some((_, i) => !results[i].data && !results[i].isError);
  const tiles = loaded.flatMap((c) => stripTiles(c.shop.products, lang).map((tile) => ({ ...tile, c })));
  const orders = loaded.flatMap((c) => openOrders(c.shop.orders).map((o) => ({ o, c })));
  const seeAll = (slug?: string) => (several && slug ? { club: slug } : {});

  // Until every club shown has answered: tiles put in front of ones already there would move the
  // strip (scroll snapping keeps the tile it was on), so the strip waits and appears whole.
  if (waiting) {
    return (
      <section className="card stack shop-strip" aria-labelledby={titleId} aria-busy="true">
        <h2 id={titleId}>{t("shop_title")}</h2>
        <p className="visually-hidden" role="status">{t("loading")}</p>
        <ul className="strip" aria-hidden="true">
          {[0, 1, 2].map((i) => <li key={i} className="strip-tile skeleton" />)}
        </ul>
      </section>
    );
  }
  if (tiles.length === 0 && orders.length === 0) {
    return failed.length > 0 ? <LoadError compact onRetry={() => results.forEach((r) => r.isError && void r.refetch())} /> : null;
  }
  const one = orders.length === 1 ? orders[0] : null;
  const oneLocale = one ? localeOf(dateLang, one.c.config?.club.country ?? "") : "";
  return (
    <section className="card stack shop-strip" aria-labelledby={titleId}>
      <div className="card-head">
        <h2 id={titleId}>{t("shop_title")}</h2>
        <Link to="/shop" search={{}} className="button button-quiet button-small">{t("home_see_all")}</Link>
      </div>
      {tiles.length > 0 && (
        <ul className="strip" tabIndex={0} aria-label={t("home_shop_strip_label")}>
          {tiles.map(({ c, ...tile }) => {
            const web = c.config?.club.webUrl ?? "";
            return (
              <li key={`${c.club.slug}:${tile.id}`}>
                <ClubSurface config={c.config ?? c.club}>
                <Link to="/shop" search={seeAll(c.club.slug)} hash={`product-${tile.id}`} className="strip-tile">
                  <span className="strip-photo">
                    {tile.image ? <img src={tile.image.startsWith("/") ? `${web}${tile.image}` : tile.image} alt="" loading="lazy" decoding="async" /> : <Icon name="bag" size={28} />}
                  </span>
                  {several && <ClubTag club={c.club} config={c.config} quiet />}
                  <span className="small strip-name">{tile.name}</span>
                  <span className="strip-price">{tile.soldOut ? t("shop_sold_out") : money(tile.priceCents, c.config?.club.currency ?? "")}</span>
                </Link>
                </ClubSurface>
              </li>
            );
          })}
        </ul>
      )}
      {orders.length > 0 && (
        <Link to="/shop" search={one ? seeAll(one.c.club.slug) : {}} className="row strip-orders">
          <span className="row-text">
            <strong>{one ? t("home_shop_orders_one", { item: one.o.items.map((i) => i.label).join(", ") }) : t("home_shop_orders_many", { n: orders.length })}</strong>
            {one && (
              <span className="muted small">
                {one.o.status === "reserved_cash"
                  ? t("shop_status_reserved", {
                      price: money(one.o.totalCents, one.c.config?.club.currency ?? ""),
                      date: one.o.holdExpiresAt ? new Date(one.o.holdExpiresAt).toLocaleDateString(oneLocale, { weekday: "short", day: "numeric", month: "short" }) : "",
                    })
                  : t("shop_status_paid")}
              </span>
            )}
          </span>
          <Icon name="chevronRight" size={20} />
        </Link>
      )}
      {failed.length > 0 && <LoadError compact onRetry={() => results.forEach((r) => r.isError && void r.refetch())} />}
    </section>
  );
}
