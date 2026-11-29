// One product: unit-price chart, size timeline, purchases, alerts, and the
// barcode scan that attaches (or re-checks) the package size.

import { unitChart } from "../chart.js";
import { h, money, mount, toast } from "../dom.js";
import { display } from "../gtin.js";
import { itemSummary, sizeChanges, sizeTimeline, unitPoints } from "../ledger.js";
import { deleteItem, itemById, linesFor, mergeItems, receiptById, removeSize, renameItem, state } from "../store.js";
import { changePill, closeModal, itemSelect, levelPill, openModal, scanDialog, sizeDialog, sizeLabel } from "../ui.js";
import { currentAlerts } from "./alerts.js";

const SRC = { barcode: "barcode scan", manual: "typed in", receipt: "on the receipt", off: "Open Food Facts" };

export function render(root, _params, id) {
  const it = itemById(id);
  if (!it) {
    mount(root, h("section", { class: "panel narrow" }, h("h1", {}, "Not found"), h("p", {}, "This product isn't tracked any more. ", h("a", { href: "#/basket" }, "Back to the basket"))));
    return;
  }
  const again = () => render(root, _params, id);
  const lines = linesFor(id);
  const pts = unitPoints(it, state.lines);
  const sum = itemSummary(it, state.lines);
  const tl = sizeTimeline(it, lines);
  const changes = sizeChanges(tl);
  const mainUnit = mode(pts.map((p) => p.unit));
  const chartPts = pts.filter((p) => p.unit === mainUnit).map((p) => ({ ...p, sizeText: p.line.weight ? `${(p.line.weight / 1000).toFixed(3)} kg` : sizeLabel(p.size) }));
  const events = changes.filter((c) => c.kind === "shrink" || c.kind === "grow").map((c) => ({ date: c.date, label: `${c.kind === "shrink" ? "▼" : "▲"} ${sizeLabel(c.from)} → ${sizeLabel(c.to)}` }));
  const myAlerts = currentAlerts().filter((a) => a.itemId === id);
  const current = tl.at(-1);
  const weighed = lines.length && lines.every((l) => l.weight);

  mount(root, h("div", { class: "stack" },
    h("section", { class: "panel" },
      h("p", { class: "small" }, h("a", { href: "#/basket" }, "← My basket")),
      h("div", { class: "head" },
        h("div", { class: "product-title" },
          h("h1", {}, it.name),
          h("p", { class: "muted" }, [
            weighed ? "Sold by weight" : current ? `${sizeLabel(current.size)} (${SRC[current.source] || current.source}, ${current.date})` : "Size unknown",
            it.code ? `barcode ${display(it.code)}` : "",
          ].filter(Boolean).join(" · "))),
        weighed ? null : h("div", { class: "row tight" },
          h("button", { class: "btn primary small", type: "button", onclick: () => scanDialog(it, again) }, it.code ? "Re-check size" : "Scan barcode"),
          h("button", { class: "btn small", type: "button", onclick: () => sizeDialog(it, { onDone: again }) }, "Type size"))),
      h("div", { class: "tiles" },
        stat("Latest", sum.last ? money(sum.last.value) : "—", sum.last ? (sum.last.unit === "each" ? "per pack" : sum.last.unit) : ""),
        h("div", { class: "stat" }, h("span", { class: "stat-label" }, "Since first bought"), h("span", { class: "stat-value" }, changePill(sum.count > 1 ? sum.change : null)), h("span", { class: "muted small" }, sum.since ? `from ${sum.since}, regular prices` : "")),
        stat("Purchases", String(sum.count || 0), lines.length ? `${new Set(lines.map((l) => l.store).filter(Boolean)).size || 1} store(s)` : ""),
        stat("Usually pay", money(median(pts.filter((p) => !p.onSale).map((p) => p.each))), "per pack, regular price")),
      myAlerts.length ? h("div", { class: "list" }, myAlerts.map((a) => h("div", { class: `item-card alert ${a.level}` }, h("div", {}, levelPill(a.level)), h("strong", {}, a.title), h("p", { class: "small" }, a.detail)))) : null,
      h("h2", {}, `Price ${mainUnit === "each" ? "per pack" : mainUnit} over time`),
      mainUnit === "each" && !weighed ? h("p", { class: "muted small" }, "No package size yet, so this is the price per pack. Scan the barcode or type the size to see the unit price.") : null,
      unitChart(chartPts, events, mainUnit),
      h("p", { class: "legend small muted" },
        h("span", { class: "key line" }), " regular price  ", h("span", { class: "key sale" }), " sale (not joined)  ",
        events.length ? [h("span", { class: "key event" }), " size change"] : null)),

    h("section", { class: "panel" },
      h("h2", {}, "Purchases"),
      h("div", { class: "table-wrap" }, h("table", { class: "prices" },
        h("thead", {}, h("tr", {}, ["Date", "Store", "Paid", "Qty", "Size", "Unit price", ""].map((c) => h("th", { scope: "col" }, c)))),
        h("tbody", {}, [...pts].reverse().map((p) => h("tr", {},
          h("td", {}, h("a", { href: `#/receipt/${p.line.receiptId}` }, p.date)),
          h("td", {}, p.store || receiptById(p.line.receiptId)?.store || "—"),
          h("td", {}, money(p.paid)),
          h("td", {}, String(p.qty)),
          h("td", {}, p.line.weight ? `${(p.line.weight / 1000).toFixed(3)} kg` : p.size ? `${sizeLabel(p.size)}${p.line.size ? "" : "*"}` : "—"),
          h("td", {}, `${money(p.value)} ${p.unit === "each" ? "each" : p.unit}`),
          h("td", {}, p.onSale ? h("span", { class: "pill none tiny" }, "sale") : "")))))),
      pts.some((p) => p.size && !p.line.size && !p.line.weight) ? h("p", { class: "muted small" }, "* Size from your scans or typed sizes, not printed on that receipt.") : null),

    h("section", { class: "panel" },
      h("h2", {}, "Package size history"),
      tl.length ? h("ul", { class: "timeline" }, tl.map((e) => {
        const ch = changes.find((c) => c.date === e.date && c.to === e.size);
        const own = it.sizes.indexOf(it.sizes.find((s) => s.date === e.date && s.size.amount === e.size.amount && s.source === e.source));
        return h("li", { class: ch ? ch.kind : "" },
          h("span", { class: "when" }, e.date),
          h("span", {}, h("strong", {}, sizeLabel(e.size)), ` ${SRC[e.source] || e.source}`, e.code ? ` · ${display(e.code)}` : "", ch ? ` · ${ch.kind === "shrink" ? `smaller by ${Math.abs(ch.pct)}%` : ch.kind === "grow" ? `bigger by ${ch.pct}%` : ch.kind === "bonus-end" ? "bonus size ended" : "looks like a different product or a typo"}` : ""),
          own >= 0 ? h("button", { class: "link small", type: "button", "aria-label": `Remove the ${e.date} size`, onclick: () => { removeSize(id, own); again(); } }, "remove") : null);
      })) : h("p", { class: "muted" }, weighed ? "Sold by weight: the receipt gives the weight each time." : "No size yet. Scan the barcode once and every purchase gets a unit price."),
      h("p", { class: "muted small" }, "A smaller package almost always gets a new barcode, and receipts rarely print the size. Re-scan now and then; ShrinkLedger reminds you when it's been a while.")),

    h("section", { class: "panel" },
      h("h2", {}, "Receipt names"),
      h("p", { class: "muted small" }, "Receipt lines printed like this link to this product automatically."),
      h("ul", { class: "plain" }, it.keys.map((k) => h("li", {}, h("code", {}, k)))),
      h("div", { class: "row" },
        h("button", { class: "btn small", type: "button", onclick: () => { const n = prompt("New name", it.name); if (n) { renameItem(id, n); again(); } } }, "Rename"),
        Object.keys(state.items).length > 1 ? h("button", { class: "btn small", type: "button", onclick: () => mergeDialog(it) }, "Merge with…") : null,
        h("button", { class: "btn small danger", type: "button", onclick: () => { if (confirm(`Stop tracking ${it.name}? Its receipt lines stay, untracked.`)) { deleteItem(id); toast("Removed"); location.hash = "#/basket"; } } }, "Stop tracking")))));
}

function mergeDialog(it) {
  const sel = itemSelect("", { allowNew: false, exclude: it.id, id: "merge-into" });
  sel.firstChild.textContent = "Choose a product…";
  openModal("Merge",
    h("h2", {}, `Merge ${it.name} into…`),
    h("p", { class: "muted" }, "Use this when the store printed the same product two ways. The purchases, receipt names, barcodes and sizes move to the product you pick."),
    h("label", { for: "merge-into" }, "Product"), sel,
    h("div", { class: "row" }, h("button", { class: "btn primary", type: "button", onclick: () => {
      if (!sel.value) return;
      mergeItems(it.id, sel.value);
      closeModal();
      toast("Merged");
      location.hash = `#/item/${sel.value}`;
    } }, "Merge")));
}

const stat = (label, value, sub) => h("div", { class: "stat" }, h("span", { class: "stat-label" }, label), h("span", { class: "stat-value" }, value), sub ? h("span", { class: "muted small" }, sub) : null);
const median = (xs) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
function mode(xs) {
  const c = new Map();
  for (const x of xs) c.set(x, (c.get(x) || 0) + 1);
  let best = "each", n = -1;
  for (const [k, v] of c) if (v > n || (v === n && k !== "each")) { best = k; n = v; }
  return best;
}
