const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function createContext() {
  const context = vm.createContext({
    console, document: { addEventListener() {} },
    localStorage: { getItem() { return null; }, setItem() {} }
  });
  for (const file of ["storage.js", "accounts.js", "invoices.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", file), "utf8"), context);
  }
  return context;
}

test("customer row context menu opens the requested action for the selected customer", () => {
  const documentHandlers = {};
  const on = (element) => Object.assign(element, { addEventListener(type, handler) { this[type] = handler; } });
  const firstItem = { focus() { this.focused = true; } };
  const menu = on({ dataset: {}, style: {}, hidden: true, offsetWidth: 180, offsetHeight: 120,
    querySelector() { return firstItem; } });
  const row = on({ dataset: { customerId: "CUS-2" }, getBoundingClientRect() { return { left: 10, bottom: 20 }; } });
  const button = on({ dataset: { customerMenu: "CUS-2" }, getBoundingClientRect() { return { left: 30, bottom: 40 }; },
    focus() { this.focused = true; } });
  const invoiceCustomer = { value: "", dispatchEvent(event) { this.changed = event.type; } };
  const creditCustomer = { value: "" };
  const search = on({});
  const add = on({});
  const printButton = { hidden: true };
  const printClasses = new Set();
  let printed = 0;
  const elements = { customerContextMenu: menu, addCustomerBtn: add, invoiceCustomer, creditCustomer, modalPrint: printButton };
  const document = {
    addEventListener(type, handler) { documentHandlers[type] = handler; },
    getElementById(id) { return elements[id]; },
    querySelectorAll() { return [button]; },
    body: { classList: { add(value) { printClasses.add(value); }, remove(value) { printClasses.delete(value); } } }
  };
  const context = vm.createContext({ console, document, window: { innerWidth: 300, innerHeight: 200,
    print() { assert.equal(printClasses.has("printing-daily-statement"), true); printed++; } },
    Event: class { constructor(type) { this.type = type; } },
    localStorage: { getItem() { return null; } } });
  for (const file of ["storage.js", "accounts.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", file), "utf8"), context);
  }
  vm.runInContext('DB.customers[1].id = "CUS-2"', context);
  const calls = [];
  context.navigate = (tab) => calls.push(tab);
  context.editInvoice = () => calls.push("new invoice");
  context.editCreditNote = () => calls.push("new return");
  let modal;
  context.openModal = (title, body) => { modal = { title, body }; };
  const container = { innerHTML: "", querySelector() { return search; }, querySelectorAll(selector) {
    return selector === "[data-customer-id]" ? [row] : selector === "[data-customer-menu]" ? [button] : [];
  } };
  context.renderAccounts(container);
  const actionButtons = container.innerHTML.match(/<div class="customer-actions">([\s\S]*?)<\/div>/)[1];
  assert.deepEqual([...actionButtons.matchAll(/(?:data-i18n-aria-label|data-i18n)="([^"]+)"/g)].map((match) => match[1]), ["Edit", "Actions", "Delete"]);
  assert.match(container.innerHTML, /data-customer-action="statement" data-i18n="Statement"/);
  const open = () => row.contextmenu({ preventDefault() {}, clientX: 290, clientY: 190 });
  const select = (action) => menu.click({ target: { closest() { return { dataset: { customerAction: action } }; } } });
  open();
  assert.equal(menu.dataset.customerId, "CUS-2");
  assert.equal(menu.style.left, "120px");
  assert.equal(menu.style.top, "80px");
  assert.equal(firstItem.focused, true);
  select("invoice");
  assert.deepEqual(calls, ["invoices", "new invoice"]);
  assert.equal(invoiceCustomer.value, "City Corner");
  assert.equal(invoiceCustomer.changed, "change");
  assert.equal(menu.hidden, true);
  button.click();
  select("statement");
  assert.equal(modal.title, "Daily statement");
  assert.match(modal.body, /City Corner/);
  assert.doesNotMatch(modal.body, /Green Market/);
  assert.equal(printButton.hidden, false);
  printButton.onclick();
  assert.equal(printed, 1);
  assert.equal(printClasses.size, 0);
  let printError;
  context.console = { error() {} };
  context.toast = (message) => { printError = message; };
  context.window.print = () => { throw new Error("printer unavailable"); };
  printButton.onclick();
  assert.equal(printError, "Could not print daily statement.");
  assert.equal(printClasses.size, 0);
  assert.equal(menu.hidden, true);
  button.click();
  select("return");
  assert.deepEqual(calls.slice(-2), ["creditnotes", "new return"]);
  assert.equal(creditCustomer.value, "City Corner");
  open();
  select("receipt");
  assert.equal(calls.at(-1), "paymentreceipts");
  open();
  documentHandlers.keydown({ key: "Escape" });
  assert.equal(menu.hidden, true);
  assert.equal(button.focused, true);
  open();
  documentHandlers.click({ target: { closest() { return null; } } });
  assert.equal(menu.hidden, true);
});

