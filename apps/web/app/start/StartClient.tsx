"use client";
// The two small client parts of the public "Start your club" pages: a submit
// button that shows it is working, and the captcha on the last step (its
// token goes in a plain form field the server action reads).
import { useCallback, useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { TurnstileWidget } from "@/components/TurnstileWidget";

export function PendingButton({ children, pendingText, className, name, value }: { children: ReactNode; pendingText: string; className: string; name?: string; value?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={className} disabled={pending} aria-busy={pending} name={name} value={value}>
      {pending ? pendingText : children}
    </button>
  );
}

export function Captcha() {
  const [token, setToken] = useState("");
  const onToken = useCallback((t: string) => setToken(t), []);
  return (
    <>
      <TurnstileWidget onToken={onToken} />
      <input type="hidden" name="turnstile" value={token} />
    </>
  );
}
