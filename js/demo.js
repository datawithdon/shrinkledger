// Demo data: about a year of made-up receipts from two made-up stores, so the
// basket, charts and alerts have something to show. Every receipt is marked
// demo and can be removed in Settings. No real stores, products or barcodes.

import { shiftDate } from "./ledger.js";
import { addSize, save, saveReceipt, state } from "./store.js";

const STORES = ["Maple Grocer", "Northside Market"];

// [receipt name, price on visit i (null = not bought), extra]
const PRODUCTS = [
  { name: (i) => (i < 9 ? "SEA SALT CHIPS 235G" : "SEA SALT CHIPS 220G"), price: (i) => (i % 2 ? null : i % 6 === 4 ? 2.5 : 3.49), sale: (i) => i % 6 === 4 },
  { name: () => "MED ROAST COFFEE 930G", price: (i) => (i % 3 ? null : i < 7 ? 12.99 : i < 13 ? 13.99 : 14.99) },
  { name: () => "GREEK YOGURT PLAIN", price: (i) => (i % 2 ? 5.99 : null), sizes: [[0, 750], [12, 650]] },
  { name: () => "BANANAS", price: () => 0, weight: (i) => 1100 + ((i * 137) % 400), perKg: (i) => (i < 10 ? 1.52 : 1.74) },
  { name: () => "SMOOTH PEANUT BUTTER 1KG", price: (i) => (i % 4 ? null : i % 8 === 4 ? 4.99 : 5.99), sale: (i) => i % 8 === 4 },
  { name: () => "2% MILK 4L", price: (i) => (i < 11 ? 6.49 : 6.79) },
  { name: () => "PASTA SAUCE TOMATO BASIL", price: (i) => (i % 5 ? null : 2.99) },
  { name: (i) => (i >= 6 && i < 9 ? "OAT CEREAL 600G BONUS" : "OAT CEREAL 525G"), price: (i) => (i % 3 === 0 ? 4.99 : null) },
];

/** Add the demo receipts, dated back from `today` (YYYY-MM-DD). Returns how many receipts were added. */
export function loadDemo(today) {
  const visits = 18;
  const first = shiftDate(today, -visits * 21);
  let n = 0;
  const links = {};
  for (let i = 0; i < visits; i++) {
    const date = shiftDate(first, i * 21 + (i % 3));
    const lines = [];
    for (const [k, p] of PRODUCTS.entries()) {
      const price = p.price(i);
      if (price == null) continue;
      const name = p.name(i);
      const line = { name, raw: name, price, qty: 1, onSale: Boolean(p.sale?.(i)), link: links[k] || "new" };
      if (p.weight) {
        line.weight = p.weight(i);
        line.price = Math.round(line.weight / 1000 * p.perKg(i) * 100) / 100;
      }
      const m = name.match(/(\d+(?:\.\d+)?)\s*(G|KG|L|ML)\b/);
      if (m) line.size = { amount: Number(m[1]) * (m[2] === "KG" || m[2] === "L" ? 1000 : 1), base: m[2].endsWith("L") ? "ml" : "g" };
      lines.push({ ...line, k });
    }
    const total = Math.round(lines.reduce((a, l) => a + l.price, 0) * 100) / 100;
    const r = saveReceipt({ date, store: STORES[i % 2], total, demo: true, lines }, { persist: false });
    // Remember which item each product became so later visits link to it.
    for (const l of state.lines.filter((x) => x.receiptId === r.id)) {
      const k = lines.find((d) => d.name === l.name)?.k;
      if (k != null && !links[k] && l.itemId) links[k] = l.itemId;
    }
    n++;
  }
  for (const [k, p] of PRODUCTS.entries()) {
    for (const [visit, grams] of p.sizes || []) addSize(links[k], { date: shiftDate(first, visit * 21 + (visit % 3)), size: { amount: grams, base: "g" }, source: "manual" });
  }
  save();
  return n;
}

/** Remove demo receipts, their lines, and items left with no purchases. */
export function removeDemo() {
  const demoIds = new Set(state.receipts.filter((r) => r.demo).map((r) => r.id));
  state.receipts = state.receipts.filter((r) => !r.demo);
  state.lines = state.lines.filter((l) => !demoIds.has(l.receiptId));
  const used = new Set(state.lines.map((l) => l.itemId));
  for (const id of Object.keys(state.items)) if (!used.has(id)) delete state.items[id];
  save();
}

export const hasDemo = () => state.receipts.some((r) => r.demo);
