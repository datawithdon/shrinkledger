// App state, persisted in localStorage: tracked items, receipts, the receipt
// lines, dismissed alerts and settings. Everything read back from storage, an
// imported backup, OCR or Open Food Facts goes through a clean* function that
// rebuilds the record from known fields with type and length checks.

import { lineKey, prettyName } from "./match.js";
import { sizeTimeline } from "./ledger.js";

export const STORAGE_KEY = "shrinkledger.v1";
const MAX_ITEMS = 3000, MAX_RECEIPTS = 3000, MAX_LINES = 40000;

const CODE_RE = /^\d{8}$|^\d{13}$/;
const ID_RE = /^[a-z0-9]{4,40}$/;

export const str = (v, max = 120) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
const text = (v, max = 400) => (typeof v === "string" ? v.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ").slice(0, max) : "");
const num = (v, min = 0, max = 1e6) => (typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : null);
const money = (v) => { const n = num(v, 0, 100000); return n == null ? null : Math.round(n * 100) / 100; };
export const ymd = (v) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : "");
export const isCode = (v) => typeof v === "string" && CODE_RE.test(v);
const isId = (v) => typeof v === "string" && ID_RE.test(v);
export const today = () => new Date().toLocaleDateString("en-CA");

let seq = 0;
export const newId = () => `${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export function cleanSize(s) {
  if (!s || typeof s !== "object") return null;
  const amount = num(s.amount, 0.01, 1e6);
  return amount != null && (s.base === "g" || s.base === "ml") ? { amount: Math.round(amount * 100) / 100, base: s.base } : null;
}

const SOURCES = ["barcode", "manual", "receipt", "off"];
function cleanSizeEntry(x) {
  if (!x || typeof x !== "object") return null;
  const size = cleanSize(x.size);
  const date = ymd(x.date);
  if (!size || !date) return null;
  return { date, size, code: isCode(x.code) ? x.code : "", source: SOURCES.includes(x.source) ? x.source : "manual" };
}

export function cleanItem(x) {
  if (!x || typeof x !== "object" || !isId(x.id)) return null;
  const name = str(x.name, 80);
  if (!name) return null;
  const keys = [...new Set((Array.isArray(x.keys) ? x.keys : []).map((k) => lineKey(str(k, 80))).filter(Boolean))].slice(0, 30);
  return {
    id: x.id,
    name,
    keys,
    code: isCode(x.code) ? x.code : "",
    codes: [...new Set((Array.isArray(x.codes) ? x.codes : []).filter(isCode))].slice(0, 20),
    sizes: (Array.isArray(x.sizes) ? x.sizes : []).map(cleanSizeEntry).filter(Boolean).slice(-100),
    createdAt: ymd(x.createdAt) || today(),
  };
}

export function cleanReceipt(x) {
  if (!x || typeof x !== "object" || !isId(x.id) || !ymd(x.date)) return null;
  return { id: x.id, date: x.date, store: str(x.store, 60), total: money(x.total), addedAt: ymd(x.addedAt) || x.date, demo: x.demo === true };
}

export function cleanLine(x) {
  if (!x || typeof x !== "object" || !isId(x.id) || !isId(x.receiptId)) return null;
  const price = money(x.price);
  const name = str(x.name, 80);
  if (price == null || !name || !ymd(x.date)) return null;
  const qty = num(x.qty, 0.001, 999);
  return {
    id: x.id,
    receiptId: x.receiptId,
    itemId: isId(x.itemId) ? x.itemId : "",
    date: x.date,
    store: str(x.store, 60),
    name,
    raw: text(x.raw, 300),
    price,
    regular: money(x.regular) ?? price,
    qty: qty ?? 1,
    weight: num(x.weight, 0.1, 200000),
    size: cleanSize(x.size),
    code: isCode(x.code) ? x.code : "",
    onSale: x.onSale === true,
  };
}

export function cleanSettings(x) {
  const s = x && typeof x === "object" ? x : {};
  return {
    creepPct: [5, 10, 15, 20, 25].includes(s.creepPct) ? s.creepPct : 10,
    lastStore: str(s.lastStore, 60),
  };
}

export function sanitize(raw) {
  const r = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const items = Object.create(null);   // no prototype: "__proto__", "constructor" are plain keys
  for (const it of (Array.isArray(r.items) ? r.items : Object.values(r.items || {})).slice(0, MAX_ITEMS)) {
    const c = cleanItem(it);
    if (c) items[c.id] = c;
  }
  const rSeen = new Set();
  const receipts = (Array.isArray(r.receipts) ? r.receipts : []).slice(0, MAX_RECEIPTS).map(cleanReceipt).filter((x) => x && !rSeen.has(x.id) && rSeen.add(x.id));
  const lSeen = new Set();
  const lines = (Array.isArray(r.lines) ? r.lines : []).slice(0, MAX_LINES).map(cleanLine)
    .filter((l) => l && rSeen.has(l.receiptId) && !lSeen.has(l.id) && lSeen.add(l.id))
    .map((l) => (l.itemId && !items[l.itemId] ? { ...l, itemId: "" } : l));
  const dismissed = [...new Set((Array.isArray(r.dismissed) ? r.dismissed : []).map((d) => str(d, 120)).filter(Boolean))].slice(-2000);
  return { version: 1, items, receipts, lines, dismissed, settings: cleanSettings(r.settings) };
}

// ------------------------------------------------------------- persistence

export const state = sanitize(null);
const listeners = new Set();
let storageRef = globalThis.localStorage;

export function load(storage = globalThis.localStorage) {
  storageRef = storage;
  let raw = null;
  try { raw = JSON.parse(storage?.getItem(STORAGE_KEY) || "null"); } catch { raw = null; }
  Object.assign(state, sanitize(raw));
}

export function save() {
  try {
    storageRef?.setItem(STORAGE_KEY, JSON.stringify({ ...state, items: Object.values(state.items) }));
    return true;
  } catch {
    return false;
  } finally {
    for (const fn of listeners) fn();
  }
}

export const onChange = (fn) => listeners.add(fn);

export function replaceAll(raw) {
  Object.assign(state, sanitize(raw));
  return save();
}

export const exportState = () => ({ app: "shrinkledger", exportedAt: new Date().toISOString(), ...state, items: Object.values(state.items) });

export function deleteAll() {
  Object.assign(state, sanitize(null));
  try { storageRef?.removeItem(STORAGE_KEY); } catch { /* blocked */ }
  for (const fn of listeners) fn();
}

// ------------------------------------------------------------- queries

/** The tracked item with this id, or null (own keys only). */
export const itemById = (id) => (typeof id === "string" && Object.hasOwn(state.items, id) ? state.items[id] : null);
export const linesFor = (itemId) => state.lines.filter((l) => l.itemId === itemId);
export const linesOf = (receiptId) => state.lines.filter((l) => l.receiptId === receiptId);
export const knownStores = () => [...new Set(state.receipts.map((r) => r.store).filter(Boolean))].slice(0, 50);
export const receiptById = (id) => state.receipts.find((r) => r.id === id) || null;

/** Items in the shape match.bestMatch() wants, with their latest known size. */
export function matchables() {
  return Object.values(state.items).map((it) => {
    const tl = sizeTimeline(it, linesFor(it.id));
    return { ...it, lastSize: tl.at(-1)?.size || null };
  });
}

/** A receipt with the same store, date and total is probably already saved. */
export function findDuplicate({ store, date, total }) {
  return state.receipts.find((r) => r.date === date && r.store === store && total != null && r.total === total) || null;
}

// ------------------------------------------------------------- records

function makeItem(name, key, extra = {}) {
  const it = cleanItem({ id: newId(), name: prettyName(name), keys: key ? [key] : [], createdAt: today(), ...extra });
  state.items[it.id] = it;
  return it;
}

function addKey(item, name) {
  const k = lineKey(name);
  if (k && !item.keys.includes(k)) item.keys = [...item.keys, k].slice(-30);
}

function noteCode(item, code, date) {
  if (!code) return;
  if (!item.code) item.code = code;
  else if (item.code !== code) {
    if (!item.codes.includes(item.code)) item.codes = [...item.codes, item.code].slice(-20);
    item.code = code;
  }
  void date;
}

/**
 * Save a reviewed receipt. `draft`: { date, store, total, demo, lines: [{
 * name, raw, price, regular, qty, weight, size, code, onSale, link }] } where
 * link is an item id, "new" or "" (don't track). Returns the receipt.
 */
export function saveReceipt(draft, { persist = true } = {}) {
  const r = cleanReceipt({ id: newId(), date: draft.date, store: draft.store, total: draft.total, addedAt: today(), demo: draft.demo === true });
  if (!r) return null;
  state.receipts.unshift(r);
  for (const d of draft.lines || []) {
    let itemId = "";
    if (d.link === "new") itemId = makeItem(d.name, lineKey(d.name)).id;
    else if (isId(d.link) && state.items[d.link]) itemId = d.link;
    const line = cleanLine({ ...d, id: newId(), receiptId: r.id, itemId, date: r.date, store: r.store });
    if (!line) continue;
    state.lines.push(line);
    if (itemId) {
      const it = state.items[itemId];
      addKey(it, line.name);
      noteCode(it, line.code, line.date);
    }
  }
  if (r.store) state.settings.lastStore = r.store;
  if (persist) save();
  return r;
}

export function deleteReceipt(id) {
  state.receipts = state.receipts.filter((r) => r.id !== id);
  state.lines = state.lines.filter((l) => l.receiptId !== id);
  save();
}

/** Re-point one line at an item ("new" makes one, "" untracks). */
export function linkLine(lineId, link) {
  const line = state.lines.find((l) => l.id === lineId);
  if (!line) return null;
  if (link === "new") line.itemId = makeItem(line.name, lineKey(line.name)).id;
  else line.itemId = isId(link) && state.items[link] ? link : "";
  if (line.itemId) { addKey(state.items[line.itemId], line.name); noteCode(state.items[line.itemId], line.code, line.date); }
  save();
  return line;
}

export function renameItem(id, name) {
  const it = state.items[id];
  const n = str(name, 80);
  if (!it || !n) return;
  it.name = n;
  save();
}

export function deleteItem(id) {
  delete state.items[id];
  for (const l of state.lines) if (l.itemId === id) l.itemId = "";
  save();
}

/** Fold `fromId` into `intoId`: lines, receipt names, barcodes and sizes move over. */
export function mergeItems(fromId, intoId) {
  const a = state.items[fromId], b = state.items[intoId];
  if (!a || !b || a === b) return;
  for (const l of state.lines) if (l.itemId === fromId) l.itemId = intoId;
  b.keys = [...new Set([...b.keys, ...a.keys])].slice(-30);
  b.codes = [...new Set([...b.codes, ...a.codes, a.code].filter((c) => c && c !== b.code))].slice(-20);
  if (!b.code) b.code = a.code;
  b.sizes = [...b.sizes, ...a.sizes].sort((x, y) => (x.date < y.date ? -1 : 1)).slice(-100);
  delete state.items[fromId];
  save();
}

/** Record a package size seen on `date` (from a barcode scan, OFF or typed). */
export function addSize(itemId, entry) {
  const it = state.items[itemId];
  const e = cleanSizeEntry(entry);
  if (!it || !e) return null;
  if (e.code) noteCode(it, e.code, e.date);
  it.sizes = [...it.sizes.filter((s) => !(s.date === e.date && s.source === e.source)), e].sort((x, y) => (x.date < y.date ? -1 : 1)).slice(-100);
  save();
  return e;
}

export function removeSize(itemId, index) {
  const it = state.items[itemId];
  if (!it) return;
  it.sizes = it.sizes.filter((_, i) => i !== index);
  save();
}

export function dismiss(id) {
  if (!state.dismissed.includes(id)) state.dismissed = [...state.dismissed, str(id, 120)].slice(-2000);
  save();
}
export const restoreDismissed = () => { state.dismissed = []; save(); };

export function setSetting(k, v) {
  state.settings = cleanSettings({ ...state.settings, [k]: v });
  save();
}
