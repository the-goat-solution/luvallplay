// The Google service account (GOOGLE_SERVICE_ACCOUNT_EMAIL and
// GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY): Calendar sync, the photo safety check
// (SafeSearch) and the System check all read it here.
//
// A private key pasted into a hosting setting arrives in many shapes, and
// Node's key reader rejects all but one with "DECODER routines::unsupported"
// (production, 28 Nov to 2 Dec 2026: Calendar sync and SafeSearch both
// failed that way). Every shape seen in practice is put right here:
// - escaped line breaks ("\n", "\\n", "\r\n"), real Windows line breaks;
// - quotes around the value (from a .env file or a JSON string);
// - the whole service-account JSON pasted instead of the key alone;
// - the key on one line, its body joined with spaces instead of line breaks.
// The result is checked with Node's own reader. When it still can't be read,
// `problem` says what shape it has, never any part of the key.
import { createPrivateKey } from "node:crypto";

type Env = Record<string, string | undefined>;

export type GoogleAccount =
  | { ok: true; email: string; key: string }
  | { ok: false; problem: string };

const BEGIN = /-----BEGIN ([A-Z ]*PRIVATE KEY)-----/;

/** The key put into PEM form, or null when it isn't one at all. */
export function normalizePrivateKey(raw: string): string | null {
  let text = raw.trim();
  // Quotes around the whole value, once or twice.
  for (let i = 0; i < 2; i++) {
    const q = text[0];
    if ((q === '"' || q === "'") && text.endsWith(q) && text.length > 1) text = text.slice(1, -1).trim();
  }
  // Escaped line breaks, double-escaped too, then real Windows ones.
  text = text.replace(/\\\\r\\\\n|\\\\n|\\r\\n|\\n/g, "\n").replace(/\r\n?/g, "\n");
  const begin = BEGIN.exec(text);
  if (!begin) return null;
  const label = begin[1];
  const end = text.indexOf(`-----END ${label}-----`);
  if (end < 0) return null;
  // The body, whatever separates its lines (line breaks, spaces, nothing), re-wrapped at 64.
  const body = text.slice(begin.index + begin[0].length, end).replace(/[^A-Za-z0-9+/=]/g, "");
  if (!body) return null;
  const lines = body.match(/.{1,64}/g) ?? [];
  return `-----BEGIN ${label}-----\n${lines.join("\n")}\n-----END ${label}-----\n`;
}

/** What the value looks like, for an error message: never any of its content. */
export function keyShape(raw: string): string {
  const t = raw.trim();
  const parts: string[] = [];
  if (/^["']/.test(t)) parts.push("starts with a quote");
  if (t.startsWith("{")) parts.push("looks like JSON");
  if (!BEGIN.test(t.replace(/\\n/g, "\n"))) parts.push("has no -----BEGIN … PRIVATE KEY----- line");
  if (!/-----END [A-Z ]*PRIVATE KEY-----/.test(t)) parts.push("has no -----END … PRIVATE KEY----- line");
  if (/\\n/.test(t)) parts.push("has escaped line breaks");
  if (!/\n/.test(t)) parts.push("is on one line");
  parts.push(`${t.length} characters`);
  return parts.join(", ");
}

/** The service account to sign Google requests with, or why it can't be used. */
export function googleServiceAccount(env: Env = process.env): GoogleAccount {
  let email = env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim() ?? "";
  let raw = env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY ?? "";
  if (!raw.trim()) return { ok: false, problem: "GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY is not set." };
  // The whole service-account JSON file pasted as the key.
  if (raw.trim().startsWith("{")) {
    try {
      const j = JSON.parse(raw.trim()) as { private_key?: unknown; client_email?: unknown };
      if (typeof j.private_key === "string") raw = j.private_key;
      if (!email && typeof j.client_email === "string") email = j.client_email;
    } catch {
      // Not JSON after all: read as a key below.
    }
  }
  if (!email) return { ok: false, problem: "GOOGLE_SERVICE_ACCOUNT_EMAIL is not set." };
  const key = normalizePrivateKey(raw);
  if (!key) return { ok: false, problem: `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY isn't a private key (${keyShape(raw)}).` };
  try {
    createPrivateKey(key);
  } catch {
    return { ok: false, problem: `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY can't be read as a private key (${keyShape(raw)}).` };
  }
  return { ok: true, email, key };
}
