"use client";
// The contact button on a club listing with a confirmed buyer (Marketplace
// plan, Task 6). Pressing it asks the server (a step-up action that logs the
// reveal) for the buyer's email, then shows a mailto: link built with
// contactMailto, which encodes each part: nothing in a title can add a
// recipient or a body. The words come from the page (its language).
import { useActionState } from "react";
import { contactMailto } from "@luvallplay/core/marketplace";
import { kit } from "@/components/admin/kit";
import { contactAction, type ContactState } from "./act";

export function ContactButton({ listingId, label, writeTo }: { listingId: number; label: string; writeTo: string }) {
  const [state, run, pending] = useActionState<ContactState, FormData>(contactAction, null);
  if (state?.ok) {
    const { email, subject, name } = state.contact;
    return (
      <a className={kit.btn} href={contactMailto(email, subject)}>
        {writeTo.replace("{name}", name)} ({email})
      </a>
    );
  }
  return (
    <form action={run} className={kit.rowActions}>
      <input type="hidden" name="id" value={listingId} />
      <button type="submit" className={kit.btnSecondary} disabled={pending} aria-busy={pending || undefined}>
        {pending ? "…" : label}
      </button>
      {state && !state.ok && <span className={kit.sub}>{state.message}</span>}
    </form>
  );
}
