const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

test("product location is saved, displayed, and retained when editing", () => {
  let modalBody;
  let persisted;
  const form = {
    data: { name: "Test", cost: "1", reorder: "1", location: "Warehouse", supplier: "",
      priceA: "", priceB: "", priceC: "", retailPrice: "2", barcode: "", packType: "", packSize: "", boxCost: "" },
    reportValidity: () => true
  };
  const saveButton = { value: "", addEventListener(type, handler) { this[type] = handler; } };
  const context = vm.createContext({
    console,
    document: {
      addEventListener() {},
      getElementById(id) { return id === "productForm" ? form : saveButton; }
    },
    localStorage: { getItem() { return null; }, setItem(key, value) { persisted = JSON.parse(value); } },
    FormData: class { constructor(element) { return Object.entries(element.data); } },
    navigate() {},
    setupProductBarcodeScanner() {}
  });
  const root = path.join(__dirname, "..", "js");
  vm.runInContext(fs.readFileSync(path.join(root, "storage.js"), "utf8"), context);
  vm.runInContext(fs.readFileSync(path.join(root, "products.js"), "utf8"), context);
  context.openModal = (title, body) => { modalBody = body; };
  context.closeModal = () => {};
  context.toast = () => {};
  context.editProduct();
  assert.match(modalBody, /name="location" required/);
  assert.match(modalBody, /value="Store"/);
  assert.match(modalBody, /value="Warehouse"/);
  saveButton.click();
  assert.equal(persisted.products.at(-1).location, "Warehouse");
  assert.equal(persisted.products.at(-1).stock, 0);
  assert.match(context.productRows("Test"), /<td[^>]*>Warehouse<\/td>/);
  const product = vm.runInContext("DB.products.at(-1)", context);
  context.editProduct(product);
  assert.match(modalBody, /value="Warehouse" selected/);
  const rows = context.productRows("Test");
  assert.match(rows, /data-edit-product="[^"]+" aria-label="Edit"[^>]*><svg[^>]*aria-hidden="true"[^>]*><use href="resource-icons.svg#edit"/);
  assert.match(rows, /class="[^"]*btn-icon-delete" data-delete-product="[^"]+" aria-label="Delete"[^>]*><svg[^>]*aria-hidden="true"[^>]*><use href="resource-icons.svg#delete"/);
  form.data.location = "Store";
  saveButton.click();
  assert.equal(persisted.products.at(-1).location, "Store");
  assert.match(context.productRows("Test"), /<td[^>]*>Store<\/td>/);
  assert.match(context.productRows("Rice"), /<td[^>]*>Unassigned<\/td>/);
});