test("customer credit settings survive backups and old records remain unconfigured", () => {
  const context = createContext();
  const db = context.sampleDB();
  Object.assign(db.customers[0], { customerType: "Wholesale", creditLimit: 125.5, allowCredit: true, location: "Downtown", commercialBroadcast: "CB-123", financialNumber: "FIN-42" });
  const restored = context.validateDB(JSON.parse(JSON.stringify(context.validateDB(db))));
  assert.equal(restored.customers[0].customerType, "Wholesale");
  assert.equal(restored.customers[0].creditLimit, 125.5);
  assert.equal(restored.customers[0].allowCredit, true);
  assert.equal(restored.customers[0].location, "Downtown");
  assert.equal(restored.customers[0].commercialBroadcast, "CB-123");
  assert.equal(restored.customers[0].financialNumber, "FIN-42");
  assert.equal(restored.customers[1].location, "");
  assert.equal(restored.customers[1].commercialBroadcast, "");
  assert.equal(restored.customers[1].financialNumber, "");
  assert.equal(restored.customers[1].creditLimit, null);
  assert.equal(restored.customers[1].allowCredit, null);
  assert.equal(restored.customers[1].email, db.customers[1].email);
  for (const [field, value] of [["customerType", "Other"], ["allowCredit", "yes"], ["creditLimit", -1], ["creditLimit", 0.001], ["commercialBroadcast", 123], ["financialNumber", "x".repeat(201)]]) {
    const invalid = context.sampleDB();
    invalid.customers[0][field] = value;
    assert.throws(() => context.validateDB(invalid), /Invalid/);
  }
});

