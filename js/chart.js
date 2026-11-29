// Unit price over time, as an SVG line chart built with DOM calls (no
// innerHTML, so Trusted Types and the CSP stay strict).
//  - one series: regular-price purchases joined by a 2px line;
//  - sale purchases: hollow markers, off the line (they'd hide the trend);
//  - size changes: a dashed rule with a ▼/▲ label, in the "bad" status colour;
//  - hover/touch: a crosshair that snaps to the nearest purchase, with a
//    tooltip; arrow keys do the same when the chart has focus.
// The purchase table under the chart is its table view.

import { h, money } from "./dom.js";

const NS = "http://www.w3.org/2000/svg";
const M = { l: 52, r: 14, t: 26, b: 30 };

function s(tag, attrs = {}, ...kids) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, String(v));
  for (const c of kids) if (c != null) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}

const t = (iso) => Date.parse(`${iso}T00:00:00Z`);

export function niceTicks(lo, hi, count = 4) {
  if (!(hi > lo)) { const pad = Math.abs(lo) * 0.1 || 1; lo -= pad; hi += pad; }
  const raw = (hi - lo) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((x) => x >= raw);
  const start = Math.floor(lo / step) * step;
  const out = [];
  for (let v = start; v <= hi + step * 0.001; v += step) out.push(Math.round(v * 1e6) / 1e6);
  if (out.at(-1) < hi) out.push(Math.round((out.at(-1) + step) * 1e6) / 1e6);
  return out;
}

function monthTicks(t0, t1) {
  const out = [];
  const d = new Date(t0);
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + 1);
  const months = Math.max(1, Math.round((t1 - t0) / (30.4 * 86400e3)));
  const every = months <= 6 ? 1 : months <= 12 ? 2 : months <= 24 ? 3 : 6;
  while (d.getTime() <= t1) {
    if (d.getUTCMonth() % every === 0) out.push(d.getTime());
    d.setUTCMonth(d.getUTCMonth() + 1);
  }
  return out;
}

const fmtDate = (ms, opts) => new Date(ms).toLocaleDateString("en-CA", { timeZone: "UTC", ...opts });

/**
 * points: [{ date, value, onSale, paid, store, sizeText }]; events: [{ date, label }].
 * unit: "/100 g" etc. Returns an element (wrapper with the SVG and tooltip).
 */
