const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const i18next = require("../vendor/i18next/i18next.min.js");

const root = path.join(__dirname, "..");
const source = fs.readFileSync(path.join(root, "js/i18n.js"), "utf8");

class Element {
  constructor(text = "", attrs = {}, children = []) {
    this.nodeType = 1;
    this.textContent = text;
    this.attrs = { ...attrs };
    this.children = children;
  }
  get attributes() { return Object.entries(this.attrs).map(([name, value]) => ({ name, value })); }
  hasAttribute(name) { return Object.hasOwn(this.attrs, name); }
  getAttribute(name) { return this.hasAttribute(name) ? this.attrs[name] : null; }
  setAttribute(name, value) { this.attrs[name] = value; }
  querySelectorAll() { return this.children.flatMap((child) => [child, ...child.querySelectorAll()]); }
}

function setup(fetchOverride) {
  const label = new Element("Customer", { "data-i18n": "Customer" });
  const title = new Element("Invoices", { "data-i18n-live": "" });
  const option = new Element("Paid", { "data-i18n": "Paid", value: "Paid" });
  const input = new Element("", { "data-i18n-placeholder": "Customer" });
  input.value = "Customer";
  const document = {
    body: new Element("", {}, [label, title, option, input]),
    documentElement: {},
    addEventListener() {}
  };
  const fetch = fetchOverride || (async (url) => ({
    ok: true,
    json: async () => JSON.parse(fs.readFileSync(path.join(root, url), "utf8"))
  }));
  const context = vm.createContext({ i18next, document, fetch, Node: { ELEMENT_NODE: 1 } });
  vm.runInContext(source, context);
  return { context, document, label, title, option, input };
}

test("all 50 dictionaries have the same nonempty keys and interpolation placeholders", () => {
  const { context } = setup();
  const languages = vm.runInContext("UI_LANGUAGES", context);
  assert.equal(languages.length, 50);
  assert.equal(new Set(languages).size, 50);
  const english = JSON.parse(fs.readFileSync(path.join(root, "locales/en.json"), "utf8"));
  const keys = Object.keys(english).sort();
  for (const language of languages) {
    const dictionary = JSON.parse(fs.readFileSync(path.join(root, `locales/${language}.json`), "utf8"));
    // Keys added after the machine translation run fall back to English.
    for (const key of Object.keys(dictionary)) assert.ok(Object.hasOwn(english, key), `${language}: ${key}`);
    for (const key of Object.keys(dictionary)) {
      assert.equal(typeof dictionary[key], "string", `${language}: ${key}`);
      assert.ok(dictionary[key].trim(), `${language}: ${key}`);
      assert.ok(dictionary[key].replace(/\{\{[^}]+\}\}/g, "").trim(), `${language}: ${key}`);
      assert.doesNotMatch(dictionary[key], /(.{3,80}?)\1{3,}/u, `${language}: ${key}`);
      assert.ok(dictionary[key].length <= Math.max(350, key.length * 6), `${language}: ${key}`);
      assert.deepEqual((dictionary[key].match(/\{\{[^}]+\}\}/g) || []).sort(),
        (key.match(/\{\{[^}]+\}\}/g) || []).sort(), `${language}: ${key}`);
    }
  }
  for (const file of ["index.html", ...fs.readdirSync(path.join(root, "js")).filter((name) => name.endsWith(".js")).map((name) => `js/${name}`)]) {
    const content = fs.readFileSync(path.join(root, file), "utf8");
    for (const match of content.matchAll(/data-i18n(?:-(?:placeholder|aria-label|title|alt))?="([^"$]+)"/g)) {
      assert.ok(Object.hasOwn(english, match[1]), `${file}: ${match[1]}`);
    }
    for (const match of content.matchAll(/<option\b[^>]*data-i18n=[^>]*>/g)) {
      assert.match(match[0], /\bvalue=/, `${file}: translated options need stable values`);
    }
  }
  for (const key of ["Select location", "Invoice", "Item", "Discount", "Tax"]) assert.ok(Object.hasOwn(english, key), key);
});

