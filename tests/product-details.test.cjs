const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

test("product prices and pack details save while legacy fields remain intact", () => {
  let saved;
  let body;
  const refreshed = [];
  let notificationUpdates = 0;
  const form = {
    data: {
      name: "Test", cost: "1", reorder: "", supplier: "  Independent Supplier  ",
      priceA: "3.25", priceB: "3.5", priceC: "0", retailPrice: "5.75",
      barcode: "001234", packSize: "12", boxCost: "10.5"
    },
    reportValidity: () => true
  };
  const button = (value = "") => ({ value, addEventListener(type, handler) { this[type] = handler; } });
  const saveButton = button();
  const elements = { productForm: form, saveProductBtn: saveButton, productBarcode: button(), productBarcodeMatches: button(),
    productRetailPrice: button("5.75"), productCost: button("1"), productBoxCost: button("10.50"),
    productPackSize: button("12"),
    productPiecePrice: {}, productCartonPrice: {}, productPieceMargin: {}, productCartonMargin: {} };
  const context = vm.createContext({
    console,
    document: { addEventListener() {}, getElementById: (id) => elements[id] },
    localStorage: { getItem: () => null, setItem(key, value) { saved = JSON.parse(value); } },
    FormData: class { constructor(element) { return Object.entries({ ...element.data, cost: elements.productCost.value }); } },
    setupProductBarcodeScanner() {},
    navigate(tab) { refreshed.push(tab); },
    updateNotifications() { notificationUpdates++; }
  });
  for (const file of ["storage.js", "products.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", file), "utf8"), context);
  }
  context.openModal = (title, html) => { body = html; };
  context.closeModal = () => {};
  context.toast = () => {};
  context.editProduct();
  assert.match(body, /name="supplier" list="productSuppliers"/);
  assert.match(body, /Green Market/);
  assert.doesNotMatch(body, /name="customerId"/);
  assert.match(body, /name="reorder"[^>]*value=""/);
  assert.doesNotMatch(body, /name="sku"/);
  assert.doesNotMatch(body, /name="packType"|id="productPackType"/);
  const order = ['name="name"', 'name="barcode"', 'name="supplier"', 'name="location"',
    'name="packSize"', 'name="boxCost"', 'name="cost"', 'name="retailPrice"',
    'id="productPieceMargin"', 'name="priceA"', 'name="priceB"', 'name="priceC"'];
  for (let i = 1; i < order.length; i++) assert.ok(body.indexOf(order[i - 1]) < body.indexOf(order[i]), order[i]);
  assert.match(body, /class="product-cost-row field full"[\s\S]*?name="packSize"[\s\S]*?name="boxCost"[\s\S]*?name="cost"/);
  assert.match(body, /class="product-pricing-row">[\s\S]*?name="retailPrice"[\s\S]*?id="productPieceMargin"[\s\S]*?name="priceA"[\s\S]*?name="priceB"[\s\S]*?name="priceC"/);
  assert.ok(body.indexOf('name="reorder"') > body.indexOf('id="productCartonMargin"'));
  assert.doesNotMatch(body, /name="(?:category|description|price|sku)"|Additional price tiers/);
  assert.doesNotMatch(body, /name="stock"|Opening stock/);
  assert.equal(elements.productPiecePrice.textContent, "$5.75");
  assert.equal(elements.productCartonPrice.textContent, "$69.00");
  assert.equal(elements.productPieceMargin.textContent, "82.61%");
  assert.equal(elements.productCartonMargin.textContent, "84.78%");
  elements.productBoxCost.value = "100";
  elements.productBoxCost.input();
  assert.equal(elements.productCost.value, "8.33");
  assert.equal(elements.productPieceMargin.textContent, "-44.87%");
  assert.equal(elements.productCartonMargin.textContent, "-44.93%");
  elements.productBoxCost.value = "";
  elements.productBoxCost.input();
  assert.equal(elements.productCost.value, "");
  assert.equal(elements.productPieceMargin.textContent, "—");
  assert.equal(elements.productCartonMargin.textContent, "—");
  elements.productBoxCost.value = "10.50";
  elements.productPackSize.value = "24";
  elements.productPackSize.input();
  assert.equal(elements.productCost.value, "0.44");
  assert.equal(elements.productCartonPrice.textContent, "$138.00");
  elements.productPackSize.value = "1.5";
  elements.productPackSize.input();
  assert.equal(elements.productCost.value, "");
  assert.equal(elements.productCartonPrice.textContent, "—");
  elements.productPackSize.value = "12";
  elements.productPackSize.input();
  assert.equal(elements.productCost.value, "0.88");
  elements.productBoxCost.value = "0";
  elements.productBoxCost.input();
  assert.equal(elements.productCost.value, "0.00");
  elements.productCost.value = "1.25";
  elements.productCost.input();
  assert.equal(elements.productPieceMargin.textContent, "78.26%");
  elements.productPackSize.value = "";
  elements.productPackSize.input();
  assert.equal(elements.productCost.value, "1.25");
  elements.productPackSize.value = "12";
  elements.productBoxCost.value = "10.50";
  elements.productBoxCost.input();
  assert.equal(elements.productCost.value, "0.88");
  elements.productRetailPrice.value = "";
  elements.productRetailPrice.input();
  assert.equal(elements.productPiecePrice.textContent, "—");
  assert.equal(elements.productCartonPrice.textContent, "—");
  elements.productRetailPrice.value = "0";
  elements.productRetailPrice.input();
  assert.equal(elements.productCartonPrice.textContent, "$0.00");
  assert.equal(elements.productPieceMargin.textContent, "—");
  assert.equal(elements.productCartonMargin.textContent, "—");
  saveButton.click();
  const product = saved.products.at(-1);
  assert.equal(refreshed.at(-1), "products");
  assert.equal(notificationUpdates, 1);
  assert.equal(product.barcode, "001234");
  assert.equal(product.sku, "");
  assert.equal(product.packSize, 12);
  assert.equal(product.boxCost, 10.5);
  assert.equal(product.price, 5.75);
  assert.equal(product.cost, 0.88);
  assert.equal(product.stock, 0);
  assert.equal(product.reorder, null);
  assert.equal(product.supplier, "Independent Supplier");
  assert.equal(product.customerId, "");
  assert.equal(product.category, "");
  assert.deepEqual([product.priceA, product.priceB, product.priceC, product.retailPrice], [3.25, 3.5, 0, 5.75]);
  assert.deepEqual(product.priceTiers, []);
  context.editProduct(vm.runInContext("DB.products.at(-1)", context));
  assert.match(body, /name="supplier"[^>]*value="Independent Supplier"/);
  assert.match(body, /value="001234"/);
  assert.match(body, /name="retailPrice"[^>]*value="5.75"/);
  vm.runInContext("DB.products.at(-1).stock = 19; DB.products.at(-1).stockByLocation.Store = 19", context);
  form.data.priceA = "2.75";
  form.data.priceB = "";
  saveButton.click();
  assert.equal(saved.products.at(-1).stock, 19);
  assert.equal(saved.products.at(-1).priceA, 2.75);
  assert.equal(saved.products.at(-1).priceB, null);
  assert.equal(saved.products.at(-1).cost, 0.88);
  assert.match(context.productRows("Test"), /\$0\.88/);
  const legacy = vm.runInContext("DB.products[0]", context);
  legacy.description = "Legacy description";
  legacy.priceTiers = [{ name: "Legacy tier", price: 3 }];
  legacy.packType = "Legacy box";
  legacy.customerId = vm.runInContext("DB.customers[0].id", context);
  context.editProduct(legacy);
  assert.match(body, /name="supplier"[^>]*value="Green Market"/);
  assert.match(body, /name="retailPrice"[^>]*value="24"/);
  form.data = { ...form.data, name: legacy.name, location: "", supplier: "Green Market",
    cost: String(legacy.cost), retailPrice: "27", reorder: String(legacy.reorder) };
  elements.productCost.value = String(legacy.cost);
  saveButton.click();
  assert.equal(saved.products[0].category, "Groceries");
  assert.equal(saved.products[0].stock, legacy.stock);
  assert.equal(saved.products[0].sku, legacy.sku);
  assert.equal(saved.products[0].description, "Legacy description");
  assert.deepEqual(saved.products[0].priceTiers, [{ name: "Legacy tier", price: 3 }]);
  assert.equal(saved.products[0].packType, "Legacy box");
  assert.equal(saved.products[0].price, 27);
  assert.equal(saved.products[0].retailPrice, 27);
  assert.equal(saved.products[0].supplier, "Green Market");
  assert.equal(saved.products[0].customerId, "");
});

