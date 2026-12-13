const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function setup() {
  const elements = {};
  const element = (id) => elements[id] ||= {
    value: "", innerHTML: "", textContent: "",
    addEventListener(type, handler) { this[type] = handler; },
    reportValidity() { return true; },
    focus() { this.focused = true; },
    querySelector(selector) { return element(selector); }
  };
  const messages = [];
  let saved, failWrite = false, navigated, failPrint = false;
  const prints = [];
  const bodyClasses = new Set();
  const container = { innerHTML: "", querySelectorAll() { return []; } };
  const context = vm.createContext({
    console: { error() {} },
    document: { addEventListener() {}, getElementById: element, body: { classList: {
      add(name) { bodyClasses.add(name); }, remove(name) { bodyClasses.delete(name); }
    } } },
    window: { print() {
      prints.push({ saved, text: element("receiptPrintArea").textContent, printing: bodyClasses.has("printing-receipt") });
      if (failPrint) throw new Error("printer unavailable");
    } },
    localStorage: { getItem() { return null; }, setItem(key, value) { if (failWrite) throw new Error("storage unavailable"); saved = JSON.parse(value); } },
    FormData: class { constructor(form) { return Object.entries(form.data); } },
    navigate(tab) { navigated = tab; }
  });
  const root = path.join(__dirname, "..", "js");
  for (const file of ["storage.js", "invoices.js", "endofday.js", "receipts.js"]) {
    vm.runInContext(fs.readFileSync(path.join(root, file), "utf8"), context);
  }
  context.toast = (message) => messages.push(message);
  vm.runInContext(`
    DB.invoices = [];
    DB.products[0].barcode = "00123";
    DB.products[1].barcode = "00456";
    DB.customers[0].allowCredit = true;
    DB.customers[0].creditLimit = 100;
  `, context);
  context.renderReceipts(container);
  const customerId = vm.runInContext("DB.customers[0].id", context);
  element("receiptForm").data = { customer: customerId, paymentMethod: "Cash" };
  element("accountPaymentForm").data = { customer: customerId, date: "2026-03-04", amount: "12.50", paymentMethod: "Cash", signature: " Jane " };
  return {
    context, container, element, messages, customerId, prints, bodyClasses,
    scan(value) { element("productSearch").value = value; element("addReceiptBarcode").click(); },
    selectProduct(id) { element("receiptProductResults").click({ target: { closest() { return { dataset: { receiptProduct: id } }; } } }); },
    submit() { element("receiptForm").submit({ preventDefault() {} }); },
    payment() { element("accountPaymentForm").submit({ preventDefault() {}, currentTarget: element("accountPaymentForm") }); },
    get saved() { return saved; }, set failWrite(value) { failWrite = value; },
    set failPrint(value) { failPrint = value; }, get navigated() { return navigated; }
  };
}

test("cash sale scans items, deducts stock, and records the receipt and accounting totals", () => {
  const f = setup();
  f.scan("00123");
  f.element("productSearch").value = "00456";
  f.element("addReceiptBarcode").click();
  f.scan("00123");
  f.submit();
  const receipt = f.saved.receipts[0];
  assert.equal(receipt.number, "RCT-1001");
  assert.equal(receipt.customerId, f.customerId);
  assert.equal(receipt.paymentMethod, "Cash");
  assert.equal(receipt.amount, 59);
  assert.equal(receipt.items.length, 2);
  assert.equal(receipt.items[0].qty, 2);
  assert.equal(new Date(receipt.timestamp).toISOString(), receipt.timestamp);
  assert.equal(receipt.date, receipt.timestamp.slice(0, 10));
  assert.equal(f.saved.products[0].stock, 40);
  assert.equal(f.saved.products[1].stock, 7);
  assert.deepEqual(f.saved.stockMoves.map((m) => m.qty), [-2, -1]);
  assert.equal(f.navigated, "receipt");
  assert.equal(f.prints.length, 1);
  assert.equal(f.prints[0].saved.receipts[0].number, receipt.number);
  assert.match(f.prints[0].text, /Receipt: RCT-1001/);
  assert.equal(f.prints[0].printing, true);
  assert.equal(f.bodyClasses.has("printing-receipt"), false);
  assert.equal(f.context.getCustomerBalance(receipt.customer), 0);
  assert.equal(f.context.getCustomerLedger(receipt.customer).amountPaid, 59);
  assert.equal(f.context.getFinancialSummary().sales, 59);
  assert.equal(f.context.getFinancialSummary().costOfGoods, 43.5);
  assert.equal(f.context.summarizeDay(f.saved, receipt.date).expectedCash, 59);
  assert.equal(f.context.validateDB(JSON.parse(JSON.stringify(f.saved))).receipts[0].items.length, 2);
  const invalid = JSON.parse(JSON.stringify(f.saved));
  invalid.receipts[0].customerId = "missing";
  assert.throws(() => f.context.validateDB(invalid), /customer/);
  invalid.receipts[0].customerId = f.customerId;
  invalid.receipts[0].amount = 1;
  assert.throws(() => f.context.validateDB(invalid), /total/);
});

