let notificationIds = new Set();
let acknowledgedNotificationIds = new Set();
let notificationsInitialized = false;
let notificationsLoaded = false;

function notificationRecords() {
  const stock = DB.products.filter((product) => product.reorder !== null && product.stock <= product.reorder)
    .map((product) => ({
      id: `stock:${product.id}`, tab: "warehouse",
      key: "Low stock: {{name}} ({{stock}} remaining; reorder at {{reorder}})",
      values: { name: product.name, stock: product.stock, reorder: product.reorder }
    }));
  const invoices = DB.invoices.filter((invoice) =>
    invoice.status === "Draft" || (invoice.status === "Sent" && invoiceBalanceCents(invoice) > 0))
    .map((invoice) => ({
      id: `${invoice.status}:${invoice.id}`, tab: "invoices",
      key: invoice.status === "Draft" ? "Draft invoice: {{number}}" : "Unpaid invoice: {{number}}",
      values: { number: invoice.number }
    }));
  return [...stock, ...invoices];
}

function notificationText(element, key, values = {}) {
  element.setAttribute("data-i18n", key);
  for (const [name, value] of Object.entries(values)) {
    element.setAttribute(`data-i18n-param-${name}`, String(value));
  }
  element.textContent = uiTranslate(key, values);
}

function updateNotifications() {
  if (!notificationsInitialized || !AUTHENTICATED || isWarehouseKeeper()) return;
  notificationsLoaded = true;
  const records = notificationRecords();
  const nextIds = new Set(records.map((record) => record.id));
  const added = records.filter((record) => !notificationIds.has(record.id)).length;
  acknowledgedNotificationIds = new Set([...acknowledgedNotificationIds].filter((id) => nextIds.has(id)));
  notificationIds = nextIds;
  const unread = records.filter((record) => !acknowledgedNotificationIds.has(record.id)).length;
  const badge = document.getElementById("notificationBadge");
  badge.hidden = unread === 0;
  badge.textContent = unread > 99 ? "99+" : String(unread);
  notificationText(document.getElementById("notificationCount"), "{{count}} active notifications", { count: records.length });
  if (added) {
    const live = document.getElementById("notificationLive");
    live.textContent = uiTranslate("{{count}} new notifications", { count: added });
  }
  const list = document.getElementById("notificationList");
  list.replaceChildren();
  if (!records.length) {
    const empty = document.createElement("p");
    notificationText(empty, "No active notifications");
    list.appendChild(empty);
  }
  for (const record of records) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "notification-item";
    notificationText(button, record.key, record.values);
    button.addEventListener("click", () => {
      closeNotifications();
      navigate(record.tab);
    });
    list.appendChild(button);
  }
}

function ensureNotifications() {
  if (!notificationsLoaded) updateNotifications();
}

function closeNotifications() {
  document.getElementById("notificationPanel").hidden = true;
  document.getElementById("notificationBell").setAttribute("aria-expanded", "false");
}

document.addEventListener("DOMContentLoaded", () => {
  const control = document.getElementById("notificationControl");
  const bell = document.getElementById("notificationBell");
  const panel = document.getElementById("notificationPanel");
  bell.addEventListener("click", () => {
    panel.hidden = !panel.hidden;
    bell.setAttribute("aria-expanded", String(!panel.hidden));
    if (!panel.hidden) {
      acknowledgedNotificationIds = new Set(notificationIds);
      updateNotifications();
    }
  });
  document.addEventListener("click", (event) => {
    if (!control.contains(event.target)) closeNotifications();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !panel.hidden) {
      closeNotifications();
      bell.focus();
    }
  });
  notificationsInitialized = true;
  ensureNotifications();
});
