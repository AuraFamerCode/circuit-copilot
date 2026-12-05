import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const HTML = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");

class FakeNode {
  constructor(tag = "div", id = "") {
    this.tag = tag;
    this.id = id;
    this.children = [];
    this.attrs = {};
    this.dataset = {};
    this.style = { cssText: "", setProperty() {} };
    this.listeners = {};
    this.className = "";
    this.textContent = "";
    this.hidden = false;
    this.value = "";
    this.checked = false;
    this.disabled = false;
    this.clientWidth = 320;
    this.clientHeight = 230;
  }
  get classList() {
    const self = this;
    const names = () => new Set(String(self.className).split(/\s+/).filter(Boolean));
    return {
      add(name) { const set = names(); set.add(name); self.className = [...set].join(" "); },
      remove(name) { const set = names(); set.delete(name); self.className = [...set].join(" "); },
      contains(name) { return names().has(name); }
    };
  }
  append(...nodes) {
    for (const node of nodes) {
      if (node && typeof node === "object") { node.parent = this; this.children.push(node); }
      else this.children.push({ tag: "", __text: String(node) });
    }
  }
  appendChild(node) { this.append(node); return node; }
  replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
  addEventListener(type, handler) { (this.listeners[type] ||= []).push(handler); }
  dispatch(type, event = {}) {
    const payload = { type, preventDefault() {}, stopPropagation() {}, target: this, ...event };
    for (const handler of this.listeners[type] || []) handler(payload);
  }
  click() { this.dispatch("click"); }
  setAttribute(name, value) { this.attrs[name] = String(value); }
  getAttribute(name) { return this.attrs[name]; }
  removeAttribute(name) { delete this.attrs[name]; }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this); }
  focus() {}
  scrollIntoView() {}
  querySelector(selector) { return search(this, selector)[0] || null; }
  querySelectorAll(selector) { return search(this, selector); }
  getContext() {
    const noop = () => {};
    const measureText = () => ({ width: 40 });
    return new Proxy({}, {
      get: (target, key) => (key in target ? target[key] : key === "measureText" ? measureText : noop),
      set: (target, key, value) => { target[key] = value; return true; }
    });
  }
}

function matches(node, selector) {
  const classMatch = selector.match(/^\.([A-Za-z0-9_-]+)/);
  if (classMatch && !String(node.className).split(/\s+/).includes(classMatch[1])) return false;
  const dataMatch = selector.match(/\[data-([a-z]+)="([^"]*)"\]/);
  return !(dataMatch && String(node.dataset[dataMatch[1]]) !== dataMatch[2]);
}

function search(root, selector) {
  let scope = [root];
  let found = [];
  for (const part of selector.trim().split(/\s+/)) {
    found = [];
    for (const node of scope) {
      const stack = [...node.children];
      while (stack.length) {
        const candidate = stack.pop();
        if (!candidate || !candidate.tag) continue;
        if (matches(candidate, part)) found.push(candidate);
        stack.push(...candidate.children);
      }
    }
    scope = found;
  }
  return found;
}

const nodes = new Map();
for (const match of HTML.matchAll(/id="([^"]+)"/g)) {
  if (nodes.has(match[1])) continue;
  const tagStart = HTML.lastIndexOf("<", match.index);
  const tagEnd = HTML.indexOf(">", match.index);
  const tagText = HTML.slice(tagStart, tagEnd + 1);
  const tag = tagText.match(/^<([a-z]+)/)[1];
  const node = new FakeNode(tag, match[1]);
  const value = tagText.match(/value="([^"]*)"/);
  if (value) node.value = value[1];
  if (/\bhidden\b/.test(tagText)) node.hidden = true;
  if (/\bdisabled\b/.test(tagText)) node.disabled = true;
  nodes.set(match[1], node);
}

const documentElement = new FakeNode("html");
globalThis.document = {
  body: new FakeNode("body"),
  documentElement,
  fonts: { ready: Promise.resolve() },
  getElementById: id => nodes.get(id) || null,
  createElement: tag => new FakeNode(tag),
  createTextNode: text => String(text)
};
globalThis.window = {
  devicePixelRatio: 2,
  matchMedia: () => ({ matches: false }),
  requestAnimationFrame: callback => { callback(); return 1; },
  setTimeout: callback => { callback(); return 1; },
  clearTimeout: () => {},
  addEventListener: () => {}
};
globalThis.getComputedStyle = () => ({ getPropertyValue: () => "#00B2F9", color: "rgb(0, 178, 249)" });
globalThis.MutationObserver = class { observe() {} disconnect() {} };
globalThis.ResizeObserver = class { observe() {} disconnect() {} };
globalThis.Blob = class { constructor(parts, options) { this.parts = parts; this.options = options; } };
globalThis.URL = { createObjectURL: () => "blob:1", revokeObjectURL: () => {} };
Object.defineProperty(globalThis, "navigator", { value: { clipboard: { writeText: async () => {} } }, configurable: true });
const storage = new Map();
globalThis.localStorage = {
  getItem: key => (storage.has(key) ? storage.get(key) : null),
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: key => storage.delete(key)
};