test("barcode lookup offers exact matches without replacing the form until confirmed", () => {
  const element = () => ({ addEventListener(type, handler) { this[type] = handler; } });
  const barcode = element(), matches = element(), save = element();
  const elements = { productForm: {}, saveProductBtn: save, productBarcode: barcode, productBarcodeMatches: matches,
    productRetailPrice: { ...element(), value: "" }, productCost: { ...element(), value: "" },
    productBoxCost: { ...element(), value: "" }, productPackType: { ...element(), value: "" },
    productPackSize: { ...element(), value: "" }, productPiecePrice: {}, productCartonPrice: {},
    productPieceMargin: {}, productCartonMargin: {} };
  let modalBody, confirmations = 0, allow = false;
  const context = vm.createContext({
    console, document: { addEventListener() {}, getElementById: (id) => elements[id] },
    localStorage: { getItem() { return null; } }, setupProductBarcodeScanner() {},
    uiTranslate: (text) => text, confirm: () => { confirmations++; return allow; }
  });

  for (const file of ["storage.js", "products.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", file), "utf8"), context);
  }
  context.openModal = (title, body) => { modalBody = body; };
  vm.runInContext('DB.products[0].barcode = "001234"; DB.products[1].barcode = "001234"; DB.products[2].barcode = "1234"', context);
  context.editProduct();
  const original = modalBody;
  barcode.value = "001234";
  barcode.input();
  assert.match(matches.innerHTML, /Rice 5kg/);
  assert.match(matches.innerHTML, /Cooking Oil 2L/);
  assert.doesNotMatch(matches.innerHTML, /Soft Drinks/);
  const id = vm.runInContext("DB.products[0].id", context);
  const target = { closest() { return { dataset: { barcodeProduct: id } }; } };
  matches.click({ target });
  assert.equal(confirmations, 1);
  assert.equal(modalBody, original);
  allow = true;
  matches.click({ target });
  assert.match(modalBody, /value="Rice 5kg"/);
  let prevented = false;
  barcode.keydown({ key: "Enter", preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  barcode.value = "missing";
  barcode.input();
  assert.equal(matches.innerHTML, "");
});

