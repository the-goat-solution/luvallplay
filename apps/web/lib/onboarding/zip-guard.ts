// An .xlsx file is a zip. Before exceljs unpacks one, this reads the zip's
// own directory and inflates every entry with a hard ceiling, so a small file
// that would unpack to gigabytes (a zip bomb) is refused having cost at most
// the ceiling. The sizes a zip declares can lie; the inflation can't: each
// entry is inflated with maxOutputLength, and the running total is capped.
//
// Refused: no end-of-directory record, ZIP64 (an .xlsx of a member list never
// needs it), an encrypted entry, a compression other than stored or deflate,
// more than MAX_ENTRIES entries, an entry over MAX_ENTRY_BYTES, or more than
// MAX_TOTAL_BYTES in all. Server only (node:zlib).
import { inflateRawSync } from "node:zlib";

export const ZIP_MAX_TOTAL_BYTES = 20 * 1024 * 1024;
export const ZIP_MAX_ENTRY_BYTES = 10 * 1024 * 1024;
export const ZIP_MAX_ENTRIES = 1_000;

export type ZipVerdict = { ok: true; entries: number; total: number } | { ok: false; reason: "not_zip" | "zip64" | "encrypted" | "method" | "too_many_entries" | "too_big" | "corrupt" };

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

export function checkZip(bytes: Uint8Array): ZipVerdict {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (o: number) => view.getUint16(o, true);
  const u32 = (o: number) => view.getUint32(o, true);
  // The end-of-central-directory record: within the last 22 + 65,535 bytes (its comment).
  let eocd = -1;
  for (let o = bytes.length - 22; o >= Math.max(0, bytes.length - 22 - 0xffff); o--) {
    if (u32(o) === EOCD) {
      eocd = o;
      break;
    }
  }
  if (eocd < 0) return { ok: false, reason: "not_zip" };
  const count = u16(eocd + 10);
  const dirSize = u32(eocd + 12);
  const dirOffset = u32(eocd + 16);
  if (count === 0xffff || dirSize === 0xffffffff || dirOffset === 0xffffffff) return { ok: false, reason: "zip64" };
  if (count > ZIP_MAX_ENTRIES) return { ok: false, reason: "too_many_entries" };
  if (dirOffset + dirSize > eocd) return { ok: false, reason: "corrupt" };

  let total = 0;
  let o = dirOffset;
  try {
    for (let i = 0; i < count; i++) {
      if (u32(o) !== CENTRAL) return { ok: false, reason: "corrupt" };
      const flags = u16(o + 8);
      const method = u16(o + 10);
      const compressed = u32(o + 20);
      const declared = u32(o + 24);
      const nameLen = u16(o + 28);
      const extraLen = u16(o + 30);
      const commentLen = u16(o + 32);
      const localOffset = u32(o + 42);
      if (compressed === 0xffffffff || declared === 0xffffffff || localOffset === 0xffffffff) return { ok: false, reason: "zip64" };
      if (flags & 0x1) return { ok: false, reason: "encrypted" };
      if (method !== 0 && method !== 8) return { ok: false, reason: "method" };
      if (declared > ZIP_MAX_ENTRY_BYTES || total + declared > ZIP_MAX_TOTAL_BYTES) return { ok: false, reason: "too_big" };
      // The entry's data, after its local header (whose name and extra lengths can differ from the directory's).
      if (u32(localOffset) !== LOCAL) return { ok: false, reason: "corrupt" };
      const start = localOffset + 30 + u16(localOffset + 26) + u16(localOffset + 28);
      if (start + compressed > bytes.length) return { ok: false, reason: "corrupt" };
      const data = bytes.subarray(start, start + compressed);
      const room = Math.min(ZIP_MAX_ENTRY_BYTES, ZIP_MAX_TOTAL_BYTES - total);
      let actual: number;
      if (method === 0) actual = data.length;
      else {
        try {
          actual = inflateRawSync(data, { maxOutputLength: room + 1 }).length;
        } catch (err) {
          // ERR_BUFFER_TOO_LARGE: it inflates past what is left, whatever it declared.
          return { ok: false, reason: (err as { code?: string }).code === "ERR_BUFFER_TOO_LARGE" ? "too_big" : "corrupt" };
        }
      }
      if (actual > room) return { ok: false, reason: "too_big" };
      total += actual;
      o += 46 + nameLen + extraLen + commentLen;
    }
  } catch {
    // A read past the end: a cut or forged directory.
    return { ok: false, reason: "corrupt" };
  }
  return { ok: true, entries: count, total };
}