test("customer form saves and edits contact, credit and business details", () => {
  const context = createContext();
  context.setupCustomerBusinessScan = () => {};
  let modalBody;
  let persisted;
  const add = { addEventListener(type, handler) { this[type] = handler; } };
  const save = { addEventListener(type, handler) { this[type] = handler; } };
  const edit = { dataset: {}, addEventListener(type, handler) { this[type] = handler; } };
  const nameInput = { value: "", addEventListener(type, handler) { this[type] = handler; } };
  const results = { addEventListener(type, handler) { this[type] = handler; } };
  const form = {
    data: { name: " New Customer ", phone: " 555-1234 ", location: " Downtown ", email: " new@example.com ", customerType: "Wholesale", creditLimit: "125.50", commercialBroadcast: " CB-123 ", financialNumber: " FIN-42 " },
    elements: { allowCredit: { checked: true } },
    reportValidity() { return true; }, addEventListener(type, handler) { this[type] = handler; }
  };
  context.FormData = class { constructor(element) { return Object.entries(element.data); } };
  context.document.getElementById = (id) => ({ customerForm: form, addCustomerBtn: add, customerName: nameInput, customerNameResults: results, saveCustomerBtn: save, customerContextMenu: { addEventListener() {} } })[id];
  context.localStorage.setItem = (key, value) => { persisted = JSON.parse(value); };
  context.openModal = (title, body) => { modalBody = body; };
  context.closeModal = context.navigate = context.toast = () => {};
  const search = { addEventListener() {} };
  const container = {
    innerHTML: "",
    querySelector() { return search; },
    querySelectorAll(selector) { return selector === "[data-edit-customer]" && edit.dataset.editCustomer ? [edit] : []; }
  };
  context.renderAccounts(container);
  add.click();
  assert.match(modalBody, /name="email"/);
  assert.match(modalBody, /id="customerBusinessHeading"[\s\S]*name="commercialBroadcast"[\s\S]*name="financialNumber"/);
  for (const [field, button] of [["customerCommercialBroadcast", "scanCommercialBroadcast"], ["customerFinancialNumber", "scanFinancialNumber"]]) {
    assert.match(modalBody, new RegExp(`class="document-scan-input"><input id="${field}"[^>]*>\\s*<button[^>]*id="${button}"[^>]*aria-label="Scan [^"]+"[^>]*><svg[^>]*><use href="resource-icons.svg\\?v=document-scan-1#scan"`));
  }
  assert.equal((modalBody.match(/class="document-scan-button"/g) || []).length, 2);
  assert.match(modalBody, /name="customerType"/);
  assert.match(modalBody, /name="creditLimit"/);
  assert.match(modalBody, /name="allowCredit" type="checkbox" role="switch"/);
  const generatedId = modalBody.match(/id="customerId" value="([^"]+)" readonly/)[1];
  assert.equal(generatedId, "CUS-1001");
  assert.match(modalBody, /name="location"/);
  save.click();
  const created = persisted.customers.at(-1);
  assert.equal(created.name, "New Customer");
  assert.equal(created.id, generatedId);
  assert.equal(persisted.nextCustomerIdNumber, 1002);
  assert.equal(created.location, "Downtown");
  assert.equal(created.phone, "555-1234");
  assert.equal(created.email, "new@example.com");
  assert.equal(created.commercialBroadcast, "CB-123");
  assert.equal(created.financialNumber, "FIN-42");
  assert.equal(created.customerType, "Wholesale");
  assert.equal(created.creditLimit, 125.5);
  assert.equal(created.allowCredit, true);
  edit.dataset.editCustomer = persisted.customers[0].id;
  context.renderAccounts(container);
  edit.click();
  assert.match(modalBody, /orders@greenmarket\.example/);
  assert.match(modalBody, new RegExp(`id="customerId" value="${edit.dataset.editCustomer}" readonly`));
  form.data = { name: "Green Market", phone: "555-0101", location: "Warehouse", email: "orders@greenmarket.example", customerType: "Retail", creditLimit: "0", commercialBroadcast: "Broadcast", financialNumber: "001" };
  form.elements.allowCredit.checked = false;
  save.click();
  assert.equal(persisted.customers[0].email, "orders@greenmarket.example");
  assert.equal(persisted.customers[0].customerType, "Retail");
  assert.equal(persisted.customers[0].creditLimit, 0);
  assert.equal(persisted.customers[0].allowCredit, false);
  assert.equal(persisted.customers[0].location, "Warehouse");
  assert.equal(persisted.customers[0].financialNumber, "001");
  form.data.financialNumber = "new-value";
  context.console = { error() {} };
  context.localStorage.setItem = () => { throw new Error("storage unavailable"); };
  save.click();
  assert.equal(vm.runInContext('DB.customers[0].financialNumber', context), "001");
  context.localStorage.setItem = (key, value) => { persisted = JSON.parse(value); };
  save.click();
  assert.equal(persisted.customers[0].financialNumber, "new-value");
});

