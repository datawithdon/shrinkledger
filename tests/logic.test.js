import assert from "node:assert/strict";
import { test } from "node:test";
import { alerts, itemSummary, sizeChanges, sizeOn, sizeTimeline, unitPoints } from "../js/ledger.js";
import { bestMatch, lineKey, prettyName, similarity, sizesCompatible } from "../js/match.js";

const g = (amount) => ({ amount, base: "g" });

test("lineKey drops the size so a shrunk package keeps its key", () => {
  assert.equal(lineKey("PC CHIPS SEA SALT 235G"), "PC CHIPS SEA SALT");
  assert.equal(lineKey("PC CHIPS SEA SALT 220 g"), "PC CHIPS SEA SALT");
  assert.equal(lineKey("KS WATER 40X500ML"), "KS WATER");
  assert.equal(lineKey("GV 2% MILK 4L"), "GV 2% MILK");
  assert.equal(lineKey("Café Sélection 340G"), "CAFE SELECTION");
  assert.equal(lineKey("EGGS 12PK"), "EGGS 12PK");
});

test("bestMatch: barcode, exact key with compatible size, similar names", () => {
  const items = [
    { id: "chips01", keys: ["PC CHIPS SEA SALT"], code: "", lastSize: g(235) },
    { id: "pepsi01", keys: ["PEPSI"], code: "", lastSize: { amount: 2000, base: "ml" } },
    { id: "milk001", keys: ["GV 2% MILK"], code: "0062891000088", lastSize: null },
  ];
  assert.equal(bestMatch({ name: "PC CHIPS SEA SALT 220G", size: g(220) }, items).how, "exact");
  assert.equal(bestMatch({ name: "PEPSI 355ML", size: { amount: 355, base: "ml" } }, items), null);
  assert.equal(bestMatch({ name: "MILK", code: "0062891000088" }, items).item.id, "milk001");
  const sim = bestMatch({ name: "PC CHIPS SEA SALT RIPPLE", size: null }, items);
  assert.equal(sim.how, "similar");
  assert.equal(sim.item.id, "chips01");
  assert.equal(bestMatch({ name: "TOILET PAPER", size: null }, items), null);
  assert.ok(similarity("AA BB CC", "AA BB CC") === 1 && similarity("A", "") === 0);
  assert.equal(sizesCompatible(g(100), g(59)), false);
  assert.equal(prettyName("PC CHIPS SEA SALT"), "PC Chips Sea Salt");
  assert.equal(prettyName("Already Nice"), "Already Nice");
  assert.equal(prettyName("PC CHIPS SEA SALT 235G"), "PC Chips Sea Salt");
});

const item = (sizes = []) => ({ id: "chips01", name: "PC Chips", keys: ["PC CHIPS"], code: "", codes: [], sizes });
const line = (date, price, extra = {}) => ({ id: `l${date}`, receiptId: "r1", itemId: "chips01", date, store: "No Frills", name: "PC CHIPS", price, qty: 1, weight: null, size: null, onSale: false, ...extra });

test("size timeline merges scans with receipt-printed sizes; sizeOn picks the size in effect", () => {
  const it = item([{ date: "2026-01-10", size: g(235), source: "barcode" }]);
  const lines = [line("2026-03-01", 3.49), line("2026-06-01", 3.49, { size: g(220) })];
  const tl = sizeTimeline(it, lines);
  assert.deepEqual(tl.map((e) => [e.date, e.size.amount, e.source]), [["2026-01-10", 235, "barcode"], ["2026-06-01", 220, "receipt"]]);
  assert.equal(sizeOn(tl, "2025-12-01").amount, 235);     // before the first check: assume the first known size
  assert.equal(sizeOn(tl, "2026-03-01").amount, 235);
  assert.equal(sizeOn(tl, "2026-07-01").amount, 220);
});

test("sizeChanges: shrink, grow, bonus pack ending, data fix", () => {
  const tl = (...xs) => xs.map(([date, a, base = "g"]) => ({ date, size: { amount: a, base } }));
  assert.deepEqual(sizeChanges(tl(["2026-01-01", 235], ["2026-05-01", 220])).map((c) => [c.kind, c.pct]), [["shrink", -6.4]]);
  assert.deepEqual(sizeChanges(tl(["2026-01-01", 500], ["2026-02-01", 600], ["2026-03-01", 500])).map((c) => c.kind), ["grow", "bonus-end"]);
  assert.deepEqual(sizeChanges(tl(["2026-01-01", 500], ["2026-02-01", 50])).map((c) => c.kind), ["fix"]);
  assert.deepEqual(sizeChanges(tl(["2026-01-01", 500], ["2026-02-01", 500, "ml"])).map((c) => c.kind), ["fix"]);
  assert.deepEqual(sizeChanges(tl(["2026-01-01", 1000], ["2026-02-01", 998])), []);   // within 1%: same size
});

