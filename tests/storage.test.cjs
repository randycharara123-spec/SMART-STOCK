const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../js/storage.js"), "utf8");

test("End of Day does not export a backup; separate export remains available", async () => {
  const business = createContext().validateDB(createContext().sampleDB());
  business.expenses.push({ id: "expense", date: "2026-03-10", description: "Rent", category: "Other", amount: 10 });
  business.expenses.push({ id: "old-expense", date: "2025-03-09", description: "Previous year", category: "Other", amount: 20 });
  const events = {};
  const elements = {};
  const blobs = [];
  const downloads = [];
  const errors = [];
  let modalCount = 0;
  let failDownload = false;
  const getElement = (id) => elements[id] ||= {
    value: "", reportValidity: () => true, addEventListener(type, handler) { this[type] = handler; }
  };
  const context = vm.createContext({
    DB: business, Blob,
    now: () => "2026-03-10", money: (value) => `$${value}`, escapeHTML: (value) => String(value),
    uid: () => "TX-test", saveDB() {},
    FormData: class { *[Symbol.iterator]() { yield ["type", "Purchase"]; yield ["amount", "3"]; yield ["note", "supplies"]; } },
    console: { error() {} },
    document: {
      addEventListener(type, handler) { events[type] = handler; },
      getElementById: getElement,
      createElement() { return { click() { downloads.push(this.download); } }; }
    },
    URL: {
      createObjectURL(blob) { if (failDownload) throw new Error("downloads unavailable"); blobs.push(blob); return "blob:test"; },
      revokeObjectURL() {}
    },
    setTimeout(callback) { callback(); },
    openModal() { modalCount++; },
    toast(message, type) { errors.push({ message, type }); }
  });
  for (const file of ["enhancements.js", "endofday.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", file), "utf8"), context);
  }
  events.DOMContentLoaded();
  getElement("endOfDayBtn").click();
  assert.equal(modalCount, 1);
  assert.equal(downloads.length, 0);
  context.exportDB();
  assert.equal(downloads.length, 1);
  assert.match(downloads[0], /\.json$/);
  const exported = JSON.parse(await blobs[0].text());
  assert.deepEqual(exported, JSON.parse(JSON.stringify(business)));
  assert.deepEqual(exported.expenses.map((expense) => expense.id), ["expense", "old-expense"]);
  assert.ok(["products", "stockMoves", "invoices", "receipts", "quotations", "creditNotes", "customers", "expenses", "transactions", "annualArchives", "dailyReports"].every((key) => Array.isArray(exported[key])));
  assert.doesNotThrow(() => createContext().validateDB(exported));
  getElement("eodDate").change({ target: { value: "2026-03-09" } });
  assert.equal(modalCount, 2);
  assert.equal(downloads.length, 1);
  getElement("eodTxForm").submit({ preventDefault() {}, target: { reportValidity: () => true } });
  assert.equal(modalCount, 3);
  assert.equal(downloads.length, 1);
  assert.equal(context.DB.transactions.at(-1).amount, 3);
  failDownload = true;
  getElement("endOfDayBtn").click();
  assert.equal(modalCount, 4);
  assert.equal(downloads.length, 1);
  context.exportDB();
  assert.match(errors.at(-1).message, /Could not export backup: downloads unavailable/);
  assert.equal(errors.at(-1).type, "error");
});

function createContext() {
  const context = vm.createContext({
    console,
    document: { addEventListener() {} },
    localStorage: { getItem() { return null; }, setItem() {} }
  });
  vm.runInContext(source, context);
  return context;
}

test("date formatting keeps numeric digits in English", () => {
  const context = createContext();
  assert.match(context.formatDate("2024-12-03"), /^[0-9]+\/[0-9]+\/[0-9]{4}$/);
});

test("validates all persisted collections and reports malformed records", () => {
  const context = createContext();
  const db = context.sampleDB();
  const validated = context.validateDB(db);
  assert.equal(validated.products.length, 3);
  assert.equal(validated.invoices[0].items[0].cost, 18);
  assert.equal(validated.invoices[0].items[0].productId, validated.products[0].id);
  assert.equal(context.escapeHTML(`<script>" & 'x'</script>`), "&lt;script&gt;&quot; &amp; &#039;x&#039;&lt;/script&gt;");
  assert.equal(context.nextDocumentNumber("INV", validated.invoices), "INV-1002");
  assert.throws(() => context.validateDB({}), /must be an array/);

  db.expenses.push({ id: "bad-expense", description: "Broken", date: "today", category: "Other", amount: "not a number" });
  assert.throws(() => context.validateDB(db), /Invalid "amount" value/);
});

