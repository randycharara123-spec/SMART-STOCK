const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function setup() {
  const context = vm.createContext({
    console, document: { addEventListener() {} },
    localStorage: { getItem() { return null; }, setItem() {} }
  });
  for (const file of ["storage.js", "invoices.js", "creditnotes.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", file), "utf8"), context);
  }
  vm.runInContext("DB = validateDB(sampleDB())", context);
  return context;
}

test("linked credits copy invoice lines, limit cumulative quantities and retain stock", () => {
  const context = setup();
  const result = vm.runInContext(`(() => {
    const invoice = DB.invoices[0];
    const stock = DB.products[0].stock;
    const data = {number: "CN-1001", customer: invoice.customer, date: invoice.date, reason: "", discountRate: 0, taxRate: 0};
    const line = {...invoice.items[0], invoiceLine: 0, qty: 2};
    const credit = buildCreditNote(data, [line], invoice.id);
    DB.creditNotes.push(credit);
    const restored = validateDB(JSON.parse(JSON.stringify(DB)));
    return {credit, restored: restored.creditNotes[0], stock, after: DB.products[0].stock};
  })()`, context);
  assert.equal(result.credit.amount, 48);
  assert.equal(result.restored.items[0].invoiceLine, 0);
  assert.equal(result.restored.invoiceId, result.credit.invoiceId);
  assert.equal(result.after, result.stock);
  assert.throws(() => vm.runInContext(`buildCreditNote(
    {number:"CN-1002", customer:DB.invoices[0].customer, date:"2026-01-01", reason:""},
    [{...DB.invoices[0].items[0], invoiceLine:0, qty:3}], DB.invoices[0].id)`, context), /remaining invoiced quantity/);
  assert.throws(() => vm.runInContext(`buildCreditNote(
    {number:"CN-1002", customer:DB.invoices[0].customer, date:"2026-01-01", reason:""},
    [{...DB.invoices[0].items[0], invoiceLine:0, qty:1, price:0.01}], DB.invoices[0].id)`, context), /must match/);
  assert.throws(() => vm.runInContext(`(() => {
    const backup = JSON.parse(JSON.stringify(DB));
    backup.creditNotes[0].items[0].qty = 5;
    return validateDB(backup);
  })()`, context), /quantity exceeds/);
});

test("linked partial credits allocate invoice rounding without over-crediting", () => {
  const context = setup();
  const amounts = vm.runInContext(`(() => {
    const invoice = DB.invoices[0];
    invoice.items = [{productId: DB.products[0].id, name: DB.products[0].name, qty: 3, price: 0.05, cost: 0}];
    invoice.discountRate = 10; invoice.taxRate = 0; invoice.total = invoiceTotals(invoice.items, 10, 0).total;
    const amounts = [];
    for (let i = 0; i < 3; i++) {
      const note = buildCreditNote({number: "CN-" + i, customer: invoice.customer, date: invoice.date, reason: ""},
        [{...invoice.items[0], qty: 1, invoiceLine: 0}], invoice.id);
      DB.creditNotes.push(note); amounts.push(note.amount);
    }
    return amounts;
  })()`, context);
  assert.deepEqual(Array.from(amounts), [0.04, 0.05, 0.04]);
  assert.equal(vm.runInContext("validateDB(DB).creditNotes.length", context), 3);
  const totals = vm.runInContext("DB.creditNotes.map(savedCreditTotals)", context);
  assert.deepEqual(Array.from(totals, (entry) => entry.discount), [0.01, 0, 0.01]);
  assert.deepEqual(Array.from(totals, (entry) => entry.itemsTotal), [0.05, 0.05, 0.05]);
  vm.runInContext("DB.creditNotes[1].amount = 0.04", context);
  assert.equal(vm.runInContext("savedCreditTotals(DB.creditNotes[1])", context), null);
});

test("standalone credit notes retain editable amounts and legacy notes remain valid", () => {
  const context = setup();
  const result = vm.runInContext(`(() => {
    const data = {number: "CN-1001", customer: "Walk-in", date: "2026-01-01", reason: "Adjustment", discountRate: "10", taxRate: "5"};
    const note = buildCreditNote(data, [{name:"Service", qty:2, price:10}], "");
    DB.creditNotes.push(note, {id:"old", number:"CN-OLD", customer:"Walk-in", date:"2026-01-01", reason:"", amount:4});
    return validateDB(DB).creditNotes;
  })()`, context);
  assert.equal(result[0].amount, 18.9);
  assert.equal(result[0].items[0].name, "Service");
  assert.equal(result[1].amount, 4);
});

