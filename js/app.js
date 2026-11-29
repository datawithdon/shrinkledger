// Entry point: hash router, alert badge, service worker.

import "./tt.js"; // first: Trusted Types policy
import { $, $$ } from "./dom.js";
import { load, onChange } from "./store.js";
import { closeModal } from "./ui.js";
import * as add from "./views/add.js";
import * as alertsView from "./views/alerts.js";
import * as basket from "./views/basket.js";
import * as item from "./views/item.js";
import * as receipts from "./views/receipts.js";
import * as settings from "./views/settings.js";

const ROUTES = {
  basket: basket.render,
  add: add.render,
  item: item.render,
  alerts: alertsView.render,
  receipts: receipts.render,
  receipt: receipts.renderOne,
  settings: settings.render,
};
const NAV = { item: "basket", receipt: "receipts" };

function route() {
  const raw = location.hash.replace(/^#\/?/, "");
  const [path, query = ""] = raw.split("?");
  const [name, arg] = path.split("/");
  const view = Object.hasOwn(ROUTES, name) ? name : "basket";
  closeModal();
  const navView = NAV[view] || view;
  for (const a of $$("header nav a")) a.toggleAttribute("aria-current", a.dataset.view === navView);
  const root = $("#view");
  let id = "";
  try { id = arg ? decodeURIComponent(arg) : ""; } catch { id = ""; }
  ROUTES[view](root, new URLSearchParams(query), id);
  root.focus({ preventScroll: true });
  scrollTo(0, 0);
}

function updateBadge() {
  const n = alertsView.currentAlerts().filter((a) => a.level !== "info").length;
  const b = $("#nav-alerts");
  b.textContent = n ? String(n) : "";
  b.classList.toggle("hidden", !n);
}

// GitHub Pages can't send X-Frame-Options and a <meta> CSP can't set
// frame-ancestors, so refuse to run inside another site's frame (clickjacking).
if (window.top !== window.self) {
  document.body.replaceChildren(Object.assign(document.createElement("p"), { className: "empty", textContent: "ShrinkLedger can't run inside another site. Open it directly." }));
  throw new Error("framed");
}

load();
onChange(updateBadge);
updateBadge();
addEventListener("hashchange", route);
addEventListener("keydown", (e) => { if (e.key === "Escape") closeModal(); });
$("#modal").addEventListener("click", (e) => { if (e.target.id === "modal") closeModal(); });
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") closeModal(); });
route();

if ("serviceWorker" in navigator && globalThis.isSecureContext) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
