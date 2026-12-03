// One club's look on one element (the new navigation, lib/nav-flag.ts): wherever a club's own thing shows — its page,
// its card, row, pin or shortcut, its posts, its next play day — that element wears the club's colours and faces.
// The colours are variables on the element (lib/theme.ts); styles/app.css, "Whose font", gives it the faces. The rest
// of the app stays in Luvallplay's look.
import { createElement, useCallback, type ReactNode } from "react";
import { useMode, type ClubConfig } from "../hooks.tsx";
import { applyClubFonts } from "../lib/club-fonts.ts";
import { navV2Enabled } from "../lib/nav-flag.ts";
import { applyTheme, type Mode } from "../lib/theme.ts";

type Theme = ClubConfig["theme"] | null | undefined;

/**
 * Where a club's look comes from: its config, else its entry in a list of clubs (yours, or the directory), which
 * carries the look too, so a club wears it even where its config can't be read.
 */
export type LookSource = { theme?: Theme } | null | undefined;

/** Dress `el` in a club's look, or take it off again when there is none. */
export function wearClubLook(el: HTMLElement, theme: Theme, mode: Mode): void {
  if (!navV2Enabled()) return;
  if (theme) {
    applyTheme(el, theme, mode);
    el.setAttribute("data-look-scope", "");
    // What styles/app.css gives the faces to: set here only, so the shell's own use of a club's colours (over the
    // stage, the old navigation) stays as it is.
    el.setAttribute("data-club-look", "");
    applyClubFonts(theme.fonts ?? []);
  } else if (el.hasAttribute("data-club-look")) {
    applyTheme(el, null, mode);
    delete el.dataset.look;
    el.removeAttribute("data-theme");
    el.removeAttribute("data-look-scope");
    el.removeAttribute("data-club-look");
  }
}

/** For an element's `ref`: it wears this club's look (nobody's: none). */
export function useClubLook(source: LookSource) {
  const mode = useMode();
  const theme = source?.theme;
  return useCallback(
    (el: HTMLElement | null) => {
      if (el) wearClubLook(el, theme, mode);
    },
    [theme, mode],
  );
}

/**
 * Wraps something of one club's that has no element of its own to dress; it takes no part in the layout. With the old
 * navigation there is no wrapper at all, so those screens stay as they were.
 */
export function ClubSurface({ config, children }: { config: LookSource; children: ReactNode }) {
  const ref = useClubLook(config);
  return navV2Enabled() ? createElement("div", { ref, className: "club-surface" }, children) : children;
}
