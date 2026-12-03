// The "···" menu on a post, a comment, a profile (and, later, a Marketplace
// listing): a button that opens a short list of actions. Report and Block
// for other people's things, Delete for your own. Opens under its button;
// Escape, a tap outside or choosing an item closes it, and focus goes back
// to the button. Arrow keys move between the items.
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Icon, type IconName } from "./Icon.tsx";
import "../styles/social.css";

export type MenuItem = { label: string; onSelect: () => void; danger?: boolean };

/** `icon`, `className` and `buttonClass` dress the same menu for another place (the pencil on Me's picture, screens/me/AvatarEdit.tsx); `busy` marks the button while an item's work is going. */
export function OverflowMenu({ label, items, icon = "more", className, buttonClass, busy }: { label: string; items: readonly MenuItem[]; icon?: IconName; className?: string; buttonClass?: string; busy?: boolean }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (!open) return;
    list.current?.querySelector<HTMLButtonElement>("button")?.focus();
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
      {open && (
        <ul ref={list} id={id} className="overflow-menu-list" role="menu" aria-label={label} onKeyDown={onKey}>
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
