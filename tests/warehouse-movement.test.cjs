const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function setup() {
  const elements = {};
  const element = (id) => elements[id] ||= {
    value: "", innerHTML: "", textContent: "", attrs: {},
    classList: { toggle() {} },
    addEventListener(type, handler) { this[type] = handler; },
    setAttribute(name, value) { this.attrs[name] = value; },
    removeAttribute(name) { delete this.attrs[name]; },
    contains(target) { return target === this; },
    reportValidity() { return true; },
    focus() {}
  };
  const messages = [];
  const timers = [];
  let modal, scan, saved, closed = false, navigated, failWrite = false;
  const context = vm.createContext({
    console: { error() {} },
    document: { addEventListener() {}, getElementById: element },
    localStorage: {
      getItem() { return null; },
      setItem(_key, value) { if (failWrite) throw new Error("storage unavailable"); saved = JSON.parse(value); }
    },
    FormData: class { constructor(form) { return Object.entries(form.data); } },
    setTimeout(callback) { timers.push(callback); },
    setupProductBarcodeScanner(_form, _search, callback) { scan = callback; },
    navigate(tab) { navigated = tab; }
  });
  const root = path.join(__dirname, "../js");
  for (const file of ["storage.js", "warehouse.js"]) vm.runInContext(fs.readFileSync(path.join(root, file), "utf8"), context);
  context.openModal = (_title, body) => { modal = body; };
  context.closeModal = () => { closed = true; };
  context.toast = (message) => messages.push(message);
  vm.runInContext('DB.products[0].barcode="00123"; DB.products[1].barcode="00456";', context);
  context.showStockMove();
  element("stockLocation").value = "Store";
  element("stockForm").data = { type: "Stock in", date: "2026-03-10", location: "Store", destination: "Warehouse" };
  return {
    context, element, messages, modal,
    scan(value) { element("productSearch").value = value; scan(value); },
    search(value) { element("productSearch").value = value; element("productSearch").input(); },
    select(id) { element("stockProductResults").click({ target: { closest() { return { dataset: { stockProduct: id } }; } } }); },
    quantity(index, value) { element("stockItems").input({ target: { matches: () => true, dataset: { stockQty: String(index) }, value } }); },
    remove(index) { element("stockItems").click({ target: { closest() { return { dataset: { removeStockItem: String(index) } }; } } }); },
    save() { element("saveMoveBtn").click(); },
    runTimers() { timers.splice(0).forEach((callback) => callback()); },
    set failWrite(value) { failWrite = value; },
    get saved() { return saved; }, get closed() { return closed; }, get navigated() { return navigated; }
  };
}

test("movement form searches and scans multiple products into one transfer", () => {
  const app = setup();
  assert.match(app.modal, /value="Stock in"/);
  assert.match(app.modal, /value="Stock out"/);
  assert.match(app.modal, /value="Transfer"/);
  assert.doesNotMatch(app.modal, /value="Adjustment"|value="Customer"/);
  app.search("rice");
  assert.match(app.element("stockProductResults").innerHTML, /Rice 5kg/);
  app.select(vm.runInContext("DB.products[0].id", app.context));
  app.scan("00456");
  app.scan("00456");
  assert.match(app.element("stockItems").innerHTML, /Rice 5kg/);
  assert.match(app.element("stockItems").innerHTML, /Cooking Oil 2L/);
  app.quantity(0, "3");
  app.element("stockForm").data.type = "Transfer";
  app.save();
  assert.equal(app.closed, true);
  assert.equal(app.navigated, "warehouse");
  assert.equal(app.saved.stockMoves.length, 1);
  assert.equal(app.saved.stockMoves[0].date, "2026-03-10");
  assert.deepEqual(app.saved.stockMoves[0].items.map((item) => item.qty), [3, 2]);
  assert.equal(app.saved.stockMoves[0].fromLocation, "Store");
  assert.equal(app.saved.stockMoves[0].toLocation, "Warehouse");
  const container = {};
  app.context.renderWarehouse(container);
  assert.match(container.innerHTML, /Rice 5kg/);
  assert.match(container.innerHTML, /Cooking Oil 2L/);
  assert.match(container.innerHTML, /Store → Warehouse/);
});

