// Shared UI: modal host, change pills, item picker, barcode/size dialogs.

import { decodeImage, startScanner } from "./barcode.js";
import { $, h, mount, toast } from "./dom.js";
import { display, normalize } from "./gtin.js";
import { off } from "./off.js";
import { addSize, state, today } from "./store.js";
import { formatSize, parseQuantity } from "./units.js";

let lastFocus = null;
let onClose = null;
export function openModal(label, ...content) {
  closeModal();
  const host = $("#modal");
  lastFocus = document.activeElement;
  mount(host, h("div", { class: "sheet", role: "dialog", "aria-modal": "true", "aria-label": label },
    h("button", { class: "icon-btn close", type: "button", "aria-label": "Close", onclick: closeModal }, "×"),
    ...content));
  host.classList.remove("hidden");
  document.body.classList.add("modal-open");
  host.querySelector(".close").focus();
}

export function closeModal() {
  const host = $("#modal");
  if (!host || host.classList.contains("hidden")) return;
  onClose?.();
  onClose = null;
  host.classList.add("hidden");
  host.replaceChildren();
  document.body.classList.remove("modal-open");
  lastFocus?.focus?.();
}

/** ▲ 12% (worse) / ▼ 8% (better) / ≈ steady. Icon and words, never colour alone. */
export function changePill(pct) {
  if (pct == null) return h("span", { class: "pill none" }, "new");
  if (pct >= 5) return h("span", { class: "pill bad" }, `▲ ${pct}%`);
  if (pct <= -5) return h("span", { class: "pill ok" }, `▼ ${Math.abs(pct)}%`);
  return h("span", { class: "pill none" }, "≈ steady");
}

export const LEVEL = { bad: ["▼", "Shrunk"], warn: ["▲", "Watch"], info: ["i", "To do"] };
export const levelPill = (level) => h("span", { class: `pill ${level}` }, `${LEVEL[level][0]} ${LEVEL[level][1]}`);

/** <select> of link targets: new item, don't track, then every tracked item. */
export function itemSelect(value, { allowNew = true, exclude = "", id } = {}) {
  const items = Object.values(state.items).filter((it) => it.id !== exclude).sort((a, b) => a.name.localeCompare(b.name));
  return h("select", { id },
    allowNew ? h("option", { value: "new", selected: value === "new" }, "➕ New item") : null,
    h("option", { value: "", selected: value === "" }, "Don't track"),
    items.map((it) => h("option", { value: it.id, selected: value === it.id }, it.name)));
}

export const sizeLabel = (size) => (size ? formatSize(size) : "");

/** Dialog to type a package size (optionally with a date). */
export function sizeDialog(item, { code = "", hint = "", suggested = null, onDone } = {}) {
  const input = h("input", { id: "size-in", type: "text", autocomplete: "off", maxlength: "40", placeholder: "e.g. 220 g, 1.5 L, 12 x 355 mL", value: suggested ? formatSize(suggested) : "" });
  const date = h("input", { id: "size-date", type: "date", value: today(), max: today() });
  const err = h("p", { class: "status error hidden", role: "alert" });
  openModal("Package size",
    h("h2", {}, `Size of ${item.name}`),
    hint ? h("p", { class: "muted" }, hint) : null,
    h("form", { onsubmit: (e) => {
      e.preventDefault();
      const size = parseQuantity(input.value.slice(0, 40).replace(/(\d)(?=[a-z])/gi, "$1 "));
      if (!size) { err.textContent = "Write a size with a unit, like 220 g or 1.5 L."; err.classList.remove("hidden"); input.focus(); return; }
      addSize(item.id, { date: date.value || today(), size, code, source: code ? "barcode" : "manual" });
      closeModal();
      toast(`Saved ${formatSize(size)}`);
      onDone?.();
    } },
      h("label", { for: "size-in" }, "Net contents on the package"), input,
      h("label", { for: "size-date" }, "Seen on"), date,
      err,
      h("div", { class: "row" }, h("button", { class: "btn primary", type: "submit" }, "Save size"))));
  input.focus();
}