test("rejects duplicate product SKUs and invoice numbers in imported backups", () => {
  const context = createContext();
  const db = context.sampleDB();
  db.products.push({ ...db.products[0], id: "duplicate-product" });
  assert.throws(() => context.validateDB(db), /duplicate product SKU/);

  const another = context.sampleDB();
  another.invoices.push({ ...another.invoices[0], id: "duplicate-invoice" });
  assert.throws(() => context.validateDB(another), /duplicate invoice number/);
});

test("products may omit SKUs while legacy SKUs remain unique", () => {
  const context = createContext();
  const db = context.sampleDB();
  delete db.products[0].sku;
  db.products[1].sku = "";
  const restored = context.validateDB(JSON.parse(JSON.stringify(context.validateDB(db))));
  assert.equal(restored.products[0].sku, "");
  assert.equal(restored.products[1].sku, "");
  assert.equal(restored.products[2].sku, db.products[2].sku);
});

test("product customer links and optional reorder levels survive backups", () => {
  const context = createContext();
  const db = context.sampleDB();
  db.products[0].customerId = db.customers[0].id;
  db.products[0].supplier = "Supplier <A>";
  db.products[0].reorder = null;
  const restored = context.validateDB(JSON.parse(JSON.stringify(context.validateDB(db))));
  assert.equal(restored.products[0].customerId, db.customers[0].id);
  assert.equal(restored.products[0].supplier, "Supplier <A>");
  assert.equal(restored.products[1].supplier, "");
  assert.equal(restored.products[0].reorder, null);
  assert.equal(restored.products[1].reorder, db.products[1].reorder);
  db.products[0].customerId = "missing";
  assert.throws(() => context.validateDB(db), /customer that does not exist/);
});

test("product locations survive validation and legacy products remain unassigned", () => {
  const context = createContext();
  const db = context.sampleDB();
  db.products[0].location = "Store";
  db.products[1].location = "Warehouse";
  const validated = context.validateDB(db);
  assert.deepEqual(Array.from(validated.products, (product) => product.location), ["Store", "Warehouse", ""]);
  assert.deepEqual(JSON.parse(JSON.stringify(validated.products.map((product) => product.stockByLocation))),
    [{ Store: 42, Warehouse: 0 }, { Store: 0, Warehouse: 8 }, { Store: 75, Warehouse: 0 }]);
  assert.deepEqual(Array.from(context.validateDB(JSON.parse(JSON.stringify(validated))).products, (product) => product.location),
    ["Store", "Warehouse", ""]);
  const invalidCounts = JSON.parse(JSON.stringify(validated));
  invalidCounts.products[0].stockByLocation.Store -= 1;
  assert.throws(() => context.validateDB(invalidCounts), /Stock total does not match location counts/);
  db.products[2].location = "Other";
  assert.throws(() => context.validateDB(db), /Invalid product location/);
  db.products[2].location = null;
  assert.throws(() => context.validateDB(db), /Invalid product location/);
});

test("product prices persist through backups and legacy prices remain unset", () => {
  const context = createContext();
  const db = context.sampleDB();
  Object.assign(db.products[0], { priceA: 5.25, priceB: 0, priceC: 6, retailPrice: 7.5 });
  const restored = context.validateDB(JSON.parse(JSON.stringify(context.validateDB(db))));
  assert.deepEqual(
    [restored.products[0].priceA, restored.products[0].priceB, restored.products[0].priceC, restored.products[0].retailPrice],
    [5.25, 0, 6, 7.5]
  );
  assert.deepEqual(
    [restored.products[1].priceA, restored.products[1].priceB, restored.products[1].priceC, restored.products[1].retailPrice],
    [null, null, null, null]
  );
  for (const field of ["priceA", "priceB", "priceC", "retailPrice"]) {
    const invalid = context.sampleDB();
    invalid.products[0][field] = -1;
    assert.throws(() => context.validateDB(invalid), /Invalid/);
  }
});

test("receipt records survive validation and older backups remain compatible", () => {
  const context = createContext();
  const db = context.sampleDB();
  delete db.receipts;
  assert.equal(context.validateDB(db).receipts.length, 0);
  const receipt = {
    id: "r1", number: "RCT-1001", date: "2026-03-04", customer: "Green Market",
    amount: 25.5, paymentMethod: "Card", signature: "Jane"
  };
  db.receipts = [receipt];
  assert.deepEqual(JSON.parse(JSON.stringify(context.validateDB(db).receipts)), [receipt]);
  context.testDB = context.validateDB(db);
  assert.equal(vm.runInContext('DB = testDB; getCustomerBalance("Green Market")', context), -25.5);
  assert.equal(vm.runInContext("getFinancialSummary().sales", context), 96);
  db.receipts.push({ ...receipt, id: "r2", number: "rct-1001" });
  assert.throws(() => context.validateDB(db), /duplicate receipt number/);
  db.receipts.pop();
  for (const [field, value, message] of [
    ["date", "2026-02-30", /receipt date/],
    ["amount", 0, /amount/],
    ["amount", 1.001, /receipt amount/],
    ["paymentMethod", "Unknown", /payment method/],
    ["signature", "  ", /signature/]
  ]) {
    db.receipts[0] = { ...receipt, [field]: value };
    assert.throws(() => context.validateDB(db), message);
  }
  db.receipts = null;
  assert.throws(() => context.validateDB(db), /receipts.*must be an array/);
});

