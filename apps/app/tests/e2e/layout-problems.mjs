// What the layout sweeps look for on a rendered screen, as functions for page.evaluate: check-layout.mjs (the
// screens its own harness seeds) and market-v2-layout.mjs (the screens that need seeded sales and several people)
// both ask these, so there is one copy. layoutProblems returns [kind, detail] pairs: sideways scrolling, elements
// outside the screen, cut-off words, boxed cards without padding, flat cards with a fill. textProblems (below):
// the words that are there but can't be read whole.
export const layoutProblems = () => {
  const out = [];
  const vw = document.documentElement.clientWidth;
  const sel = (el) => `${el.tagName.toLowerCase()}${el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : ""}`;
  if (document.documentElement.scrollWidth > vw + 1) out.push(["PAGE scrolls sideways", `${document.documentElement.scrollWidth} > ${vw}`]);
  const main = document.querySelector(".shell-main");
  if (main && main.scrollWidth > main.clientWidth + 1) {
    const edge = main.getBoundingClientRect().right;
    const wide = [...main.querySelectorAll("*")].filter((e) => { if (!(e.getBoundingClientRect().right > edge + 1 && getComputedStyle(e).position !== "fixed" && e.getBoundingClientRect().width > 0)) return false; for (let p = e.parentElement; p && p !== main; p = p.parentElement) if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(p).overflowX)) return false; return true; }).slice(0, 4).map((e) => `${sel(e)} →${Math.round(e.getBoundingClientRect().right - edge)}px past, inside ${(() => { const c = []; for (let p = e.parentElement; p && p !== main && c.length < 4; p = p.parentElement) c.push(sel(p)); return c.join(" < "); })()}`);
    const hide = [];
    for (const e of main.querySelectorAll("*")) { const old = e.style.display; e.style.display = "none"; const gone = main.scrollWidth <= main.clientWidth + 1; e.style.display = old; if (gone) hide.push(`${sel(e)} (removing it fixes the scroll)`); }
    hide.splice(0, Math.max(0, hide.length - 3));
    out.push(["CONTENT scrolls sideways (.shell-main)", `${main.scrollWidth} > ${main.clientWidth}; ${hide.join(", ") || "culprits: " + wide.join(", ")}`]);
  }
  const scope = main ?? document.body;
  for (const el of scope.querySelectorAll("*")) {
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || cs.position === "fixed") continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    // Inside a box that scrolls or clips on its own (a carousel, a cropped drawing): not a leak.
    let clipped = false;
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const o = getComputedStyle(p);
      if (/(auto|scroll|hidden|clip)/.test(o.overflowX) || o.position === "fixed" || p.hasAttribute("aria-hidden")) { clipped = true; break; }
    }
    if (!clipped && (r.right > vw + 1 || r.left < -1) && !el.closest("svg, .court-art, [aria-hidden='true']")) out.push(["element outside the screen", `${sel(el)} ${Math.round(r.left)}→${Math.round(r.right)} of ${vw}`]);
    // Words cut off: a control or heading whose text is wider than its box and clipped, with no ellipsis.
    if (/^(BUTTON|A|H1|H2|LABEL)$/.test(el.tagName) && !el.classList.contains("page-title") && !el.classList.contains("visually-hidden") && el.scrollWidth > el.clientWidth + 2 && /(hidden|clip)/.test(cs.overflowX) && cs.textOverflow !== "ellipsis") out.push(["text cut off", `${sel(el)} "${(el.textContent || "").trim().slice(0, 30)}"`]);
    // A section that should be flat but still wears a box (or a box that lost its padding).
    if (el.classList.contains("card") && !el.closest(".stage")) {
      const boxed = cs.boxShadow !== "none" || (parseFloat(cs.borderLeftWidth) > 0 && cs.borderLeftColor !== "rgba(0, 0, 0, 0)");
      const padL = parseFloat(cs.paddingLeft);
      // (A block whose picture runs to its edges keeps the padding on its body: a club's card.)
      if (boxed && padL < 8 && ![...el.children].some((c) => parseFloat(getComputedStyle(c).paddingLeft) >= 8)) out.push(["boxed card without padding", sel(el)]);
      if (!boxed && padL > 8 && cs.backgroundColor !== "rgba(0, 0, 0, 0)") out.push(["flat card with a fill and padding", sel(el)]);
    }
    // Text touching the edge of a coloured block it sits in (a pop that lost its padding).
    if ((el.classList.contains("hero") || el.classList.contains("card-pop")) && parseFloat(cs.paddingLeft) < 8) out.push(["highlight block without padding", sel(el)]);
  }
  return out;
};

