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
    ["renderInvoices", "Invoices", "addInvoiceBtn", "invoice", "Create Invoice"],
    ["renderCreditNotes", "Credit notes", "addCreditBtn", "credit", "Create Credit Note"]
  ]) {
    getElement("topbarActions").innerHTML = "";
    context[render](container);
    const header = container.innerHTML.match(/<div class="section-header-actions">([\s\S]*?)<\/div>/);
    assert.ok(header);
    assert.match(header[1], new RegExp(`<button[^>]*id="${id}"[^>]*data-i18n="${label}">${label}</button><h2[^>]*>${heading}</h2>`));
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

test("invoice and credit note row actions open the correct saved record", () => {
  const context = vm.createContext({
    console, localStorage: { getItem() { return null; } },
    document: { addEventListener() {}, getElementById() { return { addEventListener() {} }; } }
  });
  for (const file of ["storage.js", "invoices.js", "creditnotes.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", file), "utf8"), context);
  }
  vm.runInContext(`DB = validateDB(sampleDB());
    DB.invoices[0].customer = "<Customer>";
    DB.creditNotes = [
      {id:"legacy", number:"OLD", customer:"Customer", date:"2026-01-01", amount:4, reason:""},
      {id:"new", number:"NEW", customer:"Customer", date:"2026-01-01", amount:10, reason:"",
        items:[{name:"Service", qty:1, price:10}], discountRate:0, taxRate:0}
    ];`, context);
  const invoiceId = vm.runInContext("DB.invoices[0].id", context);
  const button = (dataset) => ({ dataset, addEventListener(type, handler) { this[type] = handler; } });
  const invoiceView = button({ viewInvoice: invoiceId }), invoicePrint = button({ printInvoice: invoiceId });
  const creditView = button({ creditDetails: "new" }), creditPrint = button({ printCredit: "new" }), legacyPrint = button({ printCredit: "legacy" });
  const buttons = {
    "[data-view-invoice]": [invoiceView], "[data-print-invoice]": [invoicePrint],
    "[data-credit-details]": [creditView], "[data-print-credit]": [creditPrint, legacyPrint]
  };
  const container = { innerHTML: "", querySelectorAll: (selector) => buttons[selector] || [], querySelector() { return null; } };
  let modal, printed;
  context.openModal = (title, body) => { modal = { title, body }; };
  context.printDocument = (type, id) => { printed = { type, id }; };
  context.printCreditDocument = (note, totals) => { printed = { note, totals }; };
  context.renderInvoices(container);
  assert.match(container.innerHTML, /data-view-invoice=.*data-i18n="View"/);
  invoiceView.click();
  assert.equal(modal.title, "INV-1001");
  assert.match(modal.body, /&lt;Customer&gt;/);
  assert.match(modal.body, /Rice 5kg/);
  assert.match(modal.body, /\$96\.00/);
  invoicePrint.click();
  assert.equal(printed.id, invoiceId);
  context.renderCreditNotes(container);
  assert.match(container.innerHTML, /data-print-credit="legacy"/);
  assert.doesNotMatch(container.innerHTML, /data-credit-details="legacy"/);
  creditView.click();
  assert.equal(modal.title, "NEW");
  creditPrint.click();
  assert.equal(printed.note.id, "new");
  assert.equal(printed.totals.total, 10);
  legacyPrint.click();
  assert.equal(printed.note.id, "legacy");
  assert.equal(printed.totals, null);
});