test("calculates paid sales, cost, expenses, credits, and customer balances consistently", () => {
  const context = createContext();
  const db = context.sampleDB();
  db.invoices.push({
    id: "sent-1", number: "INV-2000", customer: "Green Market", date: "2026-01-01",
    status: "Sent", total: 55, items: [{ productId: "", name: "Rice 5kg", qty: 1, price: 55 }]
  });
  db.invoices.push({
    id: "draft-1", number: "INV-2001", customer: "Green Market", date: "2026-01-01",
    status: "Draft", total: 20, items: [{ productId: "", name: "Rice 5kg", qty: 1, price: 20 }]
  });
  db.creditNotes.push({ id: "credit-1", number: "CN-1", customer: "Green Market", date: "2026-01-01", amount: 5, reason: "" });
  db.expenses.push({ id: "expense-1", description: "Delivery", date: "2026-01-01", category: "Operations", amount: 10 });
  context.testDB = db;

  const summary = vm.runInContext("DB = testDB; getFinancialSummary()", context);
  assert.deepEqual(JSON.parse(JSON.stringify(summary)), {
    sales: 91, creditNotes: 5, costOfGoods: 72, expenses: 10, profit: 9, outstanding: 55, drafts: 20
  });
  assert.equal(vm.runInContext('getCustomerBalance("green market")', context), 50);
});

test("records signed stock changes and refuses movements that would overdraw stock", () => {
  const context = createContext();
  context.testDB = context.validateDB(context.sampleDB());
  const result = vm.runInContext(`(() => {
    DB = testDB;
    const product = DB.products[0];
    const initial = product.stock;
    let stockOutError;
    try { recordStockMovement(product, "Stock out", initial + 1); }
    catch (error) { stockOutError = error.message; }
    const afterRejectedMove = product.stock;
    const adjustment = recordStockMovement(product, "Adjustment", 10);
    return {
      initial,
      afterRejectedMove,
      stockOutError,
      adjustment,
      finalStock: product.stock,
      ledgerChange: DB.stockMoves.at(-1).qty
    };
  })()`, context);

  assert.deepEqual(JSON.parse(JSON.stringify(result)), {
    initial: 42,
    afterRejectedMove: 42,
    stockOutError: "The movement cannot exceed the available stock at this location.",
    adjustment: -32,
    finalStock: 10,
    ledgerChange: -32
  });
});

test("stock receiving and transfers update linked product balances by location", () => {
  const context = createContext();
  const result = vm.runInContext(`(() => {
    DB = validateDB(sampleDB());
    const product = DB.products[0];
    recordStockMovement(product, "Stock in", 5, "2026-03-10", "Warehouse");
    let transferError = "";
    try { recordStockMovement(product, "Transfer", 6, "2026-03-10", "Warehouse", "Store"); }
    catch (error) { transferError = error.message; }
    recordStockMovement(product, "Transfer", 10, "2026-03-10", "Store", "Warehouse");
    recordStockMovement(product, "Stock out", 4, "2026-03-10", "Warehouse");
    const restored = validateDB(JSON.parse(JSON.stringify(DB)));
    return { stock: product.stock, balances: product.stockByLocation, transferError,
      movements: restored.stockMoves.map(({ productId, type, qty, location, fromLocation, toLocation }) =>
        ({ productId, type, qty, location, fromLocation, toLocation })) };
  })()`, context);
  assert.equal(result.stock, 43);
  assert.deepEqual(JSON.parse(JSON.stringify(result.balances)), { Store: 32, Warehouse: 11 });
  assert.match(result.transferError, /source location/);
  assert.equal(result.movements.length, 3);
  assert.ok(result.movements.every((movement) => movement.productId));
  assert.deepEqual(JSON.parse(JSON.stringify(result.movements[0])), {
    productId: result.movements[0].productId, type: "Stock in", qty: 5, location: "Warehouse"
  });
  assert.deepEqual(JSON.parse(JSON.stringify(result.movements[1])), {
    productId: result.movements[1].productId, type: "Transfer", qty: 10,
    fromLocation: "Store", toLocation: "Warehouse"
  });
  assert.deepEqual(JSON.parse(JSON.stringify(result.movements[2])), {
    productId: result.movements[2].productId, type: "Stock out", qty: -4, location: "Warehouse"
  });
  const invalidTransfer = context.validateDB(context.sampleDB());
  invalidTransfer.stockMoves.push({ id: "bad-transfer", date: "2026-03-10", product: "Rice", type: "Transfer",
    qty: 1, fromLocation: "Store", toLocation: "Store" });
  assert.throws(() => context.validateDB(invalidTransfer), /Invalid stock transfer/);
});