test("customer name search opens an existing customer only after confirmation", () => {
  const context = createContext();
  context.setupCustomerBusinessScan = () => {};
  const add = { addEventListener(type, handler) { this[type] = handler; } };
  const save = { addEventListener(type, handler) { this[type] = handler; } };
  const nameInput = { value: "", addEventListener(type, handler) { this[type] = handler; } };
  const results = { innerHTML: "", hidden: true, addEventListener(type, handler) { this[type] = handler; } };
  const form = { addEventListener(type, handler) { this[type] = handler; } };
  context.document.getElementById = (id) => ({ customerForm: form, addCustomerBtn: add, customerName: nameInput, customerNameResults: results, saveCustomerBtn: save, customerContextMenu: { addEventListener() {} } })[id];
  let modal, confirmed = false;
  context.openModal = (title, body) => { modal = { title, body }; };
  context.uiTranslate = (value) => value;
  context.confirm = () => confirmed;
  const container = { innerHTML: "", querySelector() { return { addEventListener() {} }; }, querySelectorAll() { return []; } };
  context.renderAccounts(container);
  add.click();
  nameInput.value = "green";
  nameInput.input();
  assert.match(results.innerHTML, /Green Market/);
  assert.doesNotMatch(results.innerHTML, /City Corner/);
  assert.equal(results.hidden, false);
  const customerId = vm.runInContext("DB.customers[0].id", context);
  const event = { target: { closest() { return { dataset: { customerMatch: customerId } }; } } };
  results.click(event);
  assert.equal(modal.title, "Add customer");
  confirmed = true;
  results.click(event);
  assert.equal(modal.title, "Edit customer");
  assert.match(modal.body, /value="Green Market"/);
  assert.match(modal.body, new RegExp(`id="customerId" value="${customerId}" readonly`));
});

test("customer IDs advance across deletion, backup restore, and older databases", () => {
  const context = createContext();
  const db = context.sampleDB();
  delete db.nextCustomerIdNumber;
  assert.equal(context.validateDB(db).nextCustomerIdNumber, 1001);
  db.customers[0].id = "cus-1008";
  db.customers[1].id = "CUS-1002";
  const restored = context.validateDB(db);
  assert.equal(restored.nextCustomerIdNumber, 1009);
  restored.customers = [];
  assert.equal(context.validateDB(JSON.parse(JSON.stringify(restored))).nextCustomerIdNumber, 1009);
  restored.nextCustomerIdNumber = 1001;
  restored.customers = db.customers;
  assert.equal(context.validateDB(restored).nextCustomerIdNumber, 1009);
  restored.nextCustomerIdNumber = "1009";
  assert.throws(() => context.validateDB(restored), /Invalid next customer ID/);
});

test("new customer IDs are sequential and failed saves do not consume them", () => {
  const context = createContext();
  context.setupCustomerBusinessScan = () => {};
  let modalBody, saved;
  const add = { addEventListener(type, handler) { this[type] = handler; } };
  const save = { addEventListener(type, handler) { this[type] = handler; } };
  const nameInput = { addEventListener(type, handler) { this[type] = handler; } };
  const results = { addEventListener(type, handler) { this[type] = handler; } };
  const form = {
    data: { name: "One", phone: "123", location: "", email: "", customerType: "", creditLimit: "", commercialBroadcast: "", financialNumber: "" },
    elements: { allowCredit: { checked: false } }, reportValidity() { return true; },
    addEventListener(type, handler) { this[type] = handler; }
  };
  context.FormData = class { constructor(element) { return Object.entries(element.data); } };
  context.document.getElementById = (id) => ({ customerForm: form, addCustomerBtn: add, customerName: nameInput, customerNameResults: results, saveCustomerBtn: save, customerContextMenu: { addEventListener() {} } })[id];
  context.openModal = (title, body) => { modalBody = body; };
  context.closeModal = context.navigate = context.toast = () => {};
  const container = { innerHTML: "", querySelector() { return { addEventListener() {} }; }, querySelectorAll() { return []; } };
  context.renderAccounts(container);
  add.click();
  assert.match(modalBody, /id="customerId" value="CUS-1001" readonly/);
  context.console = { error() {} };
  context.localStorage.setItem = () => { throw new Error("storage unavailable"); };
  save.click();
  assert.equal(vm.runInContext("DB.nextCustomerIdNumber", context), 1001);
  assert.equal(vm.runInContext("DB.customers.length", context), 2);
  context.localStorage.setItem = (key, value) => { saved = JSON.parse(value); };
  save.click();
  assert.equal(saved.customers.at(-1).id, "CUS-1001");
  add.click();
  assert.match(modalBody, /id="customerId" value="CUS-1002" readonly/);
  form.data.name = "Two";
  save.click();
  assert.equal(saved.customers.at(-1).id, "CUS-1002");
});