test("only draft invoice and credit note rows offer edit actions", () => {
  const context = vm.createContext({
    console, localStorage: { getItem() { return null; } },
    document: { addEventListener() {}, getElementById() { return { addEventListener() {} }; } }
  });
  for (const file of ["storage.js", "invoices.js", "creditnotes.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", file), "utf8"), context);
  }
  vm.runInContext(`DB = validateDB(sampleDB());
    DB.invoices.push({...DB.invoices[0], id:"draft-invoice", number:"DRAFT", status:"Draft"});
    DB.creditNotes = [
      {id:"draft-credit", number:"CN-D", customer:"Customer", date:"2026-01-01", amount:10, reason:"",
        status:"Draft", items:[{name:"Service", qty:1, price:10}], discountRate:0, taxRate:0},
      {id:"issued-credit", number:"CN-I", customer:"Customer", date:"2026-01-01", amount:10, reason:"",
        items:[{name:"Service", qty:1, price:10}], discountRate:0, taxRate:0}
    ];`, context);
  const button = (dataset) => ({ dataset, addEventListener(type, handler) { this[type] = handler; } });
  const invoiceEdit = button({ editInvoice: "draft-invoice" }), creditEdit = button({ editCredit: "draft-credit" });
  const container = { innerHTML: "", querySelector() { return null; }, querySelectorAll(selector) {
    return selector === "[data-edit-invoice]" ? [invoiceEdit] : selector === "[data-edit-credit]" ? [creditEdit] : [];
  } };
  let edited;
  context.editInvoice = (id) => { edited = id; };
  context.editCreditNote = (id) => { edited = id; };
  context.renderInvoices(container);
  assert.match(container.innerHTML, /data-edit-invoice="draft-invoice"/);
  assert.equal((container.innerHTML.match(/data-edit-invoice=/g) || []).length, 1);
  invoiceEdit.click();
  assert.equal(edited, "draft-invoice");
  context.renderCreditNotes(container);
  assert.match(container.innerHTML, /data-edit-credit="draft-credit"/);
  assert.doesNotMatch(container.innerHTML, /data-edit-credit="issued-credit"/);
  creditEdit.click();
  assert.equal(edited, "draft-credit");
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
    ["renderPurchases", "Purchase records", "addPurchaseBtn", "Record purchase"],
    ["renderUtilities", "Expense records", "addExpenseBtn", "Add expense"]
  ]) {
    getElement("topbarActions").innerHTML = "";
    context[render](container);
    const toolbar = container.innerHTML.match(/<div class="search-toolbar">[\s\S]*?<div class="table-wrap">/);
    if (render === "renderPurchases") {
      assert.match(container.innerHTML, /<div class="panel-header section-header purchase-header"><h2 data-i18n="Purchase records">Purchase records<\/h2>\s*<button class="btn" id="addPurchaseBtn"[^>]*><span aria-hidden="true">\+<\/span><span data-i18n="Record purchase">Record purchase<\/span><\/button>\s*<\/div>/);
    } else if (render === "renderUtilities") {
      const header = container.innerHTML.match(/<div class="panel-header section-header expense-header">[\s\S]*?<\/div>/);
      assert.ok(header, heading);
      assert.match(header[0], new RegExp(`id="${id}"`));
      assert.doesNotMatch(header[0], /id="scanInvoiceBtn"/);
      assert.doesNotMatch(header[0], /id="addPurchaseBtn"/);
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
    assert.doesNotMatch(getElement("topbarActions").innerHTML, new RegExp(`id="${id}"`));
    getElement(id).click();
    assert.equal(title, expected);
  }
  assert.doesNotMatch(getElement("topbarActions").innerHTML, /id="(?:import|export)DBBtn"/);
  assert.ok(container.innerHTML.indexOf('id="importDBBtn"') < container.innerHTML.indexOf("Total expenses"));
  assert.ok(container.innerHTML.indexOf('id="exportFullBackupBtn"') < container.innerHTML.indexOf("Total expenses"));
  assert.match(container.innerHTML, /id="importDBBtn"[^>]*aria-label="Import backup"[^>]*><svg/);
  assert.match(container.innerHTML, /id="exportFullBackupBtn"[^>]*aria-label="Export backup"[^>]*><svg/);
  assert.doesNotMatch(container.innerHTML, />Import expenses<|>Export expenses<|id="exportDBBtn"/);
  assert.ok(container.innerHTML.indexOf("Expense records") < container.innerHTML.indexOf("Total expenses"));
});