test("multi-item movements are saved as one record and survive backup validation", () => {
  const context = createContext();
  const result = vm.runInContext(`(() => {
    DB = validateDB(sampleDB());
    const [rice, oil] = DB.products;
    const ids = [rice.id, oil.id];
    recordStockMovementBatch([{ productId: ids[0], qty: 3 }, { productId: ids[1], qty: 2 }],
      "Transfer", "2026-03-10", "Store", "Warehouse");
    const restored = validateDB(JSON.parse(JSON.stringify(DB)));
    return { ids, products: restored.products.slice(0, 2), movements: restored.stockMoves };
  })()`, context);
  assert.equal(result.movements.length, 1);
  assert.equal(result.movements[0].type, "Transfer");
  assert.equal(result.movements[0].fromLocation, "Store");
  assert.equal(result.movements[0].toLocation, "Warehouse");
  assert.deepEqual(Array.from(result.movements[0].items, (line) => [line.productId, line.qty]),
    [[result.ids[0], 3], [result.ids[1], 2]]);
  assert.equal(result.products[0].stock, 42);
  assert.equal(result.products[0].stockByLocation.Store, 39);
  assert.equal(result.products[0].stockByLocation.Warehouse, 3);
  assert.equal(result.products[1].stockByLocation.Warehouse, 2);
});

test("multi-item movements reject invalid lines atomically and preserve signed quantities", () => {
  const context = createContext();
  vm.runInContext("DB = validateDB(sampleDB())", context);
  const before = vm.runInContext("JSON.stringify(DB)", context);
  assert.throws(() => vm.runInContext(`recordStockMovementBatch([
    {productId: DB.products[0].id, qty: 1}, {productId: DB.products[1].id, qty: 999}
  ], "Stock out", "2026-03-10", "Store")`, context), /available stock/);
  assert.equal(vm.runInContext("JSON.stringify(DB)", context), before);
  assert.throws(() => vm.runInContext(`recordStockMovementBatch([
    {productId: DB.products[0].id, qty: 1}, {productId: DB.products[0].id, qty: 1}
  ], "Stock in", "2026-03-10", "Store")`, context), /only once/);
  assert.throws(() => vm.runInContext(`recordStockMovementBatch([], "Adjustment", "2026-03-10", "Store")`, context), /Unknown/);
  vm.runInContext(`recordStockMovementBatch([
    {productId: DB.products[0].id, qty: 2}, {productId: DB.products[1].id, qty: 1}
  ], "Stock out", "2026-03-10", "Store")`, context);
  assert.deepEqual(Array.from(vm.runInContext("validateDB(DB).stockMoves[0].items", context), (item) => item.qty), [-2, -1]);
  const broken = vm.runInContext("JSON.parse(JSON.stringify(DB))", context);
  broken.stockMoves[0].items[1].qty = 1;
  assert.throws(() => context.validateDB(broken), /Invalid stock movement item/);
});

test("records a product purchase in inventory and the purchase transaction ledger", () => {
  const context = createContext();
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/utilities.js"), "utf8"), context);
  const result = vm.runInContext(`(() => {
    DB = validateDB(sampleDB());
    const product = DB.products[0];
    recordPurchase(product, 3, 19.25, "2026-03-10");
    return {
      stock: product.stock,
      productId: product.id,
      movement: DB.stockMoves.at(-1),
      transaction: DB.transactions.at(-1),
      validatedProductId: validateDB(DB).transactions[0].productId
    };
  })()`, context);
  assert.equal(result.stock, 45);
  assert.equal(result.validatedProductId, result.productId);
  assert.deepEqual(JSON.parse(JSON.stringify(result.movement)), {
    id: result.movement.id, date: "2026-03-10", productId: result.productId, product: "Rice 5kg",
    type: "Purchase", qty: 3, location: "Store"
  });
  assert.deepEqual(JSON.parse(JSON.stringify(result.transaction)), {
    id: result.transaction.id, date: "2026-03-10", type: "Purchase", amount: 57.75,
    note: "Rice 5kg", productId: result.productId, quantity: 3, location: "Store"
  });
  assert.throws(() => vm.runInContext("recordPurchase(DB.products[0], 0, 10)", context), /Quantity must be a valid whole number/);
});

