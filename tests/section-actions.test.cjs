const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

test("invoice and credit note actions sit beside their section headings and open their forms", () => {
  const elements = {};
  const getElement = (id) => elements[id] ||= {
    innerHTML: "", addEventListener(type, handler) { this[type] = handler; }
  };
  const context = vm.createContext({
    console, localStorage: { getItem() { return null; } },
    document: { addEventListener() {}, getElementById: getElement }
  });
  for (const file of ["storage.js", "invoices.js", "creditnotes.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", file), "utf8"), context);
  }
  const container = { innerHTML: "", querySelectorAll() { return []; }, querySelector() { return null; } };
  let called;
  context.editInvoice = () => { called = "invoice"; };
  context.editCreditNote = () => { called = "credit"; };
  for (const [render, heading, id, expected, label] of [
    ["renderInvoices", "Invoices", "addInvoiceBtn", "invoice", "New invoice"],
    ["renderCreditNotes", "Credit notes", "addCreditBtn", "credit", "New credit note"]
  ]) {
    getElement("topbarActions").innerHTML = "";
    context[render](container);
    const header = container.innerHTML.match(/<div class="section-header-actions">([\s\S]*?)<\/div>/);
    assert.ok(header);
    assert.match(header[1], new RegExp(`<button[^>]*id="${id}"[^>]*><span aria-hidden="true">\\+</span><span data-i18n="${label}">${label}</span></button><h2[^>]*>${heading}</h2>`));
    assert.match(container.innerHTML, /class="panel-header section-header document-header"/);
    assert.doesNotMatch(getElement("topbarActions").innerHTML, new RegExp(`id="${id}"`));
    getElement(id).click();
    assert.equal(called, expected);
  }
  context.renderInvoices(container);
  assert.match(container.innerHTML, /badge-blue[^>]*data-i18n="\{\{count\}\} records"/);
  assert.match(container.innerHTML, /INV-1001/);
});

test("invoice month and status filters compose and clearing restores all invoices", () => {
  const badge = { dataset: {} };
  const button = () => ({ addEventListener(type, handler) { this[type] = handler; } });
  const add = button(), clear = button();
  const tabs = ["All", "Paid", "Sent"].map((status) => ({
    ...button(), dataset: { invoiceStatus: status }, classList: { toggle() {} }, setAttribute() {}
  }));
  const rows = ["Paid", "Sent"].map((status) => ({ dataset: { invoiceStatus: status }, hidden: false }));
  const context = vm.createContext({
    console, localStorage: { getItem() { return null; } },
    document: { addEventListener() {}, getElementById(id) { return id === "invoiceRecordCount" ? badge : add; } }
  });
  for (const file of ["storage.js", "invoices.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", file), "utf8"), context);
  }
  vm.runInContext(`
    overviewMonthFilter = "2024-01";
    DB.invoices = [
      {id:"a", number:"JAN-PAID", customer:"A", date:"2024-01-02", status:"Paid", total:10},
      {id:"b", number:"JAN-SENT", customer:"B", date:"2024-01-03", status:"Sent", total:20},
      {id:"c", number:"FEB-PAID", customer:"C", date:"2024-02-02", status:"Paid", total:30}
    ];
  `, context);
  const container = {
    innerHTML: "",
    querySelector(selector) { return selector === "#clearInvoiceMonth" ? clear : null; },
    querySelectorAll(selector) {
      if (selector === "[data-invoice-status].document-tab") return tabs;
      if (selector === "#invoiceRowsList tr[data-invoice-status]") return rows;
      return [];
    }
  };
  context.renderInvoices(container);
  assert.match(container.innerHTML, /JAN-PAID/);
  assert.match(container.innerHTML, /JAN-SENT/);
  assert.doesNotMatch(container.innerHTML, /FEB-PAID/);
  assert.match(container.innerHTML, /data-i18n-param-count="2">2 records/);
  tabs[1].click();
  assert.equal(rows[0].hidden, false);
  assert.equal(rows[1].hidden, true);
  assert.equal(badge.dataset.i18nParamCount, "1");
  clear.click();
  assert.match(container.innerHTML, /FEB-PAID/);
  assert.doesNotMatch(container.innerHTML, /Showing live records for/);
  vm.runInContext('overviewMonthFilter = "2024-03"', context);
  context.renderInvoices(container);
  assert.match(container.innerHTML, /No invoices yet/);
  assert.match(container.innerHTML, /data-i18n-param-count="0">0 records/);
});