test("expenses group by month and day without losing unusual dates", () => {
  const elements = {};
  const context = vm.createContext({
    console, localStorage: { getItem() { return null; } },
    document: { addEventListener() {}, getElementById(id) {
      return elements[id] ||= { addEventListener(type, handler) { this[type] = handler; } };
    } },
    exportDB() {}, importDB() {}
  });
  for (const file of ["storage.js", "utilities.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", file), "utf8"), context);
  }
  vm.runInContext(`DB.expenses = [
    {id:"1", date:"2026-03-10", description:"Rent", category:"Operations", amount:10},
    {id:"2", date:"2026-03-10", description:"Power", category:"Utilities", amount:5},
    {id:"3", date:"2026-03-01", description:"Office", category:"Other", amount:8},
    {id:"4", date:"2025-03-01", description:"Old", category:"Other", amount:7},
    {id:"5", date:"<unknown>", description:"Legacy", category:"Other", amount:2}
  ]`, context);
  const container = { innerHTML: "" };
  context.renderUtilities(container);
  const html = container.innerHTML;
  assert.ok(html.indexOf("March 2026") < html.indexOf("March 2025"));
  assert.match(html, /March 2026<\/span><strong>\$23\.00<\/strong>/);
  assert.match(html, /3\/10\/2026<\/span><strong>\$15\.00<\/strong>/);
  assert.match(html, /3\/1\/2026<\/span><strong>\$8\.00<\/strong>/);
  assert.match(html, /Other dates<\/span><strong>\$2\.00<\/strong>/);
  assert.match(html, /&lt;unknown&gt;/);
  assert.match(html, /Rent/);
  assert.match(html, /Power/);
  assert.match(html, /Legacy/);
  assert.match(html, /Total expenses<\/div><div class="card-value negative">\$32\.00/);
});

