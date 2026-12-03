// Home's shortcuts, under the status card: round icons for the places that
// aren't tabs (the messages, with what's unread; the membership; the club
// shop). The club feed has none: its card leads the club's area, a block
// rather than a button as well. It stands where Home's Messages card used to be, so
// the inbox is one tap from Home as before, and from the top bar always.
import { Link } from "@tanstack/react-router";
import { useT } from "../hooks.tsx";
import { Icon, type IconName } from "./Icon.tsx";

export type Shortcut = { to: "/inbox" | "/membership" | "/shop" | "/polls"; icon: IconName; label: string; count?: number; onOpen?: () => void };

export function QuickLinks({ items }: { items: Shortcut[] }) {
  const t = useT();
  const shown = items.slice(0, 4);
  if (shown.length === 0) return null;
  return (
    <nav className="quick-links" aria-label={t("home_quick_label")} data-count={shown.length}>
      {shown.map((it) => (
        <Link key={it.to} to={it.to} className="quick-link" onClick={it.onOpen}>
          <span className="quick-icon">
            <Icon name={it.icon} size={22} />
            {!!it.count && it.count > 0 && <span className="badge" aria-hidden="true">{it.count > 9 ? "9+" : it.count}</span>}
          </span>
          <span className="quick-label">{it.label}</span>
          {!!it.count && it.count > 0 && <span className="visually-hidden">, {t("me_inbox_unread", { n: it.count })}</span>}
        </Link>
      ))}
    </nav>
  );
}