test("purchase invoices preserve line details, count packs as pieces, and record one transaction", () => {
  const context = createContext();
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/utilities.js"), "utf8"), context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/endofday.js"), "utf8"), context);
  const result = vm.runInContext(`(() => {
    DB = validateDB(sampleDB());
    const first = DB.products[0], second = DB.products[1];
    recordPurchaseInvoice("INV-42", "2026-03-10", [
      { productId: first.id, quantity: 2, packSize: 6, unitPrice: 12.50 },
      { productId: first.id, quantity: 1, packSize: 3, unitPrice: 5.25 },
      { productId: second.id, quantity: 3, packSize: 4, unitPrice: 2 }
    ], "Warehouse", " Northwind ");
    const restored = validateDB(JSON.parse(JSON.stringify(DB)));
    return { firstStock: first.stock, secondStock: second.stock,
      movements: DB.stockMoves.map((m) => m.qty), transaction: restored.transactions[0],
      summary: summarizeDay(restored, "2026-03-10").categories.find((c) => c.key === "Purchase") };
  })()`, context);
  assert.equal(result.firstStock, 57);
  assert.equal(result.secondStock, 20);
  assert.deepEqual(Array.from(result.movements), [15, 12]);
  assert.equal(result.transaction.location, "Warehouse");
  assert.equal(result.transaction.items[0].location, "Warehouse");
  assert.equal(result.transaction.invoiceNumber, "INV-42");
  assert.equal(result.transaction.vendor, "Northwind");
  assert.equal(result.transaction.amount, 36.25);
  assert.equal(result.transaction.items.length, 3);
  assert.equal(result.transaction.items[0].packSize, 6);
  assert.equal(result.transaction.items[0].unitPrice, 12.5);
  assert.equal(result.summary.count, 1);
  assert.equal(result.summary.total, 36.25);
  assert.throws(() => vm.runInContext(`recordPurchaseInvoice("BAD", "2026-03-10", [
    {productId: DB.products[0].id, quantity: 1, packSize: 1, unitPrice: 1},
    {productId: "missing", quantity: 1, packSize: 1, unitPrice: 1}
  ])`, context), /valid product/);
  assert.equal(vm.runInContext("DB.products[0].stock", context), 57);
  assert.equal(vm.runInContext("DB.transactions.length", context), 1);
  assert.throws(() => vm.runInContext(`recordPurchaseInvoice("BAD", "2026-03-10", [
    {productId: DB.products[0].id, quantity: Number.MAX_SAFE_INTEGER, packSize: 2, unitPrice: 1}
  ])`, context), /supported range/);
});

test("end of day summary totals categories and expected cash", () => {
  const context = createContext();
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/endofday.js"), "utf8"), context);
  const db = context.sampleDB();
  const d = db.invoices[0].date;
  db.invoices.push({ id: "i2", number: "INV-2", customer: "X", date: d, status: "Sent", items: [], total: 50 });
  db.creditNotes.push({ id: "c1", number: "CN-1", customer: "X", date: d, amount: 5 });
  db.transactions.push(
    { id: "t1", date: d, type: "Return Sale", amount: 10, note: "" },
    { id: "t2", date: d, type: "Purchase", amount: 30, note: "" },
    { id: "t3", date: d, type: "Return Purchase", amount: 4, note: "" });
  const validated = context.validateDB(db);
  const summary = context.summarizeDay(validated, d);
  assert.equal(summary.categories.find((c) => c.key === "Sale Credit").total, 50);
  assert.equal(summary.expectedCash, 96 - 10 - 30 + 4);
  assert.equal(context.eodDiscrepancy(60.1, 60), 0.1);
  assert.throws(() => context.validateDB({ ...db, transactions: [{ id: "x", date: d, type: "Bogus", amount: 1 }] }), /transaction type/);
});