test("Expenses and Purchases show separate records and Expenses keeps backup actions working", () => {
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
    exportDB() { exported++; }, importDB(file) { imported = file; },
    confirm() { return true; }, uiTranslate(value) { return value; }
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
  const expensePanel = container.innerHTML;
  assert.match(expensePanel, /Office rent/);
  assert.doesNotMatch(expensePanel, /Rice 5kg/);
  assert.doesNotMatch(expensePanel, /purchasesTab|addPurchaseBtn/);
  context.renderPurchases(container);
  const purchasePanel = container.innerHTML;
  assert.match(purchasePanel, /badge-green">Purchase<\/span>/);
  assert.match(purchasePanel, /Rice 5kg/);
  assert.match(purchasePanel, /Returned stock/);
  assert.match(purchasePanel, /Purchase credit/);
  assert.doesNotMatch(container.innerHTML, /Unrelated sale/);
  assert.doesNotMatch(purchasePanel, /Office rent/);
  context.renderUtilities(container);
  getElement("exportFullBackupBtn").click();
  getElement("importDBFile").click = () => { importOpened++; };
  getElement("importDBBtn").click();
  const file = { name: "backup.json" };
  const input = { files: [file], value: "backup.json" };
  getElement("importDBFile").change({ target: input });
  assert.equal(exported, 1);
  assert.equal(importOpened, 1);
  assert.equal(imported, file);
  assert.equal(input.value, "");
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

test("purchase form adds and removes lines and recalculates pack totals", () => {
  const elements = {};
  const getElement = (id) => elements[id] ||= {
    innerHTML: "", textContent: "", value: id === "purchaseLocation" ? "Store" : "", attrs: {},
    setAttribute(name, value) { this.attrs[name] = value; },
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
      *[Symbol.iterator]() { yield ["invoiceNumber", "INV-100"]; yield ["date", "2026-03-10"]; yield ["location", getElement("purchaseLocation").value]; yield ["vendor", " Northwind "]; }
    },
    exportDB() {}, importDB() {}, uiTranslate: (value) => value
  });
  for (const file of ["storage.js", "utilities.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", file), "utf8"), context);
  }
  context.testDB = context.validateDB(context.sampleDB());
  context.testDB.products[0].supplier = "  NORTHWIND & Co ";
  context.testDB.products[1].supplier = "Northwind & Co";
  vm.runInContext("DB = testDB", context);
  let destination;
  let purchaseFormHTML = "";
  context.openModal = (title, body) => { purchaseFormHTML = body; };
  context.closeModal = () => {};
  context.toast = (message) => { notification = message; };
  context.navigate = (tab) => { destination = tab; };
  rows.push(makeRow(context.testDB.products[0].id, "2", "6", "12.50"));
  context.renderPurchases({ innerHTML: "" });
  getElement("addPurchaseBtn").click();
  assert.match(purchaseFormHTML, /id="purchaseLocation" name="location" value="Store"/);
  assert.match(purchaseFormHTML, /data-i18n="Receiving location"/);
  assert.match(purchaseFormHTML, /class="purchase-reference-row"[\s\S]*?id="purchaseInvoiceNumber"[\s\S]*?id="purchaseVendor" name="vendor" list="purchaseVendors"[\s\S]*?id="purchaseLocation"[\s\S]*?id="purchaseLocationToggle"[\s\S]*?id="purchaseTotal"[\s\S]*?id="purchaseDate"[^>]*required><\/div>\s*<\/form>/);
  getElement("purchaseLocationToggle").click();
  assert.equal(getElement("purchaseLocation").value, "Warehouse");
  assert.equal(getElement("purchaseLocationToggle").attrs["aria-checked"], "true");
  assert.equal(getElement("purchaseLocationValue").textContent, "Warehouse");
  getElement("purchaseLocationToggle").click();
  assert.equal(getElement("purchaseLocation").value, "Store");
  assert.equal(getElement("purchaseLocationToggle").attrs["aria-checked"], "false");
  getElement("purchaseLocationToggle").click();
  assert.match(purchaseFormHTML, /<datalist id="purchaseVendors"><option value="Northwind &amp; Co">/);
  assert.match(purchaseFormHTML, /class="document-scan-input"><input id="purchaseInvoiceNumber"[^>]*>\s*<button[^>]*id="scanPurchaseInvoiceBtn"[^>]*aria-label="Scan invoice"[^>]*><svg[^>]*><use href="resource-icons.svg\?v=document-scan-1#scan"/);
  assert.equal((purchaseFormHTML.match(/class="document-scan-button"/g) || []).length, 2);
  assert.match(purchaseFormHTML, /name="barcode"[^>]*><button[^>]*data-scan-purchase-barcode/);
  assert.match(purchaseFormHTML, /<th data-i18n="Barcode">Barcode<\/th><th data-i18n="Product">Product<\/th>/);
  assert.match(purchaseFormHTML, /name="barcode"[^>]*value=/);
  assert.match(purchaseFormHTML, /data-remove-purchase-item/);
  assert.doesNotMatch(purchaseFormHTML, /<p class="muted" data-i18n="Invoice OCR/);
  assert.equal(getElement("purchaseTotal").textContent, "$25.00");
  getElement("addPurchaseItem").click();
  assert.equal(getElement("purchaseTotal").textContent, "$43.00");
  rows[1].fields.quantity.value = "3";
  rows[1].fields.packSize.value = "4";
  rows[1].fields.unitPrice.value = "2";
  itemTable.input({ target: { name: "quantity" } });
  assert.equal(getElement("purchaseTotal").textContent, "$31.00");
  const button = { closest: () => rows[1] };
  itemTable.click({ target: { closest: (selector) => selector === "[data-remove-purchase-item]" ? button : null } });
  assert.equal(getElement("purchaseTotal").textContent, "$25.00");
  failSave = true;
  getElement("savePurchaseBtn").click();
  assert.match(notification, /storage unavailable/);
  assert.equal(vm.runInContext("DB.products[0].stock", context), 42);
  assert.equal(vm.runInContext("DB.transactions.length", context), 0);
  assert.equal(destination, undefined);
  failSave = false;
  getElement("savePurchaseBtn").click();
  assert.equal(destination, "purchases");
  assert.equal(vm.runInContext("DB.products[0].stock", context), 54);
  assert.equal(vm.runInContext("DB.products[0].stockByLocation.Warehouse", context), 12);
  assert.equal(vm.runInContext("DB.transactions[0].amount", context), 25);
  assert.equal(vm.runInContext("DB.transactions[0].vendor", context), "Northwind");
});

