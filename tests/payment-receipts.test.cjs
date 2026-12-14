const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function setup() {
  const elements = {};
  const element = (id) => elements[id] ||= {
    value: "", innerHTML: "", textContent: "", attrs: {},
    addEventListener(type, handler) { this[type] = handler; }, focus() {},
    setAttribute(name, value) { this.attrs[name] = value; },
    removeAttribute(name) { delete this.attrs[name]; },
    setCustomValidity(value) { this.validationMessage = value; },
    select() {},
    reportValidity() { return true; }
  };
  const messages = [];
  let saved, failWrite = false, navigated, printed, failPrint = false;
  const printButton = {
    dataset: {},
    addEventListener(type, handler) { this[type] = handler; }
  };
  const container = {
    innerHTML: "",
    querySelectorAll(selector) { return selector === "[data-print-payment]" ? [printButton] : []; }
  };
  const classes = new Set();
  const context = vm.createContext({
    console: { error() {} },
    document: {
      getElementById: element, addEventListener() {},
      body: { classList: { add(name) { classes.add(name); }, remove(name) { classes.delete(name); } } }
    },
    window: { print() { printed = { html: element("paymentReceiptPrint").innerHTML, printing: classes.has("printing-payment-receipt") }; if (failPrint) throw new Error("printer unavailable"); } },
    localStorage: {
      getItem() { return null; },
      setItem(key, value) { if (failWrite) throw new Error("storage unavailable"); saved = JSON.parse(value); }
    },
    FormData: class { constructor(form) { return Object.entries(form.data); } },
    navigate(tab) { navigated = tab; },
    uiTranslate(value) { return value; }
  });
  const root = path.join(__dirname, "..", "js");
  for (const file of ["storage.js", "invoices.js", "creditnotes.js", "endofday.js", "payment-receipts.js"]) {
    vm.runInContext(fs.readFileSync(path.join(root, file), "utf8"), context);
  }
  context.toast = (message) => messages.push(message);
  vm.runInContext('DB.invoices[0].status = "Sent"; DB.invoices[0].date = "2026-03-01";', context);
  const invoiceId = vm.runInContext("DB.invoices[0].id", context);
  const customerId = vm.runInContext("DB.customers[0].id", context);
  const form = element("invoicePaymentForm");
  form.data = {
    receiptNumber: "RCT-1001", invoiceId, invoiceNumber: "INV-1001", customerId, date: "2026-03-02", amount: "20.00", paymentMethod: "Cash",
    bankName: "Example Bank", bankAccount: "123", bankReference: "Transfer 1", signature: " Jane "
  };
  context.renderPaymentReceipts(container);
  element("paymentManualChoice").hidden = true;
  return {
    context, container, element, form, printButton, invoiceId, customerId, messages, classes,
    submit(value) { form.submit({ preventDefault() {}, submitter: { value } }); },
    get saved() { return saved; }, get navigated() { return navigated; },
    get printed() { return printed; }, set failWrite(value) { failWrite = value; },
    set failPrint(value) { failPrint = value; }
  };
}

