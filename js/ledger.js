// The analysis: unit price of every purchase, each product's size timeline,
// and the alerts. Pure functions over plain data (tests/ledger.test.js).
//
// Where a purchase's package size comes from, best first:
//  1. weighed at the till (produce, deli): the receipt gives the grams;
//  2. printed in the receipt line ("CHIPS 235G");
//  3. the product's size log (barcode scans, Open Food Facts, typed in), using
//     the entry in effect on the purchase date, or the earliest one for older
//     purchases.
//
// A size drop is any step down of 1% or more between consecutive sizes in
// that timeline, same unit family, and not below half (a halving is almost
// always a different product or a typo). A step back down to a size seen
// before a step up is a bonus pack ending, not a shrink.

import { per100 } from "./units.js";

const DAY = 86400e3;
const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const r2 = (n) => Math.round(n * 100) / 100;
export const pctChange = (from, to) => Math.round(((to - from) / from) * 1000) / 10;

/** Size log entries plus receipt-printed sizes, oldest first, one entry per date+size. */
export function sizeTimeline(item, lines) {
  const out = [];
  for (const s of item.sizes || []) if (s.size) out.push({ date: s.date, size: s.size, source: s.source, code: s.code || "" });
  for (const l of lines) if (l.size && !l.weight) out.push({ date: l.date, size: l.size, source: "receipt", code: l.code || "" });
  out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const seen = new Set();
  return out.filter((e) => {
    const k = `${e.date}|${e.size.base}|${e.size.amount}`;
    return !seen.has(k) && seen.add(k);
  });
}

/** The package size for a purchase on `date`. */
export function sizeOn(timeline, date) {
  let pick = null;
  for (const e of timeline) { if (e.date <= date) pick = e; else break; }
  return (pick || timeline[0])?.size || null;
}

/** "/100 g" style basis for an item: weighed things read better per kg. */
export function basisFor(lines) {
  const weighed = lines.filter((l) => l.weight).length;
  return weighed > lines.length / 2 ? { mult: 1000, label: "/kg", base: "g" } : null;
}

/**
 * One point per purchase: { date, value, unit, each, paid, qty, size, onSale, store, line }.
 * `value` is the unit price ($/100 g, $/100 mL, $/kg) or the price per pack
 * when the size is unknown (`unit` "each").
 */
export function unitPoints(item, lines) {
  const mine = lines.filter((l) => l.itemId === item.id).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const tl = sizeTimeline(item, mine);
  const kg = basisFor(mine);
  return mine.map((l) => {
    const qty = l.qty > 0 ? l.qty : 1;
    const each = l.price / qty;
    let size = null, value = null, unit = "each";
    if (l.weight) {
      size = { amount: l.weight, base: "g" };
      value = kg ? r2(l.price / l.weight * 1000) : per100(l.price, size);
      unit = kg ? "/kg" : "/100 g";
    } else {
      size = l.size || sizeOn(tl, l.date);
      if (size) {
        value = kg && size.base === "g" ? r2(each / size.amount * 1000) : per100(each, size);
        unit = kg && size.base === "g" ? "/kg" : size.base === "ml" ? "/100 mL" : "/100 g";
      } else value = r2(each);
    }
    return { date: l.date, value, unit, each: r2(each), paid: l.price, qty, size, onSale: Boolean(l.onSale), store: l.store, line: l };
  });
}

/** Size changes in a timeline: [{ kind: "shrink" | "grow" | "bonus-end" | "fix", from, to, lastFrom, date, pct }]. */
export function sizeChanges(timeline) {
  const out = [];
  const seen = [];
  let prev = null;
  for (const e of timeline) {
    if (!prev) { prev = e; seen.push(e.size); continue; }
    const a = prev.size, b = e.size;
    const same = a.base === b.base && Math.abs(a.amount - b.amount) <= Math.max(a.amount, b.amount) * 0.01;
    if (same) { prev = e; continue; }
    let kind;
    if (a.base !== b.base || b.amount < a.amount * 0.5 || b.amount > a.amount * 2) kind = "fix";
    else if (b.amount > a.amount) kind = "grow";
    else {
      const backTo = seen.some((s) => s.base === b.base && Math.abs(s.amount - b.amount) <= s.amount * 0.01);
      const grewBefore = out.length && out.at(-1).kind === "grow";
      kind = backTo && grewBefore ? "bonus-end" : "shrink";
    }
    out.push({ kind, from: a, to: b, lastFrom: prev.date, date: e.date, pct: a.base === b.base ? pctChange(a.amount, b.amount) : null, source: e.source });
    seen.push(b);
    prev = e;
  }
  return out;
}

// Regular (non-sale) pack prices with from <= date < to.
function regularEach(points, from, to) {
  return points.filter((p) => !p.onSale && p.date >= from && p.date < to).map((p) => p.each);
}

/**
 * Alerts for every tracked item. `opts`: { today, creepPct, dismissed: Set }.
 * Each: { id, level: "bad" | "warn" | "info", kind, itemId, title, detail, date }.
 */