// ── Words that can't be read ────────────────────────────────────────────────
// What the questions above miss, found in Vietnamese (the longest of the four languages): words that are there but
// can't be read whole. Also one function for page.evaluate; it looks at the open dialog when there is one (the
// page under it is inert), else at the whole window, the top bar and the tab bar included, and it scrolls the
// page from top to bottom (and puts it back) to ask what lies over what. Returns [kind, detail] pairs:
//
//   shortened with "…"        text-overflow: ellipsis or a line clamp that is cutting text. Allowed only where the
//                             text is somebody's own words in a dense list (TRUNCATE_OK below) AND the whole of it
//                             can be reached (the row is a link or a button, or carries a title). A button, tab,
//                             chip, label, heading, price, date, rating line, badge or nav label never is.
//   cut off by its box        a text line lying outside an ancestor that hides its overflow.
//   spills out of its box     a text line lying outside an ancestor that does not hide it (over the neighbours).
//   words on top of words     two text lines of different elements sharing the same pixels.
//   covered                   a text line that something else is painted over; under the top bar or the tab bar
//                             only counts where the page cannot scroll it out (the very top, the very bottom).
//   a word broken in two      a word wrapped mid-word (Latin script only; Chinese breaks anywhere).
//   a label on 3+ lines       the words of a button, tab, chip or badge over three lines or more.
//   a line starts with "·"    a separator dot left at the start of a wrapped line.
//   wider than its container  an element in the flow that sticks out of its parent sideways.
//   row scrolls with no hint  a row that scrolls sideways with nothing half-shown or faded at its edge to say so.
export const textProblems = () => {
  // Somebody's own words in a dense list: may be shortened when the whole of it is a tap away.
  // (A post's words, a listing's title, a message's first line: each row opens the whole thing.)
  const TRUNCATE_OK = ".feed-post-body, .market-title, .mine-row-title, .thread-link .muted, .thread-preview, .notice-title, .notice-body, .social-link-title, .social-link-text, [data-own-words]";
  const POPUP = "[role='menu'], [role='listbox'], [role='tooltip'], [role='dialog'], [popover], dialog";
  const out = [];
  const seen = new Set();
  const push = (kind, detail) => { const k = kind + detail; if (!seen.has(k)) { seen.add(k); out.push([kind, detail]); } };
  const sel = (el) => `${el.tagName.toLowerCase()}${el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : ""}`;
  const path = (el) => { const c = [sel(el)]; for (let p = el.parentElement; p && p !== document.body && c.length < 3; p = p.parentElement) c.push(sel(p)); return c.join(" < "); };
  const short = (s) => `"${s.replace(/\s+/g, " ").trim().slice(0, 40)}"`;
  const styles = new WeakMap();
  const style = (el) => { let s = styles.get(el); if (!s) styles.set(el, (s = getComputedStyle(el))); return s; };
  const root = [...document.querySelectorAll("dialog[open]")].pop() ?? document.body;
  const inDialog = root !== document.body;
  const vw = innerWidth, vh = innerHeight;
  const contains = (a, b) => a === b || a.contains(b);
  const cjk = /[㐀-鿿豈-﫿]/;

  // ── every visible line of text ──
  const texts = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.nodeValue.trim()) continue;
    const el = node.parentElement;
    if (!el || el.closest("svg, script, style, select, noscript, .visually-hidden, .sr-only, [data-layout-skip]")) continue;
    if (!inDialog && el.closest("dialog:not([open])")) continue;
    if (el.checkVisibility && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
    range.selectNodeContents(node);
    const rects = [...range.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5);
    if (!rects.length) continue;
    // A screen-reader-only box (1px, clipped) whatever its class is called.
    const er = el.getBoundingClientRect();
    if (er.width <= 2 || er.height <= 2) continue;
    // One rect per line (a line can come back in pieces).
    const lines = [];
    for (const r of rects) {
      const last = lines[lines.length - 1];
      if (last && Math.abs(last.top - r.top) < r.height / 2) { last.left = Math.min(last.left, r.left); last.right = Math.max(last.right, r.right); last.bottom = Math.max(last.bottom, r.bottom); }
      else lines.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
    }
    texts.push({ node, el, lines, text: node.nodeValue });
  }

  // What of a line can be seen at all: inside every ancestor that hides or scrolls its overflow.
  const clips = new WeakMap();
  const clipOf = (el) => {
    if (!el || el === document.documentElement) return { left: -1e6, right: 1e6, top: -1e6, bottom: 1e6 };
    let c = clips.get(el);
    if (c) return c;
    c = { ...clipOf(el.parentElement) };
    const cs = style(el);
    if (cs.overflowX !== "visible" || cs.overflowY !== "visible") {
      const b = el.getBoundingClientRect();
      if (cs.overflowX !== "visible") { c.left = Math.max(c.left, b.left); c.right = Math.min(c.right, b.right); }
      if (cs.overflowY !== "visible") { c.top = Math.max(c.top, b.top); c.bottom = Math.min(c.bottom, b.bottom); }
    }
    clips.set(el, c);
    return c;
  };
  const seenPart = (r, el) => { const c = clipOf(el); const v = { left: Math.max(r.left, c.left), right: Math.min(r.right, c.right), top: Math.max(r.top, c.top), bottom: Math.min(r.bottom, c.bottom) }; return v.right - v.left > 1 && v.bottom - v.top > 1 ? v : null; };

  // ── shortened with an ellipsis or a line clamp ──
  const shortened = new Set();
  for (const el of root.querySelectorAll("*")) {
    const cs = style(el);
    if (cs.display === "none") continue;
    const ellipsis = cs.textOverflow === "ellipsis" && cs.overflowX !== "visible" && el.scrollWidth > el.clientWidth + 1;
    const clamp = cs.webkitLineClamp && cs.webkitLineClamp !== "none" && el.scrollHeight > el.clientHeight + (parseFloat(cs.lineHeight) || parseFloat(cs.fontSize)) * 0.5;
    if (!ellipsis && !clamp) continue;
    if (el.getBoundingClientRect().width <= 2 || !(el.textContent || "").trim()) continue;
    shortened.add(el);
    const reachable = !!el.closest("a[href], button, [title], summary");
    if (el.closest(TRUNCATE_OK) && reachable && !el.matches("button, .btn, [role='tab'], label, h1, h2")) continue;
    push(`shortened with "…"${clamp && !ellipsis ? " (line clamp)" : ""}`, `${path(el)} ${short(el.textContent)}`);
  }
  const isShortened = (el) => { for (let p = el; p && p !== root.parentElement; p = p.parentElement) if (shortened.has(p)) return true; return false; };

  // ── cut off by a box, or spilling out of one ──
  for (const t of texts) {
    if (isShortened(t.el)) continue;
    let done = false;
    for (let p = t.el; p && p !== document.documentElement && !done; p = p.parentElement) {
      const cs = style(p);
      if (cs.display === "inline" || cs.display === "contents") continue;
      const b = p.getBoundingClientRect();
      if (b.width < 4 || b.height < 4) break; // folded away
      const hideX = /(hidden|clip)/.test(cs.overflowX), hideY = /(hidden|clip)/.test(cs.overflowY);
      const scrollX = /(auto|scroll)/.test(cs.overflowX), scrollY = /(auto|scroll)/.test(cs.overflowY);
      const box = { left: b.left + parseFloat(cs.borderLeftWidth), right: b.right - parseFloat(cs.borderRightWidth), top: b.top + parseFloat(cs.borderTopWidth), bottom: b.bottom - parseFloat(cs.borderBottomWidth) };
      for (const r of t.lines) {
        const h = r.bottom - r.top;
        const overX = Math.max(box.left - r.left, r.right - box.right);
        const overY = Math.max(box.top - r.top, r.bottom - box.bottom);
        if (hideX && !scrollX && overX > 1.5 && r.bottom > box.top && r.top < box.bottom) { push("cut off by its box (sideways)", `${short(t.text)} in ${path(p)} by ${Math.round(overX)}px`); done = true; break; }
        if (hideY && !scrollY && overY > Math.max(2.5, h * 0.22)) { push("cut off by its box (top or bottom)", `${short(t.text)} in ${path(p)} by ${Math.round(overY)}px`); done = true; break; }
        // (Kept white space hangs past the end of a wrapped line: a space's width is not a spill.)
        if (!hideX && !scrollX && overX > (/^(pre|break-spaces)/.test(style(t.el).whiteSpace) ? parseFloat(style(t.el).fontSize) * 0.45 : 1.5) && p !== document.body) { push("spills out of its box", `${short(t.text)} out of ${path(p)} by ${Math.round(overX)}px`); done = true; break; }
        if (!hideY && !scrollY && overY > Math.max(3, h * 0.3) && /^(BUTTON|A|LABEL)$/.test(p.tagName)) { push("spills out of its box (top or bottom)", `${short(t.text)} out of ${path(p)} by ${Math.round(overY)}px`); done = true; break; }
      }
      // What scrolls can be scrolled to; what is placed on its own (a popup) answers to nobody above it.
      if (scrollX || scrollY || hideX || hideY || cs.position === "absolute" || cs.position === "fixed" || cs.position === "sticky") break;
    }
  }

  // ── letters painted with a gradient (background-clip: text) are only drawn inside their element's box: with a
  //    tight line height the box stops at the baseline, and a mark under a letter (Vietnamese ạ ệ ị ọ ụ, a g or a y)
  //    or the top of a stacked accent (Ấ, Ể) is simply not there ──
  for (const t of texts) {
    let painted = null;
    for (let p = t.el; p && p !== root.parentElement; p = p.parentElement) { const cs = style(p); if (/text/.test(cs.backgroundClip || cs.webkitBackgroundClip || "")) { painted = p; break; } }
    if (!painted) continue;
    const size = parseFloat(style(t.el).fontSize);
    const upper = style(t.el).textTransform === "uppercase";
    const below = /[ạặậẹệịọộợụựỵ]/i.test(t.text) || (!upper && /[gjpqy]/.test(t.text));
    const above = /[ấầẩẫắằẳẵếềểễốồổỗ]/i.test(t.text);
    // One box per line of the painted element (an inline one has several).
    const boxes = [...painted.getClientRects()];
    for (const r of t.lines) {
      const box = boxes.find((b) => b.top < r.bottom && b.bottom > r.top) ?? painted.getBoundingClientRect();
      const mid = (r.top + r.bottom) / 2;
      // The marks under the baseline sit about 0.3em under the middle of the line's glyph box; the stacked accents about 0.55em over it.
      if (below && box.bottom < mid + size * 0.52) { push("a mark under a letter is not painted (gradient text, box too short)", `${short(t.text)} in ${path(painted)}`); break; }
      if (above && box.top > mid - size * 0.6) { push("a stacked accent is not painted (gradient text, box too short)", `${short(t.text)} in ${path(painted)}`); break; }
    }
  }

  // ── words drawn in a picture (an SVG chart's labels) that run out of the picture: it cuts them ──
  for (const el of root.querySelectorAll("svg text")) {
    const svg = el.ownerSVGElement;
    if (!svg || !(el.textContent || "").trim() || style(svg).overflow === "visible") continue;
    const r = el.getBoundingClientRect(), b = svg.getBoundingClientRect();
    if (r.width < 1 || b.width < 4) continue;
    const over = Math.max(b.left - r.left, r.right - b.right);
    if (over > 1.5) push("cut off by its picture (an SVG's label)", `${short(el.textContent)} in ${path(svg)} by ${Math.round(over)}px`);
  }

  // ── a field's hint (placeholder) or a select's chosen option, wider than the field ──
  const ruler = document.createElement("canvas").getContext("2d");
  for (const el of root.querySelectorAll("input, textarea, select")) {
    const cs = style(el);
    const b = el.getBoundingClientRect();
    if (b.width < 4 || b.height < 4 || cs.visibility === "hidden") continue;
    const select = el.tagName === "SELECT";
    const words = select ? el.selectedOptions[0]?.textContent ?? "" : el.value ? "" : el.getAttribute("placeholder") ?? "";
    if (!words.trim() || el.tagName === "TEXTAREA") continue;
    ruler.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const spacing = parseFloat(cs.letterSpacing) || 0;
    const need = ruler.measureText(words).width + spacing * words.length;
    const room = b.width - parseFloat(cs.borderLeftWidth) - parseFloat(cs.borderRightWidth) - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - (select ? 18 : 0);
    if (need > room + 2) push(select ? "a select's words cut off" : "a field's hint (placeholder) cut off", `${path(el)} ${short(words)} needs ${Math.round(need)}px of ${Math.round(room)}px`);
  }

  // ── an open popup (a menu, an info note) is whole inside the window ──
  for (const el of document.querySelectorAll("[popover]")) {
    if (!el.matches(":popover-open")) continue;
    const r = el.getBoundingClientRect();
    if (r.left < -1 || r.top < -1 || r.right > vw + 1 || r.bottom > vh + 1) push("popup outside the window", `${path(el)} ${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.right)},${Math.round(r.bottom)} of ${vw}x${vh}`);
  }

  // ── a row that scrolls sideways: is there a hint? ──
  for (const el of root.querySelectorAll("*")) {
    const cs = style(el);
    if (!/(auto|scroll)/.test(cs.overflowX) || el.scrollWidth <= el.clientWidth + 4 || el === document.documentElement || el === document.body) continue;
    if (!(el.textContent || "").trim()) continue;
    const b = el.getBoundingClientRect();
    if (b.width < 4 || b.height < 4) continue;
    const faded = (cs.maskImage && cs.maskImage !== "none") || (cs.webkitMaskImage && cs.webkitMaskImage !== "none");
    const half = [...el.querySelectorAll("*")].some((c) => { const r = c.getBoundingClientRect(); return r.width > 0 && r.width < b.width && ((r.left < b.right - 10 && r.right > b.right + 6) || (r.right > b.left + 10 && r.left < b.left - 6)); });
    // Pages that snap, one at a time (a week of the calendar): swiped like a page, with its own arrows.
    const pager = cs.scrollSnapType !== "none" && [...el.children].some((c) => c.getBoundingClientRect().width >= b.width * 0.9);
    if (pager) continue;
    const bar = cs.scrollbarWidth !== "none" && el.offsetHeight - el.clientHeight > 2;
    if (!faded && !half && !bar && !el.querySelector("img, table")) push("row scrolls sideways with no hint", `${path(el)} ${short(el.textContent)}`);
  }

  // ── a word broken in two, a label on three lines, a line that starts with a separator ──
  const SEPARATOR = /^[·•|–—]$/;
  for (let i = 0; i < texts.length; i++) {
    const t = texts[i];
    if (isShortened(t.el)) continue;
    const control = t.el.closest("button, .btn, [role='tab'], .chip, .badge, .pill, .tag, .segmented a, .shell-nav a");
    if (control && t.lines.length >= 3 && t.text.trim().length <= 70 && !control.querySelector("p, h2, h3, small, .muted")) push("a label on 3+ lines", `${short(t.text)} in ${path(control)} (${t.lines.length} lines)`);
    if (t.lines.length >= 2 && t.text.length <= 400 && !cjk.test(t.text)) {
      for (const m of t.text.matchAll(/[\p{L}\p{N}]{2,24}/gu)) {
        range.setStart(t.node, m.index); range.setEnd(t.node, m.index + m[0].length);
        const tops = new Set([...range.getClientRects()].filter((r) => r.width > 0.5).map((r) => Math.round(r.top / 4)));
        if (tops.size > 1) { push("a word broken in two", `"${m[0]}" of ${short(t.text)} in ${path(t.el)}`); break; }
      }
      for (const m of t.text.matchAll(/\s([·•|–—])\s/g)) {
        range.setStart(t.node, m.index + 1); range.setEnd(t.node, m.index + 2);
        const dot = range.getBoundingClientRect();
        let k = m.index - 1; while (k > 0 && /\s/.test(t.text[k])) k--;
        if (k < 0) continue;
        range.setStart(t.node, k); range.setEnd(t.node, k + 1);
        const before = range.getBoundingClientRect();
        if (dot.width > 0 && before.width > 0 && dot.top > before.top + before.height / 2) { push('a line starts with "·"', `${short(t.text)} in ${path(t.el)}`); break; }
      }
    }
    // The separator as its own piece (an element, or the start of the next one).
    const first = t.text.trim()[0];
    if (i > 0 && first && SEPARATOR.test(first)) {
      const prev = texts[i - 1];
      const near = t.el.parentElement && (contains(t.el.parentElement, prev.el) || (t.el.parentElement.parentElement && contains(t.el.parentElement.parentElement, prev.el)));
      const last = prev.lines[prev.lines.length - 1];
      if (near && t.lines[0].top > last.top + (last.bottom - last.top) / 2 && t.lines[0].left < last.right) push('a line starts with "·"', `${short(prev.text)} / ${short(t.text + (texts[i + 1]?.text ?? ""))} in ${path(t.el.parentElement)}`);
    }
  }
  // A separator drawn by CSS (::before) at the start of a wrapped line.
  for (const el of root.querySelectorAll("*")) {
    const content = getComputedStyle(el, "::before").content;
    if (!content || !/^"\s*[·•|]\s*"$/.test(content)) continue;
    const prev = el.previousElementSibling;
    if (!prev) continue;
    const a = prev.getBoundingClientRect(), b = el.getBoundingClientRect();
    if (a.width > 0 && b.width > 0 && b.top > a.top + a.height / 2 && b.left < a.right) push('a line starts with "·"', `${short(prev.textContent)} / · ${short(el.textContent)} in ${path(el.parentElement)}`);
  }

  // ── words on top of words ──
  const layerOf = (el) => el.closest(POPUP) ?? (() => { for (let p = el; p && p !== root; p = p.parentElement) if (/(fixed|sticky)/.test(style(p).position)) return p; return null; })();
  const flat = [];
  for (const t of texts) for (const line of t.lines) { const pad = (line.bottom - line.top) * 0.18; const r = seenPart({ left: line.left + 1, right: line.right - 1, top: line.top + pad, bottom: line.bottom - pad }, t.el); if (r) flat.push({ t, ...r }); }
  flat.sort((a, b) => a.top - b.top);
  for (let i = 0; i < flat.length; i++) {
    const a = flat[i];
    for (let j = i + 1; j < flat.length && flat[j].top < a.bottom; j++) {
      const b = flat[j];
      if (a.t === b.t || a.t.el === b.t.el) continue;
      const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (w < 3 || h < 3) continue;
      // One of them is a popup over the page, or a layer of its own: that is "covered" below, not this.
      if (layerOf(a.t.el) !== layerOf(b.t.el)) continue;
      push("words on top of words", `${short(a.t.text)} and ${short(b.t.text)} in ${path(a.t.el)} / ${path(b.t.el)}`);
    }
  }

  // ── covered by a mark that taps pass through (a small badge laid over initials): the scroll-through below can't see those ──
  const marks = [...root.querySelectorAll("*")].filter((el) => { const cs = style(el); if (cs.pointerEvents !== "none" || !/(absolute|fixed)/.test(cs.position) || cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) < 0.5) return false; if (!/^rgb\(|rgba\(.*, (1|0\.9\d*)\)$/.test(cs.backgroundColor)) return false; const r = el.getBoundingClientRect(); return r.width > 4 && r.height > 4 && r.width <= 72 && r.height <= 72; });
  for (const t of texts) {
    for (const line of t.lines) {
      const r = seenPart(line, t.el);
      if (!r) continue;
      const pad = (r.bottom - r.top) * 0.18;
      for (const m of marks) {
        if (contains(m, t.el) || contains(t.el, m) || layerOf(m) !== layerOf(t.el)) continue;
        // Only a mark drawn after the words (later in the page, or lifted by z-index) lies over them.
        if (!(t.el.compareDocumentPosition(m) & Node.DOCUMENT_POSITION_FOLLOWING) && !(parseInt(style(m).zIndex) > 0)) continue;
        const b = m.getBoundingClientRect();
        const w = Math.min(r.right, b.right) - Math.max(r.left, b.left), h = Math.min(r.bottom - pad, b.bottom) - Math.max(r.top + pad, b.top);
        if (w > 3 && h > 3 && w * h > (r.right - r.left) * (r.bottom - r.top - 2 * pad) * 0.12) push("covered", `${short(t.text)} in ${path(t.el)} by ${sel(m)} (a mark laid over it)`);
      }
    }
  }

  // ── wider than its container ──
  for (const el of root.querySelectorAll("*")) {
    const p = el.parentElement;
    if (!p || p === document.body || el.closest("svg, [aria-hidden='true'], .visually-hidden")) continue;
    const cs = style(el);
    if (cs.display === "none" || cs.display === "inline" || cs.display === "contents" || /(absolute|fixed|sticky)/.test(cs.position) || cs.transform !== "none") continue;
    if (parseFloat(cs.marginLeft) < 0 || parseFloat(cs.marginRight) < 0) continue; // a full-bleed row, on purpose
    const ps = style(p);
    if (ps.display === "inline" || ps.display === "contents" || /(auto|scroll)/.test(ps.overflowX)) continue;
    let scrolled = false;
    for (let q = p; q && q !== document.body; q = q.parentElement) if (/(auto|scroll)/.test(style(q).overflowX) && q.scrollWidth > q.clientWidth + 1) { scrolled = true; break; }
    if (scrolled) continue;
    const r = el.getBoundingClientRect(), b = p.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || b.width < 4) continue;
    if (r.right > b.right + 2 || r.left < b.left - 2) push("wider than its container", `${path(el)} by ${Math.round(Math.max(r.right - b.right, b.left - r.left))}px`);
  }

  // ── covered: scroll the page through, and ask what is painted over each line ──
  const scroller = (() => {
    if (inDialog) { for (const el of [root, ...root.querySelectorAll("*")]) if (/(auto|scroll)/.test(style(el).overflowY) && el.scrollHeight > el.clientHeight + 4) return el; return null; }
    const cands = [document.querySelector(".shell-main"), document.querySelector(".shell"), document.scrollingElement].filter(Boolean);
    return cands.find((el) => el.scrollHeight > el.clientHeight + 4 && (el === document.scrollingElement || /(auto|scroll)/.test(style(el).overflowY))) ?? null;
  })();
  const fixedOf = (el) => { for (let p = el; p && p !== document.documentElement; p = p.parentElement) if (/(fixed|sticky)/.test(style(p).position)) return p; return null; };
  const lookAt = (atTop, atBottom) => {
    for (const t of texts) {
      if (style(t.el).pointerEvents === "none" || t.el.closest("[inert]")) continue;
      range.selectNodeContents(t.node);
      clips.delete(t.el); for (let p = t.el.parentElement; p; p = p.parentElement) clips.delete(p); // the page has moved
      for (const whole of range.getClientRects()) {
        const r = seenPart(whole, t.el);
        if (!r) continue;
        r.width = r.right - r.left; r.height = r.bottom - r.top;
        if (r.width < 6 || r.height < 6) continue;
        const pts = [[r.left + Math.min(6, r.width / 3), r.top + r.height / 2], [r.right - Math.min(6, r.width / 3), r.top + r.height / 2]];
        for (const [x, y] of pts) {
          if (x < 0 || y < 0 || x >= vw || y >= vh) continue;
          const top = document.elementFromPoint(x, y);
          if (!top || contains(top, t.el) || contains(t.el, top)) continue;
          // A link stretched over its card (its ::after fills the card): the point is outside the link's own box.
          if (top.matches("a, button")) { const b = top.getBoundingClientRect(); if (x < b.left || x > b.right || y < b.top || y > b.bottom) continue; }
          // A sibling piece of the same control: only a picture over the words counts.
          const shared = t.el.closest("button, a, label, summary");
          if (shared && contains(shared, top)) { if (top.closest("svg, img")) push("covered", `${short(t.text)} by ${sel(top)} inside ${path(shared)}`); continue; }
          // A see-through button laid over a corner (the pencil on a picture: its 44px touch area is wider than its drawn disc).
          const press = top.closest("button, a") ?? (top.querySelector(":scope > button, :scope > a") ? top : null);
          if (press && !press.textContent.trim() && /rgba\(.*, 0\)|transparent/.test(style(press).backgroundColor) && style(press).backgroundImage === "none") continue;
          const pop = top.closest(POPUP);
          if (pop && !contains(pop, t.el)) continue; // an open popup over the page: its job
          const bar = fixedOf(top);
          if (bar && !contains(bar, t.el)) {
            // Under a bar: only where the page can't scroll it out.
            const mine = fixedOf(t.el);
            if (mine) { push("covered", `${short(t.text)} (in ${sel(mine)}) by ${sel(bar)}`); continue; }
            const upper = bar.getBoundingClientRect().top < vh / 2;
            if ((upper && atTop) || (!upper && atBottom)) push("covered at the end of the page", `${short(t.text)} in ${path(t.el)} under ${sel(bar)}`);
            continue;
          }
          push("covered", `${short(t.text)} in ${path(t.el)} by ${path(top)}`);
        }
      }
    }
  };
  if (!scroller) lookAt(true, true);
  else {
    const was = scroller.scrollTop;
    const max = scroller.scrollHeight - scroller.clientHeight;
    const step = Math.max(200, scroller.clientHeight * 0.6);
    for (let y = 0; ; y = Math.min(max, y + step)) {
      scroller.scrollTo({ top: y, behavior: "instant" });
      lookAt(y <= 0, y >= max - 1);
      if (y >= max) break;
    }
    scroller.scrollTo({ top: was, behavior: "instant" });
  }
  return out;
};