test("product and account actions align with their search bars and open existing forms", () => {
  const elements = {};
  const getElement = (id) => elements[id] ||= {
    innerHTML: "", value: "",
    querySelectorAll() { return []; },
    addEventListener(type, handler) { this[type] = handler; }
  };
  const context = vm.createContext({
    console, localStorage: { getItem() { return null; } },
    document: { addEventListener() {}, getElementById: getElement },
    exportDB() {}, importDB() {}, setupProductBarcodeScanner() {}
  });
  for (const file of ["storage.js", "products.js", "accounts.js", "utilities.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", file), "utf8"), context);
  }
  const container = {
    innerHTML: "",
    querySelector() { return getElement("search"); },
    querySelectorAll() { return []; }
  };
  let title;
  context.openModal = (value) => { title = value; };
  for (const [render, heading, id, expected] of [
    ["renderProducts", "Inventory", "addProductBtn", "Add product"],
    ["renderAccounts", "Customer accounts", "addCustomerBtn", "Add customer"],
    ["renderUtilities", "Expense records", "addPurchaseBtn", "Record purchase"]
  ]) {
    getElement("topbarActions").innerHTML = "";
    context[render](container);
    const toolbar = container.innerHTML.match(/<div class="search-toolbar">[\s\S]*?<div class="table-wrap">/);
    if (render === "renderUtilities") {
      const header = container.innerHTML.match(/<div class="panel-header section-header expense-header">[\s\S]*?<\/div>/);
      assert.ok(header, heading);
      assert.match(header[0], /id="addExpenseBtn"/);
      assert.match(header[0], /id="addPurchaseBtn"/);
      assert.match(header[0], /id="scanInvoiceBtn"/);
      assert.match(header[0], /id="addExpenseBtn"[^>]*><span aria-hidden="true">\+<\/span><span class="compact-action-label" data-i18n="Add expense">Add expense<\/span><\/button>/);
      assert.match(header[0], /id="addPurchaseBtn"[^>]*><svg class="action-icon"[^>]*aria-hidden="true"/);
      assert.match(header[0], /id="scanInvoiceBtn"[^>]*><svg class="action-icon"[^>]*aria-hidden="true"/);
    } else {
      assert.ok(toolbar, heading);
      if (render === "renderProducts") {
        assert.match(container.innerHTML, /<h2 data-i18n="Inventory">Inventory<\/h2>/);
      }
      assert.match(toolbar[0], new RegExp(`id="${id}"`));
      assert.match(toolbar[0], render === "renderProducts" ? /id="productSearch"/ : /id="customerSearch"/);
      assert.match(toolbar[0], /class="search-icon"[^>]*aria-hidden="true"[^>]*><use href="resource-icons.svg#search"/);
      assert.ok(toolbar[0].indexOf(`id="${id}"`) < toolbar[0].indexOf(render === "renderProducts" ? 'id="productSearch"' : 'id="customerSearch"'));
      if (render === "renderProducts") {
        assert.ok(toolbar[0].indexOf('id="productSearch"') < toolbar[0].indexOf('id="scanSearchBarcode"'));
      }
    }
    if (render === "renderUtilities") {
      assert.doesNotMatch(getElement("topbarActions").innerHTML, /id="addExpenseBtn"/);
      assert.doesNotMatch(getElement("topbarActions").innerHTML, /id="addPurchaseBtn"/);
      getElement("addExpenseBtn").click();
      assert.equal(title, "Add expense");
    } else {
      assert.doesNotMatch(getElement("topbarActions").innerHTML, new RegExp(`id="${id}"`));
    }
    getElement(id).click();
    assert.equal(title, expected);
  }
  assert.doesNotMatch(getElement("topbarActions").innerHTML, /id="(?:import|export)DBBtn"/);
  assert.ok(container.innerHTML.indexOf('id="importDBBtn"') > container.innerHTML.indexOf("Total expenses"));
  assert.ok(container.innerHTML.indexOf('id="exportDBBtn"') > container.innerHTML.indexOf("Total expenses"));
  assert.ok(container.innerHTML.indexOf("Expense records") < container.innerHTML.indexOf("Total expenses"));
});

