// Reading an amount typed or sent in major units (money.ts re-exports it).
// Its own module so the players' app's first screen, which bundles money.ts,
// doesn't carry it: only the Marketplace's listing form parses prices there.
import { currencyExponent } from "./money.ts";

/**
 * An amount typed or sent in major units → minor units, exactly (no binary
 * floating point: "19.99" is 1999, not 1998.9999…). Accepts a number or a
 * plain decimal string with "." as the decimal mark. Returns null when it
 * isn't an amount or has more decimal places than the currency allows
 * ("10.5" VND is not an amount of dong).
 */
export function toMinor(major: number | string, currency: string): number | null {
  const exp = currencyExponent(currency);
  let text: string;
  if (typeof major === "number") {
    if (!Number.isFinite(major)) return null;
    // The shortest decimal that reads back as this number: 19.99 → "19.99".
    text = String(major);
    if (/e/i.test(text)) text = major.toFixed(exp + 2).replace(/\.?0+$/, "");
  } else {
    text = major.trim();
  }
  const m = /^(-)?(\d+)(?:\.(\d+))?$/.exec(text);
  if (!m) return null;
  const fraction = (m[3] ?? "").replace(/0+$/, "");
  if (fraction.length > exp) return null;
  const value = Number(m[2]) * 10 ** exp + Number(fraction.padEnd(exp, "0") || "0");
  if (!Number.isSafeInteger(value)) return null;
  return m[1] && value !== 0 ? -value : value;
}