test("credit drafts persist without reserving quantities or affecting accounting", () => {
  const context = setup();
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/endofday.js"), "utf8"), context);
  const result = vm.runInContext(`(() => {
    const invoice = DB.invoices[0];
    invoice.status = "Sent";
    const data = {number:"DRAFT-1", customer:invoice.customer, date:invoice.date, reason:"", discountRate:0, taxRate:0};
    const line = {...invoice.items[0], invoiceLine:0, qty:3};
    const draft = buildCreditNote(data, [line], invoice.id);
    draft.status = "Draft"; DB.creditNotes.push(draft);
    const second = buildCreditNote({...data, number:"DRAFT-2"}, [line], invoice.id);
    second.status = "Draft"; DB.creditNotes.push(second);
    const issued = buildCreditNote({...data, number:"ISSUED"}, [line], invoice.id);
    DB.creditNotes.push(issued);
    DB = validateDB(DB);
    return { drafts: DB.creditNotes.filter(n => n.status === "Draft").length,
      quantities: creditedInvoiceQuantities(invoice.id, invoice.items.length)[0],
      balance: invoiceBalanceCents(invoice), credit: getCustomerLedger(invoice.customer).credit,
      summary: getFinancialSummary().creditNotes,
      daily: summarizeDay(DB, invoice.date).categories.find(c => c.key === "Return Sale Credit").count };
  })()`, context);
  assert.equal(result.drafts, 2);
  assert.equal(result.quantities, 3);
  assert.equal(result.balance, 2400);
  assert.equal(result.credit, 72);
  assert.equal(result.summary, 72);
  assert.equal(result.daily, 1);
});

test("invoice and credit prints include the Trovox footer and preserve credit rounding", () => {
  const context = setup();
  let html = "", prints = 0, message = "";
  context.document.documentElement = { lang: "en", dir: "ltr" };
  context.window = { open: () => ({
    document: { write(value) { html = value; }, close() {} },
    focus() {}, print() { prints++; }
  }) };
  context.uiTranslate = (value) => value;
  context.toast = (value) => { message = value; };
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/pdf.js"), "utf8"), context);
  context.printDocument("invoice", vm.runInContext("DB.invoices[0].id", context));
  assert.match(html, /Invoice INV-1001/);
  assert.match(html, /<footer>Thank you for using Trovox!<\/footer>/);
  context.printCreditDocument({
    number: "CN-1", customer: "<customer>", date: "2026-01-01",
    reason: "<reason>", currency: "USD", discountRate: 10, taxRate: 0,
    amount: 0.05, items: [{ name: "<item>", qty: 1, price: 0.05 }]
  }, { itemsTotal: 0.05, discount: 0, tax: 0 });
  assert.match(html, /Credit note CN-1/);
  assert.match(html, /&lt;customer&gt;/);
  assert.match(html, /&lt;reason&gt;/);
  assert.match(html, /&lt;item&gt;/);
  assert.match(html, /Discount \(10%\): − \$0\.00/);
  assert.match(html, /<h2 class="right">Total: \$0\.05<\/h2>/);
  assert.match(html, /<footer>Thank you for using Trovox!<\/footer>/);
  assert.equal(prints, 2);
  context.printCreditDocument({
    number: "CN-OLD", customer: "Customer", date: "2026-01-01", reason: "Adjustment", amount: 4
  }, null);
  assert.match(html, /Credit note CN-OLD/);
  assert.match(html, /<h2 class="right">Total: \$4\.00<\/h2>/);
  assert.doesNotMatch(html, /<table>|Items Total/);
  assert.equal(prints, 3);
  context.window.open = () => null;
  context.printDocument("invoice", vm.runInContext("DB.invoices[0].id", context));
  assert.match(message, /blocked/);
  assert.equal(prints, 3);
});

test("credit note print validates and prints the current form without saving", () => {
  const context = setup();
  const elements = {};
  const element = (id) => elements[id] ||= {
    textContent: "", addEventListener(type, handler) { this[type] = handler; }
  };
  const fields = {
    ".credit-name": { value: "Service" }, ".credit-qty": { value: "1" },
    ".credit-price": { value: "10" }, ".credit-line-number": {}, ".credit-line-total": {}
  };
  const row = { dataset: {}, classList: { toggle() {} }, querySelector: (selector) => fields[selector] };
  const rows = element("creditRows");
  rows.appendChild = () => {};
  rows.querySelectorAll = () => [row];
  const form = element("creditForm");
  form.elements = {
    discountRate: { value: "10", addEventListener() {} },
    taxRate: { value: "5", addEventListener() {} }
  };
  let valid = true, printed = null, message = "";
  form.reportValidity = () => valid;
  context.document.getElementById = element;
  context.document.createElement = () => row;
  context.FormData = class {
    *[Symbol.iterator]() {
      yield* Object.entries({ number: "CN-PRINT", customer: "Customer", date: "2026-01-01", reason: "", discountRate: "10", taxRate: "5" });
    }
  };
  context.openModal = () => {};
  context.setupDocumentProductSearch = () => () => {};
  context.printCreditDocument = (note, totals) => { printed = { note, totals }; };
  context.toast = (text) => { message = text; };
  context.editCreditNote();
  const count = vm.runInContext("DB.creditNotes.length", context);
  valid = false;
  element("printCreditBtn").click();
  assert.equal(printed, null);
  valid = true;
  fields[".credit-price"].value = "0";
  element("printCreditBtn").click();
  assert.match(message, /greater than zero/);
  assert.equal(printed, null);
  fields[".credit-price"].value = "10";
  element("printCreditBtn").click();
  assert.equal(printed.note.amount, 9.45);
  assert.equal(printed.totals.discount, 1);
  assert.equal(printed.totals.tax, 0.45);
  assert.equal(vm.runInContext("DB.creditNotes.length", context), count);
});

