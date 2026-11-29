// Receipt list and one receipt's lines (re-link or untrack each line).

import { h, money, mount, toast } from "../dom.js";
import { deleteReceipt, linesOf, linkLine, receiptById, state } from "../store.js";
import { itemSelect, sizeLabel } from "../ui.js";

export function render(root) {
  const rs = [...state.receipts].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  mount(root, h("section", { class: "panel narrow" },
    h("div", { class: "head" }, h("h1", {}, "Receipts"), h("a", { class: "btn primary", href: "#/add" }, "+ Add a receipt")),
    rs.length ? h("div", { class: "list" }, rs.map((r) => {
      const ls = linesOf(r.id);
      return h("a", { class: "item", href: `#/receipt/${r.id}` },
        h("span", { class: "item-main" }, h("strong", {}, r.store || "Unknown store"), h("span", { class: "muted small" }, `${r.date} · ${ls.length} lines${r.demo ? " · demo" : ""}`)),
        h("span", { class: "item-side" }, money(r.total ?? ls.reduce((a, l) => a + l.price, 0))));
    })) : h("p", { class: "empty" }, "No receipts yet.")));
}

export function renderOne(root, _params, id) {
  const r = receiptById(id);
  if (!r) { mount(root, h("section", { class: "panel narrow" }, h("h1", {}, "Not found"), h("a", { href: "#/receipts" }, "All receipts"))); return; }
  const ls = linesOf(id);
  mount(root, h("section", { class: "panel narrow" },
    h("p", { class: "small" }, h("a", { href: "#/receipts" }, "← Receipts")),
    h("div", { class: "head" },
      h("div", {}, h("h1", {}, r.store || "Unknown store"), h("p", { class: "muted" }, `${r.date}${r.total != null ? ` · total ${money(r.total)}` : ""}${r.demo ? " · demo data" : ""}`)),
      h("button", { class: "btn small danger", type: "button", onclick: () => { if (confirm("Delete this receipt and its lines?")) { deleteReceipt(id); toast("Receipt deleted"); location.hash = "#/receipts"; } } }, "Delete")),
    h("ol", { class: "lines" }, ls.map((l) => {
      const sel = itemSelect(l.itemId);
      sel.setAttribute("aria-label", `Product for ${l.name}`);
      sel.addEventListener("change", (e) => { linkLine(l.id, e.target.value); toast("Updated"); renderOne(root, _params, id); });
      return h("li", { class: "line-card" },
        h("div", { class: "line-top" }, h("strong", { class: "grow" }, l.name), h("span", { class: "num-text" }, money(l.price))),
        h("div", { class: "line-bottom" },
          h("span", { class: "muted small" }, [l.qty > 1 ? `${l.qty} ×` : "", l.weight ? `${(l.weight / 1000).toFixed(3)} kg` : sizeLabel(l.size), l.onSale ? "sale" : ""].filter(Boolean).join(" · ")),
          sel,
          l.itemId ? h("a", { class: "small", href: `#/item/${l.itemId}` }, "open") : null));
    }))));
}
