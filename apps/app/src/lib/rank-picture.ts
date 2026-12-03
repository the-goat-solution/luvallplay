// The picture of a player's rank to share (screens/leaderboard/ShareRank.tsx):
// drawn on a canvas, 1080 × 1350 (a portrait post on every social app), in the
// club's colours and display font, and given back as a JPEG.
//
// Everything is drawn here rather than photographed from the page: the page's
// pictures and fonts can't be copied into an image reliably on every phone,
// and a canvas that drew someone else's picture without permission refuses to
// give its pixels back. The person's photo is loaded with CORS for that
// reason; when it can't be, their initials are drawn instead.

export type RankPicture = {
  name: string;
  initials: string;
  avatarUrl: string | null;
  /** The rank's name ("Wooden Racket") and its drawing (SVG markup on a 64 × 64 box, strokes in currentColor). */
  rank: string;
  rankArt: string;
  /** A top seat's sticker ("Silver Wolf"), if they hold one. */
  seat: string | null;
  stats: { value: string; label: string }[];
  form: ("W" | "L")[];
  formLabel: string;
  club: string;
  footer: string;
};

export const PICTURE_W = 1080;
export const PICTURE_H = 1350;

/** A CSS colour (a variable's value, color-mix(), oklab()) as one the canvas surely reads, or the fallback. */
export function resolveColor(css: string, fallback: string): string {
  const el = document.createElement("span");
  el.style.color = fallback;
  el.style.color = css;
  el.style.display = "none";
  document.body.append(el);
  const computed = getComputedStyle(el).color;
  el.remove();
  const probe = document.createElement("canvas").getContext("2d");
  if (!probe) return fallback;
  probe.fillStyle = "#010203";
  probe.fillStyle = computed;
  if (probe.fillStyle === "#010203") return fallback;
  // Through a pixel, so whatever space the colour was written in comes out as plain sRGB.
  probe.fillRect(0, 0, 1, 1);
  const [r, g, b] = probe.getImageData(0, 0, 1, 1).data;
  return `rgb(${r}, ${g}, ${b})`;
}

export function themeColors() {
  return {
    deep: resolveColor("var(--stage-deep, var(--primary-strong))", "#0d1b2a"),
    base: resolveColor("var(--primary-strong)", "#16324f"),
    accent: resolveColor("var(--accent)", "#e0b15c"),
    onAccent: resolveColor("var(--on-accent)", "#14181f"),
    ink: resolveColor("var(--on-primary-strong)", "#ffffff"),
    win: resolveColor("var(--success)", "#7fd19b"),
  };
}

export function displayFont(): string {
  const style = getComputedStyle(document.documentElement);
  const v = (style.getPropertyValue("--club-font-display") || style.getPropertyValue("--font-display")).trim();
  return v || "Georgia, serif";
}

export function bodyFont(): string {
  return getComputedStyle(document.body).fontFamily || "system-ui, sans-serif";
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image"));
    img.src = src;
  });
}

/** Their photo, asked for with CORS (the page's CSP lets images come from any https host; a fetch couldn't), or null. */
export async function avatar(url: string | null): Promise<CanvasImageSource | null> {
  if (!url) return null;
  try {
    return await loadImage(url);
  } catch {
    return null;
  }
}

