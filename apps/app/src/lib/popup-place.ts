// Where a small popup (the "···" menu, components/OverflowMenu.tsx; the note behind an "i", components/InfoTip.tsx)
// goes so the whole of it can be seen: under its button when there is room, over it when there isn't, and when neither
// side holds it, on the roomier side with a scroll of its own. Sideways it lines up with its button and is moved just
// enough to stay inside. The room is the window (less the tab bar fixed at its foot), and inside a dialog the dialog's
// own box: a sheet's sticky foot, its scrolling body or a screen's edge never hides part of it.
//
// The popup is `position: fixed` (its own CSS) and a popover, so a scrolling box around it (a sheet's body) never clips
// it and a card's stacking never covers it; this sets its top, left and max height in the window's coordinates,
// corrected for an ancestor that makes itself the popup's frame (a transform, a sheet's animation) where there are no
// popovers.

export type Box = { left: number; top: number; right: number; bottom: number };
export type Placed = { top: number; left: number; maxHeight: number | null; side: "below" | "above" };

const GAP = 6;
const EDGE = 8;

/** Pure: where a popup of `size` goes beside `anchor` inside `room`. `align` "end" lines up the right edges (a menu under its "···"), "start" the left edges (a note under its "i"). */
export function placeBox(anchor: Box, size: { width: number; height: number }, room: Box, align: "start" | "end" = "end"): Placed {
  const below = room.bottom - anchor.bottom - GAP;
  const above = anchor.top - room.top - GAP;
  const side = size.height <= below || below >= above ? "below" : "above";
  const space = Math.max(0, side === "below" ? below : above);
  const height = Math.min(size.height, space);
  const top = side === "below" ? anchor.bottom + GAP : anchor.top - GAP - height;
  const want = align === "end" ? anchor.right - size.width : anchor.left;
  const left = Math.max(room.left, Math.min(want, room.right - size.width));
  return { top: Math.round(top), left: Math.round(left), maxHeight: size.height > space ? Math.floor(space) : null, side };
}

/** The room a popup opened from `anchor` has: the visible window less the tab bar at its foot, inside the open dialog that holds it. */
export function roomFor(anchor: Element): Box {
  const vv = window.visualViewport;
  const room: Box = vv
    ? { left: vv.offsetLeft + EDGE, top: vv.offsetTop + EDGE, right: vv.offsetLeft + vv.width - EDGE, bottom: vv.offsetTop + vv.height - EDGE }
    : { left: EDGE, top: EDGE, right: document.documentElement.clientWidth - EDGE, bottom: window.innerHeight - EDGE };
  const dialog = anchor.closest("dialog[open]");
  if (dialog) {
    const d = dialog.getBoundingClientRect();
    return { left: Math.max(room.left, d.left + EDGE), top: Math.max(room.top, d.top + EDGE), right: Math.min(room.right, d.right - EDGE), bottom: Math.min(room.bottom, d.bottom - EDGE) };
  }
  // The app's navigation is fixed over the page: a tab bar at the foot (the popup stays above it), or a rail at a side
  // (the popup stays beside it).
  const bar = document.querySelector(".shell-nav")?.getBoundingClientRect();
  if (bar && bar.height > 0 && bar.width > 0) {
    if (bar.width > window.innerWidth / 2) {
      if (bar.top > window.innerHeight / 2) room.bottom = Math.min(room.bottom, bar.top - EDGE);
    } else if (bar.left > window.innerWidth / 2) room.right = Math.min(room.right, bar.left - EDGE);
    else room.left = Math.max(room.left, bar.right + EDGE);
  }
  // On a page, the content's own edges (its padding keeps clear of the safe area and the side rail).
  const main = anchor.closest(".shell-main");
  if (main) {
    const m = main.getBoundingClientRect();
    const pad = getComputedStyle(main);
    room.left = Math.max(room.left, m.left + parseFloat(pad.paddingLeft) - 4);
    room.right = Math.min(room.right, m.right - parseFloat(pad.paddingRight) + 4);
  }
  return room;
}

/** Places `popup` (position: fixed; `popover="manual"`) beside `anchor`. Where the browser has popovers it is shown in the
 * top layer first (over every card and the tab bar, and over the dialog it was opened from); elsewhere (iOS before 17)
 * it stays fixed in its place. */
export function placePopup(anchor: Element, popup: HTMLElement, align: "start" | "end" = "end") {
  if (typeof popup.showPopover === "function" && popup.hasAttribute("popover") && !popup.matches(":popover-open")) popup.showPopover();
  const s = popup.style;
  s.maxHeight = "";
  s.maxWidth = "";
  s.margin = "0";
  s.top = "0px";
  s.left = "0px";
  s.right = "auto";
  s.bottom = "auto";
  // Never wider than the room (very large text beside the side rail): its own max width, or the room's if less.
  const room = roomFor(anchor);
  const own = parseFloat(getComputedStyle(popup).maxWidth);
  s.maxWidth = `${Math.floor(Math.min(Number.isFinite(own) ? own : Infinity, room.right - room.left))}px`;
  // Where 0,0 lands: not the window's corner when an ancestor is the popup's frame.
  const origin = popup.getBoundingClientRect();
  const p = placeBox(anchor.getBoundingClientRect(), { width: origin.width, height: origin.height }, room, align);
  s.top = `${p.top - origin.top}px`;
  s.left = `${p.left - origin.left}px`;
  if (p.maxHeight !== null) s.maxHeight = `${p.maxHeight}px`;
  popup.dataset.side = p.side;
}
