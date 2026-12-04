import assert from "node:assert/strict";
import test from "node:test";
import { simulateTransient } from "../transient-sim.js";

const step = {
  supply: 5,
  seriesResistance: 1000,
  capacitance: 1e-6,
  loadResistance: "",
  waveform: "step",
  frequency: "",
  duty: ""
};

const close = (actual, expected, tolerance = 1e-3) => {
  assert.ok(Number.isFinite(actual), `expected a finite value, got ${actual}`);
  const allowed = tolerance * Math.max(1, Math.abs(expected));
  assert.ok(Math.abs(actual - expected) <= allowed, `${actual} is not within ${tolerance} of ${expected}`);
};

test("sets the textbook time constant and corner", () => {
  const result = simulateTransient(step);
  close(result.tau, 1e-3);
  close(result.cutoff, 1 / (2 * Math.PI * 1e-3));
  close(result.steadyState, 5);
  close(result.duration, 8e-3);
  close(result.voltages[0], 0);
});

test("follows the settling schedule", () => {
  const result = simulateTransient(step);
  close(result.riseTime, Math.log(9) * 1e-3, 2e-3);
  close(result.settleTime, Math.log(100) * 1e-3, 1e-2);
  close(result.peakSourceCurrent, 5e-3);
  close(result.peakCapacitorCurrent, 5e-3);
});

test("conserves charge and stored energy", () => {
  const result = simulateTransient(step);
  close(result.charge, 5e-6, 1e-3);
  close(result.energy, 0.5 * 1e-6 * 25, 1e-3);
});

test("divides the drive when a load is added", () => {
  const result = simulateTransient({ ...step, loadResistance: 10000 });
  close(result.steadyState, 5 * 10000 / 11000);
  close(result.tau, (1000 * 10000 / 11000) * 1e-6);
  close(result.peakSourceCurrent, 5e-3);
});

test("reports the analytic sine response", () => {
  const result = simulateTransient({ ...step, waveform: "sine", frequency: 1000 });
  close(result.acAmplitude, 5 / Math.hypot(1, 2 * Math.PI));
  close(result.acPhase, -Math.atan(2 * Math.PI));
  assert.equal(result.riseTime, null);
  assert.equal(result.settleTime, null);
  assert.ok(Math.min(...result.voltages) < 0, "a sine drive should swing below zero");
});

test("keeps the first high phase for square drives", () => {
  const result = simulateTransient({ ...step, waveform: "square", frequency: 100, duty: 90 });
  assert.ok(result.riseTime > 0);
  close(result.riseTime, Math.log(9) * 1e-3, 3e-2);
  close(result.peakSourceCurrent, 5e-3);
  assert.equal(result.settleTime, null);
});

test("rejects unusable networks", () => {
  assert.throws(() => simulateTransient({ ...step, capacitance: 0 }), RangeError);
  assert.throws(() => simulateTransient({ ...step, supply: 0 }), RangeError);
  assert.throws(() => simulateTransient({ ...step, loadResistance: 0 }), RangeError);
  assert.throws(() => simulateTransient({ ...step, waveform: "sine", frequency: 0 }), RangeError);
  assert.throws(() => simulateTransient({ ...step, waveform: "square", frequency: 1000, duty: 100 }), RangeError);
  assert.throws(() => simulateTransient({ ...step, capacitance: "abc" }), TypeError);
});
