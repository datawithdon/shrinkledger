// Add a receipt: photos (on-device OCR), pasted text or typed by hand, then a
// review screen where every line can be fixed before it's saved.

import { h, money, mount, toast } from "../dom.js";
import { bestMatch } from "../match.js";
import { parseReceipt } from "../receipt.js";
import { findDuplicate, knownStores, matchables, saveReceipt, state, today } from "../store.js";
import { itemSelect } from "../ui.js";
import { formatSize, parseQuantity } from "../units.js";

let draft = null;     // survives moving between pages until saved or discarded
let busy = false;

const MAX_PHOTOS = 6;
const MAX_BYTES = 25 * 1024 * 1024;
const MAX_PASTE = 20000;

function makeDraft(parsed, source, ocrText = "") {
  const items = matchables();
  return {
    source,
    ocrText,
    date: parsed.date || today(),
    store: parsed.store || state.settings.lastStore || "",
    total: parsed.total,
    warnings: parsed.warnings.filter((w) => !/^No items/.test(w) || source !== "typed"),
    lines: parsed.items.map((it) => {
      const m = bestMatch(it, items);
      return {
        ...it,
        sizeText: it.size ? formatSize(it.size) : "",
        link: m && m.how !== "similar" ? m.item.id : "new",
        how: m?.how || "",
        guess: m?.how === "similar" ? m.item.id : "",
      };
    }),
  };
}

const blankLine = () => ({ name: "", raw: "", price: null, regular: null, qty: 1, weight: null, size: null, sizeText: "", code: "", onSale: false, link: "new", how: "", guess: "" });

export function render(root) {
  if (draft) return review(root);
  start(root);
}

function start(root) {
  const status = h("p", { class: "status", role: "status", "aria-live": "polite" });
  const files = h("input", { type: "file", accept: "image/*", multiple: true, class: "visually-hidden", id: "rc-photos", onchange: async (e) => {
    const list = [...(e.target.files || [])].slice(0, MAX_PHOTOS);
    e.target.value = "";
    if (!list.length || busy) return;
    if (list.some((f) => f.size > MAX_BYTES)) { status.className = "status error"; status.textContent = "One of those photos is over 25 MB. Pick a smaller one."; return; }
    busy = true;
    status.className = "status";
    status.textContent = "Starting the text reader (the first time takes a few seconds)…";
    try {
      const { readReceipt } = await import("../ocr.js");
      const { text } = await readReceipt(list, ({ label, status: st, progress }) => {
        status.textContent = `${label}: ${st === "recognizing text" ? `reading ${Math.round(progress * 100)}%` : "loading the reader…"}`;
      });
      draft = makeDraft(parseReceipt(text, { today: today() }), "photo", text);
      review(root);
    } catch (err) {
      status.className = "status error";
      status.textContent = `Couldn't read the photo${err?.message ? ` (${String(err.message).slice(0, 120)})` : ""}. You can paste or type the receipt instead.`;
    } finally {
      busy = false;
    }
  } });

  const paste = h("textarea", { id: "rc-text", rows: 10, maxlength: String(MAX_PASTE), placeholder: "Paste the text of an e-receipt (from the store's app or email)…" });
  const pasteBox = h("form", { class: "hidden", onsubmit: (e) => {
    e.preventDefault();
    const text = paste.value.slice(0, MAX_PASTE);
    if (!text.trim()) { paste.focus(); return; }
    draft = makeDraft(parseReceipt(text, { today: today() }), "paste", text);
    review(root);
  } },
    h("label", { for: "rc-text" }, "Receipt text"), paste,
    h("div", { class: "row" }, h("button", { class: "btn primary", type: "submit" }, "Read the lines")));

  mount(root, h("section", { class: "panel narrow" },
    h("h1", {}, "Add a receipt"),
    h("p", { class: "muted" }, "Your photo is read on this phone. It isn't uploaded or kept."),
    h("label", { class: "btn primary big", for: "rc-photos" }, "📷 Take or pick receipt photos"), files,
    status,
    h("ul", { class: "plain muted small" },
      h("li", {}, "Lay the receipt flat in good light, and fill the frame with its full width."),
      h("li", {}, "Long receipt? Take a few photos from top to bottom and select them all at once (up to 6)."),
      h("li", {}, "You'll check every line before anything is saved.")),
    h("div", { class: "row" },
      h("button", { class: "btn", type: "button", onclick: () => { pasteBox.classList.toggle("hidden"); paste.focus(); } }, "Paste receipt text"),
      h("button", { class: "btn", type: "button", onclick: () => { draft = makeDraft({ items: [blankLine(), blankLine()], warnings: [], date: "", store: "", total: null }, "typed"); review(root); } }, "Type it in")),
    pasteBox));
}

