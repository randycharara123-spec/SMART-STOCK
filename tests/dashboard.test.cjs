const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

test("sparklines scale actual positive, negative, and single-month values", () => {
  const context = vm.createContext({
    document: { addEventListener() {}, querySelectorAll() { return []; } },
    window: { addEventListener() {} }, location: { hash: "" }
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/app.js"), "utf8"), context);
  assert.match(context.overviewSparkline([0, 10, -10]), /points="0\.00,16\.00 50\.00,4\.00 100\.00,28\.00"/);
  assert.match(context.overviewSparkline([5]), /points="0\.00,16 100\.00,16"/);
});

test("overview profile uses a saved photo and safely falls back to initials", () => {
  let saved = JSON.stringify({ photo: "data:image/png;base64,YQ==", initials: "AB" });
  const photo = { removeAttribute(name) { delete this[name]; } };
  const initials = {};
  const context = vm.createContext({
    console, localStorage: { getItem() { return saved; } },
    document: {
      addEventListener() {}, querySelectorAll() { return []; },
      getElementById(id) { return id === "overviewProfilePhoto" ? photo : initials; }
    },
    window: { addEventListener() {} }, location: { hash: "" }
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/app.js"), "utf8"), context);
  context.updateOverviewProfile();
  assert.equal(photo.hidden, false);
  assert.equal(photo.src, "data:image/png;base64,YQ==");
  assert.equal(initials.hidden, true);
  photo.onerror();
  assert.equal(photo.hidden, true);
  assert.equal(initials.hidden, false);
  saved = JSON.stringify({ photo: "data:image/gif;base64,YQ==", initials: "AB" });
  context.updateOverviewProfile();
  assert.equal(photo.hidden, false);
  assert.equal(photo.src, "data:image/gif;base64,YQ==");
  saved = JSON.stringify({ photo: "https://example.com/image.png", initials: "AB" });
  context.updateOverviewProfile();
  assert.equal(photo.hidden, true);
  assert.equal(photo.src, undefined);
  assert.equal(initials.hidden, false);
  assert.equal(initials.textContent, "AB");
  saved = "null";
  context.toast = () => {};
  context.console = { error() {} };
  context.updateOverviewProfile();
  assert.equal(photo.hidden, true);
  assert.equal(initials.textContent, "U");
});

test("dashboard sale and cost details include Visa and Crypto but not credit sales", () => {
  const context = vm.createContext({
    console, localStorage: { getItem() { return null; } },
    document: { addEventListener() {}, querySelectorAll() { return []; } },
    window: { addEventListener() {} }, location: { hash: "" }
  });
  const js = path.join(__dirname, "../js");
  vm.runInContext(fs.readFileSync(path.join(js, "storage.js"), "utf8"), context);
  vm.runInContext(fs.readFileSync(path.join(js, "app.js"), "utf8"), context);
  vm.runInContext(`
    DB.invoices = [];
    DB.receipts = ["Visa", "Crypto", "Credit"].map((method) => ({
      kind: "sale", paymentMethod: method, number: method, date: "2026-03-04",
      amount: 24, items: [{name: method + " item", qty: 1, cost: 18}]
    }));
  `, context);
  let modal;
  context.openModal = (_title, body) => { modal = body; };
  for (const detail of ["sales", "cost"]) {
    context.dashboardDetail(detail);
    assert.match(modal, /Visa/);
    assert.match(modal, /Crypto/);
    assert.doesNotMatch(modal, /Credit/);
  }
});

test("dashboard exposes metric details without recent invoices or a low-stock panel", () => {
  let savedProfile = null;
  const context = vm.createContext({
    console, AUTH_USERNAME: 'Randy <&"', localStorage: { getItem() { return savedProfile; } },
    document: { addEventListener() {}, querySelectorAll() { return []; } },
    window: { addEventListener() {} }, location: { hash: "" }
  });
  const js = path.join(__dirname, "../js");
  vm.runInContext(fs.readFileSync(path.join(js, "storage.js"), "utf8"), context);
  vm.runInContext(fs.readFileSync(path.join(js, "app.js"), "utf8"), context);
  vm.runInContext(`
    DB.invoices = ["2024-01-03","2024-01-06","2024-01-01","2024-01-05","2024-01-02","2024-01-04"].map(
      (date, index) => ({ id: String(index), number: "INV-" + date.slice(-2), customer: "Customer", date, status: "Sent", total: 10, items: [] })
    );
    Object.assign(DB.invoices[0], {status: "Paid", total: 100, taxAmount: 10, items: [{cost: 15, qty: 2}]});
    DB.creditNotes = [{date: "2024-01-01", amount: 5}];
    DB.expenses = [{date: "2024-01-01", amount: 20}];
  `, context);
  const detail = { dataset: { dashboardDetail: "stock" }, addEventListener(type, handler) { this[type] = handler; } };
  const year = { addEventListener() {} };
  const container = {
    innerHTML: "",
    querySelectorAll(selector) { return selector === "[data-dashboard-detail]" ? [detail] : []; },
    querySelector(selector) { return selector === "#performanceYear" ? year : null; }
  };
  let modal;
  context.openModal = (title, body) => { modal = { title, body }; };
  context.renderDashboard(container, 2024);
  assert.match(container.innerHTML, /data-i18n="Welcome \{\{name\}\}" data-i18n-param-name="Randy &lt;&amp;&quot;">Welcome Randy &lt;&amp;&quot;/);
  savedProfile = JSON.stringify({ name: ' Jordan <&" ' });
  context.renderDashboard(container, 2024);
  assert.match(container.innerHTML, /data-i18n-param-name="Jordan &lt;&amp;&quot;">Welcome Jordan &lt;&amp;&quot;/);
  savedProfile = JSON.stringify({ name: "  " });
  context.renderDashboard(container, 2024);
  assert.match(container.innerHTML, /data-i18n-param-name="Randy &lt;&amp;&quot;">Welcome Randy &lt;&amp;&quot;/);
  assert.doesNotMatch(container.innerHTML, /data-i18n="Recent invoices"|INV-\d\d/);
  assert.doesNotMatch(container.innerHTML, /data-i18n="Low stock"|data-edit-product=/);
  assert.doesNotMatch(container.innerHTML, /data-dashboard-detail="(?:outstanding|drafts)"/);
  assert.equal((container.innerHTML.match(/class="card dashboard-card"/g) || []).length, 4);
  assert.deepEqual([...container.innerHTML.matchAll(/data-dashboard-detail="([^"]+)"/g)].map((match) => match[1]),
    ["sales", "profit", "cost", "stock", "expenses"]);
  assert.equal((container.innerHTML.match(/class="overview-sparkline"/g) || []).length, 3);
  assert.match(container.innerHTML, /data-dashboard-detail="sales"[^]*?data-i18n="Net Sales">Net Sales/);
  assert.match(container.innerHTML, /data-dashboard-detail="profit"[^]*?Net profit \(estimated\)<\/span><span class="card-value positive">\$35\.00<\/span>/);
  assert.equal((container.innerHTML.match(/class="chart-month"/g) || []).length, 12);
  assert.equal((container.innerHTML.match(/class="chart-bar sales /g) || []).length, 12);
  assert.equal((container.innerHTML.match(/class="chart-bar profit /g) || []).length, 12);
  assert.match(container.innerHTML, /data-dashboard-view="chart" aria-pressed="true"/);
  assert.match(container.innerHTML, /data-dashboard-view="table" aria-pressed="false"/);
  detail.click();
  assert.equal(modal.title, "Stock value");
  assert.match(modal.body, /Cooking Oil 2L/);
  detail.dataset.dashboardDetail = "profit";
  detail.click();
  assert.equal(modal.title, "Net profit (estimated)");
  assert.match(modal.body, /\$85\.00/);
  assert.match(modal.body, /-?\$30\.00/);
  assert.match(modal.body, /-?\$20\.00/);
  detail.dataset.dashboardDetail = "sales";
  detail.click();
  assert.equal(modal.title, "Net Sales");
});

test("archive years and months expand their own snapshot breakdowns", () => {
  const context = vm.createContext({
    console, localStorage: { getItem() { return null; }, setItem() {} },
    document: { addEventListener() {}, querySelectorAll() { return []; } },
    window: { addEventListener() {} }, location: { hash: "" }
  });
  const js = path.join(__dirname, "../js");
  vm.runInContext(fs.readFileSync(path.join(js, "storage.js"), "utf8"), context);
  vm.runInContext(fs.readFileSync(path.join(js, "app.js"), "utf8"), context);
  vm.runInContext(`
    DB.invoices = [{ id: "p", number: "P", customer: "A", date: "2020-02-29", status: "Paid", total: 100, items: [] }];
    archiveYear(2020);
    DB.annualArchives.push({ year: 2019, archivedAt: "2020-01-01T00:00:00Z",
      months: Array.from({ length: 12 }, () => ({ sales: 0, profit: 0 })) });
  `, context);
  const row = () => {
    const button = { attributes: {}, setAttribute(name, value) { this.attributes[name] = value; } };
    return {
      button, nextElementSibling: { hidden: true },
      querySelector() { return button; },
      addEventListener(type, handler) { this[type] = handler; }
    };
  };
  const yearRow = row(), monthRow = row();
  const container = {
    innerHTML: "",
    querySelectorAll(selector) { return selector === "[data-archive-toggle]" ? [yearRow, monthRow] : []; },
    querySelector(selector) { return selector === "#performanceYear" ? { addEventListener() {} } : null; }
  };
  context.renderDashboard(container, 2020);
  assert.match(container.innerHTML, /class="dashboard-toolbar"[^]*id="performanceYear"[^]*data-dashboard-view="chart"/);
  assert.match(container.innerHTML, /aria-controls="archive-2020"/);
  assert.match(container.innerHTML, /aria-controls="archive-2020-month-2"/);
  assert.match(container.innerHTML, /2020-02-29<\/td><td class="text-right">\$100\.00/);
  assert.match(container.innerHTML, /Daily figures are unavailable for this archive/);
  yearRow.click();
  assert.equal(yearRow.nextElementSibling.hidden, false);
  assert.equal(yearRow.button.attributes["aria-expanded"], "true");
  monthRow.click();
  assert.equal(monthRow.nextElementSibling.hidden, false);
  assert.equal(monthRow.button.attributes["aria-expanded"], "true");
  monthRow.click();
  yearRow.click();
  assert.equal(monthRow.nextElementSibling.hidden, true);
  assert.equal(yearRow.nextElementSibling.hidden, true);
  assert.equal(yearRow.button.attributes["aria-expanded"], "false");
});

test("chart and table views switch while retaining the selected year", () => {
  const context = vm.createContext({
    console, localStorage: { getItem() { return null; } },
    document: { addEventListener() {}, querySelectorAll() { return []; } },
    window: { addEventListener() {} }, location: { hash: "" }
  });
  const js = path.join(__dirname, "../js");
  vm.runInContext(fs.readFileSync(path.join(js, "storage.js"), "utf8"), context);
  vm.runInContext(fs.readFileSync(path.join(js, "app.js"), "utf8"), context);
  const buttons = ["chart", "table"].map((view) => ({
    dataset: { dashboardView: view },
    addEventListener(type, handler) { this[type] = handler; }
  }));
  const year = { addEventListener(type, handler) { this[type] = handler; } };
  const container = {
    innerHTML: "",
    querySelectorAll(selector) { return selector === "[data-dashboard-view]" ? buttons : []; },
    querySelector(selector) { return selector === "#performanceYear" ? year : null; }
  };
  const currentYear = new Date().getFullYear();
  context.renderDashboard(container, currentYear);
  assert.match(container.innerHTML, /<h2 data-i18n="Welcome">Welcome<\/h2>/);
  buttons[1].click();
  assert.match(container.innerHTML, /data-dashboard-view="table" aria-pressed="true"/);
  assert.match(container.innerHTML, /class="monthly-visual" hidden/);
  assert.match(container.innerHTML, new RegExp(`value="${currentYear}" selected`));
  year.change({ target: { value: String(currentYear - 1) } });
  assert.match(container.innerHTML, /data-dashboard-view="table" aria-pressed="true"/);
  assert.match(container.innerHTML, new RegExp(`value="${currentYear - 1}" selected`));
  buttons[0].click();
  assert.match(container.innerHTML, /class="monthly-figures table-wrap" hidden/);
  assert.match(container.innerHTML, /data-dashboard-view="chart" aria-pressed="true"/);
});

test("monthly bars share a zero baseline and scale positive and negative values", () => {
  const context = vm.createContext({
    console, localStorage: { getItem() { return null; } },
    document: { addEventListener() {}, querySelectorAll() { return []; } },
    window: { addEventListener() {} }, location: { hash: "" }
  });
  const js = path.join(__dirname, "../js");
  vm.runInContext(fs.readFileSync(path.join(js, "storage.js"), "utf8"), context);
  vm.runInContext(fs.readFileSync(path.join(js, "app.js"), "utf8"), context);
  context.getMonthlyPerformance = () => [{ sales: 80, profit: -40 }, ...Array.from({ length: 11 }, () => ({ sales: 0, profit: 0 }))];
  const container = {
    innerHTML: "",
    querySelectorAll() { return []; },
    querySelector(selector) { return selector === "#performanceYear" ? { addEventListener() {} } : null; }
  };
  context.renderDashboard(container, 2024);
  const zero = Number(container.innerHTML.match(/--chart-zero:([\d.]+)%/)[1]);
  const sales = Number(container.innerHTML.match(/class="chart-bar sales above" style="height:([\d.]+)%"/)[1]);
  const profit = Number(container.innerHTML.match(/class="chart-bar profit below" style="height:([\d.]+)%"/)[1]);
  assert.ok(Math.abs(zero - 100 / 3) < 1e-10);
  assert.ok(Math.abs(sales - 200 / 3) < 1e-10);
  assert.ok(Math.abs(profit - 100 / 3) < 1e-10);
});

test("monthly and archive selections filter live figures and invoices until cleared", () => {
  const context = vm.createContext({
    console, localStorage: { getItem() { return null; }, setItem() {} },
    document: { addEventListener() {}, querySelectorAll() { return []; } },
    window: { addEventListener() {} }, location: { hash: "" }
  });
  const js = path.join(__dirname, "../js");
  for (const file of ["storage.js", "app.js"]) {
    vm.runInContext(fs.readFileSync(path.join(js, file), "utf8"), context);
  }
  vm.runInContext(`
    DB.invoices = [
      {id:"jan", number:"JAN-INVOICE", customer:"A", date:"2024-01-03", status:"Paid", total:100, items:[]},
      {id:"feb", number:"FEB-INVOICE", customer:"B", date:"2024-02-04", status:"Paid", total:200, items:[]}
    ];
    DB.receipts = [];
    DB.creditNotes = [];
    DB.expenses = [{date:"2024-01-10", description:"January expense", amount:15}, {date:"2024-02-10", description:"February expense", amount:25}];
    DB.annualArchives = [{year:2024, archivedAt:"2025-01-01", months:getMonthlyPerformance(2024)}];
    DB.invoices[0].total = 110;
  `, context);
  const element = (dataset = {}) => ({
    dataset, addEventListener(type, handler) { this[type] = handler; }, focus() {}
  });
  const month = element({ selectMonth: "0" });
  const archiveMonth = Object.assign(element({ archiveYear: "2024", archiveMonth: "1" }), {
    nextElementSibling: { hidden: true }, querySelector() { return {}; }
  });
  const year = element(), clear = element();
  const container = {
    innerHTML: "",
    querySelectorAll(selector) {
      if (selector === "[data-select-month]") return [month];
      if (selector === "[data-archive-toggle]") return [archiveMonth];
      return [];
    },
    querySelector(selector) {
      if (selector === "#performanceYear") return year;
      if (selector === "#clearOverviewMonth") return clear;
      return null;
    }
  };
  let modal;
  context.openModal = (_title, body) => { modal = body; };
  context.renderDashboard(container, 2024, "table");
  month.click();
  assert.match(container.innerHTML, /Showing live records for 2024-01/);
  assert.match(container.innerHTML, /aria-expanded="true" aria-controls="month-invoices-2024-1"/);
  assert.match(container.innerHTML, /id="month-invoices-2024-1" ><td colspan="3" class="month-invoice-breakdown"[^]*JAN-INVOICE/);
  assert.match(container.innerHTML, /data-dashboard-detail="sales"[^]*?card-value positive">\$110\.00/);
  assert.match(container.innerHTML, /JAN-INVOICE/);
  assert.doesNotMatch(container.innerHTML, /FEB-INVOICE/);
  context.dashboardDetail("expenses");
  assert.match(modal, /January expense/);
  assert.doesNotMatch(modal, /February expense/);
  month.click();
  assert.doesNotMatch(container.innerHTML, /Showing live records for/);
  assert.match(container.innerHTML, /aria-expanded="false" aria-controls="month-invoices-2024-1"/);
  assert.doesNotMatch(container.innerHTML, /JAN-INVOICE/);
  month.click();

  archiveMonth.click();
  assert.match(container.innerHTML, /Showing live records for 2024-02/);
  assert.match(container.innerHTML, /data-dashboard-detail="sales"[^]*?card-value positive">\$200\.00/);
  assert.match(container.innerHTML, /FEB-INVOICE/);
  assert.doesNotMatch(container.innerHTML, /JAN-INVOICE/);
  assert.match(container.innerHTML, /aria-expanded="true" aria-controls="archive-2024-month-2"/);
  assert.match(container.innerHTML, /aria-expanded="true" aria-controls="archive-2024"/);
  clear.click();
  assert.doesNotMatch(container.innerHTML, /Showing live records for/);
  assert.match(container.innerHTML, /card-value positive">\$310\.00/);
  month.click();
  year.change({ target: { value: "2023" } });
  assert.doesNotMatch(container.innerHTML, /Showing live records for/);
  assert.equal(vm.runInContext("overviewMonthFilter", context), "");
});
