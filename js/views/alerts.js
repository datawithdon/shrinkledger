// Alerts: size drops ("same price, less product"), unit-price creep, and
// sizes to add or re-check.

import { h, mount, toast } from "../dom.js";
import { alerts } from "../ledger.js";
import { dismiss, restoreDismissed, state, today } from "../store.js";
import { levelPill } from "../ui.js";

export const currentAlerts = () => alerts(state, { today: today(), creepPct: state.settings.creepPct, dismissed: new Set(state.dismissed) });

export function render(root) {
  const list = currentAlerts();
  const groups = [["bad", "Shrunk"], ["warn", "Price rises and size drops"], ["info", "To do"]];
  mount(root, h("section", { class: "panel narrow" },
    h("h1", {}, "Alerts"),
    !list.length ? h("p", { class: "empty" }, state.receipts.length ? "Nothing flagged. Keep adding receipts. A shrink shows up once a smaller size appears on a receipt or a barcode scan." : "Add a few receipts first.") : null,
    groups.map(([level, title]) => {
      const xs = list.filter((a) => a.level === level);
      if (!xs.length) return null;
      return h("section", { class: "group" }, h("h2", {}, title), h("div", { class: "list" }, xs.map((a) => card(root, a))));
    }),
    state.dismissed.length ? h("p", { class: "muted small" }, `${state.dismissed.length} dismissed. `,
      h("button", { class: "link", type: "button", onclick: () => { restoreDismissed(); render(root); } }, "Show them again")) : null));
}

function card(root, a) {
  return h("article", { class: `item-card alert ${a.level}` },
    h("div", { class: "row tight between" }, levelPill(a.level), h("span", { class: "muted small" }, a.date)),
    h("strong", {}, a.title),
    h("p", { class: "small" }, a.detail),
    h("div", { class: "row tight" },
      h("a", { class: "btn small", href: `#/item/${a.itemId}` }, "Open"),
      h("button", { class: "btn small", type: "button", onclick: () => { dismiss(a.id); toast("Dismissed"); render(root); } }, "Dismiss")));
}
