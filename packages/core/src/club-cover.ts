// A club's cover picture (build sheet C3): the pure rules, shared by the admin portal (which crops and previews it)
// and the server (which checks, cleans and stores it). No I/O here.
//
// Who may set it is not decided here: only a club owner or admin, in the admin portal, on the server (the route
// checks it with packages/auth isClubAdmin). The players' app only shows the picture.
//
// What a cover must be, checked on the file's own bytes, never on its name or the type the browser claims:
// - PNG, JPEG or WebP. Never SVG (it can carry script), never GIF, never an animation (APNG, animated WebP).
// - At most COVER_MAX_BYTES. Far below the 100 MB a photo may be: a cover is a small, cropped picture.
// - 3:1 (the header's shape), between COVER_MIN and COVER_MAX pixels wide. The admin portal crops to
//   COVER_OUTPUT before it uploads, so an honest upload is exactly 3:1; the server accepts a hair of rounding only.
// - Its metadata is removed (stripMetadata): EXIF with GPS, XMP, text chunks. Only the picture is kept.
//
// The safe area is where the picture's subject should sit: the club's crest and name are drawn over the foot of the
// cover (apps/app styles/club.css, .club-id), and a narrow phone crops the sides, so the middle-top of the picture
// is the part that always shows.

export const COVER_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type CoverType = (typeof COVER_TYPES)[number];

/** 2 MiB. The admin portal's crop is about 150 to 400 KB; Vercel's own request limit is 4.5 MB. */
export const COVER_MAX_BYTES = 2 * 1024 * 1024;
/** The crop the admin portal produces: 3:1. */
export const COVER_OUTPUT = { width: 1500, height: 500 } as const;
export const COVER_MIN = { width: 900, height: 300 } as const;
export const COVER_MAX = { width: 4500, height: 1500 } as const;
/** Alt text: required, so the picture says something to a screen reader. */
export const COVER_ALT_MIN = 3;
export const COVER_ALT_MAX = 140;
/** Uploads an admin may make in an hour (the checks cost a SafeSearch call each). */
export const COVER_UPLOADS_PER_HOUR = 10;

/** The part of the cover that always shows and stays clear of the crest and name, as fractions of its width and height. */
export const COVER_SAFE_AREA = { x: 0.1, y: 0.08, width: 0.8, height: 0.47 } as const;
/** The same box in percent, for drawing it over the preview (kept next to the fractions so they change together). */
export const COVER_SAFE_AREA_PERCENT = { x: 10, y: 8, width: 80, height: 47 } as const;

export type CoverRefusal = "too_big" | "bad_type" | "unreadable" | "animated" | "bad_size" | "bad_shape" | "bad_alt";

export type ImageInfo = { type: CoverType; width: number; height: number; animated: boolean };

const ascii = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
const u32be = (b: Uint8Array, o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const u32le = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/**
 * What the bytes are (PNG, JPEG or WebP) and the size the file itself declares. Null for anything else, or a file
 * whose header can't be read. Never trusts a name or a claimed type.
 */
export function imageInfo(b: Uint8Array): ImageInfo | null {
  if (b.length >= 33 && PNG_SIGNATURE.every((v, i) => b[i] === v)) return pngInfo(b);
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return jpegInfo(b);
  if (b.length >= 20 && ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 12) === "WEBP") return webpInfo(b);
  return null;
}

function pngInfo(b: Uint8Array): ImageInfo | null {
  if (ascii(b, 12, 16) !== "IHDR" || u32be(b, 8) !== 13) return null;
  let animated = false;
  for (let o = 8; o + 12 <= b.length; ) {
    const len = u32be(b, o);
    const name = ascii(b, o + 4, o + 8);
    if (name === "acTL") animated = true;
    if (name === "IDAT" || name === "IEND") break;
    o += 12 + len;
  }
  return { type: "image/png", width: u32be(b, 16), height: u32be(b, 20), animated };
}