test("warehouse keeper product results and warehouse overview omit financial details and edits", () => {
  const elements = {};
  const context = vm.createContext({
    console, isWarehouseKeeper: () => true,
    document: { addEventListener() {}, getElementById(id) {
      return elements[id] ||= { addEventListener() {} };
    } },
    localStorage: { getItem() { return null; } }
  });
  for (const file of ["storage.js", "products.js", "warehouse.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", file), "utf8"), context);
  }
  const rows = context.productRows("rice");
  assert.match(rows, /Rice 5kg/);
  assert.doesNotMatch(rows, /data-edit-product|data-delete-product|\$18|\$24/);
  assert.match(context.productRows("missing"), /colspan="7"/);
  let modalOpened = false;
  context.openModal = () => { modalOpened = true; };
  context.editProduct();
  assert.equal(modalOpened, false);
  const container = {};
  context.renderWarehouse(container);
  assert.match(container.innerHTML, /class="warehouse-actions"><button[^>]*id="stockMoveBtn"/);
  assert.ok(container.innerHTML.indexOf("warehouse-metrics") < container.innerHTML.indexOf("warehouse-actions"));
  assert.doesNotMatch(container.innerHTML, /Stock value/);
});

test("warehouse excludes products without a reorder level and labels quantities as pieces", () => {
  const elements = {};
  const context = vm.createContext({
    console, document: { addEventListener() {}, getElementById(id) {
      return elements[id] ||= {
        value: id === "stockType" ? "Stock in" : "Store",
        classList: { toggle() {} },
        addEventListener(type, handler) { this[type] = handler; },
        setAttribute() {}, removeAttribute() {}, focus() {}
      };
    } },
    localStorage: { getItem() { return null; } },
    setupProductBarcodeScanner() {}
  });
  for (const file of ["storage.js", "warehouse.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", file), "utf8"), context);
  }
  vm.runInContext("DB.products[0].stock=0; DB.products[0].stockByLocation.Store=0; DB.products[0].reorder=null; DB.products[1].stock=0; DB.products[1].stockByLocation.Store=0; DB.products[1].reorder=0; DB.products[2].stock=4; DB.products[2].stockByLocation.Store=4; DB.products[2].reorder=1", context);
  const container = {};
  context.renderWarehouse(container);
  assert.match(container.innerHTML, /data-i18n="Low stock items">Low stock items<\/div><div class="card-value negative">1<\/div>/);
  assert.match(container.innerHTML, /data-i18n="Barcode">Barcode/);
  assert.match(container.innerHTML, /data-i18n="Stock qty">Stock qty/);
  assert.match(container.innerHTML, /data-i18n="Reorder level not set"/);
  assert.match(container.innerHTML, /data-i18n="Reorder">Reorder/);
  assert.match(container.innerHTML, /data-i18n="In stock">In stock/);
  let modal;
  context.openModal = (title, body) => { modal = body; };
  context.showStockMove();
  assert.match(modal, /Receiving location|stockLocation/);
  assert.match(modal, /Destination location/);
  const productId = vm.runInContext("DB.products[0].id", context);
  elements.stockProductResults.click({ target: { closest() { return { dataset: { stockProduct: productId } }; } } });
  assert.match(elements.stockItems.innerHTML, /aria-label="Quantity \(pieces\)"/);
});