test("unit points: per 100 g from the size, per kg for weighed items, per pack when unknown", () => {
  const it = item([{ date: "2026-01-10", size: g(235), source: "barcode" }]);
  const pts = unitPoints(it, [line("2026-03-01", 3.49), line("2026-04-01", 6.98, { qty: 2 })]);
  assert.deepEqual(pts.map((p) => [p.value, p.unit, p.each]), [[1.485, "/100 g", 3.49], [1.485, "/100 g", 3.49]]);
  const bananas = { ...item(), id: "ban0001" };
  const bl = [line("2026-03-01", 1.88, { itemId: "ban0001", weight: 1234 }), line("2026-04-01", 2.1, { itemId: "ban0001", weight: 1200 })];
  assert.deepEqual(unitPoints(bananas, bl).map((p) => [p.value, p.unit]), [[1.52, "/kg"], [1.75, "/kg"]]);
  const each = unitPoints(item(), [line("2026-03-01", 3.49)]);
  assert.deepEqual([each[0].value, each[0].unit], [3.49, "each"]);
});

test("alerts: same price, less product", () => {
  const it = item([{ date: "2026-01-10", size: g(235), source: "barcode" }, { date: "2026-08-01", size: g(220), source: "barcode" }]);
  const st = { items: { chips01: it }, lines: [line("2026-02-01", 3.49), line("2026-05-01", 3.49), line("2026-08-01", 3.49), line("2026-10-01", 3.49)] };
  const a = alerts(st, { today: "2026-11-28" });
  const shrink = a.find((x) => x.kind === "shrink");
  assert.equal(shrink.level, "bad");
  assert.match(shrink.title, /same price, less product/);
  assert.match(shrink.detail, /235 g → 220 g \(-6.4%\)/);
  assert.match(shrink.detail, /up 6.8%/);
  // The unit-price rise is the shrink itself, so there's no separate creep alert.
  assert.equal(a.some((x) => x.kind === "creep"), false);
  // Dismissed alerts stay hidden.
  assert.equal(alerts(st, { today: "2026-11-28", dismissed: new Set([shrink.id]) }).some((x) => x.kind === "shrink"), false);
});

test("alerts: shrink seen only on the receipt name", () => {
  const st = { items: { chips01: item() }, lines: [line("2026-02-01", 3.49, { size: g(235) }), line("2026-09-01", 3.49, { size: g(220) })] };
  const a = alerts(st, { today: "2026-11-28" });
  assert.deepEqual(a.map((x) => x.kind), ["shrink"]);
});

test("alerts: unit-price creep ignores sale prices and needs 60+ days", () => {
  const it = item([{ date: "2026-01-01", size: g(235), source: "barcode" }]);
  const lines = [line("2026-01-05", 3.49), line("2026-02-05", 3.49), line("2026-03-05", 1.99, { onSale: true }), line("2026-06-05", 3.99), line("2026-07-05", 3.99)];
  const a = alerts({ items: { chips01: it }, lines }, { today: "2026-07-10" });
  const creep = a.find((x) => x.kind === "creep");
  assert.match(creep.title, /14.3% more/);
  assert.equal(alerts({ items: { chips01: it }, lines }, { today: "2026-07-10", creepPct: 15 }).some((x) => x.kind === "creep"), false);
  const short = [line("2026-01-05", 3.49), line("2026-01-20", 3.99), line("2026-02-01", 3.99)];
  assert.equal(alerts({ items: { chips01: it }, lines: short }, { today: "2026-02-10" }).some((x) => x.kind === "creep"), false);
});

test("alerts: nudge to add or re-check a size", () => {
  const two = [line("2026-10-01", 3.49), line("2026-11-01", 3.49)];
  assert.deepEqual(alerts({ items: { chips01: item() }, lines: two }, { today: "2026-11-28" }).map((x) => x.kind), ["nosize"]);
  const old = item([{ date: "2026-03-01", size: g(235), source: "barcode" }]);
  assert.deepEqual(alerts({ items: { chips01: old }, lines: two }, { today: "2026-11-28" }).map((x) => x.kind), ["recheck"]);
});

test("itemSummary compares the latest regular price with the first", () => {
  const it = item([{ date: "2026-01-01", size: g(235), source: "barcode" }]);
  const s = itemSummary(it, [line("2026-01-05", 3.49), line("2026-05-05", 3.99), line("2026-06-05", 2.5, { onSale: true })]);
  assert.equal(s.count, 3);
  assert.equal(s.change, 14.3);
  assert.equal(s.last.onSale, true);
});