test("purchase barcode entry selects unique products and Enter adds only valid lines", () => {
  const elements = {};
  const getElement = (id) => elements[id] ||= {
    value: "", innerHTML: "", textContent: "",
    addEventListener(type, handler) { this[type] = handler; }
  };
  const rows = [];
  function makeRow() {
    const product = context.testDB.products[0];
    const field = (name, value) => ({
      name, value, tagName: "INPUT", type: "text", validationMessage: "",
      setCustomValidity(message) { this.validationMessage = message; },
      reportValidity() { return !this.validationMessage; },
      closest() { return row; }, focus() { this.focused = true; }
    });
    const fields = {
      barcode: field("barcode", product.barcode), productId: field("productId", product.id),
      quantity: field("quantity", "1"), packSize: field("packSize", "1"), unitPrice: field("unitPrice", "5")
    };
    const output = {};
    const row = {
      fields, querySelector(selector) { return selector === "output" ? output : fields[selector.match(/name="(\w+)"/)[1]]; },
      querySelectorAll() { return Object.values(fields); },
      remove() { rows.splice(rows.indexOf(this), 1); },
      get nextElementSibling() { return rows[rows.indexOf(this) + 1]; },
      get previousElementSibling() { return rows[rows.indexOf(this) - 1]; }
    };
    return row;
  }
  const items = getElement("purchaseItems");
  items.querySelectorAll = () => rows;
  items.insertAdjacentHTML = () => { rows.push(makeRow()); };
  Object.defineProperty(items, "lastElementChild", { get() { return rows.at(-1); } });
  const context = vm.createContext({
    console, localStorage: { getItem() { return null; } },
    document: { addEventListener() {}, getElementById: getElement },
    uiTranslate: (value) => value
  });
  let scanned, scannerOpened = 0;
  context.setupProductBarcodeScanner = (_form, _search, callback) => { scanned = callback; };
  getElement("purchaseForm").querySelector = () => ({ click() { scannerOpened++; } });
  for (const file of ["storage.js", "utilities.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", file), "utf8"), context);
  }
  context.testDB = context.validateDB(context.sampleDB());
  context.testDB.products[0].barcode = "111";
  context.testDB.products[1].barcode = "222";
  context.testDB.products[1].packSize = 12;
  context.testDB.products[1].boxCost = 30;
  vm.runInContext("DB = testDB", context);
  context.openModal = () => {};
  context.toast = () => {};
  rows.push(makeRow());
  context.renderPurchases({ innerHTML: "" });
  getElement("addPurchaseBtn").click();
  const row = rows[0], barcode = row.fields.barcode;
  row.isConnected = true;
  items.click({ target: { closest(selector) {
    return selector === "[data-scan-purchase-barcode]" ? { closest() { return row; } } : null;
  } } });
  assert.equal(scannerOpened, 1);
  scanned("222");
  assert.equal(row.fields.productId.value, context.testDB.products[1].id);
  assert.equal(barcode.value, "222");
  assert.equal(barcode.focused, true);
  row.fields.productId.value = context.testDB.products[0].id;
  items.change({ target: row.fields.productId });
  barcode.value = "222";
  items.input({ target: barcode });
  assert.match(barcode.validationMessage, /matching/);
  items.change({ target: barcode });
  assert.equal(row.fields.productId.value, context.testDB.products[1].id);
  assert.equal(row.fields.packSize.value, "12");
  assert.equal(row.fields.unitPrice.value, "30");
  assert.equal(barcode.validationMessage, "");
  row.fields.productId.value = context.testDB.products[0].id;
  items.change({ target: row.fields.productId });
  assert.equal(barcode.value, "111");
  barcode.value = "unknown";
  items.input({ target: barcode });
  const enter = (target) => {
    const event = { target, key: "Enter", preventDefault() { this.defaultPrevented = true; } };
    getElement("purchaseForm").keydown(event);
    return event;
  };
  assert.equal(enter(barcode).defaultPrevented, true);
  assert.match(barcode.validationMessage, /No product/);
  assert.equal(rows.length, 1);
  context.testDB.products.push({ ...context.testDB.products[1], id: "duplicate", barcode: "222" });
  barcode.value = "222";
  enter(barcode);
  assert.match(barcode.validationMessage, /Multiple products/);
  assert.equal(rows.length, 1);
  context.testDB.products.pop();
  enter(barcode);
  assert.equal(rows.length, 2);
  assert.equal(row.fields.productId.value, context.testDB.products[1].id);
  assert.equal(rows[1].fields.barcode.focused, true);
  const removed = rows[1];
  items.click({ target: { closest(selector) { return selector === "[data-remove-purchase-item]" ? { closest() { return removed; } } : null; } } });
  assert.equal(rows.length, 1);
  assert.equal(row.fields.barcode.focused, true);
});

