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
    setAttribute(name, value) { this[name] = value; },
    reportValidity() { return true; },
    focus() { this.focused = true; },
    querySelector(selector) { return element(selector); }
  };
  const messages = [];
  let saved, cameraScan, failWrite = false, navigated, failPrint = false, confirmSwitch = true;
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
    confirm() { return confirmSwitch; },
    uiTranslate(value) { return value; },
    setupProductBarcodeScanner(form, search, callback) { cameraScan = callback; },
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
    camera(value) { element("productSearch").value = value; cameraScan(value); },
    selectProduct(id) { element("receiptProductResults").click({ target: { closest() { return { dataset: { receiptProduct: id } }; } } }); },
    submit() { element("receiptForm").submit({ preventDefault() {} }); },
    payment(print = false) { element("accountPaymentForm").submit({ preventDefault() {}, currentTarget: element("accountPaymentForm"), submitter: { value: print ? "print" : "save" } }); },
    get saved() { return saved; }, set failWrite(value) { failWrite = value; },
    set failPrint(value) { failPrint = value; }, set confirmSwitch(value) { confirmSwitch = value; }, get navigated() { return navigated; },
    mode(value) { element("receiptMode").change({ target: { name: "receiptMode", value } }); }
  };
}

test("cash sales layout puts invoice details before the scannable search and cart", () => {
  const f = setup();
  const html = f.container.innerHTML;
  const order = ['name="receiptMode" value="sale"', 'name="receiptMode" value="return"', 'id="receiptInvoiceNumber"', 'id="receiptDate"', 'id="receiptCustomer"', 'id="productSearch"', 'id="scanSearchBarcode"', 'id="receiptItems"', 'id="receiptPaymentMethods"', 'id="skipReceiptPrint"']
    .map((part) => html.indexOf(part));
  assert.ok(order.every((index) => index >= 0));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.match(html, /role="radiogroup" aria-label="Transaction mode"/);
  assert.match(html, /class="field full pos-details"[^]*id="receiptInvoiceNumber"[^>]*value="CS-1001" readonly[^]*id="receiptDate"[^]*id="receiptCustomer"/);
  assert.match(html, /id="addReceiptBarcode"[^]*class="search-field"[^]*id="productSearch"[^]*class="pos-scan-button" id="scanSearchBarcode"[^>]*aria-label="Scan barcode with camera"/);
  assert.ok(html.indexOf('class="btn pos-save"') < html.indexOf('id="skipReceiptPrint"'));
  assert.equal((html.match(/type="radio" name="paymentMethod"/g) || []).length, 4);
  assert.match(f.element("receiptItems").innerHTML, /class="empty" data-i18n="No items yet"/);
});

test("cash sale numbers avoid existing invoice references and are assigned at save", () => {
  const f = setup();
  f.scan("00123");
  f.submit();
  vm.runInContext(`const invoice = sampleDB().invoices[0];
    invoice.number = "cs-1001"; DB.invoices.push(invoice);
    DB.receipts[0].invoiceNumber = "CS-1002";`, f.context);
  f.submit();
  assert.equal(f.saved.receipts[1].invoiceNumber, "CS-1003");
  assert.match(f.prints[1].text, /Invoice number \(reference\): CS-1003/);
  assert.equal(f.context.nextCashSaleNumber(), "CS-1004");
});

test("an optional invoice reference cannot collide with the generated cash sale number", () => {
  const f = setup();
  f.element("receiptInvoiceReference").value = " cs-1001 ";
  f.element("receiptInvoiceReference").input();
  assert.equal(f.element("receiptInvoiceNumber").value, "CS-1002");
  f.element("receiptForm").data.referenceNumber = " cs-1001 ";
  f.scan("00123");
  f.submit();
  assert.equal(f.saved.receipts[0].invoiceNumber, "CS-1002");
  assert.equal(f.saved.receipts[0].referenceNumber, "cs-1001");
  const invalid = JSON.parse(JSON.stringify(f.saved));
  invalid.receipts[0].referenceNumber = "x".repeat(101);
  assert.throws(() => f.context.validateDB(invalid), /payment details/);
});

