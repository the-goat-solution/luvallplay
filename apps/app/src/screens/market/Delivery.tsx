// How the buyer gets the item (Marketplace v2): delivery, pick-up, a public meet-up, any of them.
// - On a tile: three small icons for the ones offered, read aloud as one sentence.
// - On a listing: a chip each, icon and word.
import { Icon, type IconName } from "../../components/Icon.tsx";
import { deliveryList, type DeliveryOption, type MarketT } from "./logic.ts";

export const DELIVERY_ICON: Record<DeliveryOption, IconName> = { delivery: "truck", pickup: "bag", meetup: "people" };

export function deliveryLabel(option: DeliveryOption, t: MarketT): string {
  return t(`delivery_${option}` as "delivery_delivery");
}

/** The ways offered, as words in a row ("Delivery, Pick-up"). */
export function deliveryWords(options: readonly unknown[] | null | undefined, t: MarketT): string {
  return deliveryList(options).map((o) => deliveryLabel(o, t)).join(", ");
}

export function DeliveryIcons({ options, t }: { options: readonly unknown[] | null | undefined; t: MarketT }) {
  const list = deliveryList(options);
  if (list.length === 0) return null;
  return (
    <span className="delivery-icons muted">
      <span className="visually-hidden">{t("delivery_said", { ways: deliveryWords(list, t) })}</span>
      {list.map((o) => <Icon key={o} name={DELIVERY_ICON[o]} size={16} />)}
    </span>
  );
}

export function DeliveryChips({ options, t, label }: { options: readonly unknown[] | null | undefined; t: MarketT; label?: string }) {
  const list = deliveryList(options);
  if (list.length === 0) return null;
  return (
    <ul className="delivery-chips" aria-label={label ?? t("field_delivery")} data-testid="delivery-chips">
      {list.map((o) => (
        <li key={o} className="tag tag-quiet delivery-chip" data-delivery={o}>
          <Icon name={DELIVERY_ICON[o]} size={16} />
          {deliveryLabel(o, t)}
        </li>
      ))}
    </ul>
  );
}
