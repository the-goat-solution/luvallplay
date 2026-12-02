// The picture of an achievement to share (screens/player/AchievementShare.tsx):
// drawn on a canvas, 1080 × 1350 like the rank's (lib/rank-picture.ts, whose
// colours, fonts and helpers it uses), and given back as a JPEG. The badge and
// the club's name wear the club's look; the person's name, the labels and the
// foot are Luvallplay's (the "Whose font" rule in styles/app.css).
import { PICTURE_H, PICTURE_W, bodyFont, displayFont, ellipsis, fitText, resolveColor, roundRect, svgImage, themeColors } from "./rank-picture.ts";

export type AchievementPicture = {
  club: string;
  /** "Achievement unlocked", in the person's language. */
  label: string;
  name: string;
  /** What it takes ("Win your first challenge"). */
  how: string;
  /** The badge's drawing (SVG markup on a 64 × 64 box). */
  art: string;
  player: string;
  /** The day it was earned, already written for the person's locale. */
  date: string;
  footer: string;
};

function brandFont(): string {
  const style = getComputedStyle(document.documentElement);
  return (style.getPropertyValue("--brand-font-display") || style.getPropertyValue("--font-display")).trim() || "Georgia, serif";
}

/** Up to `lines` lines of text no wider than `max`; the last is cut with an ellipsis. */
function wrap(ctx: CanvasRenderingContext2D, text: string, max: number, lines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let line = "";
  for (let i = 0; i < words.length; i++) {
    const next = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(next).width <= max || !line) {
      line = next;
      continue;
    }
    if (out.length === lines - 1) {
      line = `${line} ${words.slice(i).join(" ")}`;
      break;
    }
    out.push(line);
    line = words[i];
  }
  if (line) out.push(line);
  return out.map((l, i) => (i === out.length - 1 ? ellipsis(ctx, l, max) : l));
}

export async function drawAchievementPicture(p: AchievementPicture): Promise<Blob> {
  const W = PICTURE_W;
  const H = PICTURE_H;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no_canvas");
  await document.fonts?.ready.catch(() => undefined);
  const c = themeColors();
  const club = displayFont();
  const brand = brandFont();
  const body = bodyFont();
  const cx = W / 2;

  // The ground: the club's deep colour, a glow behind the badge, a court drawn in lines.
  const ground = ctx.createLinearGradient(0, 0, 0, H);
  ground.addColorStop(0, c.base);
  ground.addColorStop(1, c.deep);
  ctx.fillStyle = ground;
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(cx, 520, 40, cx, 520, 600);
  glow.addColorStop(0, c.accent);
  glow.addColorStop(1, c.deep);
  ctx.globalAlpha = 0.5;
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  ctx.globalAlpha = 1;
  ctx.save();
  ctx.globalAlpha = 0.09;
  ctx.strokeStyle = c.ink;
  ctx.lineWidth = 4;
  ctx.strokeRect(90, 70, W - 180, H - 140);
  ctx.beginPath();
  ctx.moveTo(90, H / 2);
  ctx.lineTo(W - 90, H / 2);
  ctx.moveTo(cx, 70);
  ctx.lineTo(cx, H - 70);
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = c.accent;
  ctx.lineWidth = 6;
  roundRect(ctx, 36, 36, W - 72, H - 72, 48);
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";

  // The club's name (its own face), then what this is (ours).
  ctx.fillStyle = c.ink;
  const clubText = p.club.toUpperCase();
  const clubPx = fitText(ctx, clubText, (px) => `700 ${px}px ${club}`, 40, 24, W - 220);
  ctx.font = `700 ${clubPx}px ${club}`;
  ctx.globalAlpha = 0.85;
  ctx.fillText(ellipsis(ctx, clubText, W - 220), cx, 140);
  ctx.globalAlpha = 1;
  ctx.fillStyle = c.accent;
  const labelPx = fitText(ctx, p.label.toUpperCase(), (px) => `700 ${px}px ${body}`, 34, 22, W - 220);
  ctx.font = `700 ${labelPx}px ${body}`;
  ctx.fillText(ellipsis(ctx, p.label.toUpperCase(), W - 220), cx, 212);

  // The badge, large, on a disc.
  ctx.beginPath();
  ctx.arc(cx, 500, 250, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(255, 255, 255, 0.07)";
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
  ctx.stroke();
  // The badge is drawn for the page, where its colours come from the stylesheet (.art-f-deep ...) and its line from the
  // text colour; in a picture they are written into the drawing: the club's colours, and the club's deep colour (never the page's ink, which is light in dark mode) on the badge's light face.
  const tone = (mix: string, fallback: string) => resolveColor(mix, fallback);
  const deep = tone("color-mix(in oklab, var(--primary) 82%, black)", "#16324f");
  const light = tone("color-mix(in oklab, var(--primary) 8%, white)", "#f4f6f9");
  const cool = tone("color-mix(in oklab, var(--primary) 30%, white)", "#a9bbd0");
  const warm = c.accent;
  const style = [["deep", deep], ["light", light], ["cool", cool], ["warm", warm]]
    .map(([n, v]) => `.art-f-${n}{fill:${v}}.art-s-${n}{stroke:${v}}stop.art-f-${n}{stop-color:${v}}`)
    .join("");
  const art = await svgImage(`<style>${style}</style>${p.art}`, deep, 400).catch(() => null);
  if (art) ctx.drawImage(art, cx - 200, 300, 400, 400);

  // Its name (the club's face), what it takes.
  ctx.fillStyle = c.ink;
  const namePx = fitText(ctx, p.name, (px) => `700 ${px}px ${club}`, 100, 54, W - 200);
  ctx.font = `700 ${namePx}px ${club}`;
  ctx.fillText(ellipsis(ctx, p.name, W - 200), cx, 835);
  ctx.font = `500 40px ${body}`;
  ctx.globalAlpha = 0.88;
  wrap(ctx, p.how, W - 240, 2).forEach((line, i) => ctx.fillText(line, cx, 900 + i * 54));
  ctx.globalAlpha = 1;

  // Who and when, on glass.
  const top = 1020;
  ctx.fillStyle = "rgba(255, 255, 255, 0.08)";
  roundRect(ctx, 100, top, W - 200, 170, 32);
  ctx.fill();
  ctx.fillStyle = c.ink;
  const whoPx = fitText(ctx, p.player, (px) => `700 ${px}px ${brand}`, 66, 38, W - 280);
  ctx.font = `700 ${whoPx}px ${brand}`;
  ctx.fillText(ellipsis(ctx, p.player, W - 280), cx, top + 80);
  ctx.fillStyle = c.accent;
  ctx.font = `600 40px ${body}`;
  ctx.fillText(ellipsis(ctx, p.date, W - 280), cx, top + 135);

  // The foot: where it's from.
  ctx.fillStyle = c.ink;
  ctx.globalAlpha = 0.7;
  ctx.font = `600 30px ${body}`;
  ctx.fillText(ellipsis(ctx, p.footer, W - 200), cx, H - 78);
  ctx.globalAlpha = 1;

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("no_picture"))), "image/jpeg", 0.92));
}
