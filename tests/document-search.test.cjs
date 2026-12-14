const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function setup() {
  const elements = {};
  const element = (selector) => elements[selector] ||= {
    value: "", innerHTML: "", hidden: false,
    addEventListener(type, handler) { this[type] = handler; },
    focus() { this.focused = true; },
    click() { if (this.onClick) this.onClick(); }
  };
  const form = { querySelector: element };
  const products = [
    { id: "1", name: "Rice", sku: "R1", barcode: "001", price: 5 },
    { id: "2", name: "Rice flour", sku: "R2", barcode: "002", price: 7 }
  ];
  const added = [], messages = [];
  let scan, stopped = false;
  element("#stopSearchBarcodeScanner").onClick = () => { stopped = true; };
  const context = vm.createContext({
    DB: { products }, escapeHTML: (value) => String(value), money: (value) => `$${value}`,
    toast: (message) => messages.push(message),
    setupProductBarcodeScanner(_form, search, callback) { assert.equal(search, true); scan = callback; }
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/invoices.js"), "utf8"), context);
  const disable = context.setupDocumentProductSearch(form, (product) => added.push(product.id));
  return { element, products, added, messages, disable, scan: (value) => scan(value), stopped: () => stopped };
}

test("document search adds unique matches and scanned barcodes without guessing ambiguous results", () => {
  const f = setup(), search = f.element("#productSearch");
  search.value = "Rice";
  search.input();
  assert.match(f.element("#documentProductResults").innerHTML, /Rice flour/);
  f.element("#addDocumentProduct").click();
  assert.deepEqual(f.added, []);
  assert.equal(f.messages.pop(), "Choose a product from the search results.");
  search.value = "R2";
  search.keydown({ key: "Enter", preventDefault() {} });
  assert.deepEqual(f.added, ["2"]);
  assert.equal(search.value, "");
  f.scan("001");
  assert.deepEqual(f.added, ["2", "1"]);
  f.products[1].barcode = "001";
  f.scan("001");
  assert.equal(f.messages.pop(), "Multiple products match this barcode.");
  assert.deepEqual(f.added, ["2", "1"]);
});

test("linking a credit disables search and stops the scanner", () => {
  const f = setup();
  f.element("#productSearch").value = "Rice";
  f.disable();
  assert.equal(f.element("#productSearch").value, "");
  assert.equal(f.element("#productSearch").disabled, true);
  assert.equal(f.element("#scanSearchBarcode").disabled, true);
  assert.equal(f.element("#addDocumentProduct").disabled, true);
  assert.equal(f.stopped(), true);
});