function jpegInfo(b: Uint8Array): ImageInfo | null {
  let o = 2;
  while (o + 4 <= b.length) {
    if (b[o] !== 0xff) return null;
    const marker = b[o + 1];
    if (marker === 0xff) {
      o++;
      continue;
    }
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      o += 2;
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) return null; // no frame header before the scan
    const len = (b[o + 2] << 8) | b[o + 3];
    if (len < 2) return null;
    // Start-of-frame markers (not DHT 0xc4, JPG 0xc8, DAC 0xcc) carry the size.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (o + 9 > b.length) return null;
      return { type: "image/jpeg", height: (b[o + 5] << 8) | b[o + 6], width: (b[o + 7] << 8) | b[o + 8], animated: false };
    }
    o += 2 + len;
  }
  return null;
}

function webpInfo(b: Uint8Array): ImageInfo | null {
  const kind = ascii(b, 12, 16);
  let animated = false;
  for (let o = 12; o + 8 <= b.length; ) {
    const name = ascii(b, o, o + 4);
    if (name === "ANIM" || name === "ANMF") animated = true;
    o += 8 + u32le(b, o + 4) + (u32le(b, o + 4) % 2);
  }
  if (kind === "VP8X" && b.length >= 30) {
    if (b[20] & 0x02) animated = true;
    return { type: "image/webp", width: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), height: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)), animated };
  }
  if (kind === "VP8L" && b.length >= 25 && b[20] === 0x2f) {
    const bits = u32le(b, 21);
    return { type: "image/webp", width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1, animated };
  }
  if (kind === "VP8 " && b.length >= 30 && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) {
    return { type: "image/webp", width: (b[26] | (b[27] << 8)) & 0x3fff, height: (b[28] | (b[29] << 8)) & 0x3fff, animated };
  }
  return null;
}

/** Whether a size is 3:1, to the pixel of rounding a crop can leave. */
export function isThreeToOne(width: number, height: number): boolean {
  return height > 0 && Math.abs(width - 3 * height) <= 3;
}

/**
 * The first reason this file can't be a cover, or null. `bytes` is the whole file; `size` is checked first so a
 * caller can refuse a big file before reading it.
 */
export function checkCover(bytes: Uint8Array | null, size: number): { ok: true; info: ImageInfo } | { ok: false; refusal: CoverRefusal } {
  if (!Number.isFinite(size) || size <= 0 || size > COVER_MAX_BYTES) return { ok: false, refusal: "too_big" };
  if (!bytes || bytes.length > COVER_MAX_BYTES) return { ok: false, refusal: "too_big" };
  const info = imageInfo(bytes);
  if (!info) return { ok: false, refusal: startsLikeImage(bytes) ? "unreadable" : "bad_type" };
  if (info.animated) return { ok: false, refusal: "animated" };
  if (info.width < COVER_MIN.width || info.height < COVER_MIN.height || info.width > COVER_MAX.width || info.height > COVER_MAX.height) return { ok: false, refusal: "bad_size" };
  if (!isThreeToOne(info.width, info.height)) return { ok: false, refusal: "bad_shape" };
  return { ok: true, info };
}

/** The alt text as it is stored: trimmed, one line, no control characters; null when it is too short or too long. */
export function cleanCoverAlt(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  // Control characters and line or paragraph separators become a space. Direction overrides and isolates and the
  // zero-width and byte-order marks are removed: they can make the words read as something else (in the review queue, in
  // a screen reader). The joiners that emoji and some scripts need (U+200C, U+200D) stay.
  const text = raw
    .replace(/[؜‎‏‪-‮⁦-⁩​⁠﻿]/gu, "")
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return text.length >= COVER_ALT_MIN && text.length <= COVER_ALT_MAX ? text : null;
}

// ── Removing metadata ───────────────────────────────────────────────────────

const concat = (parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};