test("receipt form places date by the header and notes beside the signature without a customer details section", () => {
  const f = setup();
  const html = f.container.innerHTML;
  const sections = ["Payment Receipt", 'id="paymentInvoiceHeading"', 'id="paymentDetailsHeading"', 'Payment Receipt History', 'id="paymentReceiptPrint"']
    .map((part) => html.indexOf(part));
  assert.ok(sections.every((index) => index >= 0));
  assert.deepEqual(sections, [...sections].sort((a, b) => a - b));
  for (const method of ["Cash", "Card", "Check", "Bank transfer", "Crypto"]) {
    assert.ok(html.includes(`type="radio" name="paymentMethod" value="${method}"`));
  }
  assert.match(html, /name="paymentMethod" value="Cash"\s+checked/);
  assert.match(html, /<label for="invoicePaymentAmount">/);
  for (const id of ["paymentReceiptNumber", "paymentInvoiceSearch", "paymentCustomerSearch", "invoicePaymentDate", "paymentBankName", "paymentBankAccount", "paymentBankReference", "paymentCryptoAddress", "paymentCheckBankName", "paymentCheckNumber", "invoicePaymentSignature"]) {
    assert.ok(html.includes(`label for="${id}"`), id);
  }
  const flow = ['id="paymentInvoiceHeading"', 'id="invoicePaymentDate"', 'id="paymentReceiptNumber"', 'id="paymentInvoiceSearch"',
    'id="paymentCustomerSearch"', 'payment-method-options', 'id="paymentInvoicePayable"', 'id="invoicePaymentAmount"',
    'id="paymentInvoiceBalance"', 'id="paymentNotes"',
    'id="invoicePaymentSignature"', 'value="save"', 'value="print"', 'Payment Receipt History'].map((part) => html.indexOf(part));
  assert.ok(flow.every((index) => index >= 0));
  assert.deepEqual(flow, [...flow].sort((a, b) => a - b));
  assert.match(html, /<label for="invoicePaymentSignature" data-i18n="Authorized Online Signature">Authorized Online Signature<\/label><input id="invoicePaymentSignature" name="signature" type="text"[^>]*required>/);
  assert.doesNotMatch(html, /<select id="paymentInvoice"/);
  assert.match(html, /class="payment-reference-row"[\s\S]*?id="paymentReceiptNumber" name="receiptNumber" value="RCT-1001" readonly[\s\S]*?id="paymentInvoiceSearch"/);
  assert.match(html, /class="panel-header payment-invoice-header"[\s\S]*?id="paymentInvoiceHeading"[\s\S]*?id="invoicePaymentDate"/);
  assert.match(html, /class="payment-notes-signature"[\s\S]*?id="paymentNotes"[\s\S]*?id="invoicePaymentSignature"/);
  assert.match(html, /class="payment-amounts"[\s\S]*?id="paymentInvoicePayable"[\s\S]*?id="invoicePaymentAmount"[\s\S]*?id="paymentInvoiceBalance"/);
  assert.doesNotMatch(html, /paymentCustomerHeading|Customer details|paymentInvoiceEmail|paymentInvoicePhone/);
  assert.match(html, /<label for="paymentCustomerSearch" data-i18n="Search customer">Search customer<\/label>/);
  assert.match(html, /id="paymentCustomerAccount" name="customerId" type="hidden"/);
  assert.doesNotMatch(html, /<select id="paymentCustomerAccount"/);
});

test("selected invoice currency is shown on the amount field and shared receipt", () => {
  const f = setup();
  vm.runInContext('DB.invoices[0].currency = "EUR";', f.context);
  f.element("paymentInvoiceSearch").value = "INV-1001";
  f.element("paymentInvoiceSearch").input();
  assert.equal(f.element("paymentAmountCurrency").textContent, "(EUR)");
  f.submit();
  assert.match(f.context.formatPaymentReceipt(f.saved.receipts[0]), /€20\.00/);
});

test("invoice receipts allocate partial and final payments without double-crediting the ledger", () => {
  const f = setup();
  f.element("paymentInvoiceSearch").value = "INV-1001";
  f.element("invoicePaymentAmount").value = "20";
  f.element("paymentInvoiceSearch").input();
  assert.match(f.element("paymentFoundInvoiceDetails").textContent, /\$96\.00/);
  assert.equal(f.element("paymentInvoiceBalance").textContent, "$76.00");
  f.submit();
  assert.equal(f.saved.invoices[0].status, "Sent");
  assert.equal(f.saved.receipts[0].amountPayable, 96);
  assert.equal(f.saved.receipts[0].balanceDue, 76);
  assert.equal(f.saved.receipts[0].signature, "Jane");
  assert.equal(f.context.getCustomerBalance("Green Market"), 76);
  assert.equal(f.context.getFinancialSummary().outstanding, 76);
  assert.equal(f.context.summarizeDay(f.saved, "2026-03-02").expectedCash, 20);
  assert.equal(f.navigated, "paymentreceipts");

  f.form.data = { ...f.form.data, receiptNumber: "RCT-1002", amount: "76", date: "2026-03-03", paymentMethod: "Bank transfer" };
  f.submit();
  assert.equal(f.saved.invoices[0].status, "Paid");
  assert.equal(f.saved.receipts[1].amountPayable, 76);
  assert.equal(f.saved.receipts[1].balanceDue, 0);
  assert.equal(f.context.getCustomerLedger("Green Market").amountPaid, 96);
  assert.equal(f.context.getCustomerBalance("Green Market"), 0);
  assert.equal(f.context.getFinancialSummary().outstanding, 0);
  assert.equal(f.context.summarizeDay(f.saved, "2026-03-01").expectedCash, 0);
  assert.equal(f.context.summarizeDay(f.saved, "2026-03-03").expectedCash, 0);
  assert.equal(f.context.summarizeDay(f.saved, "2026-03-02").expectedCash, 20);
  assert.equal(f.context.validateDB(JSON.parse(JSON.stringify(f.saved))).receipts.length, 2);
});

