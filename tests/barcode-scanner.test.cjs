const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function createScanner({ getUserMedia, Detector, ZXing, search = false, modal = !search }) {
  const element = () => ({
    listeners: {},
    classList: {
      values: new Set(),
      add(value) { this.values.add(value); },
      remove(value) { this.values.delete(value); },
      contains(value) { return this.values.has(value); }
    },
    addEventListener(type, handler) { this.listeners[type] = handler; }
  });
  const nodes = {
    "#barcodeScanner": element(), "#barcodeVideo": element(), "#barcodeStatus": element(),
    "#productBarcode": element(), "#stopBarcodeScanner": element(), "#scanProductBarcode": element()
  };
  if (search) Object.assign(nodes, {
    "#searchBarcodeScanner": nodes["#barcodeScanner"], "#searchBarcodeVideo": nodes["#barcodeVideo"],
    "#searchBarcodeStatus": nodes["#barcodeStatus"], "#productSearch": nodes["#productBarcode"],
    "#stopSearchBarcodeScanner": nodes["#stopBarcodeScanner"], "#scanSearchBarcode": nodes["#scanProductBarcode"]
  });
  nodes["#barcodeVideo"].play = async () => {};
  nodes["#productBarcode"].dispatchEvent = () => {};
  nodes["#productBarcode"].focus = () => {};
  const backdrop = element();
  const form = { isConnected: true, querySelector: (selector) => nodes[selector], closest: () => modal ? backdrop : null };
  let observer;
  const context = vm.createContext({
    window: { isSecureContext: true },
    navigator: { mediaDevices: { getUserMedia } },
    document: { getElementById: () => backdrop, body: element() },
    MutationObserver: class {
      constructor(callback) { observer = this; this.callback = callback; }
      observe() {}
      disconnect() { this.disconnected = true; }
    },
    Event: class {},
    console: { error() {} },
    setTimeout,
    clearTimeout
  });
  if (Detector) context.window.BarcodeDetector = context.BarcodeDetector = Detector;
  if (ZXing) context.window.ZXing = context.ZXing = ZXing;
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/barcode-scanner.js"), "utf8"), context);
  context.setupProductBarcodeScanner(form, search);
  return {
    nodes, backdrop, form,
    start: () => nodes["#scanProductBarcode"].listeners.click(),
    stop: () => nodes["#stopBarcodeScanner"].listeners.click(),
    changed: () => observer.callback(),
    getObserver: () => observer
  };
}

test("scanner populates the barcode and releases the camera", async () => {
  let stopped = 0;
  const stream = { getTracks: () => [{ stop: () => stopped++ }] };
  const scanner = createScanner({
    getUserMedia: async () => stream,
    Detector: class { async detect() { return [{ rawValue: "001234" }]; } }
  });

  await scanner.start();
  await new Promise(setImmediate);
  assert.equal(scanner.nodes["#productBarcode"].value, "001234");
  assert.equal(stopped, 1);
  assert.equal(scanner.nodes["#barcodeScanner"].classList.contains("hidden"), true);
  assert.equal(scanner.getObserver().disconnected, true);
});

test("product search scanner enters a barcode and stops when the page is removed", async () => {
  let resolveCamera;
  let stopped = 0;
  const scanner = createScanner({
    search: true,
    getUserMedia: () => new Promise((resolve) => { resolveCamera = resolve; }),
    Detector: class {}
  });
  const pending = scanner.start();
  scanner.form.isConnected = false;
  scanner.changed();
  resolveCamera({ getTracks: () => [{ stop: () => stopped++ }] });
  await pending;
  assert.equal(stopped, 1);
  assert.equal(scanner.getObserver().disconnected, true);

  const scanned = createScanner({
    search: true,
    getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }),
    Detector: class { async detect() { return [{ rawValue: "001234" }]; } }
  });
  let inputs = 0;
  scanned.nodes["#productSearch"].dispatchEvent = () => { inputs++; };
  await scanned.start();
  await new Promise(setImmediate);
  assert.equal(scanned.nodes["#productSearch"].value, "001234");
  assert.equal(inputs, 1);
});

test("closing the modal while camera permission is pending releases the late stream", async () => {
  let resolveCamera;
  let stopped = 0;
  const scanner = createScanner({
    getUserMedia: () => new Promise((resolve) => { resolveCamera = resolve; }),
    Detector: class {}
  });
  const pending = scanner.start();
  scanner.backdrop.classList.add("hidden");
  scanner.changed();
  resolveCamera({ getTracks: () => [{ stop: () => stopped++ }] });
  await pending;
  assert.equal(stopped, 1);
  assert.equal(scanner.nodes["#barcodeVideo"].srcObject, null);
});

test("closing a search scanner modal releases a pending camera stream", async () => {
  let resolveCamera;
  let stopped = 0;
  const scanner = createScanner({
    search: true, modal: true,
    getUserMedia: () => new Promise((resolve) => { resolveCamera = resolve; }),
    Detector: class {}
  });
  const pending = scanner.start();
  scanner.backdrop.classList.add("hidden");
  scanner.changed();
  resolveCamera({ getTracks: () => [{ stop: () => stopped++ }] });
  await pending;
  assert.equal(stopped, 1);
  assert.equal(scanner.getObserver().disconnected, true);
});

test("scanner uses offline fallback and reports camera permission errors", async () => {
  let stopped = 0;
  const ZXing = {
    BrowserMultiFormatReader: class { decode() { return { getText: () => "4006381333931" }; } },
    NotFoundException: class extends Error {},
    ChecksumException: class extends Error {},
    FormatException: class extends Error {}
  };
  const scanner = createScanner({
    getUserMedia: async () => ({ getTracks: () => [{ stop: () => stopped++ }] }), ZXing
  });
  await scanner.start();
  await new Promise(setImmediate);
  assert.equal(scanner.nodes["#productBarcode"].value, "4006381333931");
  assert.equal(stopped, 1);

  const denied = createScanner({
    getUserMedia: async () => { const error = new Error("denied"); error.name = "NotAllowedError"; throw error; },
    Detector: class {}
  });
  await denied.start();
  assert.match(denied.nodes["#barcodeStatus"].textContent, /permission was denied/i);
});
