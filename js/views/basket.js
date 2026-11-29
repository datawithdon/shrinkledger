// Home: "my basket", the products you buy again and again, with their latest
// unit price and the change since you first bought them.

import { h, money, mount } from "../dom.js";
import { loadDemo } from "../demo.js";
import { itemSummary } from "../ledger.js";
import { state, today } from "../store.js";
import { changePill, sizeLabel } from "../ui.js";
import { currentAlerts } from "./alerts.js";

let query = "";

export function render(root) {
  if (!state.receipts.length) return empty(root);
  const rows = Object.values(state.items)
    .map((it) => ({ it, s: itemSummary(it, state.lines) }))
    .filter((r) => r.s.count)
    .sort((a, b) => b.s.count - a.s.count || (a.s.lastDate < b.s.lastDate ? 1 : -1));
  const al = currentAlerts();
  const serious = al.filter((a) => a.level !== "info").length;
  const ups = rows.filter((r) => r.s.change != null && r.s.count > 1);
  const avg = ups.length ? Math.round(ups.reduce((a, r) => a + r.s.change, 0) / ups.length * 10) / 10 : null;

  const list = h("div", { class: "list" });
  const fill = () => {
    const q = query.trim().toLowerCase();
    const shown = rows.filter((r) => !q || r.it.name.toLowerCase().includes(q) || r.it.keys.some((k) => k.toLowerCase().includes(q)));
    list.replaceChildren(...(shown.length ? shown.map(row) : [h("p", { class: "empty" }, q ? "Nothing matches." : "No tracked products yet.")]));
  };
  const search = h("input", { type: "search", id: "q", placeholder: "Find a product", value: query, oninput: (e) => { query = e.target.value; fill(); } });
  fill();

  mount(root, h("div", { class: "stack" },
    h("section", { class: "tiles", "aria-label": "Summary" },
      tile("Products tracked", String(rows.length)),
      tile("Receipts", String(state.receipts.length)),
      h("a", { class: "stat tile", href: "#/alerts" }, h("span", { class: "stat-label" }, "Alerts"), h("span", { class: "stat-value" }, String(serious)), h("span", { class: "muted small" }, serious ? "shrinks and price rises" : "nothing flagged")),
      tile("Avg unit-price change", avg == null ? "—" : `${avg > 0 ? "+" : ""}${avg}%`, "per product, since first bought")),
    h("section", { class: "panel" },
      h("div", { class: "head" }, h("h1", {}, "My basket"), h("a", { class: "btn primary", href: "#/add" }, "+ Add a receipt")),
      h("label", { class: "visually-hidden", for: "q" }, "Find a product"), search,
      list)));
}

const tile = (label, value, sub) => h("div", { class: "stat" }, h("span", { class: "stat-label" }, label), h("span", { class: "stat-value" }, value), sub ? h("span", { class: "muted small" }, sub) : null);

function row({ it, s }) {
  const size = s.last.size && !s.last.line.weight ? sizeLabel(s.last.size) : s.last.line.weight ? "weighed" : "size unknown";
  return h("a", { class: "item", href: `#/item/${it.id}` },
    h("span", { class: "item-main" },
      h("strong", {}, it.name),
      h("span", { class: "muted small" }, `${s.count} ${s.count === 1 ? "buy" : "buys"} · last ${s.lastDate} · ${size}`)),
    h("span", { class: "item-side" },
      h("span", { class: "unit" }, money(s.last.value), h("span", { class: "muted small" }, ` ${s.last.unit === "each" ? "each" : s.last.unit}`)),
      changePill(s.count > 1 ? s.change : null)));
}

function empty(root) {
  mount(root, h("section", { class: "panel narrow hero" },
    h("h1", {}, "Is your usual basket shrinking?"),
    h("p", { class: "muted" }, "Snap your grocery receipts. ShrinkLedger follows the price per 100 g of the things you buy again and again, and tells you when a package quietly gets smaller or the unit price creeps up."),
    h("a", { class: "btn primary big", href: "#/add" }, "📷 Add your first receipt"),
    h("p", {}, h("button", { class: "link", type: "button", onclick: () => { loadDemo(today()); render(root); } }, "Or look around with a year of demo data")),
    h("p", { class: "muted small" }, "Everything stays in this browser. Receipt photos are read on your device and not kept.")));
}
