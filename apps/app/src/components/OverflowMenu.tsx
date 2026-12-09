// The "···" menu on a post, a comment, a profile (and, later, a Marketplace
// listing): a button that opens a short list of actions. Report and Block
// for other people's things, Delete for your own. Opens under its button,
// or over it when there's no room below (a sheet's foot, the tab bar, the
// screen's edge: lib/popup-place.ts), never cut off by a scrolling box. Escape, a tap outside or choosing an item closes it, and focus goes back
// to the button. Arrow keys move between the items.
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { placePopup } from "../lib/popup-place.ts";
import { Icon, type IconName } from "./Icon.tsx";
import "../styles/social.css";

export type MenuItem = { label: string; onSelect: () => void; danger?: boolean };

/** `icon`, `className` and `buttonClass` dress the same menu for another place (the pencil on Me's picture, screens/me/AvatarEdit.tsx); `busy` marks the button while an item's work is going; `align` "start" lines the menu up with the button's left edge instead of its right. */
export function OverflowMenu({ label, items, icon = "more", className, buttonClass, busy, align = "end" }: { label: string; items: readonly MenuItem[]; icon?: IconName; className?: string; buttonClass?: string; busy?: boolean; align?: "start" | "end" }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);

  // Placed before it is painted, and again when the window or a box around it moves.
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => button.current && list.current && placePopup(button.current, list.current, align);
    place();
    window.addEventListener("resize", place);
    window.visualViewport?.addEventListener("resize", place);
    document.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.visualViewport?.removeEventListener("resize", place);
      document.removeEventListener("scroll", place, true);
    };
  }, [open, align]);

  useEffect(() => {
    if (!open) return;
    list.current?.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
    const outside = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  const close = () => {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  };
  const onKey = (e: KeyboardEvent) => {
    const buttons = [...(list.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      buttons[(at + (e.key === "ArrowDown" ? 1 : buttons.length - 1)) % buttons.length]?.focus();
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  };

  if (items.length === 0) return null;
  return (
    <div className={className ? `overflow-menu ${className}` : "overflow-menu"} ref={box}>
      <button ref={button} type="button" className={buttonClass ? `icon-button ${buttonClass}` : "icon-button"} aria-busy={busy || undefined} aria-label={label} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen((o) => !o)}>
        <Icon name={icon} size={20} />
      </button>
      {/* A popover (the top layer, where the browser has it): no card's stacking or scrolling box can paint over it or cut it off. */}
      {open && (
        <ul ref={list} id={id} className="overflow-menu-list" role="menu" aria-label={label} onKeyDown={onKey} popover="manual">
          {items.map((item) => (
            <li key={item.label} role="none">
              <button
                type="button"
                role="menuitem"
                className={item.danger ? "overflow-menu-item overflow-menu-danger" : "overflow-menu-item"}
                onClick={() => {
                  close();
                  item.onSelect();
                }}
              >
                {item.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
