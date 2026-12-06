// The Luvallplay frame (decision AM): the page's look (the club's after
// sign-in or on a club's invite link, Luvallplay's otherwise), the document
// language, and the small "on Luvallplay" footer mark.
import { useEffect, useLayoutEffect, type ReactNode } from "react";
import { useMode, useUiLang, useT, type ClubConfig } from "./hooks.tsx";
import { applyTheme } from "./lib/theme.ts";
import { applyClubFonts } from "./lib/club-fonts.ts";

const LUVALLPLAY_THEME_COLOR = { light: "#0e6b4f", dark: "#0b1b2b" };

/** Dresses the page. `club` null: Luvallplay's own look. `page` names the screen in the tab's title ("Arena · Three Wolves · Luvallplay"). */
export function useLook(club: ClubConfig | null, page?: string): void {
  const mode = useMode();
  const lang = useUiLang();
  const theme = club?.theme ?? null;
  // Before the page paints, so a screen never shows a frame in the look it is leaving (and moves as its fonts swap).
  useLayoutEffect(() => {
    applyClubFonts(theme?.fonts ?? []);
  }, [theme]);
  useLayoutEffect(() => {
    const primary = applyTheme(document.documentElement, theme, mode);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", primary ?? LUVALLPLAY_THEME_COLOR[mode]);
  }, [theme, mode]);
  useEffect(() => {
    document.documentElement.lang = lang.replace("zh", "zh-Hans");
  }, [lang]);
  useEffect(() => {
    document.title = [page, club?.club.name, "Luvallplay"].filter(Boolean).join(" · ");
  }, [club, page]);
}

export function OnLuvallplay() {
  const t = useT();
  return (
    <p className="on-luvallplay">
      <LuvallplayMark /> {t("on_luvallplay")}
    </p>
  );
}

// The Luvallplay mark (apps/site/public/brand/luvallplay-mark.svg) in one
// colour, so it takes the club's colour on the splash and the muted ink in
// the footer. The app icon's colours are in scripts/icons.mjs.
const MARK_BODY = "M241.38,659.72C203.43,656.85 170.97,630.70 160.13,594.28C148.89,556.52 162.97,515.99 195.29,493.08C205.10,486.12 214.32,481.97 234.50,475.42C303.98,452.87 304.65,452.65 309.31,450.78C314.10,448.86 317.19,446.82 318.18,444.90C318.67,443.95 318.67,442.04 318.17,441.11C317.30,439.43 315.10,437.87 311.75,436.53C307.07,434.67 306.93,434.63 209.00,408.88C133.49,389.01 133.72,389.08 127.50,386.83C113.25,381.68 102.20,374.72 91.87,364.38C73.97,346.49 64.40,323.40 64.40,298.12C64.40,272.85 73.97,249.76 91.87,231.87C107.18,216.55 125.53,207.70 147.88,204.84C153.13,204.17 163.95,204.23 169.38,204.97C176.26,205.91 182.84,207.40 185.04,208.52C186.69,209.36 187.75,210.51 190.08,213.99C194.40,220.46 195.78,222.26 202.41,230.12C204.49,232.60 240.08,276.08 281.49,326.75C322.90,377.42 357.56,419.75 358.52,420.83C361.07,423.69 363.12,425.40 365.38,426.52C369.95,428.79 374.31,428.77 379.00,426.46C380.80,425.58 381.55,424.99 383.90,422.65C385.89,420.65 407.99,393.74 462.75,326.62C504.60,275.34 540.31,231.63 542.12,229.50C547.83,222.77 549.36,220.74 554.94,212.51C557.42,208.85 559.35,207.87 567.12,206.28C574.31,204.81 578.14,204.43 585.88,204.41C593.33,204.39 596.44,204.66 603.16,205.89C627.41,210.34 649.41,224.61 663.34,244.91C674.34,260.96 679.85,278.71 679.85,298.12C679.85,312.99 676.78,326.26 670.25,339.62C660.58,359.39 642.79,376.16 622.62,384.55C613.79,388.22 618.41,386.94 530.25,410.13C438.19,434.34 436.89,434.69 432.25,436.53C427.58,438.39 425.44,440.42 425.44,443.00C425.44,446.48 429.02,448.87 440.12,452.80C442.05,453.48 456.45,458.20 472.12,463.29C487.80,468.38 504.59,473.83 509.43,475.40C526.08,480.82 533.57,483.82 541.12,488.12C561.96,499.96 577.36,519.25 584.12,541.97C597.85,588.11 573.56,636.96 528.38,654.06C490.87,668.26 448.37,656.20 423.58,624.32C416.18,614.80 411.12,604.68 406.65,590.45C405.33,586.26 395.10,551.32 391.25,537.88C383.70,511.48 382.05,506.16 380.35,502.58C376.08,493.62 367.92,493.62 363.65,502.58C361.96,506.13 360.25,511.66 353.00,537.00C350.10,547.12 338.22,587.87 336.96,592.00C330.68,612.60 320.07,628.42 304.35,640.65C286.52,654.51 263.72,661.41 241.38,659.72Z";
const MARK_HEART = "M370.37,417.01C369.81,416.73 368.84,415.97 368.21,415.31C367.58,414.66 332.49,371.83 290.24,320.12C247.99,268.42 211.95,224.40 210.15,222.29C199.31,209.58 193.80,200.28 189.34,187.12C179.83,159.12 183.88,128.33 200.36,103.38C216.44,79.02 242.07,63.61 271.75,60.45C275.46,60.06 286.29,60.06 290.00,60.45C311.40,62.73 330.07,71.01 345.92,85.26C354.30,92.79 361.04,101.67 367.26,113.34C369.64,117.80 370.55,118.86 372.00,118.86C373.45,118.86 374.36,117.80 376.74,113.34C379.17,108.79 380.67,106.24 383.01,102.75C397.68,80.81 421.10,65.74 447.25,61.40C453.35,60.39 456.42,60.15 463.12,60.15C469.83,60.15 472.90,60.39 479.00,61.40C508.08,66.22 533.19,83.98 547.70,110.00C558.48,129.34 562.25,152.99 557.99,174.52C554.47,192.32 547.38,206.54 534.63,221.36C533.08,223.16 497.25,266.98 455.00,318.75C412.75,370.52 377.56,413.59 376.80,414.46C374.32,417.30 372.41,418.06 370.37,417.01Z";

/** `brand`: in its own colours (the accent figure and the coral heart), on the signed-out hero. */
export function LuvallplayMark({ size = 16, brand = false }: { size?: number; brand?: boolean }) {
  return (
    <svg className={brand ? "mark mark-brand" : "mark"} width={size} height={size} viewBox="64.4 53.25 615.5 615.5" fill="currentColor" aria-hidden="true" focusable="false">
      <path className="mark-body" d={MARK_BODY} />
      <path className="mark-heart" d={MARK_HEART} />
    </svg>
  );
}

export function Splash() {
  const t = useT();
  return (
    <div className="splash" role="status" aria-live="polite">
      <LuvallplayMark size={56} />
      <span className="visually-hidden">{t("loading")}</span>
    </div>
  );
}

export function Notice({ tone = "info", children }: { tone?: "info" | "error"; children: ReactNode }) {
  return (
    <p className={`notice notice-${tone}`} role={tone === "error" ? "alert" : "status"}>
      {children}
    </p>
  );
}