/**
 * The picture without its metadata: no EXIF (so no GPS, camera or date), no XMP, no text. JPEG: every APP1 (EXIF,
 * XMP) and APP13 (Photoshop) segment and every comment is dropped. PNG: the eXIf and text chunks. WebP: the EXIF and
 * XMP chunks, with their flags. The picture's own data is copied byte for byte (no re-compression). Null when the
 * file's structure can't be followed to its end: such a file is refused rather than passed on half-cleaned.
 */
export function stripMetadata(bytes: Uint8Array, type: CoverType): Uint8Array | null {
  try {
    if (type === "image/jpeg") return stripJpeg(bytes);
    if (type === "image/png") return stripPng(bytes);
    return stripWebp(bytes);
  } catch {
    return null;
  }
}

function stripJpeg(b: Uint8Array): Uint8Array | null {
  const parts: Uint8Array[] = [b.subarray(0, 2)];
  let o = 2;
  while (o + 2 <= b.length) {
    if (b[o] !== 0xff) return null;
    const marker = b[o + 1];
    if (marker === 0xff) {
      o++;
      continue;
    }
    if (marker === 0xd9) {
      parts.push(b.subarray(o));
      return concat(parts);
    }
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      parts.push(b.subarray(o, o + 2));
      o += 2;
      continue;
    }
    if (o + 4 > b.length) return null;
    const len = (b[o + 2] << 8) | b[o + 3];
    if (len < 2 || o + 2 + len > b.length) return null;
    if (marker === 0xda) {
      // The scan and everything after it is the picture's data: copied whole.
      parts.push(b.subarray(o));
      return concat(parts);
    }
    const drop = marker === 0xe1 || marker === 0xed || marker === 0xfe;
    if (!drop) parts.push(b.subarray(o, o + 2 + len));
    o += 2 + len;
  }
  return null;
}

const PNG_DROP = new Set(["eXIf", "tEXt", "zTXt", "iTXt", "tIME"]);

function stripPng(b: Uint8Array): Uint8Array | null {
  const parts: Uint8Array[] = [b.subarray(0, 8)];
  let o = 8;
  let ended = false;
  while (o + 12 <= b.length) {
    const len = u32be(b, o);
    const end = o + 12 + len;
    if (end > b.length) return null;
    const name = ascii(b, o + 4, o + 8);
    if (!PNG_DROP.has(name)) parts.push(b.subarray(o, end));
    o = end;
    if (name === "IEND") {
      ended = true;
      break;
    }
  }
  return ended ? concat(parts) : null;
}

function stripWebp(b: Uint8Array): Uint8Array | null {
  const total = 8 + u32le(b, 4);
  if (total > b.length || total < 20) return null;
  const parts: Uint8Array[] = [];
  for (let o = 12; o + 8 <= total; ) {
    const name = ascii(b, o, o + 4);
    const len = u32le(b, o + 4);
    const end = o + 8 + len + (len % 2);
    if (end > total) return null;
    if (name !== "EXIF" && name !== "XMP ") {
      const chunk = b.slice(o, end);
      // The extended header's flags: bit 3 EXIF, bit 2 XMP.
      if (name === "VP8X") chunk[8] &= ~0x0c;
      parts.push(chunk);
    }
    o = end;
  }
  const body = concat(parts);
  const out = new Uint8Array(12 + body.length);
  out.set(b.subarray(0, 4), 0);
  new DataView(out.buffer).setUint32(4, 4 + body.length, true);
  out.set(b.subarray(8, 12), 8);
  out.set(body, 12);
  return out;
}

export const COVER_EXTENSION: Record<CoverType, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/** The first bytes of a PNG, JPEG or WebP: a file that starts like one but whose header cannot be read is "unreadable"; anything else is the wrong type. */
function startsLikeImage(b: Uint8Array): boolean {
  if (b.length >= 8 && PNG_SIGNATURE.every((v, i) => b[i] === v)) return true;
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return true;
  return b.length >= 12 && ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 12) === "WEBP";
}