test("a stale receipt number is refreshed without saving and can be confirmed", () => {
  const f = setup();
  vm.runInContext(`DB.receipts.push({id: "earlier", number: "RCT-1001", date: "2026-03-01",
    customer: "Green Market", amount: 1, paymentMethod: "Cash", signature: "Jane"});`, f.context);
  f.submit();
  assert.match(f.messages.at(-1), /number changed/);
  assert.equal(f.element("paymentReceiptNumber").value, "RCT-1002");
  assert.equal(vm.runInContext("DB.receipts.length", f.context), 1);
  assert.equal(f.saved, undefined);
  f.form.data.receiptNumber = f.element("paymentReceiptNumber").value;
  f.submit();
  assert.equal(f.saved.receipts.length, 2);
  assert.equal(f.saved.receipts[1].number, "RCT-1002");
});

test("linked return sales reduce the invoice payable and preserve a customer refund after later returns", () => {
  const f = setup();
  vm.runInContext(`
    const invoice = DB.invoices[0];
    const item = invoice.items[0];
    DB.creditNotes.push(buildCreditNote(
      {customer: invoice.customer, number: "CN-1", date: "2026-03-01", reason: "", discountRate: 0, taxRate: 0},
      [{productId: item.productId || "", invoiceLine: 0, name: item.name, qty: 1, price: item.price}], invoice.id));
  `, f.context);
  f.form.data.amount = "72";
  f.submit();
  assert.equal(f.saved.receipts[0].amountPayable, 72);
  assert.equal(f.saved.invoices[0].status, "Paid");
  assert.equal(f.context.getCustomerBalance("Green Market"), 0);
  vm.runInContext(`
    DB.creditNotes.push(buildCreditNote(
      {customer: invoice.customer, number: "CN-2", date: "2026-03-04", reason: "", discountRate: 0, taxRate: 0},
      [{productId: item.productId || "", invoiceLine: 0, name: item.name, qty: 1, price: item.price}], invoice.id));
    saveDB();
  `, f.context);
  assert.equal(f.context.getCustomerBalance("Green Market"), -24);
  assert.equal(f.context.validateDB(JSON.parse(JSON.stringify(f.saved))).creditNotes.length, 2);
});

test("invalid or failed payments do not mutate receipts or invoice status", () => {
  const f = setup();
  for (const [field, value, error] of [
    ["amount", "96.01", /exceed/], ["amount", "0.001", /valid payment/],
    ["date", "2026-02-28", /date/], ["paymentMethod", "Credit", /payment method/],
    ["invoiceId", "missing", /invoice/], ["signature", " ", /signature/]
  ]) {
    const original = f.form.data[field];
    f.form.data[field] = value;
    f.submit();
    assert.match(f.messages.at(-1), error);
    f.form.data[field] = original;
  }
  f.failWrite = true;
  f.form.data.amount = "96";
  f.submit();
  assert.match(f.messages.at(-1), /storage unavailable/);
  assert.equal(vm.runInContext("DB.receipts.length", f.context), 0);
  assert.equal(vm.runInContext("DB.invoices[0].status", f.context), "Sent");
});

test("payment receipt sharing and printing include escaped invoice and bank details", () => {
  const f = setup();
  f.form.data.paymentMethod = "Bank transfer";
  f.form.data.bankName = "Bank <&>";
  f.submit();
  const receipt = f.saved.receipts[0];
  const text = f.context.formatPaymentReceipt(receipt);
  for (const part of ["INV-1001", "$96.00", "$20.00", "$76.00", "Bank <&>", "123", "Transfer 1"]) {
    assert.ok(text.includes(part), part);
  }
  f.context.renderPaymentReceipts(f.container);
  assert.ok(f.container.innerHTML.includes(`https://wa.me/?text=${encodeURIComponent(text)}`));
  assert.ok(f.container.innerHTML.includes(`body=${encodeURIComponent(text)}`));
  f.printButton.dataset.printPayment = receipt.id;
  f.printButton.click();
  assert.equal(f.printed.printing, true);
  assert.match(f.printed.html, /Bank &lt;&amp;&gt;/);
  assert.match(f.printed.html, /INV-1001/);
  assert.equal(f.classes.has("printing-payment-receipt"), false);
});