export function alerts(state, { today, creepPct = 10, dismissed = new Set() } = {}) {
  const out = [];
  const lines = state.lines;
  for (const item of Object.values(state.items)) {
    const mine = lines.filter((l) => l.itemId === item.id);
    if (!mine.length && !(item.sizes || []).length) continue;
    const tl = sizeTimeline(item, mine);
    const points = unitPoints(item, lines);

    for (const c of sizeChanges(tl)) {
      if (c.kind !== "shrink") continue;
      const before = median(regularEach(points, shiftDate(c.date, -240), c.date));
      const after = median(regularEach(points, c.date, shiftDate(c.date, 181)));
      let detail = `${fmt(c.from)} → ${fmt(c.to)} (${c.pct}%), first seen ${c.date}.`;
      let level = "warn", title = `${item.name} got smaller`;
      if (before != null && after != null) {
        const unitUp = pctChange(before / c.from.amount, after / c.to.amount);
        detail += ` You paid $${before.toFixed(2)} before and $${after.toFixed(2)} after, so the unit price went ${unitUp >= 0 ? "up" : "down"} ${Math.abs(unitUp)}%.`;
        if (after >= before * 0.97) { level = "bad"; title = `${item.name}: same price, less product`; }
      } else if (c.lastFrom !== c.date) {
        detail += ` It changed some time between ${c.lastFrom} and ${c.date}.`;
      }
      out.push({ id: `shrink:${item.id}:${c.date}`, level, kind: "shrink", itemId: item.id, title, detail, date: c.date });
    }

    const shrunk = out.some((a) => a.kind === "shrink" && a.itemId === item.id);
    // Unit-price creep on regular-price purchases with a known unit price.
    const reg = points.filter((p) => !p.onSale && p.unit !== "each" && p.value != null);
    const regEach = points.filter((p) => !p.onSale && p.unit === "each");
    const series = reg.length >= 3 ? reg : regEach.length >= 3 && reg.length === 0 ? regEach : null;
    if (series && days(series[0].date, series.at(-1).date) >= 60) {
      const base = median(series.slice(0, Math.min(3, series.length - 1)).map((p) => p.value));
      const now = median(series.slice(-2).map((p) => p.value));
      const ch = pctChange(base, now);
      // A shrink at the same pack price already explains a unit-price rise: don't report it twice.
      const packs = points.filter((p) => !p.onSale).map((p) => p.each);
      const packCh = packs.length > 1 ? pctChange(median(packs.slice(0, 3)), median(packs.slice(-2))) : 0;
      if (base > 0 && ch >= creepPct && !(shrunk && packCh < creepPct)) {
        const last = series.at(-1);
        out.push({
          id: `creep:${item.id}:${last.date}`, level: "warn", kind: "creep", itemId: item.id,
          title: `${item.name} costs ${ch}% more`,
          detail: `Regular price ${series[0].unit === "each" ? "per pack" : series[0].unit.replace("/", "per ")}: $${base.toFixed(2)} at first (from ${series[0].date}), $${now.toFixed(2)} lately (${last.date}).`,
          date: last.date,
        });
      }
    }

    // Size never checked, or checked long ago, for something you keep buying.
    const lastBuy = mine.map((l) => l.date).sort().at(-1);
    const weighed = mine.some((l) => l.weight);
    const printed = mine.some((l) => l.size);
    if (lastBuy && !weighed && !printed && today) {
      const checks = (item.sizes || []).filter((s) => s.source !== "receipt").map((s) => s.date).sort();
      if (!checks.length && mine.length >= 2) {
        out.push({ id: `nosize:${item.id}`, level: "info", kind: "nosize", itemId: item.id, title: `Add the size of ${item.name}`, detail: "Scan its barcode (or type the size) so its unit price can be tracked and a smaller package gets noticed.", date: lastBuy });
      } else if (checks.length && days(checks.at(-1), today) > 120 && days(lastBuy, today) <= 45) {
        out.push({ id: `recheck:${item.id}:${checks.at(-1)}`, level: "info", kind: "recheck", itemId: item.id, title: `Re-check the size of ${item.name}`, detail: `Last checked ${checks.at(-1)}. Packages usually change without the receipt showing it, so scan the barcode on your next one.`, date: lastBuy });
      }
    }
  }
  const rank = { bad: 0, warn: 1, info: 2 };
  return out.filter((a) => !dismissed.has(a.id)).sort((a, b) => rank[a.level] - rank[b.level] || (a.date < b.date ? 1 : -1));
}

export function shiftDate(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const fmt = (s) => (s.amount >= 1000 && s.amount % 10 === 0 ? `${s.amount / 1000} ${s.base === "g" ? "kg" : "L"}` : `${s.amount} ${s.base === "g" ? "g" : "mL"}`);

/** Summary for a basket row: latest unit value and change vs the first comparable purchase. */
export function itemSummary(item, lines) {
  const pts = unitPoints(item, lines);
  if (!pts.length) return { count: 0 };
  const last = pts.at(-1);
  const comparable = pts.filter((p) => p.unit === last.unit && !p.onSale);
  const first = comparable[0];
  const latestReg = comparable.at(-1);
  return {
    count: pts.length,
    lastDate: last.date,
    last,
    change: first && latestReg && first !== latestReg && first.value > 0 ? pctChange(first.value, latestReg.value) : null,
    since: first?.date,
  };
}
