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
const WAREHOUSE_KEY = "smart-stock-auth-warehouse-v1";

function createHarness({ session = new Map(), local = new Map() } = {}) {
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
      setItem: (key, value) => local.set(key, value)
    },
    location: {
      href: "https://example.com/app/#invoices",
      hash: "#invoices",
      replace(url) { destination = url; }
    },
    document: {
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
  assert.match(app.screen.innerHTML, /Create your Smart Stock account/);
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
  assert.equal(app.context.initAuth(), true);
  assert.equal(app.context.navigated, "invoices");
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
  assert.match(app.screen.innerHTML, /Sign in to Smart Stock/);
  app.inputs.username.value = "owner";
  app.inputs.password.value = "wrong password";
  await app.submit();
  assert.equal(app.session.has(SESSION_KEY), false);
  assert.equal(app.message.textContent, "Invalid username or password.");

  app.inputs.username.value = "OWNER";
  app.inputs.password.value = "correct horse";
  await app.submit();
  assert.equal(app.session.get(SESSION_KEY), "authenticated");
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
  assert.match(app.screen.innerHTML, /Sign in to Smart Stock/);
  assert.equal(app.submitButton.disabled, true);
  assert.equal(app.local.get(ACCOUNT_KEY), savedAccount);
});

test("logging out clears only the auth session and returns to the sign-in screen", () => {
  const session = new Map([[SESSION_KEY, "authenticated"], ["unrelated", "value"]]);
  const local = new Map([[ACCOUNT_KEY, "saved account"], ["smart-stock-erp-db-v1", "saved data"]]);
  const app = createHarness({ session, local });

  app.context.logOut();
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
    assert.equal(app.context.initAuth(), true);
    assert.equal(app.context.isWarehouseKeeper(), true);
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
    assert.notEqual(account.passwordHash, "warehouse pass");
    app.session.delete(SESSION_KEY);
    app.context.initAuth();
    app.inputs.username.value = "keeper";
    app.inputs.password.value = "warehouse pass";
    await app.submit();
    app.context.showWarehouseAccountForm();
    assert.equal(opened, 1);
  });
  vm.runInContext(source, context);
  context.logOut();
  assert.equal(redirected, false);
  assert.match(errors[0].message, /storage unavailable/);
  assert.equal(errors[0].type, "error");
});
