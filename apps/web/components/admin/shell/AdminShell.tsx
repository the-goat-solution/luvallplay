"use client";

import { Suspense, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { AdminLink } from "@/components/admin/AdminLink";
import { CountBadge } from "@/components/admin/kit";
import { FlashToast } from "@/components/admin/FlashToast";
import { activeHref, type BadgeKey, type NavGroup } from "@/components/admin/nav-config";
import s from "./shell.module.css";
import { clubShortName } from "@/lib/club-brand";
import { AdminLangProvider } from "@/components/admin/AdminLang";
import { at, navLabel } from "@luvallplay/i18n/admin";
import type { AccountLang, Lang } from "@luvallplay/i18n";
import type { AdminTheme } from "@/lib/admin-theme";

// The admin frame: a sidebar on wide screens; on a phone, a top bar with a
// menu button that slides the same sidebar in. Pages render inside <main>.
export function AdminShell({
  groups,
  badges,
  who,
  lang,
  textLang,
  theme,
  children,
}: {
  groups: NavGroup[];
  badges: Partial<Record<BadgeKey, number>>;
  /** Signed-in admin's name (null only if the session vanished mid-request). */
  who: string | null;
  /** The signed-in admin's language (their account setting). */
  lang: Lang;
  /** The language of the admin's own words (Chinese is "zh" here; `lang` is English for it). Phase Z3. */
  textLang?: AccountLang;
  /** The club's colours (CSS custom properties) and logo: lib/admin-theme.ts. */
  theme?: AdminTheme;
  children: ReactNode;
}) {
  const pathname = usePathname() ?? "/admin";
  const current = activeHref(pathname, groups);
  const [open, setOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  const currentLabel = groups.flatMap((g) => g.items).find((i) => i.href === current)?.label;
  const tl: AccountLang = textLang ?? lang;
  const currentTitle = currentLabel ? navLabel(tl, currentLabel) : at(tl, "shell_club_admin");
  const attention = (Object.values(badges) as number[]).reduce((a, b) => a + (b > 0 ? b : 0), 0);

  // Close the phone menu once the next page is showing.
  const [prevPathname, setPrevPathname] = useState(pathname);
  if (pathname !== prevPathname) {
    setPrevPathname(pathname);
    setOpen(false);
  }
  // The phone menu is a dialog of sorts: focus goes into it when it opens and back to its button when it closes.
  useEffect(() => {
    if (open) closeButtonRef.current?.focus();
    else if (wasOpen.current) menuButtonRef.current?.focus();
    wasOpen.current = open;
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div className={s.shell} style={theme?.vars as CSSProperties | undefined} lang={tl === "zh" ? "zh-Hans" : lang}>
      <a href="#admin-main" className={s.skipLink}>
        {at(tl, "shell_skip")}
      </a>
      <header className={s.topbar}>
        <button
          ref={menuButtonRef}
          type="button"
          className={s.menuButton}
          aria-label={at(tl, "shell_open_menu")}
          aria-expanded={open}
          aria-controls="admin-sidebar"
          onClick={() => setOpen(true)}
        >
          <span aria-hidden>☰</span>
          {attention > 0 && <span className={s.dot} aria-hidden />}
        </button>
        <span className={s.topTitle}>{currentTitle}</span>
      </header>

      {open && <div className={s.scrim} onClick={() => setOpen(false)} aria-hidden />}

      <aside id="admin-sidebar" className={`${s.sidebar} ${open ? s.sidebarOpen : ""}`} aria-label={at(tl, "shell_club_admin")}>
        <div className={s.brand}>
          <AdminLink href="/admin" className={s.brandLink}>
            {theme?.logoUrl && (
              // The club's own logo, at a fixed small size; its name says who it is.
              <img src={theme.logoUrl} alt="" className={s.brandLogo} />
            )}
            <span className={s.brandText}>
              {clubShortName()}
              <span className={s.brandSub}>{at(tl, "shell_club_admin")}</span>
            </span>
          </AdminLink>
          <button ref={closeButtonRef} type="button" className={s.closeButton} aria-label={at(tl, "shell_close_menu")} onClick={() => setOpen(false)}>
            ✕
          </button>
        </div>

        <nav className={s.nav} aria-label={at(tl, "shell_main_menu")}>
          {groups.map((g) => (
            <div key={g.label || "home"} className={s.group}>
              {g.label && <div className={s.groupLabel}>{navLabel(tl, g.label, true)}</div>}
              <ul className={s.items}>
                {g.items.map((item) => {
                  const isActive = item.href === current;
                  return (
                    <li key={item.href}>
                      <AdminLink
                        href={item.href}
                        current={isActive}
                        prefetchShell
                        className={`${s.item} ${isActive ? s.itemActive : ""}`}
                      >
                        <span className={s.itemLabel}>{navLabel(tl, item.label)}</span>
                        {item.badge && <CountBadge n={badges[item.badge] ?? 0} label={(n) => at(tl, "shell_new_count", { n })} />}
                      </AdminLink>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className={s.footer}>
          <a href="/casual-play" target="_blank" rel="noopener" className={s.footerLink}>
            {at(tl, "shell_court_board")}
            <span className={s.srOnly}> {at(tl, "shell_new_tab")}</span>
          </a>
          {who !== null ? (
            // Signed in as yourself: admin is part of your account, so the way
            // out is back to your profile (sign out lives in Settings).
            <a href="/profile" className={s.footerLink}>
              <span className={s.who}>{who}</span>
              {at(tl, "shell_my_profile")}
            </a>
          ) : (
            <a href="/login?next=/admin" className={s.footerLink}>
              {at(tl, "shell_sign_in")}
            </a>
          )}
        </div>
      </aside>

      {/* useSearchParams needs a Suspense boundary of its own. */}
      <Suspense fallback={null}>
        <FlashToast pathname={pathname} lang={lang} />
      </Suspense>
      <main className={s.main} id="admin-main" tabIndex={-1}>
        <AdminLangProvider lang={lang} textLang={tl}>{children}</AdminLangProvider>
      </main>
    </div>
  );
}