test("daily reports persist snapshots, replace by date, and survive backup validation", () => {
  const context = createContext();
  let stored;
  context.localStorage.setItem = (key, value) => { stored = value; };
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/endofday.js"), "utf8"), context);
  vm.runInContext(`DB = validateDB(sampleDB());
    saveDailyReport(summarizeDay(DB, DB.invoices[0].date), 90);`, context);
  const saved = JSON.parse(stored);
  const report = saved.dailyReports[0];
  assert.equal(report.expectedCash, 96);
  assert.equal(report.countedCash, 90);
  assert.equal(context.eodDiscrepancy(report.countedCash, report.expectedCash), -6);
  assert.deepEqual(JSON.parse(JSON.stringify(context.validateDB(saved).dailyReports)), saved.dailyReports);

  vm.runInContext(`DB.invoices[0].total = 80;
    DB.invoices[0].items[0].price = 20;`, context);
  assert.equal(vm.runInContext("DB.dailyReports[0].expectedCash", context), 96);
  vm.runInContext(`saveDailyReport(summarizeDay(DB, DB.invoices[0].date), null)`, context);
  assert.equal(JSON.parse(stored).dailyReports.length, 1);
  assert.equal(JSON.parse(stored).dailyReports[0].expectedCash, 80);
  assert.equal(JSON.parse(stored).dailyReports[0].countedCash, null);
  const legacy = { ...saved };
  delete legacy.dailyReports;
  assert.equal(context.validateDB(legacy).dailyReports.length, 0);
  assert.throws(() => context.validateDB({ ...saved, dailyReports: [report, report] }), /Duplicate daily report date/);
  assert.throws(() => context.validateDB({ ...saved, dailyReports: [{ ...report, expectedCash: 12 }] }), /cash total/);
  assert.throws(() => context.validateDB({ ...saved, dailyReports: [{ ...report, countedCash: -1 }] }), /countedCash/);
});

test("failed daily report writes restore the previous in-memory report", () => {
  const context = createContext();
  context.console = { error() {} };
  context.document.getElementById = () => ({ classList: { add() {} } });
  context.setTimeout = () => 0;
  context.clearTimeout = () => {};
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/endofday.js"), "utf8"), context);
  vm.runInContext(`DB = validateDB(sampleDB());
    saveDailyReport(summarizeDay(DB, DB.invoices[0].date), 10);`, context);
  const previous = vm.runInContext("JSON.stringify(DB.dailyReports)", context);
  context.localStorage.setItem = () => { throw new Error("storage full"); };
  assert.throws(() => vm.runInContext(`saveDailyReport(summarizeDay(DB, DB.invoices[0].date), 20)`, context), /storage full/);
  assert.equal(vm.runInContext("JSON.stringify(DB.dailyReports)", context), previous);
});

