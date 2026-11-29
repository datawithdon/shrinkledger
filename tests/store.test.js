import assert from "node:assert/strict";
import { test } from "node:test";
import * as S from "../js/store.js";

function mem() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
}

const draft = (date, lines, extra = {}) => ({ date, store: "No Frills", total: 10, lines, ...extra });
const L = (name, price, link = "new", extra = {}) => ({ name, raw: name, price, qty: 1, link, ...extra });

test("saveReceipt creates items, links repeat buys, keeps untracked lines", () => {
  const storage = mem();
  S.load(storage);
  S.deleteAll();
  const r1 = S.saveReceipt(draft("2026-01-10", [L("PC CHIPS SEA SALT 235G", 3.49, "new", { size: { amount: 235, base: "g" } }), L("BAG", 0.1, "")]));
  assert.ok(r1);
  const items = Object.values(S.state.items);
  assert.equal(items.length, 1);
  assert.equal(items[0].name, "PC Chips Sea Salt");
  assert.deepEqual(items[0].keys, ["PC CHIPS SEA SALT"]);
  assert.equal(S.state.lines.length, 2);
  assert.equal(S.state.lines.find((l) => l.name === "BAG").itemId, "");
  // The matchable view carries the latest size for bestMatch().
  assert.deepEqual(S.matchables()[0].lastSize, { amount: 235, base: "g" });
  S.saveReceipt(draft("2026-06-10", [L("PC CHIPS SEA SALT 220G", 3.49, items[0].id, { size: { amount: 220, base: "g" }, code: "0060383000000" })]));
  assert.equal(S.linesFor(items[0].id).length, 2);
  // Survives a reload through storage.
  S.load(storage);
  assert.equal(S.state.receipts.length, 2);
  assert.equal(S.state.settings.lastStore, "No Frills");
});

test("sanitize drops bad records and dangling links", () => {
  const clean = S.sanitize({
    items: [{ id: "item0001", name: "<b>x</b>", keys: ["a b 235g"], code: "123", sizes: [{ date: "2026-01-01", size: { amount: -1, base: "g" } }, { date: "2026-01-02", size: { amount: 5, base: "g" }, source: "evil" }] }, { id: "BAD ID", name: "y" }],
    receipts: [{ id: "rcpt0001", date: "2026-01-01", store: "X\u0000Y", total: 1e9 }, { id: "rcpt0002", date: "nope" }],
    lines: [
      { id: "line0001", receiptId: "rcpt0001", itemId: "item0001", date: "2026-01-01", name: "A", price: 1.234 },
      { id: "line0002", receiptId: "rcpt0001", itemId: "gone0001", date: "2026-01-01", name: "B", price: 2 },
      { id: "line0003", receiptId: "missing1", date: "2026-01-01", name: "C", price: 2 },
      { id: "line0004", receiptId: "rcpt0001", date: "2026-01-01", name: "D", price: "2" },
    ],
    settings: { creepPct: 99 },
  });
  assert.deepEqual(Object.keys(clean.items), ["item0001"]);
  assert.equal(clean.items.item0001.name, "<b>x</b>");     // kept as text; rendered with textContent only
  assert.deepEqual(clean.items.item0001.keys, ["A B"]);
  assert.equal(clean.items.item0001.code, "");
  assert.deepEqual(clean.items.item0001.sizes, [{ date: "2026-01-02", size: { amount: 5, base: "g" }, code: "", source: "manual" }]);
  assert.equal(clean.receipts.length, 1);
  assert.equal(clean.receipts[0].store, "X Y");
  assert.equal(clean.receipts[0].total, null);
  assert.deepEqual(clean.lines.map((l) => [l.id, l.itemId, l.price]), [["line0001", "item0001", 1.23], ["line0002", "", 2]]);
  assert.equal(clean.settings.creepPct, 10);
});

test("merge, sizes, relink, delete", () => {
  S.load(mem());
  S.deleteAll();
  S.saveReceipt(draft("2026-01-10", [L("NN PB 1KG", 5.99), L("NO NAME PEANUT BUTTER", 5.99)]));
  const [a, b] = Object.values(S.state.items);
  S.addSize(a.id, { date: "2026-01-10", size: { amount: 1000, base: "g" }, code: "0060383111111", source: "barcode" });
  S.addSize(b.id, { date: "2026-05-10", size: { amount: 900, base: "g" }, code: "0060383222222", source: "barcode" });
  S.mergeItems(b.id, a.id);
  const it = S.state.items[a.id];
  assert.equal(Object.keys(S.state.items).length, 1);
  assert.equal(S.linesFor(a.id).length, 2);
  assert.deepEqual(it.keys, ["NN PB", "NO NAME PEANUT BUTTER"]);
  assert.equal(it.sizes.length, 2);
  assert.equal(it.code, "0060383111111");
  assert.deepEqual(it.codes, ["0060383222222"]);
  const line = S.state.lines[0];
  S.linkLine(line.id, "");
  assert.equal(S.linesFor(a.id).length, 1);
  S.linkLine(line.id, "new");
  assert.equal(Object.keys(S.state.items).length, 2);
  S.deleteItem(a.id);
  assert.equal(S.state.lines.filter((l) => l.itemId === a.id).length, 0);
  const rid = S.state.receipts[0].id;
  assert.ok(S.findDuplicate({ store: "No Frills", date: "2026-01-10", total: 10 }));
  S.deleteReceipt(rid);
  assert.equal(S.state.lines.length, 0);
});

test("prototype-named ids never resolve to built-in objects", () => {
  S.load(mem());
  S.deleteAll();
  for (const k of ["__proto__", "constructor", "toString", "hasOwnProperty"]) assert.equal(S.itemById(k), null);
  const c = S.sanitize(JSON.parse('{"items":{"__proto__":{"id":"item0001","name":"x"}},"__proto__":{"polluted":1}}'));
  assert.equal(Object.getPrototypeOf(c.items), null);
  assert.equal(({}).polluted, undefined);
});
