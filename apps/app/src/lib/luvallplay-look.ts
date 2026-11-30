// Luvallplay's own tokens as custom properties, for a part of a page that
// wears Luvallplay's look inside a club's (Home's "Across Luvallplay" area).
// Imported only when such a part is shown, so the colour schemes stay out of
// the first screen's script.
import { DEFAULT_SCHEME, schemeTheme } from "@luvallplay/ui";
import { themeVars, type Mode } from "./theme.ts";

export function luvallplayVars(mode: Mode): Record<string, string> {
  return themeVars(schemeTheme(DEFAULT_SCHEME, mode));
}