function customerScanHarness(recognize) {
  const context = createContext();
  const elements = {};
  const element = (id) => elements[id] ||= {
    value: "", files: [], textContent: "", disabled: false,
    addEventListener(type, handler) { this[type] = handler; },
    dispatchEvent(event) { this[event.type]?.(event); }
  };
  let closed = false, terminated = 0, selected = 0;
  const form = element("customerForm");
  element("modalBackdrop").classList = { contains: () => closed };
  for (const id of ["commercialBroadcastImage", "financialNumberImage"]) {
    element(id).click = () => { selected++; };
  }
  context.document.getElementById = element;
  context.Event = class { constructor(type) { this.type = type; } };
  context.uiTranslate = (key, values = {}) => key.replace("{{error}}", values.error || "");
  context.console = { error() {} };
  context.toast = () => {};
  context.loadInvoiceOCR = async () => ({ createWorker: async () => ({
    recognize, async terminate() { terminated++; }
  }) });
  context.setupCustomerBusinessScan(form);
  return { element, close() { closed = true; }, get terminated() { return terminated; }, get selected() { return selected; } };
}

test("customer business scans populate the chosen field and retain manual entry", async () => {
  const app = customerScanHarness(async () => ({ data: { text: " FIN-123 \n" } }));
  app.element("scanFinancialNumber").click();
  assert.equal(app.selected, 1);
  app.element("financialNumberImage").files = [{ type: "image/png" }];
  await app.element("financialNumberImage").change();
  assert.equal(app.element("customerFinancialNumber").value, "FIN-123");
  assert.equal(app.element("customerCommercialBroadcast").value, "");
  assert.match(app.element("customerScanStatus").textContent, /Review/);
  assert.equal(app.terminated, 1);
  app.element("scanFinancialNumber").click();
  assert.equal(app.selected, 1);
  assert.match(app.element("customerScanStatus").textContent, /Clear the field/);
  app.element("commercialBroadcastImage").files = [{ type: "image/jpeg" }];
  await app.element("commercialBroadcastImage").change();
  assert.equal(app.element("customerCommercialBroadcast").value, "FIN-123");
});

test("customer scans preserve changes and ignore results after closing the form", async () => {
  let resolve;
  const app = customerScanHarness(() => new Promise((done) => { resolve = done; }));
  const image = app.element("commercialBroadcastImage");
  image.files = [{ type: "image/png" }];
  const pending = image.change();
  await new Promise(setImmediate);
  const field = app.element("customerCommercialBroadcast");
  field.value = "MANUAL";
  field.input();
  resolve({ data: { text: "SCANNED" } });
  await pending;
  assert.equal(field.value, "MANUAL");
  assert.match(app.element("customerScanStatus").textContent, /entry was kept/);
  field.value = "";
  const later = image.change();
  await new Promise(setImmediate);
  app.close();
  resolve({ data: { text: "SCANNED" } });
  await later;
  assert.equal(field.value, "");
  assert.equal(app.terminated, 2);
});

test("customer scans report OCR and ambiguous image errors without changing values", async () => {
  const app = customerScanHarness(async () => ({ data: { text: "Several\nlines" } }));
  const image = app.element("financialNumberImage");
  image.files = [{ type: "image/png" }];
  await image.change();
  assert.equal(app.element("customerFinancialNumber").value, "");
  assert.match(app.element("customerScanStatus").textContent, /one value/);
  image.files = [{ type: "application/pdf" }];
  await image.change();
  assert.match(app.element("customerScanStatus").textContent, /Choose an image/);
  const failed = customerScanHarness(async () => { throw new Error("network error"); });
  failed.element("financialNumberImage").files = [{ type: "image/png" }];
  await failed.element("financialNumberImage").change();
  assert.match(failed.element("customerScanStatus").textContent, /network error/);
  assert.equal(failed.element("scanFinancialNumber").disabled, false);
  assert.equal(failed.terminated, 1);
});

