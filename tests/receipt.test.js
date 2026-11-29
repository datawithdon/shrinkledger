import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanName, fixDigits, fixUnits, parseDate, parseReceipt } from "../js/receipt.js";
import { COSTCO, LOBLAW, METRO_FR, NOISY, WALMART } from "./fixtures.js";

const TODAY = "2026-11-28";
const byName = (r, re) => r.items.find((i) => re.test(i.name));

test("Loblaw-style receipt: items, qty, weighed produce, discount, totals", () => {
  const r = parseReceipt(LOBLAW, { today: TODAY });
  assert.equal(r.store, "No Frills");
  assert.equal(r.date, "2026-11-14");
  assert.equal(r.total, 51.55);
  assert.equal(r.subtotal, 51.54);
  assert.deepEqual(r.items.map((i) => i.name), [
    "PC CHIPS SEA SALT 235G", "NN PEANUT BUTTER 1KG", "PC COFFEE MED ROAST 930G", "LIBERTE GREEK YOGURT 750G", "BANANAS", "RED PEPPERS",
  ]);
  const chips = byName(r, /CHIPS/);
  assert.equal(chips.price, 3.49);
  assert.deepEqual(chips.size, { amount: 235, base: "g" });
  const pb = byName(r, /PEANUT/);
  assert.equal(pb.price, 4.99);
  assert.equal(pb.regular, 5.99);
  assert.equal(pb.onSale, true);
  assert.deepEqual(pb.size, { amount: 1000, base: "g" });
  const coffee = byName(r, /COFFEE/);
  assert.equal(coffee.qty, 2);
  assert.equal(coffee.price, 29.98);
  const bananas = byName(r, /BANANAS/);
  assert.equal(bananas.weight, 1234);
  assert.equal(bananas.price, 1.88);
  assert.equal(bananas.size, null);
  // Fees and deposits aren't items, but they count toward the subtotal check.
  assert.ok(!r.items.some((i) => /\b(FEE|DEPOSIT)\b/.test(i.name)));
  assert.equal(r.fees, 0.2);
  assert.deepEqual(r.warnings, []);
});

test("Walmart-style receipt: barcodes on the line, per-lb produce, date at the bottom", () => {
  const r = parseReceipt(WALMART, { today: TODAY });
  assert.equal(r.store, "Walmart");
  assert.equal(r.date, "2026-11-02");
  assert.equal(r.total, 12.71);
  assert.deepEqual(r.items.map((i) => i.name), ["GV 2% MILK 4L", "OREO ORIGINAL", "BANANAS", "KD ORIGINAL"]);
  assert.equal(byName(r, /MILK/).code, "0062891000088");
  assert.deepEqual(byName(r, /MILK/).size, { amount: 4000, base: "ml" });
  const b = byName(r, /BANANAS/);
  assert.equal(b.price, 0.8);
  assert.equal(b.weight, 548.8);
  assert.deepEqual(r.warnings, []);
});

test("Costco-style receipt: item numbers stripped, TPD instant savings, multipacks", () => {
  const r = parseReceipt(COSTCO, { today: TODAY });
  assert.equal(r.store, "Costco");
  assert.equal(r.date, "2026-10-21");
  assert.equal(r.total, 15.77);
  assert.deepEqual(r.items.map((i) => i.name), ["KS WATER 40X500ML", "KS PB 2X1KG", "BANANAS 1.36KG"]);
  assert.deepEqual(byName(r, /WATER/).size, { amount: 20000, base: "ml" });
  const pb = byName(r, /PB/);
  assert.equal(pb.price, 9.49);
  assert.equal(pb.onSale, true);
  assert.deepEqual(r.warnings, []);
});

test("Quebec French receipt: comma decimals, RABAIS, qty line before its item, TPS/TVQ", () => {
  const r = parseReceipt(METRO_FR, { today: TODAY });
  assert.equal(r.store, "Metro");
  assert.equal(r.date, "2026-11-14");
  assert.equal(r.total, 15.65);
  assert.deepEqual(r.items.map((i) => [i.name, i.price, i.qty]), [
    ["LAIT 2% NATREL 2L", 5.29, 1], ["CAFE SELECTION 340G", 6.49, 1], ["CONCOMBRE ANGLAIS", 3.87, 3],
  ]);
  assert.deepEqual(r.warnings, []);
});