test("daily report prints the displayed cash and restores print mode", () => {
  const classes = new Set();
  const elements = {};
  const element = (id) => elements[id] ||= {
    value: "", reportValidity() { return true; }, addEventListener(type, handler) { this[type] = handler; }
  };
  let markup, printState;
  const context = vm.createContext({
    DB: createContext().validateDB(createContext().sampleDB()),
    now: () => "2026-03-10", money: (value) => `$${value.toFixed(2)}`, escapeHTML: String,
    document: {
      addEventListener() {}, getElementById: element,
      body: { classList: { add: (value) => classes.add(value), remove: (value) => classes.delete(value) } }
    },
    window: { print() { printState = { active: classes.has("printing-end-of-day"), cash: element("eodCountedPrint").textContent, diff: element("eodDiscrepancy").textContent }; } },
    openModal(title, body) { markup = body; }, toast() {}, console
  });
  context.DB.invoices = [];
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/endofday.js"), "utf8"), context);
  context.openEndOfDay("2026-03-10");
  assert.match(markup, /2026-03-10/);
  element("eodCounted").value = "12.5";
  element("eodCounted").input();
  element("eodPrint").click();
  assert.equal(printState.active, true);
  assert.equal(printState.cash, "$12.50");
  assert.match(printState.diff, /^Over by \$12\.50$/);
  assert.equal(classes.size, 0);
  const css = fs.readFileSync(path.join(__dirname, "../css/print.css"), "utf8");
  assert.match(css, /printing-end-of-day \.app\s*\{\s*display:\s*none\s*!important/);
  assert.match(css, /printing-end-of-day \.eod-controls\s*\{\s*display:\s*none\s*!important/);
  assert.match(css, /printing-end-of-day \.eod-print-only\s*\{\s*display:\s*block/);
});

test("invoice summary applies discount before tax, rounding amounts to cents", () => {
  const context = createContext();
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/invoices.js"), "utf8"), context);
  const totals = context.invoiceTotals([{ price: 19.99, qty: 2 }, { price: 3.25, qty: 3 }], 10, 7.5);
  assert.deepEqual(JSON.parse(JSON.stringify(totals)), {
    itemsTotal: 49.73, discount: 4.97, tax: 3.36, total: 48.12
  });
  assert.deepEqual(JSON.parse(JSON.stringify(context.invoiceTotals([{ price: 0.05, qty: 1 }], 10, 10))), {
    itemsTotal: 0.05, discount: 0.01, tax: 0, total: 0.04
  });
});

test("invoice details survive validation, old invoices remain readable, and tax is excluded from sales", () => {
  const context = createContext();
  const db = context.sampleDB();
  Object.assign(db.invoices[0], {
    customerEmail: "customer@example.com", customerPhone: "123", dueDate: "2026-03-04",
    currency: "USD", priceType: "Standard", discountRate: 10, taxRate: 5, taxAmount: 4.32, total: 90.72
  });
  const validated = context.validateDB(db);
  assert.equal(validated.invoices[0].customerEmail, "customer@example.com");
  assert.equal(validated.invoices[0].dueDate, "2026-03-04");
  assert.equal(validated.invoices[0].discountRate, 10);
  assert.equal(validated.invoices[0].taxAmount, 4.32);
  context.testDB = validated;
  assert.ok(Math.abs(vm.runInContext("DB = testDB; getFinancialSummary().sales", context) - 86.4) < 1e-10);
  const old = context.validateDB(context.sampleDB()).invoices[0];
  assert.equal(old.currency, "USD");
  assert.equal(old.taxAmount, 0);
  db.invoices[0].currency = "EUR";
  assert.equal(context.validateDB(db).invoices[0].currency, "EUR");
  db.invoices[0].currency = "USD";
  db.invoices[0].discountRate = 101;
  assert.throws(() => context.validateDB(db), /Invalid invoice rate/);
});

test("Lebanese and Syrian pounds survive invoice validation and formatting", () => {
  const context = createContext();
  for (const currency of ["LBP", "SYP"]) {
    const db = context.sampleDB();
    db.invoices[0].currency = currency;
    const restored = context.validateDB(JSON.parse(JSON.stringify(db)));
    assert.equal(restored.invoices[0].currency, currency);
    assert.equal(context.money(1234, currency), new Intl.NumberFormat("en-US", { style: "currency", currency }).format(1234));
  }
});

test("invoice stock check combines repeated products before deducting stock", () => {
  const context = createContext();
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/invoices.js"), "utf8"), context);
  const product = { id: "p1", stock: 5, stockByLocation: { Store: 3, Warehouse: 2 } };
  const quantities = context.invoiceStockQuantities([
    { product, qty: 2, location: "Store" }, { product, qty: 1, location: "Store" },
    { product, qty: 2, location: "Warehouse" }
  ]);
  assert.equal(quantities.get("p1").get("Store"), 3);
  assert.equal(quantities.get("p1").get("Warehouse"), 2);
  assert.throws(() => context.invoiceStockQuantities([
    { product, qty: 4, location: "Store" }, { product, qty: 2, location: "Warehouse" }
  ]), /available stock at Store/);
  assert.equal(product.stock, 5);
});

test("product details and price tiers survive validation and legacy products remain readable", () => {
  const context = createContext();
  const db = context.sampleDB();
  const legacy = context.validateDB(db).products[0];
  assert.equal(legacy.barcode, "");
  assert.equal(legacy.packSize, null);
  assert.equal(legacy.boxCost, null);
  assert.equal(legacy.priceTiers.length, 0);
  Object.assign(db.products[0], {
    barcode: "001234", description: "Test", packType: "Box", packSize: 12, boxCost: 15.5,
    priceTiers: [{ name: "Retail", price: 2.5 }, { name: "Wholesale", price: 2 }]
  });
  const product = context.validateDB(JSON.parse(JSON.stringify(context.validateDB(db)))).products[0];
  assert.equal(product.barcode, "001234");
  assert.equal(product.description, "Test");
  assert.equal(product.packType, "Box");
  assert.equal(product.packSize, 12);
  assert.equal(product.boxCost, 15.5);
  assert.deepEqual(JSON.parse(JSON.stringify(product.priceTiers)), db.products[0].priceTiers);
  db.products[0].packSize = 1.5;
  assert.throws(() => context.validateDB(db), /packSize/);
  db.products[0].packSize = 12;
  db.products[0].priceTiers.push({ name: " retail ", price: 3 });
  assert.throws(() => context.validateDB(db), /Duplicate price tier/);
  db.products[0].priceTiers = [{ name: "Tier", price: -1 }];
  assert.throws(() => context.validateDB(db), /price/);
  db.products[0].priceTiers = {};
  assert.throws(() => context.validateDB(db), /price tiers/);
});

test("customer ledger debits issued invoices and credits receipts by date", () => {
  const context = createContext();
  const db = context.sampleDB();
  const invoice = (id, status, date, total) => ({ id, number: id, customer: "Green Market", date, status, total, items: [] });
  db.invoices = [invoice("a", "Sent", "2026-02-01", 100), invoice("b", "Draft", "2026-02-01", 40),
    invoice("c", "Paid", "2026-02-03", 30), invoice("d", "Sent", "2026-02-03", 20)];
  db.creditNotes = [{ id: "cn", number: "CN-1", customer: "Green Market", date: "2026-02-04", amount: 5, reason: "" }];
  db.receipts = [{ id: "r", number: "RCT-1", date: "2026-02-03", customer: " green market ", amount: 60, paymentMethod: "Cash", signature: "J" }];
  context.testDB = context.validateDB(db);
  const ledger = JSON.parse(JSON.stringify(vm.runInContext('DB = testDB; getCustomerLedger("Green Market")', context)));
  delete ledger.entries;
  assert.deepEqual(ledger, { debit: 150, credit: 95, amountPaid: 90, remaining: 55 });
  const days = JSON.parse(JSON.stringify(vm.runInContext('getCustomerStatement("Green Market")', context)));
  assert.deepEqual(days, [
    { date: "2026-02-01", debit: 100, credit: 0, balance: 100 },
    { date: "2026-02-03", debit: 50, credit: 90, balance: 60 },
    { date: "2026-02-04", debit: 0, credit: 5, balance: 55 }
  ]);
});

test("monthly performance applies existing financial rules and archives fixed, refreshable yearly snapshots", () => {
  const context = createContext();
  const db = context.sampleDB();
  db.invoices = [
    { id: "p", number: "P", customer: "A", date: "2020-01-05", status: "Paid", total: 110, taxAmount: 10,
      items: [{ name: "Rice 5kg", qty: 2, price: 50, cost: 20 }] },
    { id: "s", number: "S", customer: "A", date: "2020-01-06", status: "Sent", total: 80, items: [] },
    { id: "q", number: "Q", customer: "A", date: "2021-01-01", status: "Paid", total: 500, items: [] }
  ];
  db.creditNotes = [{ id: "c", number: "C", customer: "A", date: "2020-01-10", amount: 10 }];
  db.expenses = [{ id: "e", date: "2020-01-12", description: "Rent", category: "Other", amount: 20 }];
  delete db.annualArchives;
  context.input = db;
  vm.runInContext("DB = validateDB(input)", context);
  const months = context.getMonthlyPerformance(2020);
  assert.equal(months.length, 12);
  assert.deepEqual(JSON.parse(JSON.stringify(months[0])), { sales: 90, profit: 30 });
  assert.deepEqual(JSON.parse(JSON.stringify(months[1])), { sales: 0, profit: 0 });
  context.archiveYear(2020);
  const first = vm.runInContext("JSON.stringify(DB.annualArchives)", context);
  assert.deepEqual(JSON.parse(vm.runInContext("JSON.stringify(DB.annualArchives[0].months[0].days[4])", context)),
    { sales: 100, profit: 60 });
  assert.equal(vm.runInContext("DB.annualArchives[0].months[1].days.length", context), 29);
  vm.runInContext("DB.invoices[0].total = 210", context);
  assert.equal(vm.runInContext("DB.annualArchives[0].months[0].sales", context), 90);
  assert.equal(vm.runInContext("DB.annualArchives[0].months[0].days[4].sales", context), 100);
  assert.equal(context.getMonthlyPerformance(2020)[0].sales, 190);
  context.archiveYear(2020);
  assert.equal(vm.runInContext("DB.annualArchives.length", context), 1);
  assert.equal(vm.runInContext("DB.annualArchives[0].months[0].sales", context), 190);
  assert.equal(vm.runInContext("DB.annualArchives[0].months[0].days[4].sales", context), 200);
  assert.deepEqual(JSON.parse(JSON.stringify(context.validateDB(JSON.parse(vm.runInContext("JSON.stringify(DB)", context))).annualArchives)),
    JSON.parse(vm.runInContext("JSON.stringify(DB.annualArchives)", context)));
  assert.notEqual(first, vm.runInContext("JSON.stringify(DB.annualArchives)", context));
  assert.throws(() => context.archiveYear(new Date().getFullYear()), /completed years/);
  const invalid = JSON.parse(vm.runInContext("JSON.stringify(DB)", context));
  invalid.annualArchives.push(invalid.annualArchives[0]);
  assert.throws(() => context.validateDB(invalid), /Duplicate annual archive/);
  invalid.annualArchives.pop();
  invalid.annualArchives[0].months[1].days.pop();
  assert.throws(() => context.validateDB(invalid), /Invalid annual archive days/);
  delete invalid.annualArchives[0].months[1].days;
  assert.equal(context.validateDB(invalid).annualArchives[0].months[1].days, undefined);
  invalid.annualArchives[0].months.pop();
  assert.throws(() => context.validateDB(invalid), /Invalid annual archive/);
});

test("a failed archive save restores the previous data", () => {
  const context = createContext();
  context.toast = () => {};
  context.console = { error() {} };
  context.localStorage.setItem = () => { throw new Error("storage unavailable"); };
  assert.throws(() => context.archiveYear(2020), /storage unavailable/);
  assert.equal(vm.runInContext("DB.annualArchives.length", context), 0);
});