test("customer deletion protects linked records and rolls back failed saves", () => {
  const context = createContext();
  const remove = { dataset: {}, addEventListener(type, handler) { this[type] = handler; } };
  const search = { addEventListener() {} };
  context.document.getElementById = () => ({ addEventListener() {} });
  const messages = [];
  context.toast = (message) => messages.push(message);
  context.uiTranslate = (key, values) => key.replace("{{name}}", values.name);
  context.navigate = () => {};
  let confirms = 0;
  let confirmed = false;
  context.confirm = () => { confirms++; return confirmed; };
  const container = {
    innerHTML: "",
    querySelector() { return search; },
    querySelectorAll(selector) { return selector === "[data-delete-customer]" ? [remove] : []; }
  };
  remove.dataset.deleteCustomer = vm.runInContext("DB.customers[0].id", context);
  context.renderAccounts(container);
  assert.match(container.innerHTML, /class="btn btn-secondary btn-sm btn-icon btn-icon-delete" data-delete-customer=/);
  remove.click();
  assert.match(messages.pop(), /linked records/);
  assert.equal(confirms, 0);
  vm.runInContext("DB.invoices = []", context);
  vm.runInContext("DB.products[0].customerId = DB.customers[0].id", context);
  remove.click();
  assert.match(messages.pop(), /linked records/);
  vm.runInContext('DB.products[0].customerId = ""', context);
  for (const collection of ["quotations", "creditNotes", "receipts"]) {
    vm.runInContext(`DB.${collection}.push({customer: " GREEN MARKET "})`, context);
    remove.click();
    assert.match(messages.pop(), /linked records/);
    vm.runInContext(`DB.${collection} = []`, context);
  }
  remove.click();
  assert.equal(vm.runInContext("DB.customers.length", context), 2);
  assert.equal(confirms, 1);
  confirmed = true;
  context.console = { error() {} };
  context.localStorage.setItem = () => { throw new Error("storage unavailable"); };
  remove.click();
  assert.equal(vm.runInContext("DB.customers.length", context), 2);
  assert.match(messages.pop(), /storage unavailable/);
  let saved;
  context.localStorage.setItem = (key, value) => { saved = JSON.parse(value); };
  remove.click();
  assert.equal(saved.customers.length, 1);
  assert.equal(saved.customers[0].name, "City Corner");
  assert.equal(messages.pop(), "Customer deleted");
});

test("credit checks include existing balances and allow the exact limit", () => {
  const context = createContext();
  vm.runInContext(`
    DB.invoices = [{ id: "i", number: "I", customer: "Green Market", date: "2026-01-01", status: "Sent", total: 80, items: [] }];
    DB.receipts = [{ customer: "Green Market", amount: 10, date: "2026-01-02", number: "R" }];
    DB.creditNotes = [{ customer: "Green Market", amount: 5, date: "2026-01-03", number: "C" }];
  `, context);
  assert.match(context.invoiceCreditError("missing", 1), /Enable credit/);
  assert.match(context.invoiceCreditError("Green Market", 1), /Enable credit/);
  vm.runInContext('DB.customers[0].allowCredit = true', context);
  assert.match(context.invoiceCreditError("Green Market", 1), /credit limit/);
  vm.runInContext('DB.customers[0].creditLimit = 100', context);
  assert.equal(context.invoiceCreditError(" green market ", 35), "");
  assert.match(context.invoiceCreditError("Green Market", 35.01), /exceed/);
  vm.runInContext('DB.customers[0].allowCredit = false', context);
  assert.match(context.invoiceCreditError("Green Market", 1), /Enable credit/);
});

