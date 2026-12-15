const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.join(__dirname, "..");

test("save precedes cancel in modal footers and print stays next to save", () => {
  const files = ["accounts.js", "auth.js", "creditnotes.js", "invoices.js", "products.js", "quotations.js", "utilities.js", "warehouse.js"];
  let count = 0;
  for (const file of files) {
    const source = fs.readFileSync(path.join(root, "js", file), "utf8");
    const footers = [...source.matchAll(/`([^`]*data-i18n="Cancel"[^`]*)`/g)];
    assert.ok(footers.length, file);
    for (const [, footer] of footers) {
      const save = footer.indexOf('id="save');
      const cancel = footer.indexOf('data-close-modal');
      assert.ok(save >= 0 && save < cancel, file);
      if (/id="print(?:Invoice|Credit)Btn"/.test(footer)) {
        assert.match(footer, /id="save[^"]*"[^>]*>[^<]*<\/button><button[^>]*id="print(?:Invoice|Credit)Btn"/);
      }
      count++;
    }
  }
  assert.equal(count, 11);
});

test("mobile navigation opens, traps focus, dismisses and resets on desktop", () => {
  const documentHandlers = {};
  const classes = new Set();
  const document = {
    activeElement: null,
    documentElement: {
      classList: { add(value) { classes.add(value); }, remove(value) { classes.delete(value); } },
      style: { setProperty(name, value) { this[name] = value; } }
    },
    querySelector() { return { offsetHeight: 96 }; },
    getElementById(id) { return elements[id]; },
    addEventListener(type, handler) { documentHandlers[type] = handler; }
  };
  const element = () => ({
    hidden: false, attributes: {}, handlers: {},
    addEventListener(type, handler) { this.handlers[type] = handler; },
    setAttribute(name, value) { this.attributes[name] = value; },
    removeAttribute(name) { delete this.attributes[name]; },
    focus() { document.activeElement = this; },
    getClientRects() { return [1]; }
  });
  const toggle = element(), backdrop = element(), sidebar = element(), first = element(), last = element();
  backdrop.hidden = true;
  const sidebarClasses = new Set();
  sidebar.classList = {
    add(value) { sidebarClasses.add(value); },
    remove(value) { sidebarClasses.delete(value); }
  };
  sidebar.querySelectorAll = () => [first, last];
  const elements = { mainSidebar: sidebar, mobileMenuToggle: toggle, mobileMenuBackdrop: backdrop };
  const mobile = { matches: true, addEventListener(type, handler) { this[type] = handler; } };
  const context = vm.createContext({
    document, window: { matchMedia: () => mobile },
    ResizeObserver: class { observe() {} }
  });
  vm.runInContext(fs.readFileSync(path.join(root, "js/mobile-navigation.js"), "utf8"), context);
  assert.ok(classes.has("mobile-nav-ready"));
  assert.equal(toggle.hidden, false);
  assert.equal(backdrop.hidden, true);
  toggle.handlers.click();
  assert.ok(sidebarClasses.has("mobile-open"));
  assert.equal(backdrop.hidden, false);
  assert.ok(classes.has("mobile-menu-open"));
  assert.equal(document.documentElement.style["--mobile-header-height"], "96px");
  assert.equal(toggle.attributes["aria-expanded"], "true");
  toggle.focus();
  let prevented = false;
  documentHandlers.keydown({ key: "Tab", shiftKey: false, preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(document.activeElement, first);
  documentHandlers.keydown({ key: "Tab", shiftKey: true, preventDefault() {} });
  assert.equal(document.activeElement, toggle);
  prevented = false;
  documentHandlers.keydown({ key: "Tab", shiftKey: true, preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(document.activeElement, last);
  documentHandlers.keydown({ key: "Escape", preventDefault() {}, stopPropagation() {} });
  assert.equal(backdrop.hidden, true);
  assert.equal(toggle.attributes["aria-expanded"], "false");
  assert.equal(document.activeElement, toggle);
  toggle.handlers.click();
  toggle.handlers.click();
  assert.equal(sidebarClasses.has("mobile-open"), false);
  assert.equal(classes.has("mobile-menu-open"), false);
  toggle.handlers.click();
  backdrop.handlers.click();
  assert.equal(sidebarClasses.has("mobile-open"), false);
  toggle.handlers.click();
  sidebar.handlers.click({ target: { closest(selector) { return selector === ".nav-item[data-tab]"; } } });
  assert.equal(sidebarClasses.has("mobile-open"), false);
  assert.equal(document.activeElement, toggle);
  toggle.handlers.click();
  mobile.matches = false;
  mobile.change();
  assert.equal(sidebarClasses.has("mobile-open"), false);
  assert.equal(toggle.hidden, true);
  assert.equal(backdrop.hidden, true);
});

test("mobile header shows the brand and has no separate close button", () => {
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const css = fs.readFileSync(path.join(root, "css/style.css"), "utf8");
  assert.match(html, /<title>Trovox<\/title>/);
  assert.match(html, /<link rel="icon" href="favicon\.svg" type="image\/svg\+xml"/);
  assert.match(fs.readFileSync(path.join(root, "favicon.svg"), "utf8"), /fill="#081b38"/);
  assert.doesNotMatch(html, /id="mobileMenuClose"/);
  assert.match(html, /class="brand"[\s\S]*?class="logo" src="assets\/trovox-mark\.png"[\s\S]*?class="brand-name">Trovox/);
  assert.match(html, /id="mobileMenuToggle"[\s\S]*?class="mobile-header-brand"><img class="logo" src="assets\/trovox-mark\.png"[^>]*><span>Trovox<\/span>/);
  assert.match(css, /\.mobile-nav-ready \.sidebar \.brand\s*\{\s*display:\s*none/);
  assert.match(css, /\.mobile-nav-ready \.mobile-header-brand\s*\{\s*display:\s*flex/);
});

test("every sidebar link is a hash route so opening it never requests a missing path", () => {
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const nav = html.match(/<nav class="nav">[\s\S]*?<\/nav>/)[0];
  const links = [...nav.matchAll(/<a href="([^"]*)" data-tab="([^"]+)"/g)];
  assert.equal(links.length, 10);
  for (const [, href, tab] of links) assert.equal(href, `#${tab}`);
});

test("other tabs reload when the shared session changes or browser storage is cleared", () => {
  const events = {};
  const localStorage = {};
  let reloads = 0;
  const context = vm.createContext({
    AUTH_SESSION_PERSIST_KEY: "session",
    localStorage,
    document: { querySelectorAll: () => [], addEventListener() {} },
    window: { addEventListener(type, handler) { events[type] = handler; } },
    location: { reload() { reloads++; } }
  });
  vm.runInContext(fs.readFileSync(path.join(root, "js/app.js"), "utf8"), context);
  events.storage({ storageArea: localStorage, key: "unrelated" });
  events.storage({ storageArea: {}, key: "session" });
  assert.equal(reloads, 0);
  events.storage({ storageArea: localStorage, key: "session" });
  events.storage({ storageArea: localStorage, key: null });
  assert.equal(reloads, 2);
});

test("Product catalogue and Warehouse are sidebar links alongside the Sales menu", () => {
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const nav = html.match(/<nav class="nav">[\s\S]*?<\/nav>/)[0];
  const menu = html.match(/<details id="salesMenu"[\s\S]*?<\/details>/)[0];
  assert.doesNotMatch(nav, /productsMenu|products-menu|data-i18n="Products">Products/);
  assert.match(nav, /<a href="#purchases" data-tab="purchases"[^>]*>[\s\S]*?data-i18n="Purchases">Purchases<\/span><\/a>\s*<a href="#products" data-tab="products"[^>]*>[\s\S]*?data-i18n="Product catalogue">Product catalogue<\/span><\/a>\s*<a href="#warehouse" data-tab="warehouse"/);
  const topLevelTabs = [...nav.replace(menu, '<a data-tab="sales"></a>').matchAll(/data-tab="([^"]+)"/g)]
    .map(([, tab]) => tab);
  assert.deepEqual(topLevelTabs, ["dashboard", "accounts", "sales", "purchases", "products", "warehouse", "Expenses"]);
  assert.doesNotMatch(nav, /data-tab="profile"/);
  assert.doesNotMatch(menu, /<details[\s\S]*?<details/);
  assert.match(menu, /<summary[^>]*><span class="sales-expand-icon" aria-hidden="true"><\/span><svg class="nav-icon"[^>]*aria-hidden="true">[\s\S]*?<\/svg><span data-i18n="Sales">Sales<\/span><\/summary>/);
  const salesLinks = [...menu.matchAll(/<a[^>]*data-tab="([^"]+)"[^>]*>[\s\S]*?<span[^>]*>([^<]+)<\/span><\/a>/g)]
    .map(([, tab, label]) => [tab, label]);
  assert.deepEqual(salesLinks, [
    ["receipt", "Cash Sales"], ["invoices", "Invoices"], ["creditnotes", "Credit Notes"], ["paymentreceipts", "Receipts"]
  ]);
  for (const tab of ["invoices", "receipt", "creditnotes", "paymentreceipts"]) {
    assert.match(menu, new RegExp(`data-tab="${tab}"`));
    assert.equal((html.match(new RegExp(`data-tab="${tab}"`, "g")) || []).length, 1);
  }
  assert.equal((html.match(/data-tab="products"/g) || []).length, 1);
  assert.equal((html.match(/data-tab="warehouse"/g) || []).length, 1);
  assert.doesNotMatch(menu, /data-tab="products"/);
  assert.doesNotMatch(menu, /data-tab="warehouse"/);
  assert.doesNotMatch(menu, /data-tab="return-sales"/);
  assert.match(menu, /data-tab="receipt" class="nav-item"/);
  assert.match(menu, /data-i18n="Cash Sales">Cash Sales/);
  assert.match(menu, /data-tab="creditnotes"[^>]*>[\s\S]*?data-i18n="Credit Notes">Credit Notes<\/span><\/a>/);
  assert.match(html, /data-tab="products"/);
});

test("main sidebar items have visible inline SVG icons without changing footer actions", () => {
  const html = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
  const nav = html.match(/<nav class="nav">[\s\S]*?<\/nav>/)[0];
  for (const tab of ["dashboard", "accounts", "products", "warehouse", "Expenses"]) {
    const item = nav.match(new RegExp(`<a href="[^"]*" data-tab="${tab}"[^>]*>[\\s\\S]*?<\\/a>`));
    assert.ok(item, tab);
    assert.match(item[0], /<svg class="nav-icon"[^>]*aria-hidden="true"/, tab);
  }
  const sales = nav.match(/<summary class="nav-toggle">[\s\S]*?<\/summary>/)[0];
  assert.match(sales, /<svg class="nav-icon"[^>]*aria-hidden="true"/);

  const footer = html.match(/<div class="sidebar-footer">[\s\S]*?<\/div>\s*<\/aside>/)[0];
  assert.match(footer, /<i data-lucide="calendar-check"><\/i>/);
  assert.match(footer, /<i data-lucide="moon"><\/i>/);
  assert.match(footer, /<i data-lucide="log-out"><\/i>/);
});

test("selecting Invoices displays the list without opening the new invoice form", () => {
  let opened = 0;
  let rendered = 0;
  const invoiceLink = {
    dataset: { tab: "invoices" },
    classList: { toggle() {} },
    getAttribute() { return null; },
    addEventListener(type, handler) { this[type] = handler; }
  };
  const elements = { salesMenu: {}, pageTitle: {}, topbarActions: {}, content: {}, dashboardLanguage: {}, headerProfile: {} };
  const render = () => {};
  const context = vm.createContext({
    AUTHENTICATED: true,
    document: {
      querySelectorAll() { return [invoiceLink]; },
      getElementById(id) { return elements[id]; },
      addEventListener() {}
    },
    window: { addEventListener() {} },
    location: { hash: "" },
    renderProducts: render, renderWarehouse: render, renderInvoices(content) { assert.equal(content, elements.content); rendered++; }, renderReceipts: render, renderPaymentReceipts: render,
    renderQuotations: render, renderCreditNotes: render, renderAccounts: render, renderUtilities: render, renderPurchases: render,
    editInvoice() { opened++; }
  });
  vm.runInContext(fs.readFileSync(path.join(root, "js/app.js"), "utf8"), context);
  context.updateOverviewProfile = () => {};
  invoiceLink.click({ preventDefault() {} });
  assert.equal(opened, 0);
  assert.equal(rendered, 1);
  assert.equal(context.location.hash, "invoices");
  assert.equal(elements.salesMenu.open, true);
  context.navigate("invoices");
  assert.equal(opened, 0);
  assert.equal(rendered, 2);
});

test("navigating directly to a sales page opens its menu", () => {
  const menu = { open: false };
  const elements = { salesMenu: menu, pageTitle: {}, topbarActions: {}, content: {}, dashboardLanguage: {}, headerProfile: {} };
  const render = () => {};
  const context = vm.createContext({
    AUTHENTICATED: true,
    document: {
      querySelectorAll() { return []; },
      getElementById(id) { return elements[id]; },
      addEventListener() {}
    },
    window: { addEventListener() {} },
    location: { hash: "" },
    renderProducts: render, renderWarehouse: render, renderInvoices: render, renderReceipts: render, renderPaymentReceipts: render,
    renderQuotations: render, renderCreditNotes: render, renderAccounts: render, renderUtilities: render, renderPurchases: render
  });
  vm.runInContext(fs.readFileSync(path.join(root, "js/app.js"), "utf8"), context);
  context.updateOverviewProfile = () => {};
  for (const tab of ["invoices", "receipt", "creditnotes", "paymentreceipts"]) {
    menu.open = false;
    context.navigate(tab);
    assert.equal(menu.open, true);
    assert.equal(context.location.hash, tab);
  }
  for (const tab of ["products", "purchases", "warehouse"]) {
    menu.open = true;
    context.navigate(tab);
    assert.equal(menu.open, false);
    assert.equal(context.location.hash, tab);
  }
  context.navigate("Expenses");
  assert.equal(elements.pageTitle.textContent, "Expenses Overview");
  menu.open = false;
  context.navigate("products");
  assert.equal(menu.open, false);
});

test("Product catalogue and Warehouse links render their pages and become active", () => {
  const rendered = [];
  const links = ["products", "warehouse"].map((tab) => ({
    dataset: { tab },
    classList: { toggle(_name, active) { this.active = active; } },
    getAttribute() { return null; },
    addEventListener(type, handler) { this[type] = handler; }
  }));
  const elements = { salesMenu: { open: true }, pageTitle: {}, topbarActions: {}, content: {}, dashboardLanguage: {}, headerProfile: {} };
  const render = () => {};
  const context = vm.createContext({
    AUTHENTICATED: true,
    document: {
      querySelectorAll() { return links; },
      getElementById(id) { return elements[id]; },
      addEventListener() {}
    },
    window: { addEventListener() {} },
    location: { hash: "" },
    renderProducts(content) { assert.equal(content, elements.content); rendered.push("products"); },
    renderWarehouse(content) { assert.equal(content, elements.content); rendered.push("warehouse"); },
    renderInvoices: render, renderReceipts: render, renderPaymentReceipts: render,
    renderQuotations: render, renderCreditNotes: render, renderAccounts: render, renderUtilities: render, renderPurchases: render
  });
  vm.runInContext(fs.readFileSync(path.join(root, "js/app.js"), "utf8"), context);
  context.updateOverviewProfile = () => {};
  for (const link of links) {
    link.click({ preventDefault() {} });
    assert.equal(context.location.hash, link.dataset.tab);
    assert.equal(link.classList.active, true);
    assert.equal(links.find((item) => item !== link).classList.active, false);
    assert.equal(elements.salesMenu.open, false);
    assert.equal(elements.pageTitle.textContent, link.dataset.tab === "warehouse" ? "Warehouse Overview" : "Inventory Overview");
  }
  assert.deepEqual(rendered, ["products", "warehouse"]);
});

test("overview header contains the language selector and profile link", () => {
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const header = html.match(/<header class="topbar">[\s\S]*?<\/header>/)[0];
  assert.match(header, /id="pageTitle"[^>]*>Overview/);
  assert.match(header, /id="languageSelect"/);
  assert.match(header, /id="languageToggle"[^>]*aria-expanded="false"/);
  assert.match(header, /<svg class="language-icon"[^>]*aria-hidden="true"/);
  assert.match(header, /<button[^>]*id="overviewProfile"[^>]*aria-expanded="false"/);
  assert.match(header, /id="notificationBell"[^>]*aria-expanded="false"/);
  assert.doesNotMatch(header, /class="notification-bell" disabled/);
  assert.match(header, /id="languageSelect"[^>]*hidden/);
  assert.match(header, /id="languageToggle"[^>]*aria-label="Language"/);
  assert.doesNotMatch(html.match(/<div class="modal-header">[\s\S]*?<\/div>/)[0], /languageSelect/i);
  assert.match(html, /id="dashboardLanguage"[^>]*hidden[\s\S]*?id="languageSelect"/);
  const language = { hidden: true };
  const elements = { salesMenu: {}, pageTitle: {}, topbarActions: {}, content: {}, dashboardLanguage: language, headerProfile: {},
    overviewProfilePhoto: { removeAttribute() {} }, overviewProfileInitials: {} };
  const render = () => {};
  const context = vm.createContext({
    AUTHENTICATED: true,
    localStorage: { getItem() { return null; } },
    document: {
      querySelectorAll() { return []; },
      getElementById(id) { return elements[id]; },
      addEventListener() {}
    },
    window: { addEventListener() {} },
    location: { hash: "" },
    renderProducts: render, renderWarehouse: render, renderInvoices: render, renderReceipts: render, renderPaymentReceipts: render,
    renderQuotations: render, renderCreditNotes: render, renderAccounts: render, renderUtilities: render, renderPurchases: render
  });
  vm.runInContext(fs.readFileSync(path.join(root, "js/app.js"), "utf8"), context);
  context.renderDashboard = render;
  context.navigate("dashboard");
  assert.equal(language.hidden, false);
  assert.equal(elements.headerProfile.hidden, false);
  assert.equal(elements.pageTitle.textContent, "Overview");
  context.navigate("products");
  assert.equal(language.hidden, true);
  assert.equal(elements.headerProfile.hidden, false);
  context.navigate("dashboard");
  assert.equal(language.hidden, false);
});

test("profile avatar toggles back to the previous page without rerendering on its own hash change", () => {
  const events = {};
  const avatar = {
    addEventListener(type, handler) { this[type] = handler; },
    setAttribute(name, value) { this[name] = value; }
  };
  const elements = { overviewProfile: avatar, salesMenu: {}, pageTitle: {}, topbarActions: {}, content: {},
    dashboardLanguage: {}, headerProfile: {}, logoutBtn: { addEventListener() {} } };
  const noop = () => {};
  let profiles = 0;
  const context = vm.createContext({
    AUTHENTICATED: true, initTheme: noop, initAuth: () => true, logOut: noop,
    document: {
      querySelectorAll: () => [],
      getElementById: (id) => elements[id],
      addEventListener(type, handler) { events[type] = handler; }
    },
    window: { addEventListener(type, handler) { events[type] = handler; } },
    location: { hash: "" },
    renderProducts: noop, renderWarehouse: noop, renderInvoices: noop, renderReceipts: noop,
    renderPaymentReceipts: noop, renderQuotations: noop, renderCreditNotes: noop, renderAccounts: noop, renderUtilities: noop, renderPurchases: noop
  });
  vm.runInContext(fs.readFileSync(path.join(root, "js/app.js"), "utf8"), context);
  context.updateOverviewProfile = noop;
  context.renderDashboard = noop;
  context.renderProfile = () => { profiles++; };
  events.DOMContentLoaded();
  context.navigate("products");
  avatar.click({ preventDefault() {} });
  assert.equal(avatar["aria-expanded"], "true");
  assert.equal(profiles, 1);
  context.location.hash = "#profile";
  events.hashchange();
  assert.equal(profiles, 1);
  avatar.click({ preventDefault() {} });
  assert.equal(context.location.hash, "products");
  assert.equal(avatar["aria-expanded"], "false");
});

test("unauthenticated navigation does not render private application pages", () => {
  let pageRendered = false;
  const context = vm.createContext({
    AUTHENTICATED: false,
    document: {
      querySelectorAll() { return []; },
      getElementById() { pageRendered = true; return {}; },
      addEventListener() {}
    },
    window: { addEventListener() {} },
    location: { hash: "" }
  });

  test("warehouse keeper is redirected from financial pages and sees only inventory navigation", () => {
    const links = ["dashboard", "accounts", "products", "purchases", "warehouse", "invoices"].map((tab) => ({
      dataset: { tab }, classList: { toggle() {} }, addEventListener() {}
    }));
    const elements = { salesMenu: {}, endOfDayBtn: {}, pageTitle: {}, topbarActions: {}, content: {}, dashboardLanguage: {}, headerProfile: {} };
    const rendered = [];
    const render = () => { throw new Error("Restricted page rendered"); };
    const context = vm.createContext({
      AUTHENTICATED: true, isWarehouseKeeper: () => true,
      document: { querySelectorAll: () => links, getElementById: (id) => elements[id], addEventListener() {} },
      window: { addEventListener() {} }, location: { hash: "" },
      renderProducts: () => rendered.push("products"), renderWarehouse: () => rendered.push("warehouse"),
      renderInvoices: render, renderReceipts: render, renderPaymentReceipts: render,
      renderQuotations: render, renderCreditNotes: render, renderAccounts: render, renderUtilities: render, renderPurchases: render
    });
    vm.runInContext(fs.readFileSync(path.join(root, "js/app.js"), "utf8"), context);
    context.updateOverviewProfile = () => {};
    context.renderProfile = () => rendered.push("profile");
    context.navigate("invoices");
    assert.equal(context.location.hash, "warehouse");
    assert.equal(elements.salesMenu.hidden, true);
    assert.equal(elements.endOfDayBtn.hidden, true);
    assert.equal(elements.headerProfile.hidden, false);
    assert.deepEqual(links.map((link) => link.hidden), [true, true, false, true, false, true]);
    context.navigate("purchases");
    assert.equal(context.location.hash, "warehouse");
    context.navigate("products");
    context.navigate("profile");
    assert.deepEqual(rendered, ["warehouse", "warehouse", "products", "profile"]);
  });
  vm.runInContext(fs.readFileSync(path.join(root, "js/app.js"), "utf8"), context);
  context.navigate("invoices");
  assert.equal(pageRendered, false);
  assert.equal(context.location.hash, "");
});
