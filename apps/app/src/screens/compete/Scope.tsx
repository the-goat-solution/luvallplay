// Compete's scope control for the skill-rating board (build sheet N1): Club, and the wider boards City, Country and World
// that have people on them, offered only to someone who turned wider boards on; for everyone else, one quiet button that
// explains and asks (an 18-or-over confirmation, in a sheet). Wider boards are the person's own choice and only theirs:
// nothing is announced to anyone either way. A chunk of its own, loaded only when the rating board is shown.
import { useId, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ResponseOf } from "@luvallplay/api/contract";
import { api } from "../../app.ts";
import { Dialog } from "../../components/Dialog.tsx";
import { Icon } from "../../components/Icon.tsx";
import { useCompeteT } from "./words.ts";
import "../../styles/compete.css";

export type Global = NonNullable<ResponseOf<"ratings.board">["global"]>;
export type Scope = "club" | "city" | "country" | "world";

/** Turns wider boards on (with the 18-or-over confirmation) or off. Either way the boards and the profile are read again. */
export function useWideBoards() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (on: boolean) => api.account.privacy(on ? { globalBoards: true, adultConfirmed: true } : { globalBoards: false }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["ratings"] });
      void queryClient.invalidateQueries({ queryKey: ["profile"] });
    },
  });
}

const LABEL = { club: "compete_scope_club", city: "compete_scope_city", country: "compete_scope_country", world: "compete_scope_world" } as const;

/** The consent: what others see, the 18-or-over confirmation, and the one button. */
export function WideSheet({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const w = useCompeteT();
  const turnOn = useWideBoards();
  const [adult, setAdult] = useState(false);
  const [asked, setAsked] = useState(false);
  const id = useId();
  return (
    <Dialog label={w("compete_wide_title")} onClose={onClose} className="filters-sheet sheet">
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          setAsked(true);
          if (!adult) return;
          turnOn.mutate(true, { onSuccess: onDone });
        }}
      >
        <div className="filters-head">
          <h2>{w("compete_wide_title")}</h2>
          <button type="button" className="icon-button" aria-label={w("compete_close")} onClick={onClose}>
            <Icon name="close" size={22} />
          </button>
        </div>
        <p>{w("compete_wide_body")}</p>
        <label className="choice">
          <input type="checkbox" checked={adult} aria-describedby={asked && !adult ? `${id}-need` : undefined} onChange={(e) => setAdult(e.target.checked)} />
          <span>{w("compete_wide_adult")}</span>
        </label>
        {asked && !adult && <p id={`${id}-need`} className="notice notice-error" role="alert">{w("compete_wide_adult_needed")}</p>}
        {turnOn.isError && <p className="notice notice-error" role="alert">{w("compete_wide_failed")}</p>}
        <div className="filters-actions">
          <button type="submit" className="button button-primary" disabled={turnOn.isPending}>{w("compete_wide_on")}</button>
          <button type="button" className="button button-quiet" onClick={onClose}>{w("compete_close")}</button>
        </div>
      </form>
    </Dialog>
  );
}

/**
 * The scopes with data, as one segmented control, Club first. Not on wider boards yet: the one button that opens the
 * sheet. `global` is the server's word on who is on and which scopes have people.
 */
export default function ScopeBar({ global, scope, onScope }: { global: Global | undefined; scope: Scope; onScope: (s: Scope) => void }) {
  const w = useCompeteT();
  const [asking, setAsking] = useState(false);
  if (!global) return null;
  if (!global.optedIn) {
    return (
      <div className="compete-scope">
        <button type="button" className="button button-quiet compete-wide-more" aria-haspopup="dialog" onClick={() => setAsking(true)}>
          {w("compete_wide_more")}
        </button>
        <p className="muted small">{w("compete_scope_hint")}</p>
        {asking && <WideSheet onClose={() => setAsking(false)} onDone={() => setAsking(false)} />}
      </div>
    );
  }
  const options: Scope[] = ["club", ...global.scopes.map((s) => s.scope)];
  return (
    <div className="compete-scope">
      <span className="visually-hidden" id="compete-scope-label">{w("compete_scope")}</span>
      <div className="segmented" role="group" aria-labelledby="compete-scope-label">
        {options.map((s) => (
          <button key={s} type="button" aria-pressed={scope === s} onClick={() => onScope(s)}>{w(LABEL[s])}</button>
        ))}
      </div>
    </div>
  );
}

/** At the foot of a wider board: that you are on it, what is shown, and the way off. */
export function WideFoot({ onOff }: { onOff: () => void }) {
  const w = useCompeteT();
  const turnOff = useWideBoards();
  return (
    <div className="compete-wide-foot stack">
      <p className="muted small">{w("compete_wide_on_note")}</p>
      {turnOff.isError && <p className="notice notice-error" role="alert">{w("compete_wide_failed")}</p>}
      <button type="button" className="button button-quiet" disabled={turnOff.isPending} onClick={() => turnOff.mutate(false, { onSuccess: onOff })}>
        {w("compete_wide_off")}
      </button>
    </div>
  );
}