test("invoice saving enforces credit before changing stock or invoices", () => {
  for (const scenario of [
    { status: "Sent", allowed: null, limit: null, price: 1, saved: false },
    { status: "Sent", allowed: true, limit: 50, price: 50.01, saved: false },
    { status: "Sent", allowed: true, limit: 50, price: 50, saved: true },
    { status: "Paid", allowed: null, limit: null, price: 100, saved: true },
    { status: "Paid", allowed: null, limit: null, price: 1, qty: 100, saved: false },
    { status: "Draft", allowed: null, limit: null, price: 100, saved: true }
  ]) {
    const context = createContext();
    const db = context.sampleDB();
    db.invoices = [];
    db.products[0].location = "Warehouse";
    Object.assign(db.customers[0], { allowCredit: scenario.allowed, creditLimit: scenario.limit });
    context.testDB = db;
    vm.runInContext("DB = testDB", context);
    const field = (value) => ({ value, addEventListener(type, handler) { this[type] = handler; } });
    const form = {
      elements: { customer: field("Green Market"), customerEmail: field(""), customerPhone: field(""),
        status: field(scenario.status), discountRate: field("0"), taxRate: field("0") },
      reportValidity() { return true; }
    };
    const lineFields = {
      ".invoice-product": field(db.products[0].id), ".invoice-qty": field(String(scenario.qty || 1)), ".invoice-price": field(String(scenario.price)),
      ".invoice-location": field("Warehouse")
    };
    const row = { classList: { toggle() {} }, querySelector(selector) { return lineFields[selector] ||= {}; } };
    const rows = { children: [], addEventListener() {}, appendChild(item) { this.children.push(item); },
      querySelectorAll() { return this.children; } };
    const save = { addEventListener(type, handler) { this[type] = handler; } };
    const print = { addEventListener(type, handler) { this[type] = handler; } };
    const elements = { invoiceForm: form, invoiceRows: rows, saveInvoiceBtn: save, printInvoiceBtn: print };
    context.document.createElement = () => row;
    context.document.getElementById = (id) => elements[id] ||= { addEventListener() {} };
    context.FormData = class {
      constructor() {
        return Object.entries({ number: "INV-2000", customer: form.elements.customer.value, customerEmail: "", customerPhone: "",
          date: "2026-01-01", dueDate: "", currency: "USD", priceType: "Standard", status: form.elements.status.value,
          discountRate: "0", taxRate: "0" });
      }
    };
    let message = "";
    context.openModal = (title, html) => {
      const options = html.match(/<select id="invoiceCurrency"[\s\S]*?<\/select>/)[0];
      for (const currency of ["USD", "LBP", "SYP"]) {
        assert.match(options, new RegExp(`<option value="${currency}"[^>]*>${currency}</option>`));
      }
    };
    context.closeModal = context.navigate = () => {};
    context.toast = (value) => { message = value; };
    context.console = { error() {} };
    context.setupDocumentProductSearch = () => {};
    context.uiTranslate = (key) => key;
    let printed;
    context.printSalesDocument = (type, invoice, totals, total) => { printed = { type, invoice, totals, total }; };
    let persisted;
    context.localStorage.setItem = (key, value) => { persisted = JSON.parse(value); };
    const startingStock = db.products[0].stock;
    context.editInvoice();
    form.reportValidity = () => false;
    print.click();
    assert.equal(printed, undefined);
    form.reportValidity = () => true;
    print.click();
    assert.equal(Boolean(printed), scenario.saved, JSON.stringify(scenario));
    if (printed) {
      assert.equal(printed.type, "Invoice");
      assert.equal(printed.invoice.customer, "Green Market");
      assert.equal(printed.total, scenario.price);
      context.printSalesDocument = () => { throw new Error("printer unavailable"); };
      print.click();
      assert.equal(message, "Could not print invoice.");
    }
    assert.equal(persisted, undefined);
    assert.equal(db.invoices.length, 0);
    assert.equal(db.products[0].stock, startingStock);
    save.click();
    if (!scenario.saved) {
      assert.equal(persisted, undefined, JSON.stringify(scenario));
      assert.equal(db.invoices.length, 0);
      assert.equal(db.products[0].stock, startingStock);
    } else {
      assert.equal(persisted.invoices[0].status, scenario.status);
      assert.equal(persisted.products[0].stock, startingStock - (scenario.status === "Draft" ? 0 : 1));
      assert.equal(persisted.invoices[0].items[0].location, "Warehouse");
      assert.equal(persisted.products[0].stockByLocation.Warehouse, startingStock - (scenario.status === "Draft" ? 0 : 1));
    }
  }
});
