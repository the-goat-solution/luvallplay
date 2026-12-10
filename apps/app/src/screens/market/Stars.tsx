// Trade ratings as stars (Marketplace v2; "ratings" elsewhere in the app are badminton skill ratings).
// - Stars: five stars drawn for a number (halves too). Decorative: the words beside or inside say it.
// - RatingLine: a seller's rating in short, for a tile or the seller's block ("★ 4.8 (12)"), read aloud in
//   full; with no ratings it says "No ratings yet", never 0.
// - StarsInput: the five stars of the rating form, as five radio buttons (arrow keys, 44px each).
import { useId } from "react";
import { averageText, ratingCountText, starFill, type MarketT } from "./logic.ts";

const STAR = "M12 2.8l2.8 5.8 6.4.9-4.6 4.5 1.1 6.3L12 17.3l-5.7 3 1.1-6.3-4.6-4.5 6.4-.9Z";

function Star({ fill, size }: { fill: number; size: number }) {
  return (
    <span className="star" style={{ width: size, height: size }}>
      <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" focusable="false"><path d={STAR} /></svg>
      {fill > 0 && (
        <span className="star-on" style={{ width: `${fill * 100}%` }}>
          <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" focusable="false"><path d={STAR} /></svg>
        </span>
      )}
    </span>
  );
}

/** Five stars for `value` (0 to 5). `label` reads it aloud; without it the stars are decoration. */
export function Stars({ value, size = 16, label }: { value: number | null | undefined; size?: number; label?: string }) {
  return (
    <span className="stars" {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}>
      {starFill(value).map((f, i) => <Star key={i} fill={f} size={size} />)}
    </span>
  );
}

type Short = { average: number | null; count: number };

/** A rating in short: one star, the average, the count. `as` says whose role it is, for the words read aloud. */
export function RatingLine({ rating, t, lang, as = "seller", none = true }: { rating: Short | null | undefined; t: MarketT; lang: "en" | "vi"; as?: "seller" | "buyer" | "overall"; none?: boolean }) {
  const average = averageText(rating?.average, lang);
  if (!rating || rating.count === 0 || average === null) return none ? <span className="muted small rating-line rating-none">{t("ratings_none")}</span> : null;
  const said = t(as === "buyer" ? "rating_said_buyer" : as === "overall" ? "rating_said" : "rating_said_seller", { average, count: ratingCountText(rating.count, t) });
  return (
    <span className="rating-line small">
      <span className="visually-hidden">{said}</span>
      <span aria-hidden="true" className="rating-line-seen">
        <Star fill={1} size={14} />
        <strong>{average}</strong>
        <span className="muted">({rating.count})</span>
      </span>
    </span>
  );
}

/** The form's five stars: one group of radio buttons, each a star with its meaning ("4 stars: good"). */
export function StarsInput({ value, onChange, t, invalid, describedBy }: { value: number; onChange: (stars: number) => void; t: MarketT; invalid?: boolean; describedBy?: string }) {
  const name = useId();
  return (
    <span className="stars-input" role="radiogroup" aria-label={t("rate_stars_label")} aria-invalid={invalid || undefined} aria-describedby={describedBy} aria-required="true">
      {[1, 2, 3, 4, 5].map((n) => (
        <label key={n} className="stars-input-star" data-on={n <= value || undefined}>
          <input type="radio" name={name} value={n} checked={value === n} onChange={() => onChange(n)} className="visually-hidden" />
          <svg viewBox="0 0 24 24" width={32} height={32} aria-hidden="true" focusable="false"><path d={STAR} /></svg>
          <span className="visually-hidden">{t(`rate_star_${n}` as "rate_star_1")}</span>
        </label>
      ))}
    </span>
  );
}