export function svgImage(markup: string, color: string, px: number): Promise<HTMLImageElement> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="${px}" height="${px}" color="${color}" style="color:${color}">${markup}</svg>`;
  return loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
}

/** Text no wider than `max`: made smaller down to `min` px, then cut with an ellipsis. */
export function fitText(ctx: CanvasRenderingContext2D, text: string, font: (px: number) => string, start: number, min: number, max: number): number {
  let px = start;
  ctx.font = font(px);
  while (px > min && ctx.measureText(text).width > max) {
    px -= 2;
    ctx.font = font(px);
  }
  return px;
}

export function ellipsis(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1);
  return `${t}…`;
}

export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export async function drawRankPicture(p: RankPicture): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = PICTURE_W;
  canvas.height = PICTURE_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no_canvas");
  await document.fonts?.ready.catch(() => undefined);
  const c = themeColors();
  const display = displayFont();
  const body = bodyFont();
  const cx = PICTURE_W / 2;

  // The ground: the club's deep colour, a glow behind the rank, a court drawn in lines.
  const ground = ctx.createLinearGradient(0, 0, 0, PICTURE_H);
  ground.addColorStop(0, c.base);
  ground.addColorStop(1, c.deep);
  ctx.fillStyle = ground;
  ctx.fillRect(0, 0, PICTURE_W, PICTURE_H);
  const glow = ctx.createRadialGradient(cx, 400, 40, cx, 400, 560);
  glow.addColorStop(0, c.accent);
  glow.addColorStop(1, c.deep);
  ctx.globalAlpha = 0.45;
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, PICTURE_W, PICTURE_H);
  ctx.globalAlpha = 1;
  ctx.save();
  ctx.globalAlpha = 0.09;
  ctx.strokeStyle = c.ink;
  ctx.lineWidth = 4;
  ctx.strokeRect(90, 70, PICTURE_W - 180, PICTURE_H - 140);
  ctx.beginPath();
  ctx.moveTo(90, PICTURE_H / 2);
  ctx.lineTo(PICTURE_W - 90, PICTURE_H / 2);
  ctx.moveTo(cx, 70);
  ctx.lineTo(cx, PICTURE_H - 70);
  ctx.moveTo(90, 290);
  ctx.lineTo(PICTURE_W - 90, 290);
  ctx.moveTo(90, PICTURE_H - 290);
  ctx.lineTo(PICTURE_W - 90, PICTURE_H - 290);
  ctx.stroke();
  ctx.restore();
  // A frame in the accent colour.
  ctx.strokeStyle = c.accent;
  ctx.lineWidth = 6;
  roundRect(ctx, 36, 36, PICTURE_W - 72, PICTURE_H - 72, 48);
  ctx.stroke();

  // The club's name at the top.
  ctx.fillStyle = c.ink;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  const clubPx = fitText(ctx, p.club.toUpperCase(), (px) => `700 ${px}px ${display}`, 40, 24, PICTURE_W - 220);
  ctx.font = `700 ${clubPx}px ${display}`;
  ctx.globalAlpha = 0.85;
  ctx.fillText(ellipsis(ctx, p.club.toUpperCase(), PICTURE_W - 220), cx, 140);
  ctx.globalAlpha = 1;

  // The rank's drawing, and the person's photo on its shoulder.
  const art = await svgImage(p.rankArt, c.ink, 300).catch(() => null);
  if (art) ctx.drawImage(art, cx - 150, 180, 300, 300);
  const photo = await avatar(p.avatarUrl);
  const ax = cx - 140;
  const ay = 440;
  const ar = 72;
  ctx.save();
  ctx.beginPath();
  ctx.arc(ax, ay, ar + 8, 0, Math.PI * 2);
  ctx.fillStyle = c.deep;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(ax, ay, ar, 0, Math.PI * 2);
  ctx.clip();
  if (photo) {
    const iw = (photo as { width: number }).width;
    const ih = (photo as { height: number }).height;
    const s = Math.max((2 * ar) / iw, (2 * ar) / ih);
    ctx.drawImage(photo, ax - (iw * s) / 2, ay - (ih * s) / 2, iw * s, ih * s);
  } else {
    ctx.fillStyle = c.accent;
    ctx.fillRect(ax - ar, ay - ar, 2 * ar, 2 * ar);
    ctx.fillStyle = c.onAccent;
    ctx.font = `700 64px ${display}`;
    ctx.textBaseline = "middle";
    ctx.fillText(p.initials.slice(0, 2), ax, ay + 4);
    ctx.textBaseline = "alphabetic";
  }
  ctx.restore();

  // The name, the rank, the seat's sticker.
  ctx.fillStyle = c.ink;
  const namePx = fitText(ctx, p.name, (px) => `700 ${px}px ${display}`, 104, 56, PICTURE_W - 200);
  ctx.font = `700 ${namePx}px ${display}`;
  ctx.fillText(ellipsis(ctx, p.name, PICTURE_W - 200), cx, 610);
  ctx.font = `600 52px ${body}`;
  ctx.fillStyle = c.accent;
  ctx.fillText(ellipsis(ctx, p.rank, PICTURE_W - 200), cx, 682);
  let y = 712;
  if (p.seat) {
    ctx.font = `italic 800 44px ${body}`;
    const label = p.seat.toUpperCase();
    const w = ctx.measureText(label).width + 72;
    ctx.save();
    ctx.translate(cx, y + 44);
    ctx.rotate(-0.04);
    ctx.fillStyle = c.accent;
    roundRect(ctx, -w / 2, -40, w, 80, 18);
    ctx.fill();
    ctx.fillStyle = c.onAccent;
    ctx.textBaseline = "middle";
    ctx.fillText(label, 0, 2);
    ctx.restore();
    ctx.textBaseline = "alphabetic";
    y += 112;
  } else {
    y += 24;
  }

  // The numbers, side by side on glass tiles.
  const stats = p.stats.slice(0, 2);
  const gap = 32;
  const tileW = (PICTURE_W - 200 - gap * (stats.length - 1)) / Math.max(1, stats.length);
  stats.forEach((s, i) => {
    const x = 100 + i * (tileW + gap);
    ctx.fillStyle = "rgba(255, 255, 255, 0.08)";
    roundRect(ctx, x, y, tileW, 180, 32);
    ctx.fill();
    ctx.fillStyle = c.ink;
    ctx.font = `700 96px ${display}`;
    ctx.fillText(s.value, x + tileW / 2, y + 102);
    ctx.globalAlpha = 0.8;
    const px = fitText(ctx, s.label.toUpperCase(), (n) => `600 ${n}px ${body}`, 30, 20, tileW - 40);
    ctx.font = `600 ${px}px ${body}`;
    ctx.fillText(ellipsis(ctx, s.label.toUpperCase(), tileW - 40), x + tileW / 2, y + 150);
    ctx.globalAlpha = 1;
  });
  y += 236;

  // Recent form.
  if (p.form.length) {
    ctx.fillStyle = c.ink;
    ctx.font = `700 36px ${body}`;
    ctx.fillText(p.formLabel, cx, y);
    const pip = 76;
    const pg = 18;
    const total = p.form.length * pip + (p.form.length - 1) * pg;
    p.form.forEach((f, i) => {
      const x = cx - total / 2 + i * (pip + pg);
      const top = y + 28;
      roundRect(ctx, x, top, pip, pip, 16);
      if (f === "W") {
        ctx.fillStyle = c.win;
        ctx.fill();
        ctx.fillStyle = c.onAccent;
      } else {
        ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.fillStyle = c.ink;
      }
      ctx.font = `700 40px ${display}`;
      ctx.textBaseline = "middle";
      ctx.fillText(f, x + pip / 2, top + pip / 2 + 2);
      ctx.textBaseline = "alphabetic";
    });
  }

  // The foot: where it's from.
  ctx.fillStyle = c.ink;
  ctx.globalAlpha = 0.7;
  ctx.font = `600 30px ${body}`;
  ctx.fillText(ellipsis(ctx, p.footer, PICTURE_W - 200), cx, PICTURE_H - 78);
  ctx.globalAlpha = 1;

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("no_picture"))), "image/jpeg", 0.92));
}