test("invoice search filters by number or customer and clears stale selections", () => {
  const f = setup();
  vm.runInContext(`DB.invoices.push({ ...DB.invoices[0], id: "other", number: "INV-2000", customer: "City Corner" });`, f.context);
  f.context.renderPaymentReceipts(f.container);
  const search = f.element("paymentInvoiceSearch");
  const select = f.element("paymentInvoice");
  search.value = "INV-1001";
  search.input();
  assert.equal(select.value, f.invoiceId);
  assert.match(f.element("paymentFoundInvoiceDetails").textContent, /INV-1001.*Green Market/);
  search.value = "city";
  search.input();
  assert.match(f.element("paymentInvoiceResults").innerHTML, /INV-2000/);
  assert.doesNotMatch(f.element("paymentInvoiceResults").innerHTML, /INV-1001/);
  assert.equal(select.value, "");
  assert.equal(f.element("paymentFoundInvoice").hidden, true);
  search.value = "no match";
  search.input();
  assert.equal(f.element("paymentInvoiceSearchStatus").textContent, "Not found");
  search.value = "1001";
  search.input();
  assert.match(f.element("paymentInvoiceResults").innerHTML, /INV-1001/);
  assert.doesNotMatch(f.element("paymentInvoiceResults").innerHTML, /INV-2000/);
});

test("choosing an invoice result synchronizes the customer and editing the customer clears the link", () => {
  const f = setup();
  vm.runInContext(`DB.invoices.push({ ...DB.invoices[0], id: "other", number: "INV-2000", customer: "City Corner" });`, f.context);
  f.context.renderPaymentReceipts(f.container);
  const customerSelect = f.element("paymentCustomerAccount");
  const search = f.element("paymentInvoiceSearch");
  search.value = "city";
  search.input();
  f.element("paymentInvoiceResults").click({ target: { closest() { return { dataset: { invoiceResult: "other" } }; } } });
  const otherId = vm.runInContext("DB.customers[1].id", f.context);
  assert.equal(customerSelect.value, otherId);
  assert.match(f.element("paymentFoundInvoiceDetails").textContent, /City Corner/);
  assert.equal(search.value, "INV-2000");
  f.element("paymentCustomerSearch").value = "Green";
  f.element("paymentCustomerSearch").input();
  assert.equal(f.element("paymentInvoice").value, "");
  assert.equal(customerSelect.value, "");
  assert.match(f.element("paymentAllocationStatus").textContent, /matching unpaid invoice/);
  f.element("paymentCustomerResults").click({ target: { closest() { return { dataset: { customerResult: otherId } }; } } });
  assert.equal(f.element("paymentInvoice").value, "other");
  assert.match(f.element("paymentCustomerSearch").value, /City Corner/);
  f.form.data.customerId = otherId;
  f.submit();
  assert.match(f.messages.at(-1), /account matching/);
  assert.equal(vm.runInContext("DB.receipts.length", f.context), 0);
});

test("customer search filters by name or ID, selects by keyboard and clears stale selection", () => {
  const f = setup();
  const search = f.element("paymentCustomerSearch"), results = f.element("paymentCustomerResults");
  search.value = "city";
  search.input();
  assert.match(results.innerHTML, /City Corner/);
  assert.doesNotMatch(results.innerHTML, /Green Market/);
  assert.equal(search.validationMessage, "Select customer");
  const option = { id: "paymentCustomerOption0", setAttribute() {}, scrollIntoView() {} };
  results.querySelectorAll = () => [option];
  search.keydown({ key: "ArrowDown", preventDefault() {} });
  assert.equal(search.attrs["aria-activedescendant"], option.id);
  search.keydown({ key: "Enter", preventDefault() {} });
  const otherId = vm.runInContext("DB.customers[1].id", f.context);
  assert.equal(f.element("paymentCustomerAccount").value, otherId);
  assert.equal(search.validationMessage, "");
  assert.equal(results.hidden, true);
  search.value = "missing";
  search.input();
  assert.equal(f.element("paymentCustomerAccount").value, "");
  assert.equal(search.validationMessage, "Select customer");
  assert.equal(f.element("paymentCustomerSearchStatus").textContent, "No customers found");
  search.value = otherId;
  search.input();
  assert.match(results.innerHTML, /City Corner/);
  search.keydown({ key: "Enter", preventDefault() {} });
  assert.equal(f.element("paymentCustomerAccount").value, otherId);
  search.keydown({ key: "Enter", preventDefault() {} });
  assert.equal(f.element("paymentCustomerAccount").value, otherId);
});