/** Camera/photo/typed barcode → Open Food Facts size → saved to the item. */
export function scanDialog(item, onDone) {
  let scanner = null;
  const video = h("video", { class: "viewfinder", playsinline: true, muted: true, "aria-label": "Camera preview" });
  const stage = h("div", { class: "stage hidden" }, video, h("div", { class: "aim", "aria-hidden": "true" }));
  const status = h("p", { class: "status", role: "status" });
  const typed = h("input", { id: "code-in", type: "text", inputmode: "numeric", autocomplete: "off", maxlength: "16", placeholder: "Digits under the barcode" });
  const stop = () => { scanner?.stop(); scanner = null; stage.classList.add("hidden"); };

  async function got(code) {
    stop();
    navigator.vibrate?.(60);
    status.className = "status";
    status.textContent = `Barcode ${display(code)}. Looking up its size…`;
    const changed = item.code && item.code !== code && !item.codes.includes(code);
    const note = changed ? ` This isn't the barcode you scanned before (${display(item.code)}). A new barcode often means the package changed.` : "";
    let p = null;
    try { p = await off.product(code); } catch (e) { status.className = "status error"; status.textContent = e.message; }
    if (p?.size) {
      closeModal();
      addSize(item.id, { date: today(), size: p.size, code, source: "barcode" });
      toast(`${formatSize(p.size)} from Open Food Facts`);
      if (note) setTimeout(() => toast(note.trim()), 2700);
      onDone?.();
    } else {
      sizeDialog(item, { code, hint: `${p ? `Open Food Facts knows this product${p.name ? ` (${p.name})` : ""} but not its size.` : "Open Food Facts doesn't know this barcode yet."} Type the size printed on the package.${note}`, onDone });
    }
  }

  async function startCam() {
    status.className = "status";
    status.textContent = "Opening the camera…";
    try {
      stage.classList.remove("hidden");
      scanner = await startScanner(video, (code) => { scanner = null; got(code); });
      status.textContent = "Hold the barcode inside the frame.";
    } catch (e) {
      stage.classList.add("hidden");
      status.className = "status error";
      status.textContent = e.message;
    }
  }

  const photo = h("input", { type: "file", accept: "image/*", class: "visually-hidden", id: "bc-photo", onchange: async (e) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    status.className = "status";
    status.textContent = "Reading the barcode in your photo…";
    try {
      const bmp = await createImageBitmap(f);
      const code = await decodeImage(bmp);
      bmp.close?.();
      if (code) got(code);
      else { status.className = "status error"; status.textContent = "No barcode found in that photo. Try closer, flat-on and in good light."; }
    } catch { status.className = "status error"; status.textContent = "Couldn't read that photo."; }
  } });

  openModal("Scan barcode",
    h("h2", {}, `Scan ${item.name}`),
    h("p", { class: "muted" }, "Scan the package's barcode. Its size comes from Open Food Facts, or you type it in. Do this again now and then: a smaller package usually means a new barcode, and your receipt won't say so."),
    h("div", { class: "row" },
      h("button", { class: "btn primary", type: "button", onclick: startCam }, "Use the camera"),
      h("label", { class: "btn", for: "bc-photo" }, "Pick a photo"), photo,
      h("button", { class: "btn", type: "button", onclick: () => sizeDialog(item, { onDone }) }, "Just type the size")),
    stage, status,
    h("form", { class: "row", onsubmit: (e) => {
      e.preventDefault();
      const code = normalize(typed.value);
      if (code) got(code); else { toast("That isn't a valid barcode. Check the digits."); typed.focus(); }
    } },
      h("label", { class: "visually-hidden", for: "code-in" }, "Barcode number"), typed,
      h("button", { class: "btn", type: "submit" }, "Look up")));
  onClose = stop;
}
