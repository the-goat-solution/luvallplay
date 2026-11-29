// Sealing an Apple refresh token before it reaches the database: the
// envelope of lib/push/seal.ts (AES-256-GCM, a fresh data key wrapped by a
// key-encryption key, "v1.kek-id.wrapped-key.data"), with its own keys
// (APPLE_TOKEN_KEKS) and bound to the person and Apple's id for them, so a
// row copied under someone else can't be opened.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { parseKeks } from "../integrations/token-vault.ts";
import type { Env } from "./config.ts";

const VERSION = "v1";

export class AppleSealError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AppleSealError";
  }
}

export type IdentityBinding = { playerId: number; subject: string };

function aad({ playerId, subject }: IdentityBinding, part: "dek" | "data"): Buffer {
  if (!Number.isSafeInteger(playerId) || playerId <= 0 || !subject) throw new AppleSealError("Sealing needs the person and their Apple id.");
  return Buffer.from(JSON.stringify([VERSION, part, "apple", playerId, subject]));
}

function encrypt(key: Buffer, plaintext: Buffer, bound: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(bound);
  const body = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}

function decrypt(key: Buffer, packed: string, bound: Buffer): Buffer {
  const raw = Buffer.from(packed, "base64url");
  if (raw.length < 28) throw new AppleSealError("The sealed text is too short.");
  const decipher = createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12));
  decipher.setAAD(bound);
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]);
}

export function sealAppleToken(binding: IdentityBinding, token: string, env: Env = process.env): string {
  const current = parseKeks(env.APPLE_TOKEN_KEKS)[0];
  if (!current) throw new AppleSealError("No encryption key is set (APPLE_TOKEN_KEKS).");
  const dek = randomBytes(32);
  try {
    return [VERSION, current.id, encrypt(current.key, dek, aad(binding, "dek")), encrypt(dek, Buffer.from(token, "utf8"), aad(binding, "data"))].join(".");
  } finally {
    dek.fill(0);
  }
}

export function openAppleToken(binding: IdentityBinding, sealed: string, env: Env = process.env): string {
  const [version, kekId, wrappedDek, data, ...rest] = sealed.split(".");
  if (version !== VERSION || !kekId || !wrappedDek || !data || rest.length) throw new AppleSealError("The sealed text isn't in a known format.");
  const kek = parseKeks(env.APPLE_TOKEN_KEKS).find((k) => k.id === kekId);
  if (!kek) throw new AppleSealError("The key this was sealed with isn't available.");
  let dek: Buffer | null = null;
  try {
    dek = decrypt(kek.key, wrappedDek, aad(binding, "dek"));
    return decrypt(dek, data, aad(binding, "data")).toString("utf8");
  } catch (err) {
    if (err instanceof AppleSealError) throw err;
    throw new AppleSealError("The sealed text can't be opened for this person.");
  } finally {
    dek?.fill(0);
  }
}