test("stock product results appear only for typed searches and support keyboard selection", () => {
  const app = setup();
  const input = app.element("productSearch"), results = app.element("stockProductResults");
  assert.equal(input.click, undefined);
  app.search("");
  assert.equal(results.hidden, true);
  input.focus();
  assert.equal(results.hidden, true);
  input.keydown({ key: "ArrowDown", preventDefault() {} });
  assert.equal(results.hidden, true);
  app.search("rice");
  assert.match(results.innerHTML, /Rice 5kg/);
  assert.doesNotMatch(results.innerHTML, /Cooking Oil/);
  const option = { id: "stockProductOption0", setAttribute() {}, scrollIntoView() {} };
  results.querySelectorAll = () => [option];
  input.keydown({ key: "ArrowDown", preventDefault() {} });
  assert.equal(input.attrs["aria-activedescendant"], option.id);
  input.keydown({ key: "Enter", preventDefault() {} });
  assert.match(app.element("stockItems").innerHTML, /Rice 5kg/);
  assert.equal(results.hidden, true);
  app.search("missing");
  assert.equal(app.element("stockProductSearchEmpty").hidden, false);
  input.keydown({ key: "Escape", preventDefault() {}, stopPropagation() {} });
  assert.equal(results.hidden, true);
  assert.equal(app.element("stockProductSearchEmpty").hidden, true);
  app.search("rice");
  app.element("stockForm").focusout({ relatedTarget: null });
  assert.equal(results.hidden, false);
  app.runTimers();
  assert.equal(results.hidden, true);
});

test("movement form places search first and controls after the quantity and date", () => {
  const app = setup();
  assert.ok(app.modal.indexOf('id="productSearch"') < app.modal.indexOf('id="stockItems"'));
  assert.ok(app.modal.indexOf('id="stockItems"') < app.modal.indexOf('id="stockDate"'));
  assert.ok(app.modal.indexOf('id="stockDate"') < app.modal.indexOf('id="stockType"'));
  assert.ok(app.modal.indexOf('id="stockType"') < app.modal.indexOf('id="stockLocation"'));
  assert.match(app.modal, /id="productSearch"[^>]*>[\s\S]*class="pos-scan-button" id="scanSearchBarcode"[\s\S]*<\/button><\/div>\s*<button[^>]*id="addStockProduct"/);
  assert.match(app.modal, /id="stockDate" name="date" type="date"[^>]*required/);
  app.scan("00123");
  assert.match(app.element("stockItems").innerHTML, /class="field stock-item-quantity"/);
  assert.match(app.element("stockItems").innerHTML, /Available stock: 42/);
  app.element("stockLocation").value = "Warehouse";
  app.element("stockLocation").change();
  assert.match(app.element("stockItems").innerHTML, /Available stock: 0/);
});

test("missing and duplicate barcodes, empty carts and failed saves never change stock", () => {
  const app = setup();
  const before = vm.runInContext("JSON.stringify(DB)", app.context);
  app.save();
  assert.match(app.messages.at(-1), /Add at least one product/);
  app.scan("not-found");
  assert.match(app.messages.at(-1), /No product matches/);
  vm.runInContext('DB.products[1].barcode="00123"', app.context);
  app.scan("00123");
  assert.match(app.messages.at(-1), /Multiple products/);
  vm.runInContext('DB.products[1].barcode="00456"', app.context);
  assert.equal(vm.runInContext("JSON.stringify(DB)", app.context), before);
  app.scan("00123");
  app.scan("00456");
  app.remove(1);
  app.failWrite = true;
  app.save();
  assert.equal(app.closed, false);
  assert.equal(vm.runInContext("JSON.stringify(DB)", app.context), before);
  assert.match(app.messages.at(-1), /storage unavailable/);
});

test("invalid second line rejects the entire movement", () => {
  const app = setup();
  app.scan("00123");
  app.scan("00456");
  app.quantity(1, "999");
  const before = vm.runInContext("JSON.stringify(DB)", app.context);
  app.element("stockForm").data.type = "Stock out";
  app.save();
  assert.equal(app.closed, false);
  assert.equal(vm.runInContext("JSON.stringify(DB)", app.context), before);
  assert.match(app.messages.at(-1), /available stock/);
});