const { initCircuitLab } = await import("../circuit-lab.js");
initCircuitLab();

const status = nodes.get("lab-status");
const cardCount = () => search(nodes.get("lab-parts"), ".lab-card").length;
const metric = index => nodes.get(`lab-metric-${index}`).textContent;
const label = index => nodes.get(`lab-label-${index}`).textContent;

test("loads the divider preset and solves its operating point", () => {
  assert.equal(cardCount(), 4);
  assert.equal(nodes.get("lab-solution").dataset.stale, "false");
  assert.match(status.textContent, /divider example/);
  assert.match(nodes.get("lab-netlist").textContent, /R1 1 2 10k/);
});

test("sweeps the divider frequency response", () => {
  nodes.get("lab-run-ac").click();
  assert.match(status.textContent, /Swept 61 points/);
  assert.equal(label(1), "Low-frequency gain");
  assert.equal(metric(1), "-3.5 dB");
  assert.match(nodes.get("lab-window").textContent, /61 points/);
  assert.equal(nodes.get("lab-export").disabled, false);
});

test("reports the divider's -3 dB corner at its Thevenin value", () => {
  // 10 kΩ over 20 kΩ with 100 nF: R_th = 6.67 kΩ, so the corner is 1 / (2π R_th C) ≈ 238.7 Hz.
  const text = nodes.get("lab-review").textContent;
  const match = text.match(/3 dB below its passband at ([\d.]+) (\w?)Hz/);
  assert.ok(match, `no corner in: ${text}`);
  const hz = Number.parseFloat(match[1]) * (match[2] === "k" ? 1e3 : 1);
  assert.ok(Math.abs(hz - 238.7) / 238.7 < 0.01, `expected about 238.7 Hz, got ${hz}`);
});

test("recomputes when the probe node changes", () => {
  nodes.get("lab-probe").value = "1";
  nodes.get("lab-probe").dispatch("change");
  assert.equal(metric(1), "0.0 dB");
  assert.equal(metric(4), "0°");
});

test("solves the startup transient on the same network", () => {
  nodes.get("lab-run-transient").click();
  assert.match(status.textContent, /Solved 2 nodes over 5 ms in 400 steps/);
  assert.equal(label(1), "Final value");
  assert.equal(metric(1), "5 V");
});

test("loads the LED preset and sweeps its small-signal gain", () => {
  nodes.get("lab-preset").value = "led";
  nodes.get("lab-preset-load").click();
  assert.equal(cardCount(), 3);
  assert.match(nodes.get("lab-netlist").textContent, /D1 2 0 LED_BLUE/);
  nodes.get("lab-run-ac").click();
  const gain = Number.parseFloat(metric(1));
  assert.ok(gain > -25 && gain < -15, `expected an LED gain near -19 dB, got ${gain}`);
  assert.equal(label(3), "Peak frequency");
});

test("exports the sweep as CSV", () => {
  nodes.get("lab-export").click();
  assert.match(status.textContent, /CSV/);
});

test("adds an LED and keeps it in browser storage", () => {
  nodes.get("lab-add-led").click();
  assert.equal(cardCount(), 4);
  assert.match(status.textContent, /Added D2/);
  const saved = JSON.parse(storage.get("numi-circuit-lab-v1"));
  assert.equal(saved.parts.length, 4);
  assert.equal(saved.parts[3].model, "led-blue");
});

test("reports a bad transient window", () => {
  nodes.get("lab-duration").value = "0";
  nodes.get("lab-run-transient").click();
  assert.match(status.textContent, /Enter a transient window/);
});

test("clears and rebuilds the network", () => {
  nodes.get("lab-clear").click();
  assert.equal(cardCount(), 0);
  nodes.get("lab-add").click();
  assert.equal(cardCount(), 1);
  assert.match(status.textContent, /Added R1/);
});