function purchaseScanHarness(recognize) {
  const elements = {};
  const getElement = (id) => elements[id] ||= {
    value: "", files: [], textContent: "",
    addEventListener(type, handler) { this[type] = handler; }
  };
  let closed = false, terminated = 0, opened = 0;
  getElement("modalBackdrop").classList = { contains: () => closed };
  getElement("purchaseItems").querySelectorAll = () => [];
  const context = vm.createContext({
    console: { error() {} },
    localStorage: { getItem() { return null; } },
    document: { addEventListener() {}, getElementById: getElement },
    uiTranslate: (key, values = {}) => key.replace("{{error}}", values.error || "")
  });
  for (const file of ["storage.js", "utilities.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", file), "utf8"), context);
  }
  context.testDB = context.validateDB(context.sampleDB());
  vm.runInContext("DB = testDB", context);
  context.openModal = (_title, body) => {
    opened++;
    assert.match(body, /class="document-scan-input"><input id="purchaseInvoiceNumber"[^>]*>\s*<button[^>]*id="scanPurchaseInvoiceBtn"/);
    getElement("purchaseDate").value = body.match(/id="purchaseDate"[^>]*value="([^"]+)"/)[1];
  };
  context.toast = () => {};
  context.loadInvoiceOCR = async () => ({
    createWorker: async () => ({
      recognize,
      async terminate() { terminated++; }
    })
  });
  context.renderPurchases({ innerHTML: "" });
  getElement("addPurchaseBtn").click();
  getElement("purchaseInvoiceImage").files = [{ type: "image/png" }];
  return {
    elements, context, getElement,
    close() { closed = true; },
    terminated: () => terminated,
    opened: () => opened
  };
}

test("purchase scan fills editable invoice number and date without replacing purchase form", async () => {
  const app = purchaseScanHarness(async () => ({
    data: { text: "Invoice Number: INV-123\nInvoice Date: 2026-03-08\nTotal: 50" }
  }));
  await app.getElement("purchaseInvoiceImage").change();
  assert.equal(app.getElement("purchaseInvoiceNumber").value, "INV-123");
  assert.equal(app.getElement("purchaseDate").value, "2026-03-08");
  assert.match(app.getElement("purchaseScanStatus").textContent, /Enter product items manually/);
  assert.equal(app.opened(), 1);
  assert.equal(app.terminated(), 1);
  assert.equal(app.getElement("scanPurchaseInvoiceBtn").disabled, false);
  assert.equal(app.context.parsePurchaseInvoiceOCR("Invoice No. #ABC-9\nDate: 2026-02-31").date, "");
  assert.equal(app.context.parsePurchaseInvoiceOCR("Due Date: 2026-05-01").date, "");
});

test("purchase scan preserves edits made while scanning and ignores results after closing", async () => {
  let resolve;
  const app = purchaseScanHarness(() => new Promise((done) => { resolve = done; }));
  const pending = app.getElement("purchaseInvoiceImage").change();
  await new Promise(setImmediate);
  app.getElement("purchaseInvoiceNumber").value = "MANUAL-1";
  app.getElement("purchaseDate").value = "2026-04-04";
  app.getElement("purchaseDate").input();
  resolve({ data: { text: "Invoice No: OCR-1\nDate: 2026-03-08" } });
  await pending;
  assert.equal(app.getElement("purchaseInvoiceNumber").value, "MANUAL-1");
  assert.equal(app.getElement("purchaseDate").value, "2026-04-04");
  const later = app.getElement("purchaseInvoiceImage").change();
  await new Promise(setImmediate);
  app.getElement("purchaseInvoiceNumber").value = "";
  app.close();
  resolve({ data: { text: "Invoice No: OCR-2\nDate: 2026-03-08" } });
  await later;
  assert.equal(app.getElement("purchaseInvoiceNumber").value, "");
  assert.equal(app.terminated(), 2);
});

test("purchase scan reports errors and keeps manual entry available", async () => {
  const app = purchaseScanHarness(async () => { throw new Error("OCR unavailable"); });
  await app.getElement("purchaseInvoiceImage").change();
  assert.match(app.getElement("purchaseScanStatus").textContent, /OCR unavailable/);
  assert.equal(app.getElement("scanPurchaseInvoiceBtn").disabled, false);
  assert.equal(app.terminated(), 1);
  app.getElement("purchaseInvoiceImage").files = [{ type: "application/pdf" }];
  await app.getElement("purchaseInvoiceImage").change();
  assert.equal(app.getElement("purchaseScanStatus").textContent, "Choose an invoice image.");
});
