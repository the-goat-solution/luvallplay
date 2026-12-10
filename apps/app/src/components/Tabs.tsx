// Tabs: one page's equal views side by side (Community's Posts and Marketplace; a profile's; Me's). The tab lives in
// the address (each tab is a real link, so a reload, a shared link and Back land on it), and choosing one replaces the
// address instead of adding a step, so Back leaves the page as it does from a bottom tab.
// - Roles tablist / tab / tabpanel; the chosen tab is the one stop for Tab, the arrow keys (and Home, End) move
//   between tabs and choose, and the focus stays on the tab.
// - Where each tab was scrolled to is kept while the app runs, and put back when you return to it.
// - They share the width evenly and never scroll the page sideways; a long name is cut with an ellipsis.
import { useEffect, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { stepTab } from "../lib/tabs.ts";

export type TabItem<Id extends string> = { id: Id; label: string; href: string; count?: number };

/** The tab the keyboard or a tap just chose (its element id): it takes the focus again once its page is drawn. */
let refocus: string | null = null;
/** Where each tab was scrolled to, by its element id. */
const scrolled = new Map<string, number>();
const scrollers = () => [...document.querySelectorAll<HTMLElement>('[data-scroll-restoration-id="main"], [data-scroll-restoration-id="shell"]')];

export const tabId = (base: string, id: string) => `${base}-tab-${id}`;
export const panelId = (base: string, id: string) => `${base}-panel-${id}`;

/**
 * `base`: a name for this set of tabs, the same on every page that shows it (it names the tabs and their panels).
 * `onChoose`: go to that tab's address, replacing this one and without scrolling to the top.
 */
export function Tabs<Id extends string>({ base, label, tabs, current, onChoose }: { base: string; label: string; tabs: readonly TabItem<Id>[]; current: Id; onChoose: (id: Id) => void }) {
  const here = tabId(base, current);
  useEffect(() => {
    const top = scrolled.get(here);
    const focusIt = refocus === here;
    if (!focusIt) return;
    refocus = null;
    // After the shell's own "a new screen takes the focus" (screens/Shell.tsx), which runs with this effect's round.
    const timer = window.setTimeout(() => {
      for (const el of scrollers()) if (el.scrollHeight > el.clientHeight) el.scrollTop = top ?? 0;
      document.getElementById(here)?.focus({ preventScroll: true });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [here]);
  const choose = (id: Id) => {
    if (id === current) return;
    scrolled.set(here, Math.max(0, ...scrollers().map((el) => el.scrollTop)));
    refocus = tabId(base, id);
    onChoose(id);
  };
  const onClick = (e: MouseEvent, id: Id) => {
    // A new tab or window (a modified click) is the link's own business.
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    choose(id);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const next = stepTab(tabs.map((t) => t.id), current, e.key);
    if (next === null) return;
    e.preventDefault();
    choose(next);
  };
  return (
    <div className="tabs" role="tablist" aria-label={label} onKeyDown={onKeyDown}>
      {tabs.map((t) => (
        <a key={t.id} id={tabId(base, t.id)} href={t.href} role="tab" aria-selected={t.id === current} aria-controls={panelId(base, t.id)} tabIndex={t.id === current ? 0 : -1} draggable={false} onClick={(e) => onClick(e, t.id)}>
          <span className="tab-label">{t.label}</span>
          {t.count !== undefined && <span className="tab-count">{t.count}</span>}
        </a>
      ))}
    </div>
  );
}

/** The chosen tab's content, named by its tab. Tab moves from the tabs into it. */
export function TabPanel({ base, id, className, children }: { base: string; id: string; className?: string; children: ReactNode }) {
  return (
    <div id={panelId(base, id)} role="tabpanel" aria-labelledby={tabId(base, id)} className={className ?? "stack tab-panel"}>
      {children}
    </div>
  );
}
