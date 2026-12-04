import assert from "node:assert/strict";
import test from "node:test";
import { nearestDiodeModel, solveDc, solveTransient } from "../circuit-lab.js";

const dividerParts = [
  { type: "voltage", value: 10, a: 1, b: 0 },
  { type: "resistor", value: 1000, a: 1, b: 2 },
  { type: "resistor", value: 1000, a: 2, b: 0 }
];

const rcParts = [
  { type: "voltage", value: 5, a: 1, b: 0 },
  { type: "resistor", value: 1000, a: 1, b: 2 },
  { type: "capacitor", value: 1e-6, a: 2, b: 0 }
];

const close = (actual, expected, tolerance = 1e-3) => {
  assert.ok(Number.isFinite(actual), `expected a finite value, got ${actual}`);
  const allowed = tolerance * Math.max(1, Math.abs(expected));
  assert.ok(Math.abs(actual - expected) <= allowed, `${actual} is not within ${tolerance} of ${expected}`);
};

test("solves the operating point of a loaded divider", () => {
  const result = solveDc(dividerParts);
  close(result.voltages[1], 10);
  close(result.voltages[2], 5);
  const resistor = result.elements.filter(element => element.type === "resistor");
  close(resistor[0].current, 5e-3);
  close(resistor[1].current, 5e-3);
  close(resistor[0].power, 0.025);
  const source = result.elements.find(element => element.type === "voltage");
  close(source.current, -5e-3);
  assert.match(result.netlist, /V1 1 0 DC 10/);
});

test("drives a node from a current source", () => {
  const result = solveDc([
    { type: "current", value: 1e-3, a: 0, b: 1 },
    { type: "resistor", value: 1000, a: 1, b: 0 }
  ]);
  close(result.voltages[1], 1);
});

test("charges a capacitor to the source value", () => {
  const operatingPoint = solveDc(rcParts);
  close(operatingPoint.voltages[2], 5);
  const transient = solveTransient(rcParts, { duration: 5e-3, steps: 1000 });
  close(transient.nodeSeries[2][transient.steps], 5, 1e-2);
  const peak = Math.max(...transient.nodeSeries[2]);
  close(peak, transient.nodeSeries[2][transient.steps], 1e-6);
  close(transient.elements.find(element => element.type === "capacitor").current, 0, 1e-2);
});

test("ramps an inductor to its steady current", () => {
  const parts = [
    { type: "voltage", value: 5, a: 1, b: 0 },
    { type: "resistor", value: 1000, a: 1, b: 2 },
    { type: "inductor", value: 1, a: 2, b: 0 }
  ];
  const operatingPoint = solveDc(parts);
  close(operatingPoint.voltages[2], 0, 0.01);
  const transient = solveTransient(parts, { duration: 5e-3, steps: 1000 });
  const inductor = transient.elements.find(element => element.type === "inductor");
  close(inductor.current, 5e-3, 1e-2);
  close(transient.nodeSeries[2][transient.steps], 0, 0.05);
});

test("rings through a series RLC network", () => {
  const result = solveTransient([
    { type: "voltage", value: 5, a: 1, b: 0 },
    { type: "resistor", value: 10, a: 1, b: 2 },
    { type: "inductor", value: 1e-3, a: 2, b: 3 },
    { type: "capacitor", value: 1e-6, a: 3, b: 0 }
  ], { duration: 5e-3, steps: 600 });
  const node = Array.from(result.nodeSeries[3]);
  assert.ok(Math.max(...node) > 6, `expected overshoot, peak was ${Math.max(...node)}`);
  close(node[node.length - 1], 5, 1e-2);
});

test("rejects networks it cannot solve", () => {
  assert.throws(() => solveDc([]), TypeError);
  assert.throws(() => solveDc([{ type: "resistor", value: 0, a: 1, b: 0 }]), RangeError);
  assert.throws(() => solveDc([{ type: "resistor", value: 1000, a: 2, b: 2 }]), RangeError);
  assert.throws(() => solveDc([{ type: "resistor", value: 1000, a: 1, b: 9 }]), RangeError);
  assert.throws(() => solveDc([{ type: "resistor", value: 1000, a: 1, b: 2 }]), /floating|conflict/);
  assert.throws(() => solveTransient(rcParts, { duration: 0, steps: 100 }), RangeError);
  assert.throws(() => solveTransient(rcParts, { duration: 1e-3, steps: 5 }), RangeError);
});

test("solves a real LED operating point", () => {
  const blue = solveDc([
    { type: "voltage", value: 5, a: 1, b: 0 },
    { type: "resistor", value: 120, a: 1, b: 2 },
    { type: "diode", model: "led-blue", a: 2, b: 0 }
  ]);
  assert.ok(blue.elements[1].current > 0.013 && blue.elements[1].current < 0.018, `blue current ${blue.elements[1].current}`);
  assert.ok(blue.voltages[2] > 3.05 && blue.voltages[2] < 3.25, `blue forward voltage ${blue.voltages[2]}`);

  const red = solveDc([
    { type: "voltage", value: 3.3, a: 1, b: 0 },
    { type: "resistor", value: 220, a: 1, b: 2 },
    { type: "diode", model: "led-red", a: 2, b: 0 }
  ]);
  assert.ok(red.elements[1].current > 0.006 && red.elements[1].current < 0.01, `red current ${red.elements[1].current}`);
  assert.ok(red.voltages[2] > 1.45 && red.voltages[2] < 1.75, `red forward voltage ${red.voltages[2]}`);
});

test("blocks a reverse-biased diode", () => {
  const result = solveDc([
    { type: "voltage", value: 5, a: 1, b: 0 },
    { type: "resistor", value: 1000, a: 1, b: 2 },
    { type: "diode", model: "signal", a: 0, b: 2 }
  ]);
  assert.ok(Math.abs(result.elements[1].current) < 1e-6, `leakage ${result.elements[1].current}`);
  close(result.voltages[2], 5, 0.01);
});

test("walks a nonlinear network to the same point as the transient", () => {
  const parts = [
    { type: "voltage", value: 5, a: 1, b: 0 },
    { type: "resistor", value: 120, a: 1, b: 2 },
    { type: "diode", model: "led-blue", a: 2, b: 0 },
    { type: "capacitor", value: 100e-9, a: 2, b: 0 }
  ];
  const operatingPoint = solveDc(parts);
  const transient = solveTransient(parts, { duration: 1e-3, steps: 400 });
  close(transient.nodeSeries[2][transient.steps], operatingPoint.voltages[2], 1e-2);
});

test("selects the LED model closest to a forward voltage", () => {
  assert.equal(nearestDiodeModel(1.9), "led-red");
  assert.equal(nearestDiodeModel(3.3), "led-blue");
  assert.equal(nearestDiodeModel(0.7), "signal");
});