test("manual receipts credit the customer but do not allocate to an invoice", () => {
  const f = setup();
  Object.assign(f.form.data, { invoiceId: "", invoiceNumber: "EXT-101", notes: "Manual payment" });
  f.submit("print");
  const receipt = f.saved.receipts[0];
  assert.equal(receipt.kind, "manualPayment");
  assert.equal(receipt.invoiceNumber, "EXT-101");
  assert.equal(receipt.invoiceId, undefined);
  assert.equal(receipt.balanceDue, undefined);
  assert.equal(f.saved.invoices[0].status, "Sent");
  assert.equal(f.context.invoiceBalanceCents(f.saved.invoices[0]), 9600);
  assert.equal(f.context.getCustomerBalance("Green Market"), 76);
  assert.equal(f.context.summarizeDay(f.saved, "2026-03-02").expectedCash, 20);
  assert.match(f.printed.html, /Unlinked account payment/);
  assert.match(f.printed.html, /EXT-101/);
  assert.equal(f.context.validateDB(JSON.parse(JSON.stringify(f.saved))).receipts[0].notes, "Manual payment");
  const invalid = JSON.parse(JSON.stringify(f.saved));
  invalid.receipts[0].customerId = "missing";
  assert.throws(() => f.context.validateDB(invalid), /customer/);
});

test("manual payments require an account and cannot bypass existing invoice links", () => {
  const f = setup();
  Object.assign(f.form.data, { invoiceId: "", invoiceNumber: " inv-1001 " });
  f.submit();
  assert.match(f.messages.at(-1), /matching invoice/);
  f.form.data.invoiceNumber = "EXT-101";
  f.form.data.customerId = "missing";
  f.submit();
  assert.match(f.messages.at(-1), /account/);
  assert.equal(vm.runInContext("DB.receipts.length", f.context), 0);
  f.element("paymentInvoiceSearch").value = "INV-1001";
  vm.runInContext('DB.invoices[0].status = "Paid"', f.context);
  f.context.renderPaymentReceipts(f.container);
  f.element("paymentInvoiceSearch").input();
  assert.match(f.element("paymentInvoiceSearchStatus").textContent, /not available/);
});

test("partial matches require choosing an invoice or explicitly confirming a manual payment", () => {
  const f = setup();
  f.element("paymentInvoiceSearch").value = "INV-100";
  f.element("paymentInvoiceSearch").input();
  Object.assign(f.form.data, { invoiceId: "", invoiceNumber: "INV-100" });
  f.submit();
  assert.match(f.messages.at(-1), /confirm an unlinked account payment/);
  assert.equal(vm.runInContext("DB.receipts.length", f.context), 0);
  f.element("paymentUseManual").checked = true;
  f.submit();
  assert.equal(f.saved.receipts[0].kind, "manualPayment");
});

test("manual payment method details survive backups and count as non-cash", () => {
  const f = setup();
  Object.assign(f.form.data, { invoiceId: "", invoiceNumber: "EXT-201", paymentMethod: "Crypto",
    cryptoAddress: "wallet", cryptoNetwork: "network" });
  f.submit();
  assert.equal(f.saved.receipts[0].cryptoNetwork, "network");
  assert.equal(f.context.validateDB(JSON.parse(JSON.stringify(f.saved))).receipts[0].cryptoAddress, "wallet");
  assert.equal(f.context.summarizeDay(f.saved, "2026-03-02").expectedCash, 0);
  assert.equal(f.context.summarizeDay(f.saved, "2026-03-02").categories.find((c) => c.key === "Account payment (non-cash)").total, 20);
});

test("manual check attachments are retained, and failed saves roll back account credits", () => {
  const f = setup();
  Object.assign(f.form.data, { invoiceId: "", invoiceNumber: "EXT-301", paymentMethod: "Check",
    bankName: "Bank", checkNumber: "42", attachment: "data:image/png;base64,YWJj" });
  f.failWrite = true;
  f.submit();
  assert.equal(f.context.getCustomerBalance("Green Market"), 96);
  assert.match(f.messages.at(-1), /could not be saved/i);
  f.failWrite = false;
  f.submit();
  const receipt = f.context.validateDB(JSON.parse(JSON.stringify(f.saved))).receipts[0];
  assert.equal(receipt.attachment, "data:image/png;base64,YWJj");
  assert.equal(receipt.checkNumber, "42");
  assert.equal(f.context.getCustomerBalance("Green Market"), 76);
});

