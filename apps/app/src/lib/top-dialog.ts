// Back with a sheet or dialog open closes it first, as Escape does (Android's back button: lib/native/shell.ts; the Duo's
// system Back: Shell.tsx).

/** Closes the sheet or dialog on top, as Escape does. False when none is open. */
export function closeTopDialog(doc: Pick<Document, "querySelectorAll"> = document): boolean {
  const open = [...doc.querySelectorAll("dialog[open]")];
  const top = open[open.length - 1];
  if (!top) return false;
  // The same event Escape sends: the dialog's own handler decides (some can't be dismissed).
  top.dispatchEvent(new Event("cancel", { cancelable: true }));
  return true;
}
