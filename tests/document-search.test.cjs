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
  let scan, stopped = false, timer;
  element("#stopSearchBarcodeScanner").onClick = () => { stopped = true; };
  const context = vm.createContext({
    DB: { products }, escapeHTML: (value) => String(value), money: (value) => `$${value}`,
    toast: (message) => messages.push(message),
    setTimeout(callback) { timer = callback; return 1; },
    clearTimeout() { timer = null; },
    setupProductBarcodeScanner(_form, search, callback) { assert.equal(search, true); scan = callback; }
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/invoices.js"), "utf8"), context);
  const setEnabled = context.setupDocumentProductSearch(form, (product) => added.push(product.id));
  return { element, products, added, messages, setEnabled, scan: (value) => scan(value),
    flush: () => { const callback = timer; timer = null; if (callback) callback(); }, stopped: () => stopped };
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
  f.setEnabled(false);
  assert.equal(f.element("#productSearch").value, "");
  assert.equal(f.element("#productSearch").disabled, true);
  assert.equal(f.element("#scanSearchBarcode").disabled, true);
  assert.equal(f.element("#addDocumentProduct").disabled, true);
  assert.equal(f.stopped(), true);
  f.setEnabled(true);
  assert.equal(f.element("#productSearch").disabled, false);
  assert.equal(f.element("#scanSearchBarcode").disabled, false);
});

test("barcode input populates automatically and cancels stale or ambiguous scans", () => {
  const f = setup(), search = f.element("#productSearch");
  search.value = "001";
  search.input();
  f.flush();
  assert.deepEqual(f.added, ["1"]);
  search.value = "001";
  search.input();
  search.value = "002";
  search.input();
  f.flush();
  assert.deepEqual(f.added, ["1", "2"]);
  f.products[1].barcode = "001";
  search.value = "001";
  search.input();
  f.flush();
  assert.deepEqual(f.added, ["1", "2"]);
  search.keydown({ key: "Enter", preventDefault() {} });
  assert.equal(f.messages.pop(), "Multiple products match this barcode.");
  f.products[1].barcode = "002";
  search.value = "002";
  search.input();
  f.setEnabled(false);
  f.flush();
  assert.deepEqual(f.added, ["1", "2"]);
});

test("barcode prefixes wait for the full scan or an explicit Enter", () => {
  const f = setup(), search = f.element("#productSearch");
  f.products[1].barcode = "0019";
  search.value = "001";
  search.input();
  f.flush();
  assert.deepEqual(f.added, []);
  search.value = "0019";
  search.input();
  f.flush();
  assert.deepEqual(f.added, ["2"]);
  search.value = "001";
  search.input();
  search.keydown({ key: "Enter", preventDefault() {} });
  assert.deepEqual(f.added, ["2", "1"]);
  f.flush();
  assert.deepEqual(f.added, ["2", "1"]);
});
