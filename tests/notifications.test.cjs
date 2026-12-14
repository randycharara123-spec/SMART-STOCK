const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.join(__dirname, "..");

function setup() {
  const handlers = {};
  const elements = {};
  const navigated = [];
  let failSave = false;
  function element() {
    return {
      hidden: false, children: [], attrs: {}, textContent: "",
      setAttribute(name, value) { this.attrs[name] = value; },
      addEventListener(type, handler) { this[type] = handler; },
      appendChild(child) { this.children.push(child); },
      replaceChildren() { this.children = []; },
      contains(target) { return target === this; },
      focus() { this.focused = true; }
    };
  }
  for (const id of ["notificationControl", "notificationBell", "notificationBadge", "notificationCount",
    "notificationLive", "notificationPanel", "notificationList"]) elements[id] = element();
  elements.notificationPanel.hidden = true;
  const context = vm.createContext({
    console: { error() {} },
    document: {
      addEventListener(type, handler) { (handlers[type] ||= []).push(handler); },
      getElementById: (id) => elements[id],
      createElement: element
    },
    localStorage: {
      getItem: () => null,
      setItem() { if (failSave) throw new Error("storage unavailable"); }
    },
    AUTHENTICATED: true, isWarehouseKeeper: () => false,
    uiTranslate: (key, values = {}) => key.replace(/\{\{(\w+)\}\}/g, (_, name) => values[name]),
    navigate: (tab) => navigated.push(tab),
    setTimeout() {}
  });
  vm.runInContext(fs.readFileSync(path.join(root, "js/storage.js"), "utf8"), context);
  vm.runInContext(fs.readFileSync(path.join(root, "js/notifications.js"), "utf8"), context);
  context.toast = () => {};
  handlers.DOMContentLoaded.at(-1)();
  return { context, elements, handlers, navigated, failSave() { failSave = true; } };
}

test("saved low stock and pending invoices update the bell and resolve as records change", () => {
  const app = setup();
  assert.equal(app.elements.notificationBadge.textContent, "1");
  assert.match(app.elements.notificationList.children[0].textContent, /Cooking Oil/);
  vm.runInContext(`
    DB.products[0].stock = 1;
    DB.products[0].stockByLocation.Store = 1;
    DB.invoices.push({ id: "draft", number: "INV-D", customer: "Customer", date: now(),
      status: "Draft", items: [], total: 0 });
    DB.invoices.push({ id: "sent", number: "INV-S", customer: "Customer", date: now(),
      status: "Sent", items: [], total: 5 });
    saveDB();
  `, app.context);
  assert.equal(app.elements.notificationBadge.textContent, "4");
  assert.match(app.elements.notificationLive.textContent, /3 new/);
  assert.deepEqual(app.elements.notificationList.children.map((item) => item.textContent), [
    "Low stock: Rice 5kg (1 remaining; reorder at 10)",
    "Low stock: Cooking Oil 2L (8 remaining; reorder at 12)",
    "Draft invoice: INV-D", "Unpaid invoice: INV-S"
  ]);
  vm.runInContext(`
    DB.products.forEach((product) => { product.reorder = null; });
    DB.invoices = DB.invoices.filter((invoice) => invoice.status === "Paid");
    saveDB();
  `, app.context);
  assert.equal(app.elements.notificationBadge.hidden, true);
  assert.equal(app.elements.notificationList.children[0].textContent, "No active notifications");
});

test("bell toggles, dismisses with Escape and routes alerts", () => {
  const { elements, handlers, navigated } = setup();
  elements.notificationBell.click();
  assert.equal(elements.notificationPanel.hidden, false);
  assert.equal(elements.notificationBell.attrs["aria-expanded"], "true");
  handlers.keydown[0]({ key: "Escape" });
  assert.equal(elements.notificationPanel.hidden, true);
  assert.equal(elements.notificationBell.focused, true);
  elements.notificationBell.click();
  elements.notificationList.children[0].click();
  assert.deepEqual(navigated, ["warehouse"]);
  assert.equal(elements.notificationPanel.hidden, true);
  elements.notificationBell.click();
  handlers.click[0]({ target: {} });
  assert.equal(elements.notificationPanel.hidden, true);
});

test("opening the bell acknowledges alerts without hiding links and recurring alerts return", () => {
  const { context, elements } = setup();
  assert.equal(elements.notificationBadge.textContent, "1");
  elements.notificationBell.click();
  assert.equal(elements.notificationBadge.hidden, true);
  assert.match(elements.notificationList.children[0].textContent, /Cooking Oil/);
  vm.runInContext("saveDB()", context);
  assert.equal(elements.notificationBadge.hidden, true);
  vm.runInContext(`
    DB.products[0].stock = 1;
    DB.products[0].stockByLocation.Store = 1;
    saveDB();
  `, context);
  assert.equal(elements.notificationBadge.hidden, false);
  assert.equal(elements.notificationBadge.textContent, "1");
  vm.runInContext(`
    DB.products[1].reorder = null;
    saveDB();
    DB.products[1].reorder = 12;
    saveDB();
  `, context);
  assert.equal(elements.notificationBadge.textContent, "2");
});

test("failed saves do not announce unpersisted alerts", () => {
  const app = setup();
  app.failSave();
  assert.throws(() => vm.runInContext(`
    DB.products[0].stock = 1;
    DB.products[0].stockByLocation.Store = 1;
    saveDB();
  `, app.context), /storage unavailable/);
  assert.equal(app.elements.notificationBadge.textContent, "1");
});
