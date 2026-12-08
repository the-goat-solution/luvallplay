// A club's own fonts (its theme's `fonts`, files on its website): added to the page when something wears its look
// (a page, or one club's card among several: components/club-look.ts). Only text in that family uses a face, and the
// browser downloads one only when such text shows. The page's policy allows fonts over https (vite.config.ts, font-src).
export type ClubFont = { family: string; src: string; weight: number; style: "normal" | "italic" };

// Every face is made once and stays: several clubs can show at once, and back from a page in another look the club's
// text draws in its own font at once, not in a fallback that moves as the font swaps in.
const made = new Map<string, FontFace>();
const key = (f: ClubFont) => `${f.family}|${f.weight}|${f.style}|${f.src}`;
// Luvallplay's own faces (packages/ui tokens.css): a club's file never takes their place.
const OURS = new Set(["be vietnam pro", "barlow condensed"]);

export function applyClubFonts(fonts: readonly ClubFont[]): void {
  if (typeof FontFace === "undefined" || !document.fonts) return;
  for (const f of fonts) {
    if (!/^https?:\/\//.test(f.src) || OURS.has(f.family.toLowerCase())) continue;
    const k = key(f);
    let face = made.get(k);
    if (face && face.status !== "error") continue;
    if (face) document.fonts.delete(face);
    face = new FontFace(f.family, `url(${JSON.stringify(f.src)})`, { weight: String(f.weight), style: f.style, display: "swap" });
    made.set(k, face);
    document.fonts.add(face);
  }
}