test("barcode entry and quantity edits update the cart immediately", () => {
  const f = setup();
  assert.equal(f.element("productSearch").focused, true);
  f.element("productSearch").value = "00123";
  f.element("productSearch").keydown({ key: "Enter", preventDefault() {} });
  assert.equal(f.element("productSearch").value, "");
  assert.equal(f.element("receiptTotal").textContent, "$24.00");
  f.element("receiptItems").input({ target: { matches: (selector) => selector === ".receipt-qty", value: "3", dataset: { index: "0" } } });
  assert.equal(f.element("receiptTotal").textContent, "$72.00");
  assert.equal(f.element('[data-line-total="0"]').textContent, "$72.00");
  f.submit();
  assert.equal(f.saved.receipts[0].amount, 72);
});

test("product search adds results without a product selector or add button", () => {
  const f = setup();
  const search = f.element("receiptProductSearch");
  const results = f.element("receiptProductResults");
  const empty = f.element("receiptProductSearchEmpty");
  assert.ok(f.container.innerHTML.indexOf('id="receiptProductSearch"') < f.container.innerHTML.indexOf('id="productSearch"'));
  assert.doesNotMatch(f.container.innerHTML, /id="receiptProduct"|id="addReceiptProduct"|id="scanSearchBarcode"/);
  const product = vm.runInContext("DB.products[0]", f.context);
  for (const term of [product.name.toUpperCase(), product.sku, product.category, "00123"]) {
    search.value = term;
    search.input();
    assert.match(results.innerHTML, /Rice 5kg/);
    if (term === "00123") {
      assert.doesNotMatch(results.innerHTML, /Cooking Oil/);
    }
    assert.equal(empty.hidden, true);
  }
  search.value = "not-a-product";
  search.input();
  assert.equal(results.innerHTML, "");
  assert.equal(empty.hidden, false);
  search.keydown({ key: "Enter", preventDefault() {} });
  assert.match(f.messages.at(-1), /No products found/);
  search.value = "0";
  search.input();
  search.keydown({ key: "Enter", preventDefault() {} });
  assert.match(f.messages.at(-1), /Choose a product/);
  assert.equal(f.element("receiptTotal").textContent, "$0.00");
  search.value = "00123";
  search.input();
  let prevented = false;
  search.keydown({ key: "Enter", preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(f.element("receiptTotal").textContent, "$24.00");
  assert.equal(search.value, "");
  assert.equal(results.innerHTML, "");
  f.scan("00456");
  assert.equal(f.element("receiptTotal").textContent, "$35.00");
  search.value = "Rice";
  search.input();
  f.selectProduct(product.id);
  assert.equal(f.element("receiptTotal").textContent, "$59.00");
  assert.equal(search.focused, true);
  search.value = "";
  search.input();
  assert.equal(results.innerHTML, "");
  assert.equal(empty.hidden, true);
});

test("printing can be skipped and print failures do not undo or repeat the sale", () => {
  const skipped = setup();
  skipped.element("skipReceiptPrint").checked = true;
  skipped.scan("00123");
  skipped.submit();
  assert.equal(skipped.saved.receipts.length, 1);
  assert.equal(skipped.prints.length, 0);

  const failed = setup();
  failed.failPrint = true;
  failed.scan("00123");
  failed.submit();
  assert.equal(failed.saved.receipts.length, 1);
  assert.equal(failed.saved.products[0].stock, 41);
  assert.equal(failed.prints.length, 1);
  assert.equal(failed.bodyClasses.has("printing-receipt"), false);
  assert.match(failed.messages.at(-1), /saved, but printing failed/);
});

test("Visa and Crypto sales are paid, backed up, and excluded from drawer cash", () => {
  for (const method of ["Visa", "Crypto"]) {
    for (const customer of [true, false]) {
      const f = setup();
      f.element("receiptForm").data = { customer: customer ? f.customerId : "", paymentMethod: method };
      f.scan("00123");
      f.submit();
      const receipt = f.saved.receipts[0];
      assert.equal(receipt.paymentMethod, method);
      assert.equal(f.context.validateDB(JSON.parse(JSON.stringify(f.saved))).receipts[0].paymentMethod, method);
      assert.equal(f.context.getFinancialSummary().sales, 24);
      assert.equal(f.context.getFinancialSummary().costOfGoods, 18);
      if (customer) {
        assert.equal(f.context.getCustomerBalance(receipt.customer), 0);
        assert.equal(f.context.getCustomerLedger(receipt.customer).amountPaid, 24);
      }
      const day = f.context.summarizeDay(f.saved, receipt.date);
      assert.equal(day.expectedCash, 0);
      assert.equal(day.categories.find((category) => category.key === "Sale (non-cash)").total, 24);
    }
  }
});

test("walk-in cash sales from scans and manual product selection persist in the log without an account", () => {
  const f = setup();
  f.element("receiptForm").data.customer = "";
  vm.runInContext('DB.customers = []; DB.products[1].barcode = ""', f.context);
  f.scan("00123");
  f.selectProduct(vm.runInContext("DB.products[1].id", f.context));
  f.submit();
  const receipt = f.saved.receipts[0];
  assert.equal(receipt.customer, "");
  assert.equal(receipt.customerId, "");
  assert.equal(receipt.amount, 35);
  assert.equal(receipt.items.length, 2);
  assert.equal(f.saved.products[0].stock, 41);
  assert.equal(f.saved.products[1].stock, 7);
  assert.equal(f.context.getCustomerLedger("").entries.length, 0);
  assert.equal(f.context.getCustomerLedger("Green Market").entries.length, 0);
  assert.equal(f.context.getFinancialSummary().sales, 35);
  assert.equal(f.context.summarizeDay(f.saved, receipt.date).expectedCash, 35);
  assert.equal(f.context.validateDB(JSON.parse(JSON.stringify(f.saved))).receipts[0].customerId, "");
  f.context.renderReceipts(f.container);
  assert.match(f.container.innerHTML, /Cash Sales log/);
  assert.ok(f.container.innerHTML.includes(receipt.number));
  assert.match(f.container.innerHTML, /Walk-in customer/);
  assert.match(f.context.formatReceipt(receipt), /Customer: Walk-in customer/);

  const invalid = JSON.parse(JSON.stringify(f.saved));
  invalid.receipts[0].paymentMethod = "Credit";
  assert.throws(() => f.context.validateDB(invalid), /customer/i);
  invalid.receipts[0].paymentMethod = "Cash";
  invalid.receipts[0].customer = "Green Market";
  assert.throws(() => f.context.validateDB(invalid), /customer/i);
});

test("cash sales choose and deduct stock from the selected product location", () => {
  const f = setup();
  vm.runInContext(`DB.products[0].location = "Warehouse";
    DB.products[0].stockByLocation = { Store: 0, Warehouse: 42 };`, f.context);
  f.scan("00123");
  assert.match(f.element("receiptItems").innerHTML, /class="receipt-location"[\s\S]*?Warehouse \(42\)/);
  f.submit();
  assert.equal(f.saved.receipts[0].items[0].location, "Warehouse");
  assert.equal(f.saved.stockMoves[0].location, "Warehouse");
  assert.equal(f.saved.products[0].stock, 41);
  assert.deepEqual(f.saved.products[0].stockByLocation, { Store: 0, Warehouse: 41 });
});

test("credit sales require a customer and manual product selections must be valid", () => {
  const f = setup();
  f.selectProduct("missing");
  assert.match(f.messages.at(-1), /valid product/);
  f.scan("00123");
  f.element("receiptForm").data = { customer: "", paymentMethod: "Credit" };
  f.submit();
  assert.match(f.messages.at(-1), /customer for a credit sale/);
  assert.equal(vm.runInContext("DB.receipts.length", f.context), 0);
  assert.equal(vm.runInContext("DB.products[0].stock", f.context), 42);
});

test("credit sale increases the customer balance and enforces credit and stock limits", () => {
  const f = setup();
  f.element("receiptForm").data.paymentMethod = "Credit";
  f.scan("00123");
  vm.runInContext("DB.customers[0].allowCredit = false", f.context);
  f.submit();
  assert.match(f.messages.at(-1), /Enable credit/);
  vm.runInContext("DB.customers[0].allowCredit = true; DB.customers[0].creditLimit = 23", f.context);
  f.submit();
  assert.match(f.messages.at(-1), /credit limit/);
  vm.runInContext("DB.customers[0].creditLimit = 100; DB.products[0].stock = 0; DB.products[0].stockByLocation.Store = 0", f.context);
  f.submit();
  assert.match(f.messages.at(-1), /available stock/);
  assert.equal(vm.runInContext("DB.receipts.length", f.context), 0);
  vm.runInContext("DB.products[0].stock = 42; DB.products[0].stockByLocation.Store = 42", f.context);
  f.submit();
  const receipt = f.saved.receipts[0];
  assert.equal(f.context.getCustomerBalance(receipt.customer), 24);
  assert.equal(f.context.getCustomerLedger(receipt.customer).amountPaid, 0);
  assert.equal(f.context.getFinancialSummary().sales, 0);
  assert.equal(f.context.getFinancialSummary().outstanding, 24);
  assert.equal(f.context.summarizeDay(f.saved, receipt.date).expectedCash, 0);
  assert.equal(f.context.summarizeDay(f.saved, receipt.date).categories.find((c) => c.key === "Sale Credit").total, 24);
});

test("receipt rejects unknown barcodes and rolls back stock and records on failed save", () => {
  const f = setup();
  f.scan("missing");
  assert.match(f.messages.at(-1), /No product/);
  f.submit();
  assert.match(f.messages.at(-1), /at least one/);
  f.scan("00123");
  f.failWrite = true;
  f.submit();
  assert.match(f.messages.at(-1), /storage unavailable/);
  assert.equal(vm.runInContext("DB.products[0].stock", f.context), 42);
  assert.equal(vm.runInContext("DB.stockMoves.length", f.context), 0);
  assert.equal(vm.runInContext("DB.receipts.length", f.context), 0);
  assert.equal(f.prints.length, 0);
});

test("duplicate barcodes and invalid customer selections do not create sales", () => {
  const f = setup();
  vm.runInContext('DB.products[1].barcode = "00123"', f.context);
  f.scan("00123");
  assert.match(f.messages.at(-1), /Multiple products/);
  vm.runInContext('DB.products[1].barcode = "00456"', f.context);
  f.scan("00123");
  f.element("receiptForm").data.customer = "missing";
  f.submit();
  assert.match(f.messages.at(-1), /valid customer/);
  assert.equal(vm.runInContext("DB.products[0].stock", f.context), 42);
  assert.equal(vm.runInContext("DB.receipts.length", f.context), 0);
});

test("account payments retain legacy behavior and roll back failed writes", () => {
  const f = setup();
  f.payment();
  assert.equal(f.saved.receipts[0].signature, "Jane");
  assert.equal(f.context.getCustomerBalance("Green Market"), -12.5);
  f.element("accountPaymentForm").data.signature = "  ";
  f.payment();
  assert.match(f.messages.at(-1), /signature/i);
  f.element("accountPaymentForm").data.signature = "Jane";
  f.failWrite = true;
  f.payment();
  assert.match(f.messages.at(-1), /storage unavailable/);
  assert.equal(vm.runInContext("DB.receipts.length", f.context), 1);
});

test("saved receipts provide full escaped details for print and share links", () => {
  const f = setup();
  vm.runInContext('DB.products[0].name = "Rice <&>"', f.context);
  f.scan("00123");
  f.submit();
  const receipt = f.saved.receipts[0];
  const text = f.context.formatReceipt(receipt);
  for (const part of [receipt.number, receipt.customer, "Cash", "Rice <&>", "1 x $24.00", "$24.00"]) assert.ok(text.includes(part), part);
  f.context.renderReceipts(f.container);
  const whatsapp = f.container.innerHTML.match(/href="(https:\/\/wa\.me\/\?text=[^"]+)"/)[1];
  const email = f.container.innerHTML.match(/href="(mailto:[^"]+)"/)[1].replace(/&amp;/g, "&");
  assert.equal(new URL(whatsapp).searchParams.get("text"), text);
  assert.equal(new URL(email).searchParams.get("body"), text);
  assert.match(f.container.innerHTML, /data-print-receipt=/);
});
