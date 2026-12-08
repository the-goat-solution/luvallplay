// A link to another site (luvallplay.com's pages): a real anchor, so it can be
// copied and read by a screen reader, that opens through openOutside(): the
// in-app browser over the app in the store app, a new tab in a browser.
import type { MouseEvent, ReactNode } from "react";
import { openOutside } from "../lib/native/open.ts";

export function OutsideLink({ href, className, children, label }: { href: string; className?: string; children: ReactNode; /** Its name, for a link that shows only an icon. */ label?: string }) {
  const open = (e: MouseEvent) => {
    e.preventDefault();
    openOutside(href, undefined, (url) => void window.open(url, "_blank", "noopener"));
  };
  return (
    <a href={href} className={className} target="_blank" rel="noopener" onClick={open} aria-label={label} title={label}>
      {children}
    </a>
  );
}
