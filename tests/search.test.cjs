const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function contextFor(file) {
  const context = vm.createContext({
    console, localStorage: { getItem() { return null; } },
    document: { addEventListener() {} }
  });
  for (const name of ["storage.js", file]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", name), "utf8"), context);
  }
  return context;
}

test("product search matches barcode as well as text without losing leading zeroes", () => {
  const context = contextFor("products.js");
  vm.runInContext('DB.products[0].barcode = "00123456"', context);
  assert.match(context.productRows("00123456"), /Rice 5kg/);
  assert.match(context.productRows("  rice  "), /Rice 5kg/);
  assert.match(context.productRows("sku-002"), /Cooking Oil 2L/);
  assert.match(context.productRows("not found"), /No products found/);
});

test("account search filters names and retains row action handlers", () => {
  const context = contextFor("accounts.js");
  const button = { addEventListener() {} };
  const search = { addEventListener(type, handler) { this[type] = handler; } };
  const empty = { hidden: true };
  const rows = [
    { dataset: { customerName: "Green Market" }, hidden: false },
    { dataset: { customerName: "City Corner" }, hidden: false }
  ];
  context.document.getElementById = () => button;
  const container = {
    innerHTML: "",
    querySelector(selector) { return selector === "#customerSearch" ? search : empty; },
    querySelectorAll(selector) { return selector === "[data-customer-name]" ? rows : []; }
  };
  context.renderAccounts(container);
  assert.match(container.innerHTML, /<div class="search-field"><svg class="search-icon"[^>]*aria-hidden="true"[^>]*><use href="resource-icons.svg#search"><\/use><\/svg><input id="customerSearch"[^>]*aria-label="Search customer name"/);
  for (const [action, icon] of [["edit", "edit"], ["delete", "delete"]]) {
    assert.match(container.innerHTML, new RegExp(`<button[^>]*data-${action}-customer="[^"]+"[^>]*aria-label="${action === "edit" ? "Edit" : "Delete"}"[^>]*><svg[^>]*aria-hidden="true"[^>]*><use href="resource-icons.svg#${icon}"></use></svg></button>`));
  }
  assert.match(container.innerHTML, /<table class="customer-table">/);
  search.input({ target: { value: "  gReEn " } });
  assert.deepEqual(rows.map((row) => row.hidden), [false, true]);
  assert.equal(empty.hidden, true);
  search.input({ target: { value: "missing" } });
  assert.equal(empty.hidden, false);
  search.input({ target: { value: "" } });
  assert.deepEqual(rows.map((row) => row.hidden), [false, false]);
});