function lineCard(root, line, i) {
  const upd = (k) => (e) => { line[k] = e.target.type === "checkbox" ? e.target.checked : e.target.value; sumLine?.(); };
  const name = h("input", { type: "text", value: line.name, maxlength: "80", "aria-label": `Line ${i + 1} name`, oninput: upd("name") });
  const price = h("input", { type: "text", inputmode: "decimal", value: line.price != null ? line.price.toFixed(2) : "", "aria-label": `Line ${i + 1} price paid`, class: "num", oninput: (e) => { line.price = Number(e.target.value.replace(",", ".").replace(/[^\d.]/g, "")) || null; sumLine?.(); } });
  const qty = h("input", { type: "text", inputmode: "numeric", value: String(line.qty || 1), "aria-label": `Line ${i + 1} quantity`, class: "num short", oninput: (e) => { line.qty = Math.max(1, Math.min(999, Number(e.target.value) || 1)); } });
  const size = line.weight
    ? h("span", { class: "muted small weighed" }, `weighed ${(line.weight / 1000).toFixed(3)} kg`)
    : h("input", { type: "text", maxlength: "40", value: line.sizeText, placeholder: "size, e.g. 235 g", "aria-label": `Line ${i + 1} package size`, oninput: upd("sizeText") });
  const sale = h("label", { class: "check small" }, h("input", { type: "checkbox", checked: line.onSale, onchange: upd("onSale") }), "Sale");
  const link = itemSelect(line.link);
  link.setAttribute("aria-label", `Line ${i + 1}: which product`);
  link.addEventListener("change", (e) => { line.link = e.target.value; line.how = ""; review(root); });
  const guessed = line.guess && state.items[line.guess] && line.link === "new"
    ? h("p", { class: "small hint" }, "Looks like ", h("strong", {}, state.items[line.guess].name), "? ",
      h("button", { class: "link", type: "button", onclick: () => { line.link = line.guess; line.how = "similar"; review(root); } }, "Use it"))
    : null;
  const linked = line.link && line.link !== "new" && state.items[line.link]
    ? h("span", { class: "pill ok tiny" }, line.how === "barcode" ? "matched by barcode" : line.how === "exact" ? "matched" : "linked")
    : null;
  return h("li", { class: "line-card" },
    h("div", { class: "line-top" }, name, price,
      h("button", { class: "icon-btn small", type: "button", "aria-label": `Remove line ${i + 1}`, onclick: () => { draft.lines.splice(i, 1); review(root); } }, "×")),
    h("div", { class: "line-bottom" }, h("span", { class: "muted small" }, "Qty"), qty, size, sale, link, linked),
    guessed,
    line.raw && draft.source !== "typed" ? h("p", { class: "raw small muted" }, line.raw) : null);
}

let sumLine = null;

function review(root) {
  const d = draft;
  const storeList = h("datalist", { id: "stores" }, knownStores().map((s) => h("option", { value: s })));
  const store = h("input", { id: "rc-store", type: "text", list: "stores", value: d.store, maxlength: "60", oninput: (e) => { d.store = e.target.value; } });
  const date = h("input", { id: "rc-date", type: "date", value: d.date, max: today(), onchange: (e) => { d.date = e.target.value; } });
  const sum = h("p", { class: "muted small", role: "status" });
  sumLine = () => {
    const s = d.lines.reduce((a, l) => a + (Number(l.price) || 0), 0);
    sum.textContent = `${d.lines.length} lines adding up to ${money(s)}${d.total != null ? `. The receipt's total is ${money(d.total)} (that includes tax and fees).` : "."}`;
  };
  sumLine();
  const err = h("p", { class: "status error hidden", role: "alert" });

  function saveIt() {
    const bad = d.lines.findIndex((l) => !l.name.trim() || !(Number(l.price) > 0));
    if (!d.lines.length) { err.textContent = "There are no lines to save."; err.classList.remove("hidden"); return; }
    if (bad >= 0) { err.textContent = `Line ${bad + 1} needs a name and a price.`; err.classList.remove("hidden"); return; }
    if (!d.date) { err.textContent = "Set the receipt date."; err.classList.remove("hidden"); return; }
    const dup = findDuplicate({ store: d.store.trim(), date: d.date, total: d.total });
    if (dup && !confirm("A receipt from this store, on this date, with the same total is already saved. Save this one too?")) return;
    const lines = d.lines.map((l) => {
      const size = l.weight ? null : parseQuantity(String(l.sizeText || "").slice(0, 40).replace(/(\d)(?=[a-z])/gi, "$1 ").toLowerCase());
      const price = Math.round(Number(l.price) * 100) / 100;
      return { name: l.name.trim(), raw: l.raw, price, regular: l.regular && l.regular > price ? l.regular : price, qty: l.qty || 1, weight: l.weight, size, code: l.code, onSale: l.onSale, link: l.link };
    });
    const r = saveReceipt({ date: d.date, store: d.store.trim(), total: d.total, lines });
    if (!r) { err.textContent = "Couldn't save. Check the date."; err.classList.remove("hidden"); return; }
    draft = null;
    toast(`Saved ${lines.length} lines`);
    location.hash = `#/receipt/${r.id}`;
  }

  mount(root, h("section", { class: "panel narrow" },
    h("div", { class: "head" }, h("h1", {}, "Check the lines"),
      h("button", { class: "btn small", type: "button", onclick: () => { if (confirm("Discard this receipt?")) { draft = null; render(root); } } }, "Discard")),
    d.warnings.length ? h("ul", { class: "warn-list" }, d.warnings.map((w) => h("li", {}, w))) : null,
    h("div", { class: "form-grid" },
      h("label", { for: "rc-store" }, "Store", store), storeList,
      h("label", { for: "rc-date" }, "Date", date)),
    h("p", { class: "muted small" }, "Each line is linked to a product so its price can be followed over time. Lines already seen on earlier receipts link on their own. Choose ", h("em", {}, "Don't track"), " for one-offs."),
    h("ol", { class: "lines" }, d.lines.map((l, i) => lineCard(root, l, i))),
    h("div", { class: "row" }, h("button", { class: "btn small", type: "button", onclick: () => { d.lines.push(blankLine()); review(root); } }, "+ Add a line")),
    sum,
    d.ocrText ? h("details", { class: "ocr" }, h("summary", {}, "What the reader saw"), h("pre", { class: "kit" }, d.ocrText)) : null,
    err,
    h("div", { class: "row sticky-actions" }, h("button", { class: "btn primary", type: "button", onclick: saveIt }, "Save receipt"))));
}
