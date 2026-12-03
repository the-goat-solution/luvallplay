// A "back to …" link, or a form's Cancel and Save, that leads to the page just before: it goes back to it, as the top
// bar's Back does (the page where it was left, and no second copy of it for Back to step through). Anything else is
// left to the link or the navigate it already does. Only the new navigation keeps the trail (lib/trail.ts), so with
// it off these always do what they did.
import type { AnyRouter } from "@tanstack/react-router";
import { cameFrom } from "./trail.ts";

/** Goes back when `pathname` is the page just before; false when it isn't (the caller navigates). */
export function backIfCameFrom(router: AnyRouter, pathname: string): boolean {
  if (!router.history.canGoBack() || cameFrom(router.history.location.state.__TSR_index) !== pathname) return false;
  router.history.back();
  return true;
}

type Click = { defaultPrevented: boolean; button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; preventDefault(): void };

/** For a link's onClick: a plain click goes back instead of opening `pathname` anew. */
export const goesBack = (router: AnyRouter, pathname: string) => (e: Click) => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  if (backIfCameFrom(router, pathname)) e.preventDefault();
};