test("selection displays invoice summary and remaining balance without adding tax", () => {
  const f = setup();
  vm.runInContext(`DB.invoices[0].customerEmail = "invoice@example.com"; DB.invoices[0].customerPhone = "555-0123";
    DB.invoices[0].taxRate = 10; DB.invoices[0].taxAmount = 8.73;`, f.context);
  f.element("paymentInvoiceSearch").value = "INV-1001";
  f.element("invoicePaymentAmount").value = "20.25";
  f.element("paymentInvoiceSearch").input();
  assert.match(f.element("paymentFoundInvoiceDetails").textContent, /INV-1001.*Green Market.*\$96\.00/);
  assert.equal(f.element("paymentInvoicePayable").textContent, "$96.00");
  assert.equal(f.element("paymentInvoiceBalance").textContent, "$75.75");
  f.element("invoicePaymentAmount").value = "96.01";
  f.element("invoicePaymentAmount").input();
  assert.equal(f.element("paymentInvoiceBalance").textContent, "—");
  f.form.data.amount = "20.25";
  f.form.data.notes = " Thank you <customer> ";
  f.submit();
  assert.equal(f.saved.receipts[0].invoiceTaxAmount, 8.73);
  assert.equal(f.saved.receipts[0].amountPayable, 96);
  assert.equal(f.saved.receipts[0].balanceDue, 75.75);
  assert.equal(f.saved.receipts[0].notes, "Thank you <customer>");
  assert.match(f.context.formatPaymentReceipt(f.saved.receipts[0]), /Invoice tax: \$8\.73/);
  assert.equal(f.context.validateDB(JSON.parse(JSON.stringify(f.saved))).receipts[0].notes, "Thank you <customer>");
});

test("payment method fields toggle and only valid relevant details are saved", () => {
  const f = setup();
  f.form.change({ target: { name: "paymentMethod", value: "Bank transfer" } });
  assert.equal(f.element("paymentBankFields").hidden, false);
  assert.equal(f.element("paymentBankFields").disabled, false);
  assert.equal(f.element("paymentCardFields").disabled, true);
  f.form.change({ target: { name: "paymentMethod", value: "Card" } });
  assert.equal(f.element("paymentBankFields").hidden, true);
  assert.equal(f.element("paymentBankFields").disabled, true);
  assert.equal(f.element("paymentCardFields").hidden, false);
  f.form.data.paymentMethod = "Card";
  f.form.data.cardLast4 = "1234567890123456";
  f.submit();
  assert.match(f.messages.at(-1), /too long/);
  f.form.data.cardLast4 = "12ab";
  f.submit();
  assert.match(f.messages.at(-1), /four card digits/);
  f.form.data.cardLast4 = "1234";
  f.form.data.checkReference = "should not persist";
  f.submit();
  assert.equal(f.saved.receipts[0].cardLast4, "1234");
  assert.equal(f.saved.receipts[0].bankAccount, "");
  assert.equal(f.saved.receipts[0].checkReference, "");
  assert.match(f.context.formatPaymentReceipt(f.saved.receipts[0]), /Card last 4 digits: 1234/);
  const invalid = JSON.parse(JSON.stringify(f.saved));
  invalid.receipts[0].cardLast4 = "1234567890123456";
  assert.throws(() => f.context.validateDB(invalid), /cardLast4/);
});