test("return mode refunds an out-of-stock item and restores the chosen location", () => {
  const f = setup();
  assert.match(f.container.innerHTML, /class="search-icon"[^>]*aria-hidden="true"[^>]*><use href="resource-icons.svg#search"><\/use><\/svg><input id="productSearch"/);
  vm.runInContext('DB.products[0].stock = 0; DB.products[0].stockByLocation = { Store: 0, Warehouse: 0 }', f.context);
  f.mode("return");
  assert.equal(f.element("returnNote").hidden, false);
  f.scan("00123");
  assert.equal(f.element("receiptTotal").textContent, "-$24.00");
  const price = { matches: (selector) => selector === ".receipt-price", value: "19.50", dataset: { index: "0" }, setCustomValidity(message) { this.error = message; } };
  f.element("receiptItems").input({ target: price });
  assert.equal(f.element("receiptTotal").textContent, "-$19.50");
  f.element("receiptItems").input({ target: { matches: (selector) => selector === ".receipt-qty", value: "2", dataset: { index: "0" }, setCustomValidity() {} } });
  f.element("receiptItems").change({ target: { matches: (selector) => selector === ".receipt-location", value: "Warehouse", dataset: { index: "0" } } });
  assert.equal(f.element("receiptTotal").textContent, "-$39.00");
  f.submit();
  const receipt = f.saved.receipts[0];
  assert.equal(receipt.kind, "return");
  assert.equal(receipt.amount, 39);
  assert.deepEqual(f.saved.products[0].stockByLocation, { Store: 0, Warehouse: 2 });
  assert.equal(f.saved.stockMoves[0].qty, 2);
  assert.equal(f.saved.stockMoves[0].location, "Warehouse");
  assert.match(f.prints[0].text, /Return receipt: RCT-1001/);
  assert.match(f.prints[0].text, /Total: -\$39.00/);
  assert.equal(f.context.getCustomerBalance(receipt.customer), 0);
  assert.equal(f.context.getCustomerLedger(receipt.customer).amountPaid, -39);
  assert.equal(f.context.getFinancialSummary().sales, -39);
  assert.equal(f.context.getFinancialSummary().costOfGoods, -36);
  assert.equal(f.context.summarizeDay(f.saved, receipt.date).expectedCash, -39);
  assert.equal(f.context.validateDB(JSON.parse(JSON.stringify(f.saved))).receipts[0].kind, "return");
  f.context.renderReceipts(f.container);
  assert.match(f.container.innerHTML, /Return Sale<\/span>/);
  assert.match(f.container.innerHTML, /-\$39.00/);
});

test("credit and non-cash returns affect the correct balances and drawer categories", () => {
  for (const method of ["Credit", "Visa", "Crypto"]) {
    const f = setup();
    f.mode("return");
    f.element("receiptForm").data.paymentMethod = method;
    f.scan("00123");
    f.submit();
    const receipt = f.saved.receipts[0];
    assert.equal(f.context.getCustomerBalance(receipt.customer), method === "Credit" ? -24 : 0);
    assert.equal(f.context.getFinancialSummary().outstanding, method === "Credit" ? -24 : 0);
    assert.equal(f.context.getFinancialSummary().sales, method === "Credit" ? 0 : -24);
    const day = f.context.summarizeDay(f.saved, receipt.date);
    assert.equal(day.expectedCash, 0);
    assert.equal(day.categories.find((category) => category.key === (method === "Credit" ? "Return Sale Credit" : "Return Sale (non-cash)")).total, 24);
    assert.equal(f.context.validateDB(JSON.parse(JSON.stringify(f.saved))).receipts[0].paymentMethod, method);
  }
});

test("mode switching confirms cart clearing and return save failures roll back stock", () => {
  const f = setup();
  f.scan("00123");
  f.confirmSwitch = false;
  f.mode("return");
  assert.notEqual(f.element("returnNote").hidden, false);
  assert.equal(f.element("receiptTotal").textContent, "$24.00");
  f.confirmSwitch = true;
  f.mode("return");
  assert.equal(f.element("receiptTotal").textContent, "$0.00");
  f.scan("00123");
  f.failWrite = true;
  f.submit();
  assert.match(f.messages.at(-1), /storage unavailable/);
  assert.equal(vm.runInContext("DB.products[0].stock", f.context), 42);
  assert.equal(vm.runInContext("DB.stockMoves.length", f.context), 0);
  assert.equal(vm.runInContext("DB.receipts.length", f.context), 0);
  assert.equal(f.prints.length, 0);
});

