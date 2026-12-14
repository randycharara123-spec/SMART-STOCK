const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

test("search clear control resets the value, dispatches input, and is added only once", () => {
  const handlers = {};
  const document = {
    addEventListener(type, handler) { handlers[type] = handler; },
    createElement(tag) {
      return {
        tag, children: [], attrs: {}, events: {},
        setAttribute(name, value) { this.attrs[name] = value; },
        addEventListener(type, handler) { this.events[type] = handler; },
        appendChild(child) { this.children.push(child); child.parentElement = this; },
        classList: { contains() { return false; } }
      };
    }
  };
  class Event { constructor(type, options) { this.type = type; this.bubbles = options.bubbles; } }
  const context = vm.createContext({ document, Event, uiTranslate: (value) => value });
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/search-controls.js"), "utf8"), context);
  const input = {
    value: "rice", isConnected: true,
    parentElement: { classList: { contains: () => false } },
    before(wrapper) { this.wrapper = wrapper; wrapper.classList.contains = (name) => name === "search-input-wrap"; },
    dispatchEvent(event) { this.event = event; },
    focus() { this.focused = true; }
  };
  context.enhanceSearchInput(input);
  const wrapper = input.wrapper, button = wrapper.children[1];
  assert.equal(button.attrs["aria-label"], "Clear search");
  let prevented = false;
  button.events.pointerdown({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  button.events.click();
  assert.equal(input.value, "");
  assert.equal(input.event.type, "input");
  assert.equal(input.event.bubbles, true);
  assert.equal(input.focused, true);
  context.enhanceSearchInput(input);
  assert.equal(wrapper.children.length, 2);
});
