// Settings: alert threshold, backup/restore, CSV export, demo data, delete.

import { download, h, mount, toast } from "../dom.js";
import { hasDemo, loadDemo, removeDemo } from "../demo.js";
import { unitPoints } from "../ledger.js";
import { off } from "../off.js";
import { deleteAll, exportState, replaceAll, setSetting, state, today } from "../store.js";
import { sizeLabel } from "../ui.js";

const MAX_IMPORT = 10 * 1024 * 1024;

// Spreadsheet formula injection guard: a cell starting with = + - @ (or tab/CR) is prefixed with '.
export function csvCell(v) {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function csv() {
  const rows = [["date", "store", "product", "receipt_name", "paid", "qty", "size", "weight_g", "unit_price", "unit", "on_sale"]];
  for (const it of Object.values(state.items)) {
    for (const p of unitPoints(it, state.lines)) {
      rows.push([p.date, p.store, it.name, p.line.name, p.paid.toFixed(2), p.qty, p.line.weight ? "" : sizeLabel(p.size), p.line.weight || "", p.value, p.unit, p.onSale ? "yes" : ""]);
    }
  }
  return rows.map((r) => r.map(csvCell).join(",")).join("\n");
}

export function render(root) {
  const threshold = h("select", { id: "creep", onchange: (e) => { setSetting("creepPct", Number(e.target.value)); toast("Saved"); } },
    [5, 10, 15, 20, 25].map((v) => h("option", { value: String(v), selected: state.settings.creepPct === v }, `${v}% or more`)));

  const file = h("input", { type: "file", accept: "application/json,.json", class: "visually-hidden", id: "import", onchange: async (e) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (f.size > MAX_IMPORT) { toast("That file is too big to be a ShrinkLedger backup."); return; }
    try {
      const data = JSON.parse(await f.text());
      if (data?.app !== "shrinkledger") throw new Error("not ours");
      if (!confirm("Replace everything on this device with the backup?")) return;
      replaceAll(data);
      toast(`Restored ${state.receipts.length} receipts`);
      render(root);
    } catch {
      toast("That isn't a ShrinkLedger backup.");
    }
  } });

  const stamp = new Date().toLocaleDateString("en-CA");
  mount(root, h("section", { class: "panel narrow" },
    h("h1", {}, "Settings"),
    h("label", { for: "creep" }, "Flag a unit-price rise of"), threshold,
    h("p", { class: "muted small" }, "Compared on regular (non-sale) purchases at least two months apart."),

    h("h2", {}, "Your data"),
    h("p", { class: "muted" }, `${state.receipts.length} receipts · ${state.lines.length} lines · ${Object.keys(state.items).length} products. Stored only in this browser. Clearing your browser data deletes it, so download a backup now and then.`),
    h("div", { class: "row" },
      h("button", { class: "btn", type: "button", onclick: () => download(`shrinkledger-backup-${stamp}.json`, JSON.stringify(exportState(), null, 1), "application/json") }, "Download backup"),
      h("label", { class: "btn", for: "import" }, "Restore backup"), file,
      h("button", { class: "btn", type: "button", onclick: () => download(`shrinkledger-purchases-${stamp}.csv`, csv(), "text/csv") }, "Export purchases (CSV)")),
    h("div", { class: "row" },
      hasDemo()
        ? h("button", { class: "btn", type: "button", onclick: () => { removeDemo(); toast("Demo data removed"); render(root); } }, "Remove demo data")
        : h("button", { class: "btn", type: "button", onclick: () => { loadDemo(today()); toast("Demo data added"); render(root); } }, "Add demo data"),
      h("button", { class: "btn", type: "button", onclick: () => { off.clearCache(); toast("Lookup cache cleared"); } }, "Clear lookup cache"),
      h("button", { class: "btn danger", type: "button", onclick: () => {
        if (!confirm("Delete all receipts, products and settings from this device?")) return;
        deleteAll(); off.clearCache(); toast("Everything deleted"); render(root);
      } }, "Delete all data")),

    h("h2", {}, "How it works"),
    h("ul", { class: "plain" },
      h("li", {}, "Receipt photos are read on your phone by Tesseract (an open-source text reader). The photo isn't uploaded or kept; only the lines you save are."),
      h("li", {}, "A receipt rarely prints the package size, so the size comes from, in order: the weight for things sold by weight, a size printed in the line (like “235G”), or the barcode you scanned (size from ", h("a", { href: "https://world.openfoodfacts.org", target: "_blank", rel: "noopener noreferrer" }, "Open Food Facts ↗"), ") or typed in."),
      h("li", {}, "A shrink is flagged when a later size is 1% or more below an earlier one. A drop of more than half counts as a different product or a typo, and a bonus pack going back to normal doesn't count."),
      h("li", {}, "Shrunk packages usually get a new barcode while the receipt name stays the same, so re-scan things you buy often. The app reminds you after four months."),
      h("li", {}, "The only thing sent anywhere is a barcode you scan, to Open Food Facts, to look up its size.")),
    h("p", { class: "muted small" }, "ShrinkLedger isn't affiliated with any retailer or with Open Food Facts. Store names are only used to label your own receipts.")));
}
