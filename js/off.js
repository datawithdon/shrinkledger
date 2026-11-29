// Open Food Facts lookup by barcode, to get a product's package size. OFF is a
// volunteer-run open database with a published limit of 100 product reads
// per minute, so requests are paced, cached in localStorage for a week, and
// retried with backoff when OFF is busy. Responses are untrusted: only the
// name, brand and size fields are kept, each type- and length-checked.

import { str } from "./store.js";
import { sizeOf } from "./units.js";

export const API = "https://world.openfoodfacts.org";
const CACHE_KEY = "shrinkledger.off.v1";
const FIELDS = "code,product_name,product_name_en,product_name_fr,brands,quantity,product_quantity,product_quantity_unit";
const WEEK = 7 * 86400e3;
const GAP = 700;
const MAX = 800;

export class OffError extends Error {}

const sleepReal = (ms) => new Promise((r) => setTimeout(r, ms));

export function cleanOff(p, code) {
  if (!p || typeof p !== "object") return null;
  const raw = {
    quantity: str(p.quantity, 60),
    product_quantity: typeof p.product_quantity === "string" ? Number(p.product_quantity) : p.product_quantity,
    product_quantity_unit: str(p.product_quantity_unit, 4).toLowerCase(),
  };
  if (!(Number.isFinite(raw.product_quantity) && raw.product_quantity > 0 && raw.product_quantity <= 1e6)) raw.product_quantity = null;
  return {
    code,
    name: str(p.product_name, 120) || str(p.product_name_en, 120) || str(p.product_name_fr, 120),
    brand: str(p.brands, 80),
    quantity: raw.quantity,
    size: sizeOf(raw),
  };
}

export function createClient({ fetchFn = globalThis.fetch?.bind(globalThis), storage = globalThis.localStorage, sleep = sleepReal, now = () => Date.now() } = {}) {
  let lane = Promise.resolve();
  let last = -Infinity;
  const read = () => { try { const c = JSON.parse(storage?.getItem(CACHE_KEY) || "{}"); return c && typeof c === "object" && !Array.isArray(c) ? c : {}; } catch { return {}; } };
  const write = (c) => {
    const keys = Object.keys(c);
    for (let i = 0; i < keys.length - MAX; i++) delete c[keys[i]];
    try { storage?.setItem(CACHE_KEY, JSON.stringify(c)); } catch { /* run uncached */ }
  };

  function paced(task) {
    const run = lane.then(async () => {
      const wait = last + GAP - now();
      if (wait > 0) await sleep(wait);
      last = now();
      return task();
    });
    lane = run.catch(() => {});
    return run;
  }

  /** { code, name, brand, quantity, size } or null when OFF doesn't know the barcode. */
  async function product(code) {
    if (!/^\d{8}$|^\d{13}$/.test(code)) return null;
    const c = read();
    const hit = c[code];
    if (hit && now() - hit.at < WEEK) return hit.p ? cleanOff(hit.p, code) : null;
    for (let attempt = 0; ; attempt++) {
      let res;
      try {
        res = await paced(() => fetchFn(`${API}/api/v2/product/${code}.json?fields=${FIELDS}`, { credentials: "omit", referrerPolicy: "no-referrer", headers: { Accept: "application/json" } }));
      } catch {
        if (attempt < 2) { await sleep(2500 * (attempt + 1)); continue; }
        throw new OffError(globalThis.navigator?.onLine === false ? "You're offline." : "Can't reach Open Food Facts right now (it may be busy). Try again in a minute, or type the size.");
      }
      if ((res.status === 503 || res.status === 429 || res.status === 502) && attempt < 2) { await sleep(3000 * (attempt + 1)); continue; }
      if (res.status === 404) { c[code] = { at: now(), p: null }; write(c); return null; }
      if (!res.ok) throw new OffError(`Open Food Facts answered ${res.status}. Type the size instead.`);
      let data;
      try { data = await res.json(); } catch { throw new OffError("Open Food Facts sent an unreadable answer."); }
      const p = data && data.status === 1 && data.product ? data.product : null;
      const kept = p ? { product_name: str(p.product_name, 120), product_name_en: str(p.product_name_en, 120), product_name_fr: str(p.product_name_fr, 120), brands: str(p.brands, 80), quantity: str(p.quantity, 60), product_quantity: p.product_quantity, product_quantity_unit: p.product_quantity_unit } : null;
      c[code] = { at: now(), p: kept };
      write(c);
      return kept ? cleanOff(kept, code) : null;
    }
  }

  const clearCache = () => { try { storage?.removeItem(CACHE_KEY); } catch { /* blocked */ } };
  return { product, clearCache };
}

export const off = createClient();
