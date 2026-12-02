"use client";

// The colours on step 2 of the new-club wizard: the 12 tested schemes or the
// club's own two colours, with a preview of the club's name, a play day and a
// button in the colours chosen (made readable as the club's theme will be:
// packages/ui importBrand). Plain form fields: the server action reads them.
// The chosen colours reach the CSS as custom properties, as the admin frame
// sets the club's own (components/admin/shell/AdminShell.tsx).
import { useMemo, useState, type CSSProperties } from "react";
import { COLOR_SCHEMES, importBrand } from "@luvallplay/ui";
import { ot, type OnboardingKey } from "@luvallplay/i18n/onboarding";
import type { Lang } from "@luvallplay/i18n";
import k from "@/components/admin/kit/kit.module.css";
import s from "../onboarding.module.css";

type Colors = { primary: string; onPrimary: string; accent: string; onAccent: string };
const varsOf = (c: Colors) => ({ "--pv-primary": c.primary, "--pv-on-primary": c.onPrimary, "--pv-accent": c.accent, "--pv-on-accent": c.onAccent }) as CSSProperties;

export function LookPicker({ lang, scheme, primary, accent, clubName, logoUrl, disabled }: { lang: Lang; scheme: string | null; primary: string; accent: string; clubName: string; logoUrl: string | null; disabled: boolean }) {
  const t = (key: OnboardingKey) => ot(lang, key);
  const [choice, setChoice] = useState(scheme ?? "own");
  const [own, setOwn] = useState({ primary: primary || "#0e6b4f", accent: accent || "#d4f23c" });
  const colors: Colors = useMemo(() => {
    if (choice !== "own") return COLOR_SCHEMES.find((c) => c.id === choice)?.light ?? COLOR_SCHEMES[0].light;
    return importBrand(own)?.light ?? COLOR_SCHEMES[0].light;
  }, [choice, own]);

  return (
    <div className={s.twoCols}>
      <fieldset className={s.fieldset} disabled={disabled}>
        <legend className={s.legend}>{t("f_colours")}</legend>
        <div className={s.swatches}>
          {COLOR_SCHEMES.map((c) => (
            <label key={c.id} className={s.choice}>
              <input type="radio" name="scheme" value={c.id} checked={choice === c.id} onChange={() => setChoice(c.id)} />
              <span className={s.dots} aria-hidden="true" style={varsOf(c.light)}>
                <span className={`${s.dot} ${s.dotPrimary}`} />
                <span className={`${s.dot} ${s.dotAccent}`} />
              </span>
              {t(`scheme_${c.id}` as OnboardingKey)}
            </label>
          ))}
          <label className={s.choice}>
            <input type="radio" name="scheme" value="own" checked={choice === "own"} onChange={() => setChoice("own")} />
            {t("own_colours")}
          </label>
        </div>
        {choice === "own" && (
          <div className={s.colours}>
            <label className={k.field}>
              {t("f_primary")}
              <input className={s.colourInput} type="color" name="primary" value={own.primary} onChange={(e) => setOwn({ ...own, primary: e.target.value })} />
            </label>
            <label className={k.field}>
              {t("f_accent")}
              <input className={s.colourInput} type="color" name="accent" value={own.accent} onChange={(e) => setOwn({ ...own, accent: e.target.value })} />
            </label>
            <span className={k.sub}>{t("own_hint")}</span>
          </div>
        )}
      </fieldset>
      <div>
        <p className={k.sub}>{t("preview_label")}</p>
        <div className={s.preview} aria-hidden="true" style={varsOf(colors)}>
          <div className={s.previewHead}>
            {logoUrl && <img className={s.previewLogo} src={logoUrl} alt="" />}
            {clubName || t("untitled")}
          </div>
          <div className={s.previewBody}>
            <span>
              {t("preview_play_day")} <span className={s.previewBadge}>{t("preview_badge")}</span>
            </span>
            <span className={s.previewButton}>{t("preview_button")}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