test("invoice selector links, restores cancelled choices, and unlinks without losing items", () => {
  const context = setup(), elements = {};
  const element = (id) => elements[id] ||= {
    value: "", addEventListener(type, handler) { this[type] = handler; }
  };
  const field = (value = "") => ({ value, addEventListener() {} });
  const form = element("creditForm");
  form.elements = { customer: field(), discountRate: field("0"), taxRate: field("0") };
  const rows = element("creditRows");
  rows.children = [];
  rows.appendChild = (row) => rows.children.push(row);
  rows.querySelectorAll = () => rows.children;
  Object.defineProperty(rows, "innerHTML", { set() { rows.children = []; } });
  context.document.getElementById = element;
  context.document.createElement = () => {
    const fields = {
      ".credit-name": field(), ".credit-qty": field("1"), ".credit-price": field("0"),
      ".credit-line-number": {}, ".credit-line-total": {}, ".credit-barcode": {}, ".credit-pack": {}
    };
    fields[".credit-qty"].removeAttribute = () => {};
    const row = { dataset: {}, classList: { toggle() {} }, querySelector: (selector) => fields[selector] };
    Object.defineProperty(row, "innerHTML", { set(html) {
      for (const [selector, className] of [[".credit-name", "credit-name"], [".credit-qty", "credit-qty"], [".credit-price", "credit-price"]]) {
        fields[selector].value = html.match(new RegExp(`class="${className}"[^>]*value="([^"]*)"`))[1];
      }
    } });
    return row;
  };
  let enabled = true, confirmed = false, message = "", selectProduct;
  context.openModal = () => {};
  context.setupDocumentProductSearch = (_form, callback) => {
    selectProduct = callback;
    return (value) => { enabled = value; };
  };
  context.uiTranslate = (value) => value;
  context.confirm = () => confirmed;
  context.toast = (value) => { message = value; };
  context.editCreditNote();
  const selector = element("creditInvoice");
  const invoice = vm.runInContext("DB.invoices[0]", context);
  element("addCreditLine").click();
  const first = rows.children[0], second = rows.children[1];
  rows.focusin({ target: { closest() { return first; } } });
  selectProduct({ id: "p2", name: "Scanned item", barcode: "001", packSize: 12, price: 4 });
  assert.equal(first.querySelector(".credit-name").value, "Scanned item");
  assert.equal(first.querySelector(".credit-barcode").textContent, "001");
  assert.equal(first.querySelector(".credit-pack").textContent, 12);
  assert.equal(second.querySelector(".credit-name").value, "");
  selector.value = invoice.id;
  selector.change();
  assert.equal(selector.value, "");
  assert.equal(rows.children[0].querySelector(".credit-name").value, "Scanned item");
  confirmed = true;
  selector.value = invoice.id;
  selector.change();
  assert.equal(form.elements.customer.value, invoice.customer);
  assert.equal(form.elements.customer.readOnly, true);
  assert.equal(enabled, false);
  assert.equal(rows.children[0].dataset.invoiceLine, "0");
  confirmed = false;
  selector.value = "";
  selector.change();
  assert.equal(selector.value, invoice.id);
  assert.equal(enabled, false);
  confirmed = true;
  selector.value = "";
  selector.change();
  assert.equal(form.elements.customer.readOnly, false);
  assert.equal(enabled, true);
  assert.equal(rows.children[0].dataset.invoiceLine, undefined);
  assert.equal(rows.children[0].querySelector(".credit-name").value, invoice.items[0].name);
  assert.equal(message, "");
  vm.runInContext(`DB.creditNotes.push({ invoiceId: DB.invoices[0].id,
    items: DB.invoices[0].items.map((item, index) => ({ invoiceLine: index, qty: item.qty })) })`, context);
  selector.value = invoice.id;
  selector.change();
  assert.equal(selector.value, "");
  assert.match(message, /no remaining items/);
  assert.equal(enabled, true);
});