export function unitChart(points, events, unit, width = globalThis.innerWidth || 680) {
  // Draw at roughly the on-screen size so 11px labels stay 11px on a phone.
  const W = Math.round(Math.max(300, Math.min(680, width - 72))), H = W < 480 ? 220 : 250;
  const pts = points.filter((p) => Number.isFinite(p.value));
  if (!pts.length) return h("p", { class: "muted" }, "No prices yet.");
  let t0 = t(pts[0].date), t1 = t(pts.at(-1).date);
  for (const e of events) { t0 = Math.min(t0, t(e.date)); t1 = Math.max(t1, t(e.date)); }
  if (t1 - t0 < 30 * 86400e3) { t0 -= 15 * 86400e3; t1 += 15 * 86400e3; }
  const vals = pts.map((p) => p.value);
  const ticks = niceTicks(Math.min(...vals) * 0.97, Math.max(...vals) * 1.03);
  const y0 = ticks[0], y1 = ticks.at(-1);
  const X = (ms) => M.l + ((ms - t0) / (t1 - t0)) * (W - M.l - M.r);
  const Y = (v) => H - M.b - ((v - y0) / (y1 - y0)) * (H - M.t - M.b);
  const fmtV = (v) => (v < 10 ? `$${v.toFixed(2)}` : `$${Math.round(v)}`);

  const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, class: "chart", role: "img", tabindex: "0", "aria-label": `Price ${unit === "each" ? "per pack" : unit} over time, ${pts.length} purchases, from ${money(pts[0].value)} to ${money(pts.at(-1).value)}. Use the arrow keys to step through purchases; the table below lists them all.` });

  const grid = s("g", { class: "grid" });
  for (const v of ticks) {
    grid.append(s("line", { x1: M.l, x2: W - M.r, y1: Y(v), y2: Y(v) }));
    grid.append(s("text", { x: M.l - 8, y: Y(v) + 4, "text-anchor": "end", class: "tick" }, fmtV(v)));
  }
  grid.append(s("text", { x: M.l - 8, y: 12, "text-anchor": "end", class: "tick" }, unit === "each" ? "per pack" : unit.replace("/", "per ")));
  for (const ms of monthTicks(t0, t1)) {
    const m = new Date(ms).getUTCMonth();
    grid.append(s("text", { x: X(ms), y: H - 8, "text-anchor": "middle", class: "tick" }, fmtDate(ms, m === 0 ? { month: "short", year: "numeric" } : { month: "short" })));
  }
  svg.append(grid);

  for (const e of events) {
    const x = X(t(e.date));
    svg.append(s("g", { class: "event" },
      s("line", { x1: x, x2: x, y1: M.t - 6, y2: H - M.b }),
      s("text", { x: Math.min(W - M.r, Math.max(M.l, x)), y: M.t - 10, "text-anchor": x > W - 110 ? "end" : x < M.l + 70 ? "start" : "middle" }, e.label)));
  }

  const reg = pts.filter((p) => !p.onSale);
  if (reg.length > 1) svg.append(s("path", { class: "series", d: reg.map((p, i) => `${i ? "L" : "M"}${X(t(p.date)).toFixed(1)},${Y(p.value).toFixed(1)}`).join("") }));
  const marks = s("g");
  for (const p of pts) marks.append(s("circle", { class: p.onSale ? "dot sale" : "dot", cx: X(t(p.date)), cy: Y(p.value), r: 4.5 }));
  svg.append(marks);

  const cross = s("line", { class: "cross hidden-svg", y1: M.t, y2: H - M.b });
  const ring = s("circle", { class: "ring hidden-svg", r: 7 });
  svg.append(cross, ring);
  const hit = s("rect", { x: M.l, y: 0, width: W - M.l - M.r, height: H, fill: "transparent" });
  svg.append(hit);

  const tip = h("div", { class: "chart-tip hidden", role: "status", "aria-live": "polite" });
  const wrap = h("div", { class: "chart-wrap" }, svg, tip);
  let idx = -1;

  function show(i) {
    idx = Math.max(0, Math.min(pts.length - 1, i));
    const p = pts[idx];
    const x = X(t(p.date)), y = Y(p.value);
    cross.setAttribute("x1", x); cross.setAttribute("x2", x);
    ring.setAttribute("cx", x); ring.setAttribute("cy", y);
    cross.classList.remove("hidden-svg"); ring.classList.remove("hidden-svg");
    tip.replaceChildren(
      h("strong", {}, `${money(p.value)} ${unit === "each" ? "per pack" : unit}`),
      h("span", {}, fmtDate(t(p.date), { year: "numeric", month: "short", day: "numeric" })),
      h("span", { class: "muted" }, [`Paid ${money(p.paid)}`, p.sizeText, p.store, p.onSale ? "sale" : ""].filter(Boolean).join(" · ")));
    tip.classList.remove("hidden");
    const box = svg.getBoundingClientRect();
    const px = (x / W) * box.width, py = (y / H) * box.height;
    tip.style.left = `${Math.min(box.width - 190, Math.max(0, px - 95))}px`;
    tip.style.top = `${py > box.height / 2 ? Math.max(0, py - 92) : py + 14}px`;
  }
  function hide() {
    idx = -1;
    tip.classList.add("hidden");
    cross.classList.add("hidden-svg"); ring.classList.add("hidden-svg");
  }
  function nearest(clientX) {
    const box = svg.getBoundingClientRect();
    const x = ((clientX - box.left) / box.width) * W;
    let best = 0, d = Infinity;
    pts.forEach((p, i) => { const dd = Math.abs(X(t(p.date)) - x); if (dd < d) { d = dd; best = i; } });
    return best;
  }
  hit.addEventListener("pointermove", (e) => show(nearest(e.clientX)));
  hit.addEventListener("pointerdown", (e) => show(nearest(e.clientX)));
  svg.addEventListener("pointerleave", hide);
  svg.addEventListener("blur", hide);
  svg.addEventListener("keydown", (e) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      show(idx < 0 ? (e.key === "ArrowRight" ? 0 : pts.length - 1) : idx + (e.key === "ArrowRight" ? 1 : -1));
    } else if (e.key === "Escape") hide();
  });
  return wrap;
}
