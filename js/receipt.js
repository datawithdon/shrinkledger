// Receipt text → line items. Works on OCR output or pasted e-receipt text from
// Canadian grocery chains. Pure functions, no DOM, so it's unit-tested
// (tests/receipt.test.js).
//
// What it understands:
//  - "NAME ... 3.49 HMRJ": a price at the end of the line, then up to five
//    tax-flag letters (H, HMRJ, GP, J, N…), which are dropped.
//  - Name on one line, price on the next ("2 @ $3.49   6.98" or just "6.98").
//  - Quantity lines "2 @ $3.49", "2 @ 2/$6.00", "3 x 1.29".
//  - Weighed items "0.765 kg @ $4.39/kg", "1.21 lb @ $1.52/lb", "@ 1 lb /0.66".
//  - Discounts: a negative price ("1.00-", "-1.00") or words such as PRICE
//    REDUCTION, INSTANT SAVINGS, COUPON, RABAIS, applied to the line above.
//  - A 12/13-digit barcode printed on the line (Walmart does this) when its
//    GS1 check digit is valid.
//  - Totals and payment lines (SUBTOTAL, HST, TPS/TVQ, VISA, INTERAC…) are
//    skipped; nothing after TOTAL counts as an item.
//  - Store name from a list of Canadian chains, and the purchase date in the
//    usual formats (ISO, MM/DD/YY, DD/MM/YYYY, "NOV 14 2026", French months).

import { normalize as normalizeCode } from "./gtin.js";
import { parseQuantity } from "./units.js";

