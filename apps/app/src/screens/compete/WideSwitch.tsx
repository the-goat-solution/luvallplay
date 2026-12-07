// The person's own switch for the wider skill-rating boards (build sheet N1), in Settings' Privacy card: what it does, and
// the one button that turns it on (through the same sheet Compete uses, which asks for the 18-or-over confirmation) or
// off (at once, no question). Off unless they turn it on; nobody is told either way. Loaded with Settings' Privacy card,
// never on the first screen.
import { useId, useState } from "react";
import { useCompeteT } from "./words.ts";
import { WideSheet, useWideBoards } from "./Scope.tsx";

export default function WideSwitch({ on }: { on: boolean }) {
  const w = useCompeteT();
  const id = useId();
  const [asking, setAsking] = useState(false);
  const off = useWideBoards();
  return (
    <div className="stack" role="group" aria-labelledby={`${id}-title`}>
      <p id={`${id}-title`}><strong>{w("compete_wide_switch")}</strong></p>
      <p className="muted small">{w("compete_wide_switch_hint")}</p>
      {off.isError && <p className="notice notice-error" role="alert">{w("compete_wide_failed")}</p>}
      <div className="actions">
        {on ? (
          <button type="button" className="button" disabled={off.isPending} onClick={() => off.mutate(false)}>{w("compete_wide_off")}</button>
        ) : (
          <button type="button" className="button" aria-haspopup="dialog" onClick={() => setAsking(true)}>{w("compete_wide_title")}</button>
        )}
      </div>
      {asking && <WideSheet onClose={() => setAsking(false)} onDone={() => setAsking(false)} />}
    </div>
  );
}
