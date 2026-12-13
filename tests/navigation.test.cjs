const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.join(__dirname, "..");

test("Products and Sales group their related pages", () => {
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const menu = html.match(/<details id="salesMenu"[\s\S]*?<\/details>/)[0];
  const productMenu = html.match(/<details id="productsMenu"[\s\S]*?<\/details>/)[0];
  assert.match(html, /<\/details>\s*<details id="salesMenu"/);
  assert.doesNotMatch(productMenu, /<details[\s\S]*?<details/);
  assert.doesNotMatch(menu, /<details[\s\S]*?<details/);
  assert.doesNotMatch(html, /(?<!<)details id="productsMenu"/);
  assert.match(menu, /<summary[^>]*><span class="sales-expand-icon" aria-hidden="true"><\/span><span data-i18n="Sales">Sales<\/span><\/summary>/);
  const salesLinks = [...menu.matchAll(/<a[^>]*data-tab="([^"]+)"[^>]*>[\s\S]*?<span[^>]*>([^<]+)<\/span><\/a>/g)]
    .map(([, tab, label]) => [tab, label]);
  assert.deepEqual(salesLinks, [
    ["receipt", "Cash Sales"], ["creditnotes", "Return Sales"], ["invoices", "Invoices"], ["paymentreceipts", "Receipts"]
  ]);
  const productLinks = [...productMenu.matchAll(/<a[^>]*data-tab="([^"]+)"[^>]*>[\s\S]*?<span[^>]*>([^<]+)<\/span><\/a>/g)]
    .map(([, tab, label]) => [tab, label]);
  assert.deepEqual(productLinks, [["products", "Product catalogue"]]);
  for (const tab of ["invoices", "receipt", "creditnotes", "paymentreceipts"]) {
    assert.match(menu, new RegExp(`data-tab="${tab}"`));
    assert.equal((html.match(new RegExp(`data-tab="${tab}"`, "g")) || []).length, 1);
  }
  assert.equal((html.match(/data-tab="products"/g) || []).length, 1);
  assert.doesNotMatch(html, /data-tab="warehouse"/);
  assert.doesNotMatch(menu, /data-tab="warehouse"/);
  assert.doesNotMatch(menu, /data-tab="return-sales"/);
  assert.match(menu, /data-tab="receipt" class="nav-item"/);
  assert.match(menu, /data-i18n="Cash Sales">Cash Sales/);
  assert.match(menu, /data-tab="creditnotes"[^>]*>[\s\S]*?data-i18n="Return Sales">Return Sales<\/span><\/a>/);
  assert.match(html, /data-tab="products"/);
});

test("selecting Invoices opens the new invoice form", () => {
  let opened = 0;
  const invoiceLink = {
    dataset: { tab: "invoices" },
    classList: { toggle() {} },
    getAttribute() { return null; },
    addEventListener(type, handler) { this[type] = handler; }
  };
  const elements = { salesMenu: {}, productsMenu: {}, pageTitle: {}, topbarActions: {}, content: {}, dashboardLanguage: {} };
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
    renderProducts: render, renderWarehouse: render, renderInvoices: render, renderReceipts: render, renderPaymentReceipts: render,
    renderQuotations: render, renderCreditNotes: render, renderAccounts: render, renderUtilities: render,
    editInvoice() { opened++; }
  });
  vm.runInContext(fs.readFileSync(path.join(root, "js/app.js"), "utf8"), context);
  invoiceLink.click({ preventDefault() {} });
  assert.equal(opened, 1);
  assert.equal(context.location.hash, "invoices");
  assert.equal(elements.salesMenu.open, true);
  context.navigate("invoices");
  assert.equal(opened, 1);
});

test("navigating directly to a sales page opens its menu", () => {
  const menu = { open: false };
  const elements = { salesMenu: menu, productsMenu: {}, pageTitle: {}, topbarActions: {}, content: {}, dashboardLanguage: {} };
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
    renderQuotations: render, renderCreditNotes: render, renderAccounts: render, renderUtilities: render
  });
  vm.runInContext(fs.readFileSync(path.join(root, "js/app.js"), "utf8"), context);
  for (const tab of ["invoices", "receipt", "creditnotes", "paymentreceipts"]) {
    menu.open = false;
    elements.productsMenu.open = false;
    context.navigate(tab);
    assert.equal(menu.open, true);
    assert.equal(elements.productsMenu.open, false);
    assert.equal(context.location.hash, tab);
  }
  for (const tab of ["products", "warehouse"]) {
    elements.productsMenu.open = false;
    context.navigate(tab);
    assert.equal(elements.productsMenu.open, true);
    assert.equal(menu.open, false);
    assert.equal(context.location.hash, tab);
  }
  menu.open = false;
  context.navigate("products");
  assert.equal(menu.open, false);
});

test("language selector is shown only on the dashboard", () => {
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  assert.doesNotMatch(html.match(/<header class="topbar">[\s\S]*?<\/header>/)[0], /languageSelect/);
  assert.doesNotMatch(html.match(/<div class="modal-header">[\s\S]*?<\/div>/)[0], /languageSelect/i);
  assert.match(html, /id="dashboardLanguage"[^>]*hidden[\s\S]*?id="languageSelect"/);
  const language = { hidden: true };
  const elements = { salesMenu: {}, productsMenu: {}, pageTitle: {}, topbarActions: {}, content: {}, dashboardLanguage: language };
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
    renderQuotations: render, renderCreditNotes: render, renderAccounts: render, renderUtilities: render
  });
  vm.runInContext(fs.readFileSync(path.join(root, "js/app.js"), "utf8"), context);
  context.renderDashboard = render;
  context.navigate("dashboard");
  assert.equal(language.hidden, false);
  context.navigate("products");
  assert.equal(language.hidden, true);
  context.navigate("dashboard");
  assert.equal(language.hidden, false);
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
  vm.runInContext(fs.readFileSync(path.join(root, "js/app.js"), "utf8"), context);
  context.navigate("invoices");
  assert.equal(pageRendered, false);
  assert.equal(context.location.hash, "");
});