const STORES = [
  [/atlantic\s*superstore/i, "Atlantic Superstore"],
  [/real\s*canadian|superstore/i, "Real Canadian Superstore"],
  [/no\s*fr[il1]lls/i, "No Frills"],
  [/loblaws?/i, "Loblaws"],
  [/zehrs/i, "Zehrs"],
  [/fortinos/i, "Fortinos"],
  [/provigo/i, "Provigo"],
  [/\bmaxi\b/i, "Maxi"],
  [/valu-?mart/i, "Valu-mart"],
  [/independent\s*grocer/i, "Your Independent Grocer"],
  [/shoppers\s*drug/i, "Shoppers Drug Mart"],
  [/pharmaprix/i, "Pharmaprix"],
  [/wal-?\s?mart/i, "Walmart"],
  [/costco/i, "Costco"],
  [/sobeys/i, "Sobeys"],
  [/safeway/i, "Safeway"],
  [/freshco/i, "FreshCo"],
  [/foodland/i, "Foodland"],
  [/\bIGA\b/, "IGA"],
  [/food\s*basics/i, "Food Basics"],
  [/super\s*c\b/i, "Super C"],
  [/\bmetro\b/i, "Metro"],
  [/save-?\s?on-?\s?foods/i, "Save-On-Foods"],
  [/giant\s*tiger/i, "Giant Tiger"],
  [/longo'?s/i, "Longo's"],
  [/\bt\s?&\s?t\b/i, "T&T Supermarket"],
  [/farm\s*boy/i, "Farm Boy"],
  [/thrifty\s*foods/i, "Thrifty Foods"],
  [/whole\s*foods/i, "Whole Foods Market"],
  [/\bco-?op\b/i, "Co-op"],
  [/dollarama/i, "Dollarama"],
  [/adonis/i, "Adonis"],
];

// Lines that are never items. TOTAL first: "TOTAL SAVINGS 4.50" is a summary, not a discount.
const SUMMARY = /\b(sub\s?-?total|sous-?total|total|you saved|saved today|vous avez [ée]conomis[ée])\b/i;
const NON_ITEM = /\b(hst|gst|pst|qst|tps|tvq|tvh|taxe?s?|change|monnaie|cash|comptant|visa|master\s?card|mastercard|amex|debit|d[ée]bit|interac|credit|cr[ée]dit|balance|solde|tender|amount|montant|points?|optimum|scene\+?|air\s?miles|approved|approuv[ée]e?|auth(?:orization)?|card|carte|account|compte|terminal|ref(?:erence)?|rounding|arrondi|items?\s+sold|articles?|tip|pourboire|merci|thank|customer copy|copie|cashier|caissi[eè]re?|caissier|store\s*#?|magasin|tel|phone|www|survey|sondage|gift\s?card|loyalty|member(?:ship)?)\b/i;
const DISCOUNT = /\b(price\s?reduction|instant\s?savings?|savings?|coupon|discount|rabais|[ée]conomie|multi\s?-?buy|tpd|instant\s?rebate|markdown|r[ée]duction)\b/i;
// Deposits and fees: real money, but not a product whose unit price means anything.
const FEE = /\b(deposit|d[ée]p[oô]t|consigne|enviro|eco\s?-?fee|[ée]cofrais|bag\s?fee|bag|bags|sac|sacs|levy|recycl\w*|crf|ehf|env\s?fee|bottle\s?dep)\b/i;

const PRICE_END = /(?:^|\s)(-)?\$?\s?(\d{1,4}[.,]\d{2})\s?(-)?(?:\s+([A-Za-z*]{1,5}))?\s*$/;
const QTY = /(?:^|\s)(\d{1,3})\s*[@xX×]\s*(?:(\d{1,2})\s*\/\s*)?\$?\s?(\d{1,4}[.,]\d{2})(?:\s*(?:ea|each|ch|chacun)\b)?/;
const WEIGHT = /(\d{1,3}[.,]\d{1,3})\s*(kg|lbs?)\s*(?:net\s*)?@\s*(?:1\s*(?:kg|lbs?)\s*)?\/?\s*\$?\s?(\d{1,4}[.,]\d{2})\s*(?:\/\s*(kg|lbs?))?/i;
const MULTI = /\b\d{1,2}\s*\/\s*\$?\s?\d{1,4}[.,]\d{2}\b/g;

const LB = 453.59237;
// Chains known to print numeric dates month-first (MM/DD/YY).
const MONTH_FIRST = new Set(["Walmart"]);
const money = (s) => Math.round(Number(String(s).replace(",", ".")) * 100) / 100;
const letters = (s) => (s.match(/\p{L}/gu) || []).length;

/** Fix the usual OCR confusions inside number-like tokens (O→0, l/I→1, S→5, B→8). */
export function fixDigits(line) {
  return line.replace(/[$\dOoIlSB][\dOoIlSB$]*[.,][\dOoIlSB]{2}(?![\p{L}\d])/gu, (tok) => {
    const real = (tok.match(/\d/g) || []).length;
    if (real < 1) return tok;
    return tok.replace(/[Oo]/g, "0").replace(/[Il]/g, "1").replace(/S/g, "5").replace(/B/g, "8");
  });
}

/** OCR often reads "lb" as "1b"/"Ib" and "kg" as "kq"/"k9" next to a number. */
export function fixUnits(line) {
  return line
    .replace(/(\d)\s*[1I|]b(s?)\b/g, "$1 lb$2")
    .replace(/(\d)\s*k[q9]\b/gi, "$1 kg")
    .replace(/(\/\s*)[1I|]b\b/g, "$1lb");
}

/** Tidy an item name: drop codes, multi-buy offers, stray symbols, lone flag letters. */
export function cleanName(text) {
  let s = ` ${text} `
    .replace(MULTI, " ")
    .replace(/\b\d{6,14}\b/g, " ")            // item numbers and barcodes
    .replace(/^\s*\d{4,5}\s+/, " ")           // leading PLU
    .replace(/\s\d{4,5}\s*$/, " ")            // trailing PLU
    .replace(/[@$*#=_|~<>{}[\]\\^`"]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  // Lone flag letters at either end ("E 1234567 KS WATER", "GV MILK F").
  s = s.replace(/^(?:[A-Za-z]\s+)+(?=\S{2,})/, "").replace(/(?:\s+[A-Za-z])+$/, "");
  return s.replace(/^[^\p{L}\d]+|[^\p{L}\d%)]+$/gu, "").trim().slice(0, 80);
}

function storeOf(lines) {
  for (const l of lines.slice(0, 12)) for (const [re, name] of STORES) if (re.test(l)) return name;
  for (const l of lines) for (const [re, name] of STORES) if (re.test(l)) return name;
  return "";
}

const MONTHS = {
  jan: 1, janv: 1, january: 1, janvier: 1, feb: 2, fev: 2, fevr: 2, february: 2, fevrier: 2, mar: 3, mars: 3, march: 3,
  apr: 4, avr: 4, april: 4, avril: 4, may: 5, mai: 5, jun: 6, juin: 6, june: 6, jul: 7, juil: 7, july: 7, juillet: 7,
  aug: 8, aou: 8, aout: 8, august: 8, sep: 9, sept: 9, september: 9, septembre: 9, oct: 10, october: 10, octobre: 10,
  nov: 11, november: 11, novembre: 11, dec: 12, december: 12, decembre: 12,
};
const pad = (n) => String(n).padStart(2, "0");
const deaccent = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");

function valid(y, m, d, today) {
  if (y < 100) y += 2000;
  if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 2000)) return null;
  const iso = `${y}-${pad(m)}-${pad(d)}`;
  const t = Date.parse(`${iso}T00:00:00Z`);
  if (Number.isNaN(t) || new Date(t).getUTCDate() !== d) return null;
  if (today && iso > today) return null;                 // receipts aren't from the future
  return iso;
}

/**
 * Find the purchase date. Returns { date, ambiguous } or null. Numeric dates
 * where both parts are ≤ 12 are read month-first (what most Canadian chains
 * print), unless that lands in the future, and flagged as ambiguous.
 */
export function parseDate(text, today = "", { monthFirst = false } = {}) {
  const s = deaccent(String(text));
  let m = s.match(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (m) { const d = valid(+m[1], +m[2], +m[3], today); if (d) return { date: d, ambiguous: false }; }
  m = s.match(/\b(\d{1,2})\s*[-/ .]?\s*([A-Za-z]{3,9})\.?\s*[-/ .,]?\s*(20\d{2}|\d{2})\b/);
  if (m && MONTHS[m[2].toLowerCase()]) { const d = valid(+m[3], MONTHS[m[2].toLowerCase()], +m[1], today); if (d) return { date: d, ambiguous: false }; }
  m = s.match(/\b([A-Za-z]{3,9})\.?\s*(\d{1,2}),?\s*(20\d{2}|\d{2})\b/);
  if (m && MONTHS[m[1].toLowerCase()]) { const d = valid(+m[3], MONTHS[m[1].toLowerCase()], +m[2], today); if (d) return { date: d, ambiguous: false }; }
  for (m of s.matchAll(/\b(\d{1,2})[/-](\d{1,2})[/-](20\d{2}|\d{2})\b/g)) {
    const a = +m[1], b = +m[2], y = +m[3];
    if (a > 12) { const d = valid(y, b, a, today); if (d) return { date: d, ambiguous: false }; }
    else if (b > 12) { const d = valid(y, a, b, today); if (d) return { date: d, ambiguous: false }; }
    else {
      const md = valid(y, a, b, today), dm = valid(y, b, a, today);
      if (md || dm) return { date: md || dm, ambiguous: !monthFirst && Boolean(md && dm && a !== b) };
    }
  }
  return null;
}

function weightOf(m) {
  const amount = Number(m[1].replace(",", "."));
  const unit = m[2].toLowerCase().startsWith("lb") ? "lb" : "kg";
  const grams = Math.round(amount * (unit === "lb" ? LB : 1000) * 10) / 10;
  const rateUnit = (m[4] || m[2]).toLowerCase().startsWith("lb") ? "lb" : "kg";
  return { grams, rate: money(m[3]), rateUnit };
}

/**
 * Parse receipt text. `today` (YYYY-MM-DD) rejects future dates.
 * Returns { store, date, dateAmbiguous, subtotal, total, items, warnings }.
 * Each item: { name, raw, price, regular, qty, weight, size, code, onSale }.
 *  - price: what was paid for the line, after any discount;
 *  - regular: before the discount;
 *  - weight: grams for weighed items (null otherwise);
 *  - size: package size read from the name ("235G") or null.
 */
export function parseReceipt(text, { today = "" } = {}) {
  const lines = String(text ?? "").replace(/\r/g, "").split("\n").map((l) => fixUnits(fixDigits(l.replace(/\s+/g, " ").trim().slice(0, 160)))).filter(Boolean).slice(0, 600);
  const out = { store: storeOf(lines), date: "", dateAmbiguous: false, subtotal: null, total: null, fees: 0, items: [], warnings: [] };
  const d = parseDate(lines.join("\n"), today, { monthFirst: MONTH_FIRST.has(out.store) });
  if (d) { out.date = d.date; out.dateAmbiguous = d.ambiguous; }

  let pendingName = null;   // a name-only line waiting for its price
  let pendingInfo = null;   // a qty/weight line that came before its item
  let ended = false;

  const push = (name, raw, price, info, code) => {
    const it = { name, raw, price, regular: price, qty: 1, weight: null, size: null, code: code || "", onSale: false };
    applyInfo(it, info);
    if (!it.weight) it.size = parseQuantity(name.replace(/(\d)\s*(?=[a-z])/gi, "$1 ").toLowerCase());
    out.items.push(it);
  };
  const applyInfo = (it, info) => {
    if (!info) return;
    if (info.weight) {
      it.weight = info.weight.grams;
      if (!(it.price > 0) && info.weight.rate) it.price = it.regular = money(info.weight.rate * info.weight.grams / (info.weight.rateUnit === "lb" ? LB : 1000));
    }
    if (info.qty > 1) it.qty = info.qty;
  };

  for (const line of lines) {
    if (ended) break;
    let priceM = line.match(PRICE_END);
    // "2 @ $3.49" or "1.21 lb @ 1 lb /0.66" end in a rate, not the line total.
    const span = line.match(WEIGHT) || line.match(QTY);
    if (priceM && span && priceM.index < span.index + span[0].length - 1) priceM = null;
    if (SUMMARY.test(line)) {
      pendingName = pendingInfo = null;
      if (priceM) {
        if (/sub\s?-?total|sous-?total/i.test(line)) out.subtotal = money(priceM[2]);
        else if (/\btotal\b/i.test(line) && !/sav|[ée]conom|tax|items|articles|points/i.test(line)) { out.total = money(priceM[2]); ended = true; }
      }
      continue;
    }
    const negative = priceM && (priceM[1] || priceM[3]);
    if (priceM && (negative || DISCOUNT.test(line)) && !QTY.test(line) && !WEIGHT.test(line)) {
      const last = out.items.at(-1);
      if (last) {
        last.price = Math.max(0, money(last.price - money(priceM[2])));
        last.onSale = true;
      }
      pendingName = null;
      continue;
    }
    if (NON_ITEM.test(line) && !(priceM && letters(line) > 12)) { pendingName = null; continue; }
    if (FEE.test(line)) {
      if (priceM && !negative) out.fees = money(out.fees + money(priceM[2]));
      pendingName = null;
      continue;
    }

    let rest = priceM ? line.slice(0, priceM.index) : line;
    const info = {};
    const w = rest.match(WEIGHT);
    if (w) { info.weight = weightOf(w); rest = rest.replace(w[0], " "); }
    const q = !w && rest.match(QTY);
    if (q) {
      info.qty = Number(q[1]);
      info.unit = money(money(q[3]) / (q[2] ? Number(q[2]) : 1));
      rest = rest.replace(q[0], " ");
    }
    let code = "";
    for (const c of rest.match(/\b\d{12,13}\b/g) || []) { const n = normalizeCode(c); if (n) { code = n; break; } }
    const name = cleanName(rest);
    const hasName = letters(name) >= 2;
    const hasInfo = Boolean(info.weight || info.qty);
    const price = priceM ? money(priceM[2]) : null;

    if (price != null && hasName) {
      push(name, line, price, pendingInfo || info, code);
      if (pendingInfo && hasInfo) applyInfo(out.items.at(-1), info);
      pendingName = pendingInfo = null;
    } else if (price != null) {
      const last = out.items.at(-1);
      if (pendingName) {
        push(pendingName.name, `${pendingName.raw}\n${line}`, price, info, pendingName.code || code);
      } else if (hasInfo && last && Math.abs(last.price - price) < 0.015 && last.qty === 1 && !last.weight) {
        applyInfo(last, info);                    // "NAME 6.98" then "2 @ 3.49 6.98"
        last.raw += `\n${line}`;
      } else if (!hasInfo) {
        out.warnings.push(`Skipped a price with no item name: ${line.slice(0, 60)}`);
      }
      pendingName = pendingInfo = null;
    } else if (hasInfo) {
      if (pendingName && (info.weight || info.unit)) {
        push(pendingName.name, `${pendingName.raw}\n${line}`, info.weight ? null : money(info.qty * info.unit), info, pendingName.code);
        pendingName = null;
      } else pendingInfo = info;
    } else if (hasName && letters(name) >= 3) {
      pendingName = { name, raw: line, code };
    }
  }

  out.items = out.items.filter((it) => it.price > 0 || it.weight);
  const sum = Math.round((out.items.reduce((a, it) => a + (it.price || 0), 0) + out.fees) * 100) / 100;
  if (out.subtotal != null && Math.abs(sum - out.subtotal) > 0.05) {
    out.warnings.push(`The items${out.fees ? " and fees" : ""} add up to $${sum.toFixed(2)}, but the receipt's subtotal is $${out.subtotal.toFixed(2)}. A line may have been missed or misread.`);
  }
  if (!out.items.length) out.warnings.push("No items found. Try a sharper, flatter photo, or type the lines in.");
  if (out.dateAmbiguous) out.warnings.push("The date could be read either way (month/day or day/month). Check it.");
  return out;
}