test("switching languages preserves entered data and option values and supports RTL", async () => {
  const { context, document, label, title, option, input } = setup();
  await context.setUILanguage("es");
  assert.notEqual(label.textContent, "Customer");
  assert.notEqual(title.textContent, "Invoices");
  assert.equal(input.value, "Customer");
  assert.equal(option.getAttribute("value"), "Paid");
  await context.setUILanguage("ar");
  assert.equal(document.documentElement.dir, "rtl");
  assert.equal(document.documentElement.lang, "ar");
  await context.setUILanguage("en");
  assert.equal(document.documentElement.dir, "ltr");
  assert.equal(label.textContent, "Customer");
  assert.equal(title.textContent, "Invoices");
  assert.equal(input.value, "Customer");
});

test("a failed dictionary load leaves the current language unchanged", async () => {
  const { context, document, label } = setup(async () => ({ ok: false, status: 404 }));
  await assert.rejects(context.setUILanguage("es"), /Could not load language es: 404/);
  assert.equal(document.documentElement.lang, undefined);
  assert.equal(label.textContent, "Customer");
  assert.equal(context.uiTranslate("Customer"), "Customer");
});

test("the dashboard selector persists a language and reports storage failures without reverting it", async () => {
  const { context, document } = setup();
  const main = new Element();
  main.hidden = true;
  const status = new Element();
  const control = {
    contains(target) { return target === toggle || target === main; }
  };
  const toggle = new Element();
  toggle.addEventListener = (name, handler) => { toggle[name] = handler; };
  toggle.setAttribute = (name, value) => { toggle.attrs[name] = value; };
  toggle.focus = () => { toggle.focused = true; };
  toggle.closest = () => control;
  main.appendChild = (option) => main.children.push(option);
  main.focus = () => { main.focused = true; };
  main.addEventListener = (name, handler) => { main[name] = handler; };
  const controls = { languageSelect: main, languageStatus: status, languageToggle: toggle };
  let ready;
  const documentHandlers = {};
  document.getElementById = (id) => controls[id];
  document.createElement = () => new Element();
  document.addEventListener = (name, handler) => {
    if (name === "DOMContentLoaded") ready = handler;
    else documentHandlers[name] = handler;
  };
  let saved;
  let fail = false;
  let notice = "";
  context.Intl = Intl;
  context.MutationObserver = class { observe() {} };
  context.localStorage = {
    getItem: () => null,
    setItem(key, value) {
      if (fail) throw new Error("storage unavailable");
      saved = [key, value];
    }
  };
  context.console = { error() {} };
  context.toast = (message) => { notice = message; };
  vm.runInContext(source, vm.createContext({
    i18next,
    document,
    fetch: context.fetch,
    Node: { ELEMENT_NODE: 1 },
    Intl,
    MutationObserver: context.MutationObserver,
    localStorage: context.localStorage,
    console: context.console,
    toast: context.toast
  }));
  ready();
  assert.equal(main.children.length, 50);
  toggle.click();
  assert.equal(main.hidden, false);
  assert.equal(toggle.attrs["aria-expanded"], "true");
  documentHandlers.keydown({ key: "Escape" });
  assert.equal(main.hidden, true);
  assert.equal(toggle.focused, true);
  toggle.click();
  main.value = "es";
  await main.change();
  assert.deepEqual(saved, ["smart-stock-language", "es"]);
  assert.equal(document.documentElement.lang, "es");
  assert.equal(main.hidden, true);
  assert.equal(toggle.attrs["aria-expanded"], "false");
  fail = true;
  main.value = "fr";
  await main.change();
  assert.equal(main.value, "fr");
  assert.equal(document.documentElement.lang, "fr");
  assert.match(notice, /storage unavailable/);
  assert.equal(main.disabled, false);
});
