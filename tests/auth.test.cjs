const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const { webcrypto } = require("node:crypto");
const { TextEncoder } = require("node:util");

const source = fs.readFileSync(path.join(__dirname, "../js/auth.js"), "utf8");
const ACCOUNT_KEY = "smart-stock-auth-account-v1";
const SESSION_KEY = "smart-stock-auth-session-v1";
const PERSIST_KEY = "smart-stock-auth-session-persist-v1";
const WAREHOUSE_KEY = "smart-stock-auth-warehouse-v1";
const STAFF_KEY = "smart-stock-auth-staff-v1";

function createHarness({ session = new Map(), local = new Map() } = {}) {
  // Ending a session removes both the tab copy and the persisted copy, like Log Out does.
  const endSession = session.delete.bind(session);
  session.delete = (key) => { if (key === SESSION_KEY) local.delete(PERSIST_KEY); return endSession(key); };
  let destination;
  let screen;
  const inputs = {
    username: { value: "", disabled: false },
    password: { value: "", disabled: false },
    confirmPassword: { value: "", disabled: false }
  };
  const submitButton = { disabled: false };
  const message = { textContent: "" };
  const form = {
    elements: inputs,
    addEventListener(type, handler) { this[type] = handler; },
    querySelector(selector) {
      return selector === 'button[type="submit"]' ? submitButton : null;
    },
    querySelectorAll() { return Object.values(inputs); }
  };
  const context = vm.createContext({
    console: { error() {} },
    crypto: webcrypto,
    TextEncoder,
    sessionStorage: {
      getItem: (key) => session.get(key) ?? null,
      setItem: (key, value) => session.set(key, value),
      removeItem: (key) => session.delete(key)
    },
    localStorage: {
      getItem: (key) => local.get(key) ?? null,
      setItem: (key, value) => local.set(key, value),
      removeItem: (key) => local.delete(key)
    },
    location: {
      href: "https://example.com/app/#invoices",
      hash: "#invoices",
      replace(url) { destination = url; }
    },
    document: {
      addEventListener() {},
      createElement() {
        screen = {
          innerHTML: "",
          removed: false,
          querySelector(selector) {
            return selector === "#authForm" ? form : selector === "#authMessage" ? message : null;
          },
          remove() { this.removed = true; }
        };
        return screen;
      },
      body: { appendChild() {} }
    },
    navigate(tab) { context.navigated = tab; }
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/storage.js"), "utf8"), context);
  vm.runInContext(source, context);
  return {
    context,
    inputs,
    local,
    message,
    session,
    submitButton,
    get screen() { return screen; },
    get destination() { return destination; },
    async submit() { await form.submit({ preventDefault() {} }); }
  };
}

test("first visit creates a local account with a password hash and opens the app", async () => {
  const app = createHarness();

  assert.equal(app.context.initAuth(), false);
  assert.match(app.screen.innerHTML, /Create your Trovox account/);
  app.inputs.username.value = " owner ";
  app.inputs.password.value = "correct horse";
  app.inputs.confirmPassword.value = "correct horse";
  await app.submit();

  const account = JSON.parse(app.local.get(ACCOUNT_KEY));
  assert.equal(account.username, "owner");
  assert.notEqual(account.passwordHash, "correct horse");
  assert.equal(account.passwordHash.length, 64);
  assert.equal(account.salt.length, 32);
  assert.equal(app.session.get(SESSION_KEY), "authenticated");
  assert.equal(vm.runInContext("AUTH_USERNAME", app.context), "owner");
  assert.equal(app.context.initAuth(), true);
  assert.equal(vm.runInContext("AUTH_USERNAME", app.context), "owner");
  assert.equal(app.context.navigated, "invoices");
});

test("a signed-in session survives a reload or new tab until Log Out", async () => {
  const local = new Map();
  const first = createHarness({ local });
  first.context.initAuth();
  first.inputs.username.value = "owner";
  first.inputs.password.value = "correct horse";
  first.inputs.confirmPassword.value = "correct horse";
  await first.submit();
  assert.equal(local.get(PERSIST_KEY), "authenticated");

  // A new tab has empty sessionStorage but shares localStorage.
  const reopened = createHarness({ local });
  assert.equal(reopened.context.initAuth(), true);
  assert.equal(reopened.session.get(SESSION_KEY), "authenticated");

  reopened.context.logOut();
  assert.equal(local.has(PERSIST_KEY), false);
  assert.equal(createHarness({ local }).context.initAuth(), false);
});

test("sign-in rejects invalid credentials and accepts the saved account", async () => {
  const app = createHarness();
  app.context.initAuth();
  app.inputs.username.value = "owner";
  app.inputs.password.value = "correct horse";
  app.inputs.confirmPassword.value = "correct horse";
  await app.submit();
  app.session.delete(SESSION_KEY);

  assert.equal(app.context.initAuth(), false);
  assert.match(app.screen.innerHTML, /Sign in to Trovox/);
  app.inputs.username.value = "owner";
  app.inputs.password.value = "wrong password";
  await app.submit();
  assert.equal(app.session.has(SESSION_KEY), false);
  assert.equal(app.message.textContent, "Invalid username or password.");

  app.inputs.username.value = "OWNER";
  app.inputs.password.value = "correct horse";
  await app.submit();
  assert.equal(app.session.get(SESSION_KEY), "authenticated");
  assert.equal(vm.runInContext("AUTH_USERNAME", app.context), "owner");
  assert.equal(app.context.initAuth(), true);
});

test("account setup rejects short, mismatched passwords without saving an account", async () => {
  const app = createHarness();
  app.context.initAuth();
  app.inputs.username.value = "owner";
  app.inputs.password.value = "short";
  app.inputs.confirmPassword.value = "short";
  await app.submit();
  assert.equal(app.message.textContent, "Password must be at least 8 characters.");
  assert.equal(app.local.has(ACCOUNT_KEY), false);

  app.inputs.password.value = "correct horse";
  app.inputs.confirmPassword.value = "different password";
  await app.submit();
  assert.equal(app.message.textContent, "Passwords do not match.");
  assert.equal(app.local.has(ACCOUNT_KEY), false);
});

test("invalid saved authentication data blocks sign-in without replacing the account", () => {
  const savedAccount = "not valid JSON";
  const app = createHarness({ local: new Map([[ACCOUNT_KEY, savedAccount]]) });

  assert.equal(app.context.initAuth(), false);
  assert.match(app.screen.innerHTML, /Sign in to Trovox/);
  assert.equal(app.submitButton.disabled, true);
  assert.equal(app.local.get(ACCOUNT_KEY), savedAccount);
});

test("logging out clears only the auth session and returns to the sign-in screen", () => {
  const session = new Map([[SESSION_KEY, "authenticated"], ["unrelated", "value"]]);
  const local = new Map([[ACCOUNT_KEY, "saved account"], ["smart-stock-erp-db-v1", "saved data"]]);
  const app = createHarness({ session, local });

  vm.runInContext('AUTH_USERNAME = "owner"', app.context);
  app.context.logOut();
  assert.equal(vm.runInContext("AUTH_USERNAME", app.context), "");
  assert.equal(session.has(SESSION_KEY), false);
  assert.equal(session.get("unrelated"), "value");
  assert.equal(local.get(ACCOUNT_KEY), "saved account");
  assert.equal(local.get("smart-stock-erp-db-v1"), "saved data");
  assert.equal(app.destination, "https://example.com/app/");
});

test("logout reports storage failure instead of claiming the session ended", () => {
  const errors = [];
  let redirected = false;
  const context = vm.createContext({
    console: { error() {} },
    sessionStorage: { removeItem() { throw new Error("storage unavailable"); } },
    location: { replace() { redirected = true; } },
    toast(message, type) { errors.push({ message, type }); }
  });

  test("warehouse login is separate, persists its role, and does not accept a wrong password", async () => {
    const app = createHarness();
    app.context.initAuth();
    app.inputs.username.value = "owner";
    app.inputs.password.value = "correct horse";
    app.inputs.confirmPassword.value = "correct horse";
    await app.submit();
    const salt = webcrypto.getRandomValues(new Uint8Array(16));
    const warehouse = {
      username: "keeper", salt: Buffer.from(salt).toString("hex"),
      passwordHash: await app.context.hashPassword("warehouse pass", salt), iterations: 310000
    };
    app.local.set(WAREHOUSE_KEY, JSON.stringify(warehouse));
    app.session.delete(SESSION_KEY);
    app.context.initAuth();
    app.inputs.username.value = "KEEPER";
    app.inputs.password.value = "wrong password";
    await app.submit();
    assert.equal(app.message.textContent, "Invalid username or password.");
    assert.equal(app.session.has(SESSION_KEY), false);
    app.inputs.password.value = "warehouse pass";
    await app.submit();
    assert.equal(app.session.get(SESSION_KEY), "warehouse");
    assert.equal(app.context.isWarehouseKeeper(), true);
    assert.equal(vm.runInContext("AUTH_USERNAME", app.context), "keeper");
    assert.equal(app.context.initAuth(), true);
    assert.equal(app.context.isWarehouseKeeper(), true);
    assert.equal(vm.runInContext("AUTH_USERNAME", app.context), "keeper");
    app.session.delete(SESSION_KEY);
    app.context.initAuth();
    app.inputs.username.value = "owner";
    app.inputs.password.value = "correct horse";
    await app.submit();
    assert.equal(app.context.isWarehouseKeeper(), false);
  });

  test("only the administrator can create or replace a warehouse login", async () => {
    const app = createHarness();
    app.context.initAuth();
    app.inputs.username.value = "owner";
    app.inputs.password.value = "correct horse";
    app.inputs.confirmPassword.value = "correct horse";
    await app.submit();
    let opened = 0;
    const messages = [];
    const form = {
      elements: { username: { value: "OWNER" }, password: { value: "warehouse pass" }, confirmPassword: { value: "warehouse pass" } },
      reportValidity: () => true
    };
    const button = { addEventListener(_type, handler) { this.click = handler; } };
    app.context.openModal = () => { opened++; };
    app.context.closeModal = () => {};
    app.context.toast = (message) => messages.push(message);
    app.context.document.getElementById = (id) => id === "warehouseAccountForm" ? form : button;
    app.context.showWarehouseAccountForm();
    await button.click();
    assert.match(messages.at(-1), /different username/);
    assert.equal(app.local.has(WAREHOUSE_KEY), false);
    form.elements.username.value = "keeper";
    form.elements.confirmPassword.value = "different";
    await button.click();
    assert.match(messages.at(-1), /Passwords do not match/);
    assert.equal(app.local.has(WAREHOUSE_KEY), false);
    form.elements.confirmPassword.value = "warehouse pass";
    await button.click();
    const account = JSON.parse(app.local.get(WAREHOUSE_KEY));
    assert.equal(account.username, "keeper");
    assert.equal(account.isolatedData, true);
    assert.deepEqual(JSON.parse(app.local.get(`supermart-erp-db-v1:${account.profileId}`)).products, []);
    assert.notEqual(account.passwordHash, "warehouse pass");
    app.session.delete(SESSION_KEY);
    app.context.initAuth();
    app.inputs.username.value = "keeper";
    app.inputs.password.value = "warehouse pass";
    await app.submit();
    assert.equal(vm.runInContext("DB.products.length", app.context), 0);
    app.context.showWarehouseAccountForm();
    assert.equal(opened, 1);
  });
  vm.runInContext(source, context);
  context.logOut();
  assert.equal(redirected, false);
  assert.match(errors[0].message, /storage unavailable/);
  assert.equal(errors[0].type, "error");
});

test("administrator can change local login only with current password and a distinct username", async () => {
  const app = createHarness();
  app.context.initAuth();
  app.inputs.username.value = "owner";
  app.inputs.password.value = "initial password";
  app.inputs.confirmPassword.value = "initial password";
  await app.submit();
  const original = app.local.get(ACCOUNT_KEY);
  app.local.set("inventory-data", "unchanged");
  app.local.set(WAREHOUSE_KEY, JSON.stringify({
    username: "keeper", salt: "00".repeat(16), passwordHash: "00".repeat(32), iterations: 310000
  }));
  const messages = [];
  let closed = false;
  const fields = {
    currentPassword: { value: "incorrect password" }, username: { value: "new owner" },
    password: { value: "new secure password" }, confirmPassword: { value: "new secure password" }
  };
  const form = { elements: fields, reportValidity: () => true, reset() { this.resetCalled = true; } };
  const button = { addEventListener(_type, handler) { this.click = handler; } };
  const backdrop = { hidden: false, classList: { contains: () => backdrop.hidden } };
  app.context.openModal = () => {};
  app.context.closeModal = () => { closed = true; };
  app.context.toast = (message) => messages.push(message);
  app.context.document.getElementById = (id) => id === "adminAccountForm" ? form : id === "modalBackdrop" ? backdrop : button;
  app.context.showAdminAccountForm();
  await button.click();
  assert.match(messages.at(-1), /Current password is incorrect/);
  assert.equal(app.local.get(ACCOUNT_KEY), original);
  fields.currentPassword.value = "initial password";
  fields.username.value = "KEEPER";
  await button.click();
  assert.match(messages.at(-1), /different username/);
  assert.equal(app.local.get(ACCOUNT_KEY), original);
  fields.username.value = "  new owner  ";
  fields.confirmPassword.value = "different password";
  await button.click();
  assert.match(messages.at(-1), /Passwords do not match/);
  assert.equal(app.local.get(ACCOUNT_KEY), original);
  fields.password.value = "short";
  fields.confirmPassword.value = "short";
  await button.click();
  assert.match(messages.at(-1), /at least 8/);
  assert.equal(app.local.get(ACCOUNT_KEY), original);
  fields.password.value = "new secure password";
  fields.confirmPassword.value = "new secure password";
  const pending = button.click();
  backdrop.hidden = true;
  await pending;
  assert.equal(app.local.get(ACCOUNT_KEY), original);
  backdrop.hidden = false;
  await button.click();
  const changed = JSON.parse(app.local.get(ACCOUNT_KEY));
  assert.equal(changed.username, "new owner");
  assert.equal(vm.runInContext("AUTH_USERNAME", app.context), "new owner");
  assert.notEqual(changed.passwordHash, fields.password.value);
  assert.notEqual(changed.salt, JSON.parse(original).salt);
  assert.equal(app.local.get("inventory-data"), "unchanged");
  assert.equal(closed, true);
  assert.equal(form.resetCalled, true);
  app.session.delete(SESSION_KEY);
  app.context.initAuth();
  app.inputs.username.value = "owner";
  app.inputs.password.value = "initial password";
  await app.submit();
  assert.equal(app.message.textContent, "Invalid username or password.");
  app.inputs.username.value = "new owner";
  app.inputs.password.value = "new secure password";
  await app.submit();
  assert.equal(app.session.get(SESSION_KEY), "authenticated");
});

test("warehouse keeper cannot open administrator login settings", async () => {
  const app = createHarness();
  app.context.initAuth();
  app.inputs.username.value = "owner";
  app.inputs.password.value = "initial password";
  app.inputs.confirmPassword.value = "initial password";
  await app.submit();
  const admin = JSON.parse(app.local.get(ACCOUNT_KEY));
  app.local.set(WAREHOUSE_KEY, JSON.stringify({ ...admin, username: "keeper" }));
  app.session.delete(SESSION_KEY);
  app.context.initAuth();
  app.inputs.username.value = "keeper";
  await app.submit();
  let opened = false;
  app.context.openModal = () => { opened = true; };
  app.context.showAdminAccountForm();
  assert.equal(opened, false);
});

test("additional staff can be created, assigned a role, signed in, edited and removed", async () => {
  const app = createHarness();
  app.context.initAuth();
  app.inputs.username.value = "owner";
  app.inputs.password.value = "initial password";
  app.inputs.confirmPassword.value = "initial password";
  await app.submit();
  const messages = [];
  const fields = {
    username: { value: "owner" }, role: { value: "warehouse" },
    password: { value: "staff password" }, confirmPassword: { value: "staff password" }
  };
  const form = { elements: fields, reportValidity: () => true };
  const button = { addEventListener(_type, handler) { this.click = handler; } };
  const backdrop = { classList: { contains: () => false } };
  app.context.escapeHTML = (value) => String(value);
  app.context.openModal = () => {};
  app.context.closeModal = () => {};
  app.context.toast = (message) => messages.push(message);
  app.context.window = { confirm: () => true };
  app.context.document.getElementById = (id) => id === "staffAccountForm" ? form : id === "modalBackdrop" ? backdrop : button;
  app.context.showStaffAccountForm(null, () => {});
  await button.click();
  assert.match(messages.at(-1), /different username/);
  assert.equal(app.local.has(STAFF_KEY), false);
  fields.username.value = "keeper-two";
  await button.click();
  const created = JSON.parse(app.local.get(STAFF_KEY))[0];
  assert.equal(created.role, "warehouse");
  assert.equal(created.isolatedData, true);
  const savedPasswordHash = created.passwordHash;
  assert.notEqual(created.passwordHash, fields.password.value);
  app.context.showStaffAccountForm(created.id, () => {});
  fields.role.value = "admin";
  fields.password.value = "";
  fields.confirmPassword.value = "";
  await button.click();
  assert.equal(JSON.parse(app.local.get(STAFF_KEY))[0].role, "admin");
  assert.equal(JSON.parse(app.local.get(STAFF_KEY))[0].passwordHash, savedPasswordHash);
  app.session.delete(SESSION_KEY);
  app.context.initAuth();
  app.inputs.username.value = "KEEPER-TWO";
  app.inputs.password.value = "staff password";
  await app.submit();
  assert.equal(app.session.get(SESSION_KEY), `staff:${created.id}`);
  assert.equal(vm.runInContext("AUTH_ROLE", app.context), "admin");
  assert.equal(app.context.initAuth(), true);
  app.context.removeStaffAccount(created.id, () => {});
  assert.equal(JSON.parse(app.local.get(STAFF_KEY)).length, 1);
  app.session.delete(SESSION_KEY);
  app.context.initAuth();
  app.inputs.username.value = "owner";
  app.inputs.password.value = "initial password";
  await app.submit();
  app.context.removeStaffAccount(created.id, () => {});
  assert.deepEqual(JSON.parse(app.local.get(STAFF_KEY)), []);
  app.session.set(SESSION_KEY, `staff:${created.id}`);
  assert.equal(app.context.initAuth(), false);
});

test("new staff receive independent empty business data that persists across sessions", async () => {
  const app = createHarness();
  app.context.initAuth();
  app.inputs.username.value = "owner";
  app.inputs.password.value = "owner password";
  app.inputs.confirmPassword.value = "owner password";
  await app.submit();
  vm.runInContext("saveDB()", app.context);
  const shared = app.local.get("supermart-erp-db-v1");
  const fields = {
    username: { value: "first" }, role: { value: "admin" },
    password: { value: "staff password" }, confirmPassword: { value: "staff password" }
  };
  const form = { elements: fields, reportValidity: () => true };
  const button = { addEventListener(_type, handler) { this.click = handler; } };
  const backdrop = { classList: { contains: () => false } };
  app.context.openModal = () => {};
  app.context.closeModal = () => {};
  app.context.toast = () => {};
  app.context.document.getElementById = (id) => id === "staffAccountForm" ? form : id === "modalBackdrop" ? backdrop : button;
  app.context.showStaffAccountForm(null, () => {});
  await button.click();
  fields.username.value = "second";
  app.context.showStaffAccountForm(null, () => {});
  await button.click();
  const [first, second] = JSON.parse(app.local.get(STAFF_KEY));
  assert.notEqual(first.id, second.id);
  for (const account of [first, second]) {
    const data = JSON.parse(app.local.get(`supermart-erp-db-v1:staff:${account.id}`));
    for (const key of ["products", "invoices", "customers", "receipts", "expenses", "stockMoves", "transactions", "dailyReports", "annualArchives"]) {
      assert.deepEqual(data[key], []);
    }
    assert.equal(data.nextCustomerIdNumber, 1001);
  }
  const signIn = async (username, password) => {
    app.session.delete(SESSION_KEY);
    app.context.initAuth();
    app.inputs.username.value = username;
    app.inputs.password.value = password;
    await app.submit();
  };
  await signIn("first", "staff password");
  assert.equal(vm.runInContext("DB.products.length", app.context), 0);
  vm.runInContext('DB.expenses.push({id:"own",date:"2026-01-01",description:"Own",category:"Other",amount:5}); saveDB()', app.context);
  assert.equal(app.local.get("supermart-erp-db-v1"), shared);
  await signIn("second", "staff password");
  assert.equal(vm.runInContext("DB.expenses.length", app.context), 0);
  await signIn("first", "staff password");
  assert.equal(vm.runInContext("DB.expenses[0].description", app.context), "Own");
  assert.equal(app.context.initAuth(), true);
  assert.equal(vm.runInContext("DB.expenses[0].description", app.context), "Own");
  await signIn("owner", "owner password");
  assert.equal(vm.runInContext("DB.products.length", app.context), 3);
  assert.equal(vm.runInContext("DB.expenses.length", app.context), 0);
  app.local.delete(`supermart-erp-db-v1:staff:${second.id}`);
  await signIn("second", "staff password");
  assert.equal(app.message.textContent, "Could not complete sign-in. Check browser storage and try again.");
  assert.equal(app.session.has(SESSION_KEY), false);
  assert.equal(app.local.get("supermart-erp-db-v1"), shared);
});

test("failed account save rolls back the newly provisioned staff database", async () => {
  const app = createHarness();
  app.context.initAuth();
  app.inputs.username.value = "owner";
  app.inputs.password.value = "owner password";
  app.inputs.confirmPassword.value = "owner password";
  await app.submit();
  const fields = { username: { value: "new staff" }, role: { value: "admin" },
    password: { value: "staff password" }, confirmPassword: { value: "staff password" } };
  const form = { elements: fields, reportValidity: () => true };
  const button = { addEventListener(_type, handler) { this.click = handler; } };
  const backdrop = { classList: { contains: () => false } };
  let message = "";
  app.context.openModal = () => {};
  app.context.closeModal = () => {};
  app.context.toast = (text) => { message = text; };
  app.context.document.getElementById = (id) => id === "staffAccountForm" ? form : id === "modalBackdrop" ? backdrop : button;
  const setItem = app.context.localStorage.setItem;
  app.context.localStorage.setItem = (key, value) => {
    if (key === STAFF_KEY) throw new Error("storage full");
    setItem(key, value);
  };
  app.context.showStaffAccountForm(null, () => {});
  await button.click();
  assert.match(message, /storage full/);
  assert.equal(app.local.has(STAFF_KEY), false);
  assert.equal([...app.local.keys()].some((key) => key.startsWith("supermart-erp-db-v1:staff:")), false);
});

test("malformed additional account storage blocks sign-in without overwriting it", async () => {
  const app = createHarness();
  app.context.initAuth();
  app.inputs.username.value = "owner";
  app.inputs.password.value = "initial password";
  app.inputs.confirmPassword.value = "initial password";
  await app.submit();
  app.local.set(STAFF_KEY, "broken");
  app.session.delete(SESSION_KEY);
  assert.equal(app.context.initAuth(), false);
  assert.equal(app.submitButton.disabled, true);
  assert.equal(app.local.get(STAFF_KEY), "broken");
});

test("removing and recreating the original warehouse login preserves but isolates its old profile", async () => {
  const app = createHarness();
  app.context.initAuth();
  app.inputs.username.value = "owner";
  app.inputs.password.value = "initial password";
  app.inputs.confirmPassword.value = "initial password";
  await app.submit();
  const fields = {
    username: { value: "keeper" }, password: { value: "warehouse password" },
    confirmPassword: { value: "warehouse password" }
  };
  const form = { elements: fields, reportValidity: () => true };
  const button = { addEventListener(_type, handler) { this.click = handler; } };
  let confirmed = false;
  app.context.window = { confirm: () => confirmed };
  app.context.openModal = () => {};
  app.context.closeModal = () => {};
  app.context.toast = () => {};
  app.context.document.getElementById = (id) => id === "warehouseAccountForm" ? form : button;
  app.local.set(WAREHOUSE_KEY, JSON.stringify({ ...JSON.parse(app.local.get(ACCOUNT_KEY)), username: "previous-keeper" }));
  app.context.showWarehouseAccountForm();
  await button.click();
  const first = JSON.parse(app.local.get(WAREHOUSE_KEY));
  assert.equal(first.profileId, "warehouse");
  const profileKey = `smart-stock-profile:${first.profileId}`;
  app.local.set(profileKey, JSON.stringify({ name: "Original keeper" }));
  app.context.removeWarehouseAccount(() => {});
  assert.ok(app.local.has(WAREHOUSE_KEY));
  confirmed = true;
  app.context.removeWarehouseAccount(() => {});
  assert.equal(app.local.has(WAREHOUSE_KEY), false);
  assert.equal(JSON.parse(app.local.get(profileKey)).name, "Original keeper");
  app.context.showWarehouseAccountForm();
  await button.click();
  const second = JSON.parse(app.local.get(WAREHOUSE_KEY));
  assert.notEqual(second.profileId, first.profileId);
  app.session.set(SESSION_KEY, first.profileId);
  assert.equal(app.context.initAuth(), false);
  app.inputs.username.value = "keeper";
  app.inputs.password.value = "warehouse password";
  await app.submit();
  assert.equal(app.session.get(SESSION_KEY), second.profileId);
  assert.equal(vm.runInContext("AUTH_PROFILE_ID", app.context), second.profileId);
  assert.equal(app.local.has(`smart-stock-profile:${second.profileId}`), false);
});