test("OCR noise: O-for-0 in prices is repaired; junk lines are ignored", () => {
  const r = parseReceipt(NOISY, { today: TODAY });
  assert.equal(r.store, "No Frills");
  assert.deepEqual(r.items.map((i) => [i.name, i.price]), [["PC CHIPS SEA SALT 235G", 3.4], ["NN PEANUT BUTTER 1KG", 4.99], ["LIBERTE GREEK YOGURT 750G", 6.49]]);
  assert.equal(r.total, 14.88);
  assert.deepEqual(r.warnings, []);
});

test("nothing after TOTAL is an item; empty text warns", () => {
  const r = parseReceipt("APPLES 2.00\nTOTAL 2.00\nGIFT CARD PROMO ITEM 5.00\n", { today: TODAY });
  assert.deepEqual(r.items.map((i) => i.name), ["APPLES"]);
  assert.match(parseReceipt("", {}).warnings[0], /No items/);
});

test("items whose names contain discount-ish words still count", () => {
  const r = parseReceipt("SPECIAL K CEREAL 435G 5.49\nSALTED CARAMEL PROMO PACK 3.99\n", { today: TODAY });
  assert.deepEqual(r.items.map((i) => i.name), ["SPECIAL K CEREAL 435G", "SALTED CARAMEL PROMO PACK"]);
});

test("parseDate handles the usual formats and rejects future dates", () => {
  assert.deepEqual(parseDate("2026-11-03 12:00"), { date: "2026-11-03", ambiguous: false });
  assert.deepEqual(parseDate("Date: 25/10/2026"), { date: "2026-10-25", ambiguous: false });
  assert.deepEqual(parseDate("03/11/26", TODAY), { date: "2026-03-11", ambiguous: true });
  assert.equal(parseDate("12/11/26", TODAY).date, "2026-11-12");   // Dec 11 is in the future, so it's day-first
  assert.deepEqual(parseDate("NOV 7, 2026"), { date: "2026-11-07", ambiguous: false });
  assert.deepEqual(parseDate("7 déc. 2025"), { date: "2025-12-07", ambiguous: false });
  assert.equal(parseDate("02/30/2026"), null);
  assert.deepEqual(parseDate("03/11/26", TODAY, { monthFirst: true }), { date: "2026-03-11", ambiguous: false });
  assert.equal(parseDate("2027-01-01", TODAY), null);
});

test("OCR unit slips: 1b → lb, kq → kg", () => {
  assert.equal(fixUnits("1.21 1b @ 1 1b /0.66 0.80 N"), "1.21 lb @ 1 lb /0.66 0.80 N");
  assert.equal(fixUnits("0.512 kq @ $8.80/kg"), "0.512 kg @ $8.80/kg");
  const r = parseReceipt("BANANAS 000000040110 K\n 1.21 1b @ 1 1b /0.66 0.80 N\nTOTAL 0.80", { today: "2026-11-28" });
  assert.deepEqual(r.items.map((i) => [i.name, i.price, i.weight]), [["BANANAS", 0.8, 548.8]]);
});

test("fixDigits and cleanName", () => {
  assert.equal(fixDigits("CHIPS 3.4O HMRJ"), "CHIPS 3.40 HMRJ");
  assert.equal(fixDigits("SOUP l2.99"), "SOUP 12.99");
  assert.equal(fixDigits("OREO 4.47"), "OREO 4.47");
  assert.equal(cleanName("E 1234567 KS WATER 40X500ML"), "KS WATER 40X500ML");
  assert.equal(cleanName("GV 2% MILK 4L  062891000088 F"), "GV 2% MILK 4L");
  assert.equal(cleanName("PC CHIPS 2/$6.00"), "PC CHIPS");
});

test("hostile paste stays fast (lines are capped)", () => {
  for (const evil of ["1".repeat(20000), "$1".repeat(10000), "1.".repeat(10000), "1 @ ".repeat(5000)]) {
    const t = performance.now();
    parseReceipt(evil, { today: "2026-11-28" });
    assert.ok(performance.now() - t < 100, `took ${performance.now() - t} ms`);
  }
});
