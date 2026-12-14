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
  for (const file of ["storage.js", "utilities.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", file), "utf8"), context);
  }
  vm.runInContext("DB = validateDB(sampleDB())", context);
  return context;
}

test("expense CSV safely round-trips quotes, newlines and spreadsheet formulas", () => {
  const context = setup();
  const records = [
    { id: "1", date: "2026-02-01", description: 'Rent, "office"\nsecond line', category: "Operations", amount: 25.5 },
    { id: "2", date: "2026-02-02", description: "=1+2", category: "'@category", amount: 0 }
  ];
  const csv = context.expenseCSV(records);
  assert.match(csv, /"'=1\+2"/);
  assert.deepEqual(JSON.parse(JSON.stringify(context.parseExpenseCSV(csv))), records);
  assert.throws(() => context.parseExpenseCSV('id,date,description,category,amount\n1,2026-01-01,"broken'), /Unclosed/);
  assert.throws(() => context.parseExpenseCSV("id,date,description,category,amount\n1,d,x,y,"), /Invalid/);
});

test("expense import validates before confirmation and replaces only expenses atomically", () => {
  const context = setup();
  let message = "", navigated = "", confirmed = 0, allow = false, fail = false;
  context.toast = (text) => { message = text; };
  context.uiTranslate = (text) => text;
  context.confirm = () => { confirmed++; return allow; };
  context.navigate = (page) => { navigated = page; };
  context.localStorage.setItem = () => { if (fail) throw new Error("storage full"); };
  context.FileReader = class {
    readAsText(file) { this.result = file.text; this.onload(); }
  };
  const original = vm.runInContext("JSON.stringify(DB)", context);
  context.importExpenses({ text: "not,csv" });
  assert.match(message, /not imported/);
  assert.equal(confirmed, 0);
  const csv = context.expenseCSV([{ id: "EX-new", date: "2026-01-01", description: "Rent", category: "Other", amount: 10 }]);
  context.importExpenses({ text: csv });
  assert.equal(vm.runInContext("JSON.stringify(DB)", context), original);
  allow = true; fail = true;
  context.importExpenses({ text: csv });
  assert.equal(vm.runInContext("JSON.stringify(DB)", context), original);
  assert.match(message, /storage full/);
  fail = false;
  context.importExpenses({ text: csv });
  assert.equal(vm.runInContext("DB.expenses[0].description", context), "Rent");
  assert.equal(vm.runInContext("DB.products.length", context), JSON.parse(original).products.length);
  assert.equal(navigated, "Expenses");
});
