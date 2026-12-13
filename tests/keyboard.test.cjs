const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function setup() {
  let handler;
  const buttons = {};
  class Input {
    constructor(type = "text") { this.type = type; }
    closest(selector) { return selector === "tr" ? this.row : this.items; }
    dispatchEvent(event) { this.dispatched = event.type; }
  }
  const context = vm.createContext({
    HTMLInputElement: Input,
    Event: class { constructor(type) { this.type = type; } },
    document: {
      addEventListener(type, fn) { if (type === "keydown") handler = fn; },
      getElementById(id) { return buttons[id]; }
    }
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/keyboard.js"), "utf8"), context);
  return {
    Input, buttons,
    enter(input, properties = {}) {
      const event = { key: "Enter", target: input, preventDefault() { this.defaultPrevented = true; }, ...properties };
      handler(event);
      return event;
    }
  };
}

test("Enter refreshes live searches but respects already handled events and input composition", () => {
  const f = setup(), search = new f.Input("search");
  assert.equal(f.enter(search).defaultPrevented, true);
  assert.equal(search.dispatched, "input");
  for (const props of [{ defaultPrevented: true }, { isComposing: true }, { keyCode: 229 }, { repeat: true }, { ctrlKey: true }]) {
    search.dispatched = "";
    f.enter(search, props);
    assert.equal(search.dispatched, "");
  }
});

test("Enter adds an item only for valid numeric lines and an enabled associated button", () => {
  const f = setup(), input = new f.Input("number");
  let count = 0, focused = false, valid = true;
  const next = { querySelector() { return { focus() { focused = true; } }; } };
  input.row = { querySelectorAll() { return [{ reportValidity() { return valid; } }]; } };
  input.items = { dataset: { enterAdd: "addLine" }, lastElementChild: input.row };
  input.form = { contains(button) { return button === f.buttons.addLine; } };
  f.buttons.addLine = { disabled: false, click() { count++; input.items.lastElementChild = next; } };
  assert.equal(f.enter(input).defaultPrevented, true);
  assert.equal(count, 1);
  assert.equal(focused, true);
  valid = false;
  f.enter(input);
  assert.equal(count, 1);
  valid = true;
  f.buttons.addLine.disabled = true;
  f.enter(input);
  assert.equal(count, 1);
  f.buttons.addLine.disabled = false;
  input.type = "text";
  input.form.hasAttribute = () => true;
  f.enter(input);
  assert.equal(count, 1);
});

test("transaction fields do not submit on Enter, while ordinary forms retain native behavior", () => {
  const f = setup(), input = new f.Input();
  input.form = { hasAttribute: (name) => name === "data-explicit-save" };
  assert.equal(f.enter(input).defaultPrevented, true);
  input.form = { hasAttribute: () => false };
  assert.equal(f.enter(input).defaultPrevented, undefined);
  assert.equal(f.enter({}).defaultPrevented, undefined);
});