test("return price edits reject invalid values and credit returns require a customer", () => {
  const f = setup();
  f.mode("return");
  f.scan("00123");
  const price = { matches: (selector) => selector === ".receipt-price", value: "12.345", dataset: { index: "0" },
    validity: { valid: false }, setCustomValidity(message) { this.error = message; } };
  f.element("receiptItems").input({ target: price });
  assert.match(price.error, /valid price/);
  f.element("receiptItems").change({ target: price });
  assert.match(f.messages.at(-1), /valid price/);
  assert.equal(f.element("receiptTotal").textContent, "-$24.00");
  f.element("receiptForm").data = { customer: "", paymentMethod: "Credit" };
  f.submit();
  assert.match(f.messages.at(-1), /customer for a credit return/);
  assert.equal(vm.runInContext("DB.receipts.length", f.context), 0);
});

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
  f.element("receiptItems").input({ target: { matches: (selector) => selector === ".receipt-qty", value: "3", dataset: { index: "0" }, setCustomValidity() {} } });
  assert.equal(f.element("receiptTotal").textContent, "$72.00");
  assert.equal(f.element('[data-line-total="0"]').textContent, "$72.00");
  f.submit();
  assert.equal(f.saved.receipts[0].amount, 72);
});

test("one search field supports product selection, barcode entry and a camera trigger", () => {
  const f = setup();
  const search = f.element("productSearch");
  const results = f.element("receiptProductResults");
  const empty = f.element("receiptProductSearchEmpty");
  assert.equal((f.container.innerHTML.match(/id="productSearch"/g) || []).length, 1);
  assert.doesNotMatch(f.container.innerHTML, /id="receiptProduct"|id="addReceiptProduct"|id="receiptProductSearch"/);
  assert.match(f.container.innerHTML, /id="addReceiptBarcode"/);
  assert.match(f.container.innerHTML, /id="scanSearchBarcode"/);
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

test("search, barcode and camera entries respect catalogue stock and cart allocations", () => {
  const f = setup();
  vm.runInContext(`DB.products[0].stock = 3; DB.products[0].stockByLocation = { Store: 1, Warehouse: 2 };`, f.context);
  f.selectProduct(vm.runInContext("DB.products[0].id", f.context));
  assert.equal(f.element("receiptTotal").textContent, "$24.00");
  f.scan("00123");
  assert.equal(f.element("receiptTotal").textContent, "$48.00");
  f.camera("00123");
  assert.equal(f.element("receiptTotal").textContent, "$72.00");
  f.camera("00123");
  assert.match(f.messages.at(-1), /No stock available/);
  assert.equal(f.element("receiptTotal").textContent, "$72.00");
  f.submit();
  assert.deepEqual(f.saved.products[0].stockByLocation, { Store: 0, Warehouse: 0 });
});

test("out of stock and unknown scanned products cannot be added", () => {
  const f = setup();
  vm.runInContext(`DB.products[0].stock = 0; DB.products[0].stockByLocation = { Store: 0, Warehouse: 0 };`, f.context);
  f.scan("00123");
  assert.match(f.messages.at(-1), /No stock available/);
  f.camera("00123");
  assert.match(f.messages.at(-1), /No stock available/);
  f.selectProduct(vm.runInContext("DB.products[0].id", f.context));
  assert.match(f.messages.at(-1), /No stock available/);
  f.camera("missing");
  assert.match(f.messages.at(-1), /No product matches/);
  assert.equal(f.element("receiptTotal").textContent, "$0.00");
});

test("quantity and location changes cannot exceed available stock", () => {
  const f = setup();
  vm.runInContext(`DB.products[0].stock = 3; DB.products[0].stockByLocation = { Store: 1, Warehouse: 2 };`, f.context);
  f.scan("00123");
  f.scan("00123");
  const qty = { matches: (selector) => selector === ".receipt-qty", value: "2", dataset: { index: "0" },
    setCustomValidity(message) { this.error = message; } };
  f.element("receiptItems").input({ target: qty });
  assert.match(qty.error, /stock/);
  assert.equal(f.element("receiptTotal").textContent, "$48.00");
  f.element("receiptItems").change({ target: qty });
  assert.match(f.messages.at(-1), /available stock/);
  const location = { matches: (selector) => selector === ".receipt-location", value: "Store", dataset: { index: "1" } };
  f.element("receiptItems").change({ target: location });
  assert.match(f.messages.at(-1), /available stock/);
  f.submit();
  assert.deepEqual(f.saved.products[0].stockByLocation, { Store: 0, Warehouse: 1 });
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

test("quick payment choices configure both sale and return forms", () => {
  for (const mode of ["sale", "return"]) {
    const f = setup();
    if (mode === "return") f.mode(mode);
    const choose = (value) => f.element("receiptPaymentMethods").change({ target: { name: "paymentMethod", value } });
    choose("Visa");
    assert.equal(f.element("receiptVisaDetails").hidden, false);
    assert.equal(f.element("receiptCardLast4").disabled, false);
    assert.equal(f.element("receiptCryptoDetails").hidden, true);
    choose("Crypto");
    assert.equal(f.element("receiptVisaDetails").hidden, true);
    assert.equal(f.element("receiptCardLast4").disabled, true);
    assert.equal(f.element("receiptCryptoAddress").disabled, false);
    choose("Credit");
    assert.equal(f.element("receiptCryptoDetails").hidden, true);
    assert.equal(f.element("receiptCustomer").required, true);
    assert.equal(f.element("receiptCustomerLabel").textContent, "Customer");
    choose("Cash");
    assert.equal(f.element("receiptCustomer").required, false);
  }
});

test("generated POS invoice numbers and payment details survive backups in both modes", () => {
  for (const mode of ["sale", "return"]) {
    for (const method of ["Visa", "Crypto"]) {
      const f = setup();
      if (mode === "return") f.mode(mode);
      f.element("receiptForm").data = { customer: "", paymentMethod: method, referenceNumber: " INV-42 ",
        cardLast4: "1234", cryptoAddress: "wallet-123" };
      f.scan("00123");
      f.submit();
      const receipt = f.saved.receipts[0];
      assert.equal(receipt.invoiceNumber, "CS-1001");
      assert.equal(receipt.referenceNumber, "INV-42");
      assert.equal(receipt.cardLast4, method === "Visa" ? "1234" : "");
      assert.equal(receipt.cryptoAddress, method === "Crypto" ? "wallet-123" : "");
      assert.equal(receipt.date, receipt.timestamp.slice(0, 10));
      assert.equal(f.element("receiptCreatedAt").value, receipt.timestamp);
      assert.match(f.context.formatReceipt(receipt), /Invoice number \(reference\): CS-1001/);
      assert.match(f.context.formatReceipt(receipt), /Reference invoice number: INV-42/);
      assert.ok(f.context.formatReceipt(receipt).includes(receipt.timestamp));
      const restored = f.context.validateDB(JSON.parse(JSON.stringify(f.saved))).receipts[0];
      assert.equal(restored.invoiceNumber, receipt.invoiceNumber);
      assert.equal(restored.referenceNumber, "INV-42");
      assert.equal(restored.cardLast4, receipt.cardLast4);
      assert.equal(restored.cryptoAddress, receipt.cryptoAddress);
      const legacy = { ...receipt, invoiceNumber: "INV-42", referenceNumber: undefined };
      assert.match(f.context.formatReceipt(legacy), /Invoice number \(reference\): INV-42/);
      f.context.renderReceipts(f.container);
      assert.ok(f.container.innerHTML.includes(receipt.timestamp));
    }
  }
});

test("invalid card details are rejected before stock or receipt changes", () => {
  const f = setup();
  f.element("receiptForm").data = { customer: "", paymentMethod: "Visa", cardLast4: "4111111111111111" };
  f.scan("00123");
  f.submit();
  assert.match(f.messages.at(-1), /payment details/);
  assert.equal(vm.runInContext("DB.receipts.length", f.context), 0);
  assert.equal(vm.runInContext("DB.products[0].stock", f.context), 42);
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

test("account payment can save and print only after a successful write", () => {
  const f = setup();
  const printed = [];
  f.context.printPaymentReceipt = (receipt) => printed.push({ receipt, saved: f.saved, navigated: f.navigated });
  assert.match(f.container.innerHTML, /class="account-payment-receipt"/);
  assert.match(f.container.innerHTML, /value="print" data-i18n="Save and print \/ PDF"/);
  f.payment(true);
  assert.equal(printed.length, 1);
  assert.equal(printed[0].receipt.signature, "Jane");
  assert.equal(printed[0].saved.receipts[0].number, printed[0].receipt.number);
  assert.equal(printed[0].navigated, "receipt");
  f.failWrite = true;
  f.payment(true);
  assert.equal(printed.length, 1);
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