test("crypto and check details are required, saved, shared, printed and validated", () => {
  for (const [method, fieldset, data, missingPattern] of [
    ["Crypto", "paymentCryptoFields", { cryptoAddress: " wallet <123> ", cryptoNetwork: " Ethereum " }, /Wallet ID/],
    ["Check", "paymentCheckFields", { bankName: "Bank <A>", checkNumber: " CH-42 " }, /Bank name and check number/]
  ]) {
    const f = setup();
    f.form.change({ target: { name: "paymentMethod", value: method } });
    assert.equal(f.element(fieldset).hidden, false);
    assert.equal(f.element(fieldset).disabled, false);
    f.form.data.paymentMethod = method;
    f.form.data.bankName = "";
    f.submit();
    assert.match(f.messages.at(-1), missingPattern);
    Object.assign(f.form.data, data);
    f.form.data.signature = "Jane <Doe>";
    f.submit("print");
    const receipt = f.saved.receipts[0];
    assert.equal(receipt.customerId, f.customerId);
    assert.match(f.printed.html, /<table>/);
    assert.match(f.printed.html, /Authorized Online Signature/);
    assert.match(f.printed.html, /Jane &lt;Doe&gt;/);
    const normalized = f.context.validateDB(JSON.parse(JSON.stringify(f.saved))).receipts[0];
    if (method === "Crypto") {
      assert.equal(normalized.cryptoAddress, "wallet <123>");
      assert.equal(normalized.cryptoNetwork, "Ethereum");
      assert.match(f.context.formatPaymentReceipt(receipt), /Wallet ID: wallet <123>/);
      assert.match(f.printed.html, /wallet &lt;123&gt;/);
      normalized.cryptoAddress = "";
    } else {
      assert.equal(normalized.checkNumber, "CH-42");
      assert.match(f.context.formatPaymentReceipt(receipt), /Check number: CH-42/);
      assert.match(f.printed.html, /Bank &lt;A&gt;/);
      normalized.checkNumber = "";
    }
    const invalid = JSON.parse(JSON.stringify(f.saved));
    invalid.receipts[0] = normalized;
    assert.throws(() => f.context.validateDB(invalid), /wallet|check/i);
    invalid.receipts[0] = { ...receipt, customerId: "not-an-account" };
    assert.throws(() => f.context.validateDB(invalid), /customer/);
    f.form.change({ target: { name: "paymentMethod", value: "Cash" } });
    assert.equal(f.element(fieldset).disabled, true);
    assert.equal(f.element(fieldset).hidden, true);
  }
});

test("crypto network is required for new payments but older receipts remain valid", () => {
  const f = setup();
  Object.assign(f.form.data, { paymentMethod: "Crypto", cryptoAddress: "wallet" });
  f.submit();
  assert.match(f.messages.at(-1), /network is required/);
  f.form.data.cryptoNetwork = "Bitcoin";
  f.submit();
  assert.match(f.context.formatPaymentReceipt(f.saved.receipts[0]), /Network: Bitcoin/);
  const legacy = JSON.parse(JSON.stringify(f.saved));
  delete legacy.receipts[0].cryptoNetwork;
  assert.equal(f.context.validateDB(legacy).receipts[0].cryptoAddress, "wallet");
});

test("settlement status follows the entered payment and is included in the receipt", () => {
  const f = setup();
  f.element("paymentInvoiceSearch").value = "INV-1001";
  const amount = f.element("invoicePaymentAmount");
  amount.value = "20";
  f.element("paymentInvoiceSearch").input();
  assert.equal(f.element("paymentSettlementStatus").textContent, "Partial");
  amount.value = "96";
  amount.input();
  assert.equal(f.element("paymentSettlementStatus").textContent, "Fully settled");
  amount.value = "96.01";
  amount.input();
  assert.equal(f.element("paymentSettlementStatus").textContent, "—");
  f.form.data.amount = "96";
  f.submit();
  assert.match(f.context.formatPaymentReceipt(f.saved.receipts[0]), /Settlement status: Fully settled/);
});

test("optional payment images are saved, downloadable and validated without duplicate submissions", async () => {
  for (const [method, id, fields] of [
    ["Check", "paymentCheckAttachment", { bankName: "Bank", checkNumber: "123" }],
    ["Bank transfer", "paymentBankAttachment", {}]
  ]) {
    const f = setup();
    const image = "data:image/png;base64,YWJj";
    let reader;
    f.context.FileReader = class {
      constructor() { reader = this; }
      readAsDataURL() {}
    };
    Object.assign(f.form.data, fields, { paymentMethod: method });
    f.element(id).files = [{ type: "image/png", size: 3 }];
    f.submit();
    f.submit();
    assert.equal(vm.runInContext("DB.receipts.length", f.context), 0);
    reader.result = image;
    reader.onload();
    await new Promise(setImmediate);
    assert.equal(f.saved.receipts.length, 1);
    assert.equal(f.context.validateDB(JSON.parse(JSON.stringify(f.saved))).receipts[0].attachment, image);
    f.context.renderPaymentReceipts(f.container);
    assert.match(f.container.innerHTML, /download="receipt-attachment"/);
    const invalid = JSON.parse(JSON.stringify(f.saved));
    invalid.receipts[0].attachment = "data:text/html;base64,YWJj";
    assert.throws(() => f.context.validateDB(invalid), /attachment/);
    invalid.receipts[0].attachment = image;
    invalid.receipts[0].paymentMethod = "Cash";
    assert.throws(() => f.context.validateDB(invalid), /attachment/);
  }
});

