// Linking receipt lines to the products you track. A receipt prints the same
// product the same way each visit ("PC CHIPS SEA SALT 235G"), so the match key
// is the printed name with the package size taken out. That's the point: when
// the bag shrinks to 220 g, the key stays "PC CHIPS SEA SALT" and the line
// still lands on the same product, now with a smaller size.
//
// A key match only links automatically when the two sizes are plausibly the
// same product (within 40%). "PEPSI 2L" and "PEPSI 355ML" share a key but are
// different products.

const SIZE_TOKEN = /\b\d+(?:[.,]\d+)?\s*[x×]\s*\d+(?:[.,]\d+)?\s*(?:ml|cl|l|g|gr|kg|oz|lbs?)\b|\b\d+(?:[.,]\d+)?\s*(?:ml|cl|dl|l|g|gr|grams?|kg|oz|fl\s?oz|lbs?)\b/gi;
const STOP = new Set(["THE", "AND", "DE", "LA", "LE", "LES", "DU", "ET", "EA"]);

const deaccent = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");

/** Match key: upper case, no accents, no size, no lone numbers, no punctuation. */
export function lineKey(name) {
  return deaccent(String(name ?? ""))
    .replace(SIZE_TOKEN, " ")
    .toUpperCase()
    .replace(/[^A-Z0-9%&+]+/g, " ")
    .replace(/\b\d+\b(?!%)/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

export const tokens = (key) => new Set(key.split(" ").filter((t) => t.length > 1 && !STOP.has(t)));

/** Token Jaccard similarity, 0–1. */
export function similarity(a, b) {
  const A = tokens(a), B = tokens(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  return inter / (A.size + B.size - inter);
}

/** Same unit family and within 40%: could be the same product before/after a resize. */
export function sizesCompatible(a, b) {
  if (!a || !b) return true;
  if (a.base !== b.base) return false;
  const r = Math.min(a.amount, b.amount) / Math.max(a.amount, b.amount);
  return r >= 0.6;
}

/** "PC CHIPS SEA SALT" → "Pc Chips Sea Salt"; short all-caps brand codes stay upper case. */
export function prettyName(name) {
  const s = String(name ?? "").replace(SIZE_TOKEN, " ").replace(/\s+/g, " ").trim() || String(name ?? "").trim();
  if (!s || /[a-z]/.test(s)) return s.slice(0, 80);
  return s.toLowerCase().replace(/(^|[\s(/-])(\p{L})/gu, (m, p, c) => p + c.toUpperCase())
    .replace(/\b(Pc|Nn|Gv|Ks|Kd|Bbq|Pb|Lg|Sm|Xl|Ml|Kg|Ss|Ca)\b/g, (w) => w.toUpperCase())
    .slice(0, 80);
}

/**
 * Best match for a receipt line among tracked items.
 * `items`: [{ id, keys: [..], code, lastSize }]. Returns
 * { item, how: "barcode" | "exact" | "similar", score } or null.
 * Only "barcode" and "exact" should link without asking.
 */
export function bestMatch(line, items) {
  const key = lineKey(line.name);
  if (line.code) {
    const byCode = items.find((it) => it.code === line.code || it.codes?.includes(line.code));
    if (byCode) return { item: byCode, how: "barcode", score: 1 };
  }
  if (!key) return null;
  let best = null;
  for (const it of items) {
    const compatible = sizesCompatible(line.size, it.lastSize);
    if (compatible && it.keys.includes(key)) return { item: it, how: "exact", score: 1 };
    if (!compatible) continue;
    for (const k of it.keys) {
      const s = similarity(key, k);
      if (s >= 0.6 && (!best || s > best.score)) best = { item: it, how: "similar", score: Math.round(s * 100) / 100 };
    }
  }
  return best;
}