test("Expenses separates records into accessible tabs and keeps backup actions working", () => {
  const elements = {};
  const getElement = (id) => elements[id] ||= {
    innerHTML: "", attrs: {}, hidden: false,
    classList: { toggle() {} },
    addEventListener(type, handler) { this[type] = handler; },
    setAttribute(name, value) { this.attrs[name] = value; },
    focus() { this.focused = true; }
  };
  let exported = 0, importOpened = 0, imported;
  const context = vm.createContext({
    console, localStorage: { getItem() { return null; } },
    document: { addEventListener() {}, getElementById: getElement },
    exportDB() { exported++; }, importDB(file) { imported = file; }
  });
  for (const file of ["storage.js", "utilities.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", file), "utf8"), context);
  }
  context.testDB = context.validateDB(context.sampleDB());
  vm.runInContext("DB = testDB", context);
  vm.runInContext(`DB.expenses.push({ id: "expense-1", description: "Office rent", category: "Operations", date: "2026-03-10", amount: 100 });
  DB.transactions.push({
    id: "purchase-1", date: "2026-03-11", type: "Purchase", amount: 25,
    note: "Rice 5kg", productId: DB.products[0].id, quantity: 2
  }, {
    id: "return-1", date: "2026-03-12", type: "Return Purchase", amount: 5,
    note: "Returned stock"
  }, {
    id: "credit-1", date: "2026-03-13", type: "Purchase Credit", amount: 5,
    note: "Purchase credit"
  }, {
    id: "other-1", date: "2026-03-14", type: "Sale", amount: 5,
    note: "Unrelated sale"
  });`, context);
  const container = { innerHTML: "" };
  context.renderUtilities(container);
  const expensePanel = container.innerHTML.split('id="expensesPanel"')[1].split('id="purchasesPanel"')[0];
  const purchasePanel = container.innerHTML.split('id="purchasesPanel"')[1].split('class="section-header-actions"')[0];
  assert.match(expensePanel, /Office rent/);
  assert.doesNotMatch(expensePanel, /Rice 5kg/);
  assert.match(purchasePanel, /badge-green">Purchase<\/span>/);
  assert.match(purchasePanel, /Rice 5kg/);
  assert.match(purchasePanel, /Returned stock/);
  assert.match(purchasePanel, /Purchase credit/);
  assert.doesNotMatch(container.innerHTML, /Unrelated sale/);
  assert.doesNotMatch(purchasePanel, /Office rent/);
  assert.match(purchasePanel, /^ role="tabpanel" aria-labelledby="purchasesTab" tabindex="0" hidden>/);
  getElement("purchasesTab").click();
  assert.equal(getElement("expensesPanel").hidden, true);
  assert.equal(getElement("purchasesPanel").hidden, false);
  assert.equal(getElement("purchasesTab").attrs["aria-selected"], "true");
  assert.equal(getElement("expensesTab").tabIndex, -1);
  context.renderUtilities(container);
  assert.match(container.innerHTML, /id="purchasesTab" role="tab"[^>]*aria-selected="true"/);
  let prevented = false;
  getElement("purchasesTab").keydown({ key: "ArrowLeft", preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(getElement("expensesTab").focused, true);
  assert.equal(getElement("purchasesPanel").hidden, true);
  getElement("exportDBBtn").click();
  getElement("importDBFile").click = () => { importOpened++; };
  getElement("importDBBtn").click();
  const file = { name: "backup.json" };
  getElement("importDBFile").change({ target: { files: [file] } });
  assert.equal(exported, 1);
  assert.equal(importOpened, 1);
  assert.equal(imported, file);
});

test("invoice OCR extracts editable expense field values from recognized text", () => {
  const context = vm.createContext({
    console, localStorage: { getItem() { return null; } },
    document: { addEventListener() {} }
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/storage.js"), "utf8"), context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/utilities.js"), "utf8"), context);
  const result = context.parseInvoiceOCR(`NORTHWIND
Invoice Date: 2026-03-08
Description: Printer toner and paper
Category: Operations
Subtotal $1,100.00
Tax $88.00
Total Due $1,188.00`);
  assert.deepEqual(JSON.parse(JSON.stringify(result)), {
    date: "2026-03-08",
    description: "Printer toner and paper",
    category: "Operations",
    amount: 1188
  });
});

