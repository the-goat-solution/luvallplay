// Editing a listing (/market/<id>?edit=1): the seller's own, while it is for
// sale or has expired; the form is the new listing's (ListingForm.tsx),
// filled from the listing with its photos (market.listing gives the seller
// their ids). A listing with an accepted buyer can't be changed (the server
// answers 409 committed): this page says so in place, with the way on.
import { Link, useParams } from "@tanstack/react-router";
import { Icon } from "../../components/Icon.tsx";
import { LoadError } from "../../components/LoadError.tsx";
import { useListing } from "./data.ts";
import { MarketGate, MarketSkeleton, Missing } from "./Gate.tsx";
import { ListingForm } from "./ListingForm.tsx";
import type { MarketMe } from "./logic.ts";
import { useMarketT } from "./words.ts";

export default function EditListingScreen() {
  const { t } = useMarketT();
  const { id = "" } = useParams({ strict: false }) as { id?: string };
  return (
    <MarketGate need="joined" skeleton={<MarketSkeleton title={t("form_edit_title")} kind="card" />}>
      {(me) => <Edit key={id} id={id} me={me} />}
    </MarketGate>
  );
}

function Edit({ id, me }: { id: string; me: MarketMe }) {
  const { t } = useMarketT();
  const listingId = /^[1-9][0-9]{0,15}$/.test(id) ? Number(id) : null;
  const valid = listingId !== null && Number.isSafeInteger(listingId);
  const listing = useListing(listingId ?? 0, valid);
  if (!valid || (listing.error as { status?: number } | null)?.status === 404) return <Missing text={t("listing_missing")} />;
  if (!listing.data) {
    return listing.isError ? (
      <section className="screen stack" data-screen="nav_market" data-state="error">
        <LoadError onRetry={() => void listing.refetch()} />
      </section>
    ) : (
      <MarketSkeleton title={t("form_edit_title")} kind="card" />
    );
  }
  const l = listing.data;
  if (!l.mine || !l.own) return <Missing text={t("listing_missing")} />;
  const status = l.own.status;
  if (status !== "active" && status !== "expired") {
    return (
      <section className="screen stack market" data-screen="nav_market" data-state="locked" data-listing={l.id}>
        <Link to="/market/$id" params={{ id: String(l.id) }} className="back">
          <Icon name="chevronLeft" size={20} />
          {t("edit_back")}
        </Link>
        <div className="card stack">
          <h1 className="title">{t("form_edit_title")}</h1>
          <p className="notice" role="status" data-testid="edit-locked">{t(status === "committed" ? "edit_committed" : "edit_ended")}</p>
          <div className="actions">
            <Link to="/market/$id" params={{ id: "mine" }} className="button button-primary">{t("my_listings")}</Link>
          </div>
        </div>
      </section>
    );
  }
  return <ListingForm me={me} editing={l} />;
}
