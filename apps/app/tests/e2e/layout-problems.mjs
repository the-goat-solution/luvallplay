// What check-layout.mjs looks for on a rendered screen, as one function for page.evaluate, so another sweep can ask
// the same questions of its own screens (market-v2-layout.mjs). The same code as check-layout.mjs's own: keep the
// two in step. Returns [kind, detail] pairs: sideways scrolling, elements outside the screen, cut-off words,
// boxed cards without padding, flat cards with a fill.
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
      if (boxed && padL < 8) out.push(["boxed card without padding", sel(el)]);
      if (!boxed && padL > 8 && cs.backgroundColor !== "rgba(0, 0, 0, 0)") out.push(["flat card with a fill and padding", sel(el)]);
    }
    // Text touching the edge of a coloured block it sits in (a pop that lost its padding).
    if ((el.classList.contains("hero") || el.classList.contains("card-pop")) && parseFloat(cs.paddingLeft) < 8) out.push(["highlight block without padding", sel(el)]);
  }
  return out;
};