test("invoice image OCR opens the expense form with extracted values for review", async () => {
  const elements = {};
  const getElement = (id) => elements[id] ||= {
    innerHTML: "", files: [],
    addEventListener(type, handler) { this[type] = handler; }
  };
  const context = vm.createContext({
    console, localStorage: { getItem() { return null; } },
    document: { addEventListener() {}, getElementById: getElement },
    Tesseract: {
      async createWorker(language) {
        assert.equal(language, "eng");
        return {
          async recognize() {
            return { data: { text: "Vendor: Northwind\nDate: 2026-03-08\nDescription: Printer toner\nTotal: $25.00" } };
          },
          async terminate() {}
        };
      }
    },
    uiTranslate: (key, values = {}) => key.replace("{{error}}", values.error || ""),
    toast() {}, closeModal() {}, exportDB() {}, importDB() {}
  });
  for (const file of ["storage.js", "utilities.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", file), "utf8"), context);
  }
  const opened = [];
  context.openModal = (title, body) => opened.push({ title, body });
  context.closeModal = () => {};
  context.toast = () => {};
  context.renderUtilities({ innerHTML: "" });
  getElement("scanInvoiceBtn").click();
  getElement("invoiceImage").files = [{ type: "image/png" }];
  await getElement("invoiceImage").change();
  assert.equal(opened.length, 2, getElement("invoiceScanStatus").textContent);
  assert.equal(opened.at(-1).title, "Add expense");
  assert.match(opened.at(-1).body, /name="description" value="Printer toner"/);
  assert.match(opened.at(-1).body, /name="date" type="date" value="2026-03-08"/);
  assert.match(opened.at(-1).body, /name="amount"[^>]*value="25"/);
});

test("purchase form adds and removes lines and recalculates pack totals", () => {
  const elements = {};
  const getElement = (id) => elements[id] ||= {
    innerHTML: "", textContent: "",
    addEventListener(type, handler) { this[type] = handler; }
  };
  const rows = [];
  function makeRow(productId, quantity = "1", packSize = "1", unitPrice = "18") {
    const fields = {
      productId: { value: productId }, quantity: { value: quantity },
      packSize: { value: packSize }, unitPrice: { value: unitPrice }
    };
    const output = { textContent: "" };
    return {
      fields, output,
      querySelector(selector) { return selector === "output" ? output : fields[selector.match(/name="(\w+)"/)[1]]; },
      remove() { rows.splice(rows.indexOf(this), 1); }
    };
  }
  const itemTable = getElement("purchaseItems");
  itemTable.querySelectorAll = () => rows;
  itemTable.insertAdjacentHTML = () => rows.push(makeRow(context.testDB.products[0].id));
  getElement("purchaseForm").reportValidity = () => true;
  let failSave = false;
  let notification = "";
  const context = vm.createContext({
    console: { error() {} },
    localStorage: { getItem() { return null; }, setItem() { if (failSave) throw new Error("storage unavailable"); } },
    document: { addEventListener() {}, getElementById: getElement },
    FormData: class {
      *[Symbol.iterator]() { yield ["invoiceNumber", "INV-100"]; yield ["date", "2026-03-10"]; yield ["location", "Warehouse"]; }
    },
    exportDB() {}, importDB() {}
  });
  for (const file of ["storage.js", "utilities.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", file), "utf8"), context);
  }
  context.testDB = context.validateDB(context.sampleDB());
  vm.runInContext("DB = testDB", context);
  let destination;
  let purchaseFormHTML = "";
  context.openModal = (title, body) => { purchaseFormHTML = body; };
  context.closeModal = () => {};
  context.toast = (message) => { notification = message; };
  context.navigate = (tab) => { destination = tab; };
  rows.push(makeRow(context.testDB.products[0].id, "2", "6", "12.50"));
  context.renderUtilities({ innerHTML: "" });
  getElement("addPurchaseBtn").click();
  assert.match(purchaseFormHTML, /name="location" required/);
  assert.match(purchaseFormHTML, /data-i18n="Receiving location"/);
  assert.equal(getElement("purchaseTotal").textContent, "$25.00");
  getElement("addPurchaseItem").click();
  assert.equal(getElement("purchaseTotal").textContent, "$43.00");
  rows[1].fields.quantity.value = "3";
  rows[1].fields.packSize.value = "4";
  rows[1].fields.unitPrice.value = "2";
  itemTable.input();
  assert.equal(getElement("purchaseTotal").textContent, "$31.00");
  const button = { closest: () => rows[1] };
  itemTable.click({ target: { closest: () => button } });
  assert.equal(getElement("purchaseTotal").textContent, "$25.00");
  failSave = true;
  getElement("savePurchaseBtn").click();
  assert.match(notification, /storage unavailable/);
  assert.equal(vm.runInContext("DB.products[0].stock", context), 42);
  assert.equal(vm.runInContext("DB.transactions.length", context), 0);
  assert.equal(destination, undefined);
  failSave = false;
  getElement("savePurchaseBtn").click();
  assert.equal(destination, "Expenses");
  assert.equal(vm.runInContext("DB.products[0].stock", context), 54);
  assert.equal(vm.runInContext("DB.products[0].stockByLocation.Warehouse", context), 12);
  assert.equal(vm.runInContext("DB.transactions[0].amount", context), 25);
});