test("invalid images, read errors and storage failures do not save a receipt", async () => {
  for (const mode of ["type", "size", "read", "storage"]) {
    const f = setup();
    f.form.data.paymentMethod = "Bank transfer";
    f.element("paymentBankAttachment").files = [{
      type: mode === "type" ? "image/svg+xml" : "image/png",
      size: mode === "size" ? 1024 * 1024 + 1 : 3
    }];
    f.context.FileReader = class {
      readAsDataURL() {
        if (mode === "read") this.onerror();
        else { this.result = "data:image/png;base64,YWJj"; this.onload(); }
      }
    };
    if (mode === "storage") f.failWrite = true;
    f.submit();
    await new Promise(setImmediate);
    assert.equal(vm.runInContext("DB.receipts.length", f.context), 0, mode);
    assert.match(f.messages.at(-1), /could not be saved/i);
    assert.equal(f.form.inert, false);
  }
});

test("attachment validation enforces the exact 1 MB limit", () => {
  const f = setup();
  const dataUrl = (bytes) => `data:image/png;base64,${Buffer.alloc(bytes).toString("base64")}`;
  assert.equal(f.context.validReceiptAttachment(dataUrl(1024 * 1024)), true);
  assert.equal(f.context.validReceiptAttachment(dataUrl(1024 * 1024 + 1)), false);
  assert.equal(f.context.validReceiptAttachment("data:image/png;base64,YQ="), false);
});

test("save and print saves once and reports print failure without losing the receipt", () => {
  const f = setup();
  f.form.data.paymentMethod = "Bank transfer";
  f.form.data.checkReference = "CHK-7";
  f.form.data.notes = "Paid <partially>";
  f.submit("print");
  assert.equal(f.saved.receipts.length, 1);
  assert.equal(f.saved.receipts[0].checkReference, "CHK-7");
  assert.equal(f.printed.printing, true);
  assert.match(f.printed.html, /CHK-7/);
  assert.match(f.printed.html, /Paid &lt;partially&gt;/);
  assert.equal(f.classes.has("printing-payment-receipt"), false);
  const failed = setup();
  failed.failPrint = true;
  failed.submit("print");
  assert.equal(failed.saved.receipts.length, 1);
  assert.equal(failed.classes.has("printing-payment-receipt"), false);
  assert.match(failed.messages.at(-1), /saved, but printing failed/);
  assert.equal(failed.navigated, "paymentreceipts");
});

test("legacy unlinked payments remain available to print and share on the Receipts page", () => {
  const f = setup();
  vm.runInContext(`DB.receipts.push({id: "legacy", number: "RCT-1001", date: "2026-03-02",
    customer: "Green Market", amount: 10, paymentMethod: "Cash", signature: "Jane"}); saveDB();`, f.context);
  f.context.renderPaymentReceipts(f.container);
  assert.match(f.container.innerHTML, /RCT-1001/);
  assert.doesNotMatch(f.container.innerHTML, />undefined</);
  f.printButton.dataset.printPayment = "legacy";
  f.printButton.click();
  assert.match(f.printed.html, /\$10\.00/);
  assert.doesNotMatch(f.printed.html, /Invoice number/);
});

test("older linked invoice payments without an account ID remain valid", () => {
  const f = setup();
  f.submit();
  const legacy = JSON.parse(JSON.stringify(f.saved));
  delete legacy.receipts[0].customerId;
  assert.equal(f.context.validateDB(legacy).receipts[0].invoiceId, f.invoiceId);
});

test("backup validation rejects tampered invoice payment links and balances", () => {
  const f = setup();
  f.submit();
  const invalid = JSON.parse(JSON.stringify(f.saved));
  invalid.receipts[0].balanceDue = 0;
  assert.throws(() => f.context.validateDB(invalid), /balance/);
  invalid.receipts[0].balanceDue = 76;
  invalid.receipts[0].invoiceId = "missing";
  assert.throws(() => f.context.validateDB(invalid), /match an issued invoice/);
  invalid.receipts[0].invoiceId = f.invoiceId;
  invalid.invoices[0].status = "Paid";
  assert.throws(() => f.context.validateDB(invalid), /outstanding balance/);
});
