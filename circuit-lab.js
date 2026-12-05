const STORAGE_KEY = "numi-circuit-lab-v1";
const NODE_MAX = 8;
const PLOT_HEIGHT = 230;

const TYPE_LABELS = {
  resistor: "Resistor",
  capacitor: "Capacitor",
  inductor: "Inductor",
  voltage: "Voltage source",
  current: "Current source",
  diode: "Diode / LED"
};

const TYPE_REFS = { resistor: "R", capacitor: "C", inductor: "L", voltage: "V", current: "I", diode: "D" };

const VALUE_RULES = {
  resistor: { scale: { k: 1e3, K: 1e3, M: 1e6, m: 1e-3 }, words: ["ohm"], label: "resistance", example: "1k" },
  capacitor: { scale: { p: 1e-12, n: 1e-9, u: 1e-6, "µ": 1e-6, "μ": 1e-6, m: 1e-3 }, words: ["farad", "f"], label: "capacitance", example: "1u" },
  inductor: { scale: { n: 1e-9, u: 1e-6, "µ": 1e-6, "μ": 1e-6, m: 1e-3 }, words: ["henry", "h"], label: "inductance", example: "1m" },
  voltage: { scale: { m: 1e-3, k: 1e3, M: 1e6 }, words: ["volt", "v"], label: "voltage", example: "5" },
  current: { scale: { n: 1e-9, u: 1e-6, "µ": 1e-6, "μ": 1e-6, m: 1e-3 }, words: ["amp", "a"], label: "current", example: "1m" }
};

const PRESETS = {
  led: {
    name: "LED current limiter",
    duration: "1m",
    steps: "400",
    parts: [
      { type: "voltage", value: "5", a: "1", b: "0" },
      { type: "resistor", value: "120", a: "1", b: "2" },
      { type: "diode", model: "led-blue", a: "2", b: "0" }
    ]
  },
  ledcap: {
    name: "LED with bypass cap",
    duration: "1m",
    steps: "400",
    parts: [
      { type: "voltage", value: "5", a: "1", b: "0" },
      { type: "resistor", value: "120", a: "1", b: "2" },
      { type: "diode", model: "led-blue", a: "2", b: "0" },
      { type: "capacitor", value: "100n", a: "2", b: "0" }
    ]
  },
  rc: {
    name: "RC low-pass",
    duration: "5m",
    steps: "400",
    parts: [
      { type: "voltage", value: "5", a: "1", b: "0" },
      { type: "resistor", value: "1k", a: "1", b: "2" },
      { type: "capacitor", value: "1u", a: "2", b: "0" }
    ]
  },
  divider: {
    name: "Loaded divider",
    duration: "5m",
    steps: "400",
    parts: [
      { type: "voltage", value: "5", a: "1", b: "0" },
      { type: "resistor", value: "10k", a: "1", b: "2" },
      { type: "resistor", value: "20k", a: "2", b: "0" },
      { type: "capacitor", value: "100n", a: "2", b: "0" }
    ]
  },
  rlc: {
    name: "Series RLC ring",
    duration: "5m",
    steps: "600",
    parts: [
      { type: "voltage", value: "5", a: "1", b: "0" },
      { type: "resistor", value: "10", a: "1", b: "2" },
      { type: "inductor", value: "1m", a: "2", b: "3" },
      { type: "capacitor", value: "1u", a: "3", b: "0" }
    ]
  },
  current: {
    name: "Current-driven node",
    duration: "10m",
    steps: "500",
    parts: [
      { type: "current", value: "1m", a: "0", b: "1" },
      { type: "resistor", value: "10k", a: "1", b: "0" },
      { type: "capacitor", value: "100n", a: "1", b: "0" }
    ]
  }
};

const SI_PREFIXES = [[1e9, "G"], [1e6, "M"], [1e3, "k"], [1, ""], [1e-3, "m"], [1e-6, "µ"], [1e-9, "n"], [1e-12, "p"], [1e-15, "f"]];

function formatSi(value, unit, digits = 3) {
  if (!Number.isFinite(value)) return "—";
  if (value === 0) return `0 ${unit}`;
  const magnitude = Math.abs(value);
  const entry = SI_PREFIXES.find(([scale]) => magnitude >= scale) || SI_PREFIXES[SI_PREFIXES.length - 1];
  const scaled = value / entry[0];
  const size = Math.abs(scaled);
  const decimals = size >= 100 ? 1 : size >= 10 ? 2 : digits;
  const text = scaled.toLocaleString("en-US", { maximumFractionDigits: decimals, minimumFractionDigits: 0 });
  return `${text} ${entry[1]}${unit}`.trimEnd();
}

function formatNetlistValue(value) {
  const magnitude = Math.abs(value);
  const trim = text => text.replace(/\.0+$/, "").replace(/(\.\d*?)0+$/, "$1");
  const sign = value < 0 ? "-" : "";
  if (magnitude >= 1e6) return `${sign}${trim((magnitude / 1e6).toPrecision(4))}Meg`;
  if (magnitude >= 1e3) return `${sign}${trim((magnitude / 1e3).toPrecision(4))}k`;
  if (magnitude >= 1) return `${sign}${trim(magnitude.toPrecision(4))}`;
  if (magnitude >= 1e-3) return `${sign}${trim((magnitude * 1e3).toPrecision(4))}m`;
  if (magnitude >= 1e-6) return `${sign}${trim((magnitude * 1e6).toPrecision(4))}u`;
  if (magnitude >= 1e-9) return `${sign}${trim((magnitude * 1e9).toPrecision(4))}n`;
  return `${sign}${trim((magnitude * 1e12).toPrecision(4))}p`;
}

function parseValue(type, raw) {
  const rule = VALUE_RULES[type];
  if (!rule) return NaN;
  let text = String(raw).trim().replace(/\s/g, "").replace(",", ".");
  for (const word of rule.words) text = text.replace(new RegExp(word, "gi"), "");
  text = text.replace(/Ω/g, "");
  const match = text.match(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)([a-zA-Zµμ]?)$/);
  if (!match) return NaN;
  if (!match[2]) return Number(match[1]);
  const scale = rule.scale[match[2]];
  if (!scale) return NaN;
  return Number(match[1]) * scale;
}

function parseSeconds(raw) {
  const text = String(raw).trim().replace(/\s/g, "").replace(",", ".").replace(/s$/i, "");
  const match = text.match(/^(\d+(?:\.\d*)?|\.\d+)([a-zA-Zµμ]?)$/);
  if (!match) return NaN;
  const scale = match[2] ? { m: 1e-3, u: 1e-6, "µ": 1e-6, "μ": 1e-6, n: 1e-9, k: 1e3 }[match[2]] : 1;
  if (!scale) return NaN;
  return Number(match[1]) * scale;
}

function parseFrequency(raw) {
  const text = String(raw).trim().replace(/\s/g, "").replace(",", ".").replace(/hz$/i, "");
  const match = text.match(/^(\d+(?:\.\d*)?|\.\d+)([a-zA-Z]?)$/);
  if (!match) return NaN;
  const scale = match[2] ? { k: 1e3, K: 1e3, M: 1e6, m: 1e-3 }[match[2]] : 1;
  if (!scale) return NaN;
  return Number(match[1]) * scale;
}

function refsFor(parts) {
  const counts = {};
  return parts.map(part => {
    counts[part.type] = (counts[part.type] || 0) + 1;
    return `${TYPE_REFS[part.type] || "X"}${counts[part.type]}`;
  });
}

function prepareParts(rawParts) {
  if (!Array.isArray(rawParts) || !rawParts.length) throw new TypeError("Add at least one part to solve a network.");
  const parts = [];
  for (const raw of rawParts) {
    if (!raw || !TYPE_LABELS[raw.type]) throw new TypeError("Choose a part type for every row.");
    const a = Number(raw.a);
    const b = Number(raw.b);
    if (!Number.isInteger(a) || !Number.isInteger(b) || a > NODE_MAX || b > NODE_MAX || a < 0 || b < 0) throw new RangeError(`Connect every part between two nodes from 0 to ${NODE_MAX}.`);
    if (a === b) throw new RangeError("A part needs two different nodes.");
    if (raw.type === "diode") {
      parts.push({ type: "diode", model: DIODE_MODELS[raw.model] ? raw.model : "led-blue", a, b });
      continue;
    }
    const value = Number(raw.value);
    if (!Number.isFinite(value)) throw new TypeError(`Enter a numeric ${VALUE_RULES[raw.type].label}.`);
    if (raw.type !== "voltage" && raw.type !== "current" && value <= 0) throw new RangeError("Resistance, capacitance, and inductance must be greater than zero.");
    parts.push({ type: raw.type, value, a, b });
  }
  const refs = refsFor(parts);
  return parts.map((part, index) => ({ ...part, ref: refs[index] }));
}

function maxNode(parts) {
  return parts.reduce((max, part) => Math.max(max, part.a, part.b), 0);
}

const THERMAL_VOLTAGE = 0.025852;

const DIODE_MODELS = {
  "led-red": { label: "LED red", short: "LED red · 1.8 V", vf: 1.8, n: 3, rs: 10 },
  "led-yellow": { label: "LED yellow", short: "LED yellow · 2.0 V", vf: 2, n: 3, rs: 10 },
  "led-green": { label: "LED green", short: "LED green · 2.1 V", vf: 2.1, n: 3, rs: 10 },
  "led-blue": { label: "LED blue", short: "LED blue · 3.2 V", vf: 3.2, n: 3.5, rs: 10 },
  "led-white": { label: "LED white", short: "LED white · 3.2 V", vf: 3.2, n: 3.5, rs: 10 },
  signal: { label: "Silicon signal", short: "Silicon · 0.65 V", vf: 0.65, n: 1.75, rs: 0.5 }
};

const DIODE_CACHE = new Map();

function diodeModelOf(key) {
  if (DIODE_CACHE.has(key)) return DIODE_CACHE.get(key);
  const preset = DIODE_MODELS[key] || DIODE_MODELS["led-blue"];
  const vt = preset.n * THERMAL_VOLTAGE;
  const is = 0.02 / Math.exp((preset.vf - 0.02 * preset.rs) / vt);
  const model = { ...preset, key: DIODE_MODELS[key] ? key : "led-blue", vt, is };
  DIODE_CACHE.set(key, model);
  return model;
}

export function nearestDiodeModel(voltage) {
  const target = Number(voltage);
  let best = "led-blue";
  let distance = Infinity;
  for (const [key, preset] of Object.entries(DIODE_MODELS)) {
    const gap = Math.abs(preset.vf - target);
    if (gap < distance) {
      distance = gap;
      best = key;
    }
  }
  return best;
}

function diodeOperatingPoint(model, voltage) {
  const { vt, is, rs } = model;
  if (!(voltage > 0)) {
    const slope = (is / vt) * Math.exp(Math.min(0, voltage / vt));
    const conductance = slope / (1 + rs * slope);
    const current = -is * (1 - Math.exp(voltage / vt));
    return { current, conductance, equivalent: current - conductance * voltage };
  }
  let current = is * Math.exp(Math.min(0.9, voltage) / vt);
  if (!(current > 0) || !Number.isFinite(current)) current = is;
  for (let iteration = 0; iteration < 80; iteration += 1) {
    const offset = current + is;
    const residual = vt * Math.log(offset / is) + current * rs - voltage;
    const slope = vt / offset + rs;
    let next = current - residual / slope;
    if (!(next > 0) || !Number.isFinite(next)) next = current / 2;
    const change = Math.abs(next - current);
    current = next;
    if (change <= 1e-13 * (1 + current)) break;
  }
  const conductance = 1 / (vt / (current + is) + rs);
  return { current, conductance, equivalent: current - conductance * voltage };
}

function emptyMatrix(size) {
  return Array.from({ length: size }, () => new Array(size).fill(0));
}

const addConductance = (matrix, part, conductance) => {
  const a = part.a;
  const b = part.b;
  if (a) matrix[a - 1][a - 1] += conductance;
  if (b) matrix[b - 1][b - 1] += conductance;
  if (a && b) {
    matrix[a - 1][b - 1] -= conductance;
    matrix[b - 1][a - 1] -= conductance;
  }
};

const addCurrentSource = (rhs, part, current) => {
  if (part.a) rhs[part.a - 1] -= current;
  if (part.b) rhs[part.b - 1] += current;
};

const addSourceCoupling = (matrix, part, column) => {
  if (part.a) {
    matrix[part.a - 1][column] += 1;
    matrix[column][part.a - 1] += 1;
  }
  if (part.b) {
    matrix[part.b - 1][column] -= 1;
    matrix[column][part.b - 1] -= 1;
  }
};

function factorize(matrix) {
  const size = matrix.length;
  const work = matrix.map(row => row.slice());
  const order = Array.from({ length: size }, (_, index) => index);
  let scale = 0;
  for (const row of work) for (const value of row) scale = Math.max(scale, Math.abs(value));
  const tolerance = Math.max(1e-14, scale * 1e-12);
  for (let column = 0; column < size; column += 1) {
    let pivot = column;
    for (let row = column + 1; row < size; row += 1) {
      if (Math.abs(work[row][column]) > Math.abs(work[pivot][column])) pivot = row;
    }
    if (Math.abs(work[pivot][column]) <= tolerance) return null;
    if (pivot !== column) {
      [work[pivot], work[column]] = [work[column], work[pivot]];
      [order[pivot], order[column]] = [order[column], order[pivot]];
    }
    const diagonal = work[column][column];
    for (let row = column + 1; row < size; row += 1) {
      const factor = work[row][column] / diagonal;
      work[row][column] = factor;
      if (!factor) continue;
      for (let next = column + 1; next < size; next += 1) work[row][next] -= factor * work[column][next];
    }
  }
  return { work, order, size };
}

function solveFactored(factored, rhs) {
  const { work, order, size } = factored;
  const shuffled = order.map(index => rhs[index]);
  for (let row = 0; row < size; row += 1) {
    for (let column = 0; column < row; column += 1) shuffled[row] -= work[row][column] * shuffled[column];
  }
  for (let row = size - 1; row >= 0; row -= 1) {
    for (let column = row + 1; column < size; column += 1) shuffled[row] -= work[row][column] * shuffled[column];
    shuffled[row] /= work[row][row];
  }
  return shuffled;
}

function netlistFor(parts) {
  const lines = ["* Numi circuit lab", "* node 0 is ground", "* .model lines use Shockley parameters calibrated at 20 mA"];
  for (const part of parts) {
    if (part.type === "diode") {
      lines.push(`${part.ref} ${part.a} ${part.b} ${part.model.toUpperCase().replace(/-/g, "_")}`);
    } else if (part.type === "voltage" || part.type === "current") {
      lines.push(`${part.ref} ${part.a} ${part.b} DC ${formatNetlistValue(part.value)}`);
    } else {
      lines.push(`${part.ref} ${part.a} ${part.b} ${formatNetlistValue(part.value)}`);
    }
  }
  lines.push(".op");
  return lines.join("\n");
}

function buildSystem(parts, options) {
  const transient = options.mode === "transient";
  const stepSize = options.stepSize || 0;
  const nodeCount = maxNode(parts);
  if (!nodeCount) throw new RangeError("Connect the network to at least one node other than ground.");
  const branches = parts.filter(part => part.type === "voltage" || (!transient && part.type === "inductor"));
  const size = nodeCount + branches.length;
  const matrix = emptyMatrix(size);
  const rhs = new Array(size).fill(0);
  const sourceColumn = new Map(branches.map((part, index) => [part, nodeCount + index]));
  const capacitorPrevious = options.capacitorPrevious || new Map();
  const inductorPrevious = options.inductorPrevious || new Map();
  const diodeGuess = options.diodeGuess || new Map();

  for (const part of parts) {
    if (part.type === "resistor") addConductance(matrix, part, 1 / part.value);
    else if (part.type === "current") addCurrentSource(rhs, part, part.value);
    else if (part.type === "voltage") {
      addSourceCoupling(matrix, part, sourceColumn.get(part));
      rhs[sourceColumn.get(part)] = part.value;
    } else if (part.type === "capacitor") {
      if (!transient) continue;
      addConductance(matrix, part, part.value / stepSize);
      addCurrentSource(rhs, part, -(part.value / stepSize) * (capacitorPrevious.get(part) || 0));
    } else if (part.type === "inductor") {
      if (!transient) {
        addSourceCoupling(matrix, part, sourceColumn.get(part));
      } else {
        addConductance(matrix, part, stepSize / part.value);
        addCurrentSource(rhs, part, inductorPrevious.get(part) || 0);
      }
    } else if (part.type === "diode") {
      const operating = diodeOperatingPoint(diodeModelOf(part.model), diodeGuess.get(part) || 0);
      addConductance(matrix, part, operating.conductance);
      addCurrentSource(rhs, part, operating.equivalent);
    }
  }

  return { nodeCount, size, matrix, rhs, sourceColumn, transient, stepSize };
}

function solveSystem(system) {
  const factored = factorize(system.matrix);
  if (!factored) {
    throw new Error(system.transient
      ? "No transient solution: a node is floating or the sources conflict. Give every node a path to ground."
      : "No operating point: a node is floating or the sources conflict. Give every node a DC path to ground.");
  }
  return solveFactored(factored, system.rhs);
}

const voltageAt = (solution, node) => (node ? solution[node - 1] : 0);

function solveNetwork(parts, options) {
  const diodes = parts.filter(part => part.type === "diode");
  const guess = new Map(diodes.map(part => [part, options.diodeGuess && options.diodeGuess.get(part) ? options.diodeGuess.get(part) : 0]));
  const iterations = diodes.length ? 60 : 1;
  let system = null;
  let solution = null;

  for (let iteration = 0; iteration < iterations; iteration += 1) {
    system = buildSystem(parts, { ...options, diodeGuess: guess });
    solution = solveSystem(system);
    if (!diodes.length) break;
    let delta = 0;
    for (const part of diodes) {
      const voltage = voltageAt(solution, part.a) - voltageAt(solution, part.b);
      const previous = guess.get(part);
      let target = voltage;
      if (Math.abs(target - previous) > 0.2) target = previous + Math.sign(target - previous) * 0.2;
      delta = Math.max(delta, Math.abs(voltage - previous));
      guess.set(part, target);
    }
    if (delta < 1e-10) break;
  }

  system = buildSystem(parts, { ...options, diodeGuess: guess });
  solution = solveSystem(system);
  const voltages = [0];
  for (let node = 1; node <= system.nodeCount; node += 1) voltages[node] = solution[node - 1];
  return { system, solution, voltages, diodeGuess: guess };
}

function elementResults(parts, network, options) {
  const transient = options.mode === "transient";
  const stepSize = options.stepSize || 0;
  const capacitorPrevious = options.capacitorPrevious || new Map();
  const inductorPrevious = options.inductorPrevious || new Map();

  return parts.map(part => {
    const across = network.voltages[part.a] - network.voltages[part.b];
    let current = 0;
    let valueText = "";
    let power = 0;

    if (part.type === "resistor") {
      current = across / part.value;
      power = current * current * part.value;
      valueText = formatSi(part.value, "Ω");
    } else if (part.type === "current") {
      current = part.value;
      power = across * current;
      valueText = formatSi(part.value, "A");
    } else if (part.type === "voltage") {
      current = network.solution[network.system.sourceColumn.get(part)];
      power = across * current;
      valueText = formatSi(part.value, "V");
    } else if (part.type === "inductor") {
      current = transient
        ? (inductorPrevious.get(part) || 0) + (stepSize / part.value) * across
        : network.solution[network.system.sourceColumn.get(part)];
      valueText = formatSi(part.value, "H");
    } else if (part.type === "capacitor") {
      current = transient ? (part.value / stepSize) * (across - (capacitorPrevious.get(part) || 0)) : 0;
      valueText = formatSi(part.value, "F");
    } else if (part.type === "diode") {
      current = diodeOperatingPoint(diodeModelOf(part.model), across).current;
      power = across * current;
      valueText = (DIODE_MODELS[part.model] || DIODE_MODELS["led-blue"]).short;
    }

    return { ref: part.ref, type: part.type, valueText, across, current, power, peak: Math.abs(current), final: current };
  });
}

export function solveDc(rawParts) {
  const parts = prepareParts(rawParts);
  const network = solveNetwork(parts, { mode: "dc" });
  const elements = elementResults(parts, network, { mode: "dc" });
  return { mode: "dc", nodeCount: network.system.nodeCount, voltages: network.voltages, elements, netlist: netlistFor(parts) };
}

export function solveTransient(rawParts, options = {}) {
  const parts = prepareParts(rawParts);
  const nodeCount = maxNode(parts);
  if (!nodeCount) throw new RangeError("Connect the network to at least one node other than ground.");
  const duration = Number(options.duration);
  const steps = Math.round(Number(options.steps));
  if (!(duration > 0) || !Number.isFinite(duration)) throw new RangeError("Enter a positive transient window such as 5m.");
  if (!Number.isInteger(steps) || steps < 10 || steps > 2000) throw new RangeError("Use 10 to 2000 time steps.");

  const stepSize = duration / steps;
  const capacitors = parts.filter(part => part.type === "capacitor");
  const inductors = parts.filter(part => part.type === "inductor");
  const capacitorPrevious = new Map(capacitors.map(part => [part, 0]));
  const inductorPrevious = new Map(inductors.map(part => [part, 0]));
  const times = new Float64Array(steps + 1);
  const nodeSeries = Array.from({ length: nodeCount + 1 }, () => new Float64Array(steps + 1));
  const elementSeries = parts.map(() => new Float64Array(steps + 1));
  let warmStart = new Map();
  let elements = [];

  for (let step = 1; step <= steps; step += 1) {
    times[step] = stepSize * step;
    const network = solveNetwork(parts, { mode: "transient", stepSize, capacitorPrevious, inductorPrevious, diodeGuess: warmStart });
    elements = elementResults(parts, network, { mode: "transient", stepSize, capacitorPrevious, inductorPrevious });
    for (let node = 1; node <= nodeCount; node += 1) nodeSeries[node][step] = network.voltages[node];
    parts.forEach((part, index) => { elementSeries[index][step] = elements[index].current; });
    for (const part of capacitors) capacitorPrevious.set(part, network.voltages[part.a] - network.voltages[part.b]);
    inductors.forEach(part => {
      const index = parts.indexOf(part);
      inductorPrevious.set(part, elements[index].current);
    });
    warmStart = network.diodeGuess;
  }

  return {
    mode: "transient",
    nodeCount,
    duration,
    steps,
    stepSize,
    times,
    nodeSeries,
    elements: elements.map((element, index) => {
      const series = elementSeries[index];
      let peak = 0;
      for (const value of series) peak = Math.max(peak, Math.abs(value));
      return { ...element, peak };
    }),
    netlist: netlistFor(parts)
  };
}

const cx = (re = 0, im = 0) => ({ re, im });
const cxAdd = (a, b) => ({ re: a.re + b.re, im: a.im + b.im });
const cxSub = (a, b) => ({ re: a.re - b.re, im: a.im - b.im });
const cxMul = (a, b) => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re });
const cxDiv = (a, b) => {
  const scale = b.re * b.re + b.im * b.im || 1e-300;
  return { re: (a.re * b.re + a.im * b.im) / scale, im: (a.im * b.re - a.re * b.im) / scale };
};
const cxAbs = value => Math.hypot(value.re, value.im);

function factorizeComplex(matrix) {
  const size = matrix.length;
  const work = matrix.map(row => row.map(value => ({ re: value.re, im: value.im })));
  const order = Array.from({ length: size }, (_, index) => index);
  let scale = 0;
  for (const row of work) for (const value of row) scale = Math.max(scale, cxAbs(value));
  const tolerance = Math.max(1e-14, scale * 1e-12);
  for (let column = 0; column < size; column += 1) {
    let pivot = column;
    for (let row = column + 1; row < size; row += 1) {
      if (cxAbs(work[row][column]) > cxAbs(work[pivot][column])) pivot = row;
    }
    if (cxAbs(work[pivot][column]) <= tolerance) return null;
    if (pivot !== column) {
      [work[pivot], work[column]] = [work[column], work[pivot]];
      [order[pivot], order[column]] = [order[column], order[pivot]];
    }
    const diagonal = work[column][column];
    for (let row = column + 1; row < size; row += 1) {
      const factor = cxDiv(work[row][column], diagonal);
      work[row][column] = factor;
      if (!factor.re && !factor.im) continue;
      for (let next = column + 1; next < size; next += 1) {
        work[row][next] = cxSub(work[row][next], cxMul(factor, work[column][next]));
      }
    }
  }
  return { work, order, size };
}

function solveComplex(factored, rhs) {
  const { work, order, size } = factored;
  const shuffled = order.map(index => rhs[index]);
  for (let row = 0; row < size; row += 1) {
    for (let column = 0; column < row; column += 1) {
      shuffled[row] = cxSub(shuffled[row], cxMul(work[row][column], shuffled[column]));
    }
  }
  for (let row = size - 1; row >= 0; row -= 1) {
    for (let column = row + 1; column < size; column += 1) {
      shuffled[row] = cxSub(shuffled[row], cxMul(work[row][column], shuffled[column]));
    }
    shuffled[row] = cxDiv(shuffled[row], work[row][row]);
  }
  return shuffled;
}

function buildAcSystem(parts, options) {
  const nodeCount = maxNode(parts);
  if (!nodeCount) throw new RangeError("Connect the network to at least one node other than ground.");
  const branches = parts.filter(part => part.type === "voltage");
  const size = nodeCount + branches.length;
  const matrix = Array.from({ length: size }, () => Array.from({ length: size }, () => cx()));
  const rhs = Array.from({ length: size }, () => cx());
  const sourceColumn = new Map(branches.map((part, index) => [part, nodeCount + index]));
  const { omega, drive, diodeBias } = options;

  const add = (part, value) => {
    if (part.a) matrix[part.a - 1][part.a - 1] = cxAdd(matrix[part.a - 1][part.a - 1], value);
    if (part.b) matrix[part.b - 1][part.b - 1] = cxAdd(matrix[part.b - 1][part.b - 1], value);
    if (part.a && part.b) {
      matrix[part.a - 1][part.b - 1] = cxSub(matrix[part.a - 1][part.b - 1], value);
      matrix[part.b - 1][part.a - 1] = cxSub(matrix[part.b - 1][part.a - 1], value);
    }
  };
  const inject = (part, value) => {
    if (part.a) rhs[part.a - 1] = cxSub(rhs[part.a - 1], value);
    if (part.b) rhs[part.b - 1] = cxAdd(rhs[part.b - 1], value);
  };
  const couple = (part, column) => {
    if (part.a) {
      matrix[part.a - 1][column] = cxAdd(matrix[part.a - 1][column], cx(1));
      matrix[column][part.a - 1] = cxAdd(matrix[column][part.a - 1], cx(1));
    }
    if (part.b) {
      matrix[part.b - 1][column] = cxSub(matrix[part.b - 1][column], cx(1));
      matrix[column][part.b - 1] = cxSub(matrix[column][part.b - 1], cx(1));
    }
  };

  for (const part of parts) {
    if (part.type === "resistor") add(part, cx(1 / part.value));
    else if (part.type === "capacitor") add(part, cx(0, omega * part.value));
    else if (part.type === "inductor") add(part, cx(0, -1 / (omega * part.value)));
    else if (part.type === "current") {
      if (drive === "current") inject(part, cx(1));
    } else if (part.type === "voltage") {
      couple(part, sourceColumn.get(part));
      rhs[sourceColumn.get(part)] = cx(drive === "voltage" ? 1 : 0);
    } else if (part.type === "diode") {
      add(part, cx(diodeBias.get(part) || 0));
    }
  }

  return { nodeCount, size, matrix, rhs };
}

export function solveAc(rawParts, options = {}) {
  const parts = prepareParts(rawParts);
  const nodeCount = maxNode(parts);
  if (!nodeCount) throw new RangeError("Connect the network to at least one node other than ground.");
  const start = Number(options.start);
  const stop = Number(options.stop);
  const points = Math.round(Number(options.points || 61));
  if (!(start > 0) || !Number.isFinite(start)) throw new RangeError("Enter a sweep start such as 10 Hz.");
  if (!(stop > start) || !Number.isFinite(stop)) throw new RangeError("Enter a sweep stop above the start, such as 1M.");
  if (!Number.isInteger(points) || points < 5 || points > 400) throw new RangeError("Use 5 to 400 sweep points.");

  const operatingPoint = solveDc(parts);
  const drive = parts.some(part => part.type === "voltage") ? "voltage" : "current";
  const diodeBias = new Map(parts.filter(part => part.type === "diode").map(part => {
    const across = operatingPoint.voltages[part.a] - operatingPoint.voltages[part.b];
    return [part, diodeOperatingPoint(diodeModelOf(part.model), across).conductance];
  }));

  const frequencies = new Float64Array(points);
  const ratio = Math.log(stop / start);
  for (let index = 0; index < points; index += 1) frequencies[index] = start * Math.exp(ratio * index / (points - 1));

  const magnitudeSeries = Array.from({ length: nodeCount + 1 }, () => new Float64Array(points));
  const phaseSeries = Array.from({ length: nodeCount + 1 }, () => new Float64Array(points));

  for (let index = 0; index < points; index += 1) {
    const omega = 2 * Math.PI * frequencies[index];
    const system = buildAcSystem(parts, { omega, drive, diodeBias });
    const factored = factorizeComplex(system.matrix);
    if (!factored) throw new Error("The AC network is unsolvable: a node is floating or the sources conflict.");
    const solution = solveComplex(factored, system.rhs);
    for (let node = 1; node <= nodeCount; node += 1) {
      const value = solution[node - 1];
      magnitudeSeries[node][index] = cxAbs(value);
      phaseSeries[node][index] = Math.atan2(value.im, value.re) * 180 / Math.PI;
    }
  }

  return {
    mode: "ac",
    nodeCount,
    start,
    stop,
    points,
    drive,
    frequencies,
    magnitudeSeries,
    phaseSeries,
    dc: operatingPoint,
    netlist: netlistFor(parts)
  };
}

function rangeOf(values) {
  let min = Infinity;
  let max = -Infinity;
  for (const value of values) {
    if (value < min) min = value;
    if (value > max) max = value;
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return { min: 0, max: 1 };
  if (min < 0 && max > 0) {
    const bound = niceMax(Math.max(-min, max));
    return { min: -bound, max: bound };
  }
  if (min >= 0) return { min: 0, max: niceMax(max) };
  return { min: -niceMax(-min), max: 0 };
}

function niceMax(value) {
  if (!(value > 0) || !Number.isFinite(value)) return 1;
  const exponent = Math.pow(10, Math.floor(Math.log10(value)));
  const normalized = value / exponent;
  const step = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 2.5 ? 2.5 : normalized <= 5 ? 5 : 10;
  return step * exponent;
}

function resolveColor(variable) {
  const probe = document.createElement("span");
  probe.style.cssText = `position:fixed;top:0;left:0;width:0;height:0;opacity:0;pointer-events:none;color:var(${variable});`;
  document.body.appendChild(probe);
  const color = getComputedStyle(probe).color;
  probe.remove();
  return color || "#7f8c96";
}

function drawPlot(canvas, result, node, label) {
  if (!canvas || !result.nodeSeries[node]) return;
  const context = canvas.getContext("2d");
  if (!context) return;

  const ratio = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
  const width = Math.max(260, Math.round(canvas.clientWidth || 320));
  const height = PLOT_HEIGHT;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);

  const styles = getComputedStyle(document.documentElement);
  const colors = { primary: resolveColor("--primary"), muted: resolveColor("--muted-foreground"), border: resolveColor("--border") };
  const mono = styles.getPropertyValue("--font-mono").trim() || "ui-monospace, Menlo, monospace";
  const left = 48;
  const right = 20;
  const top = 26;
  const bottom = 26;
  const plotWidth = Math.max(40, width - left - right);
  const plotHeight = Math.max(40, height - top - bottom);
  const series = result.nodeSeries[node];
  const voltageRange = rangeOf(series);
  const duration = result.duration || 1;

  context.font = `10px ${mono}`;
  context.textBaseline = "middle";

  for (let tick = 0; tick <= 4; tick += 1) {
    const y = top + plotHeight * tick / 4;
    context.globalAlpha = tick === 0 || tick === 4 ? 0.8 : 0.38;
    context.strokeStyle = colors.border;
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(left, y);
    context.lineTo(left + plotWidth, y);
    context.stroke();
    context.globalAlpha = 1;
    context.fillStyle = colors.muted;
    context.textAlign = "right";
    context.fillText(formatSi(voltageRange.max - (voltageRange.max - voltageRange.min) * tick / 4, "V", 2), left - 8, y);
  }
  for (let tick = 0; tick <= 4; tick += 1) {
    const x = left + plotWidth * tick / 4;
    context.globalAlpha = 0.38;
    context.strokeStyle = colors.border;
    context.beginPath();
    context.moveTo(x, top);
    context.lineTo(x, top + plotHeight);
    context.stroke();
    context.globalAlpha = 1;
    context.fillStyle = colors.muted;
    context.textAlign = tick === 0 ? "left" : tick === 4 ? "right" : "center";
    context.fillText(formatSi(duration * tick / 4, "s", 2), x, top + plotHeight + 14);
  }

  const xAt = index => left + plotWidth * (result.times[index] / duration);
  const yAt = value => {
    const span = voltageRange.max - voltageRange.min || 1;
    const fraction = Math.max(0, Math.min(1, (value - voltageRange.min) / span));
    return top + plotHeight * (1 - fraction);
  };
  const zeroY = yAt(0);

  context.beginPath();
  for (let index = 0; index < series.length; index += 1) {
    const x = xAt(index);
    const y = yAt(series[index]);
    if (index === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  }
  context.lineTo(left + plotWidth, zeroY);
  context.lineTo(left, zeroY);
  context.closePath();
  context.fillStyle = colors.primary;
  context.globalAlpha = 0.12;
  context.fill();
  context.globalAlpha = 1;

  context.setLineDash([4, 4]);
  context.strokeStyle = colors.muted;
  context.globalAlpha = 0.55;
  context.beginPath();
  context.moveTo(left, zeroY);
  context.lineTo(left + plotWidth, zeroY);
  context.stroke();
  context.setLineDash([]);
  context.globalAlpha = 1;

  context.beginPath();
  for (let index = 0; index < series.length; index += 1) {
    const x = xAt(index);
    const y = yAt(series[index]);
    if (index === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  }
  context.strokeStyle = colors.primary;
  context.lineWidth = 2;
  context.lineJoin = "round";
  context.lineCap = "round";
  context.stroke();

  context.textAlign = "left";
  context.fillStyle = colors.primary;
  context.fillRect(left, 11, 12, 3);
  context.fillStyle = colors.muted;
  context.fillText(label, left + 18, 12);
}

function drawBode(canvas, result, node) {
  if (!canvas || !result.magnitudeSeries[node]) return;
  const context = canvas.getContext("2d");
  if (!context) return;

  const ratio = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
  const width = Math.max(260, Math.round(canvas.clientWidth || 320));
  const height = PLOT_HEIGHT;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);

  const styles = getComputedStyle(document.documentElement);
  const colors = { primary: resolveColor("--primary"), warning: resolveColor("--warning"), muted: resolveColor("--muted-foreground"), border: resolveColor("--border") };
  const mono = styles.getPropertyValue("--font-mono").trim() || "ui-monospace, Menlo, monospace";
  const left = 52;
  const right = 52;
  const top = 26;
  const bottom = 28;
  const plotWidth = Math.max(40, width - left - right);
  const plotHeight = Math.max(40, height - top - bottom);
  const decibels = Array.from(result.magnitudeSeries[node], value => 20 * Math.log10(Math.max(value, 1e-12)));
  const degrees = Array.from(result.phaseSeries[node]);
  const dbRange = rangeOf(decibels);
  const phaseRange = rangeOf(degrees);
  const span = Math.log(result.stop / result.start) || 1;
  const xAt = index => left + plotWidth * (Math.log(result.frequencies[index] / result.start) / span);
  const yAt = (value, range) => {
    const size = range.max - range.min || 1;
    const fraction = Math.max(0, Math.min(1, (value - range.min) / size));
    return top + plotHeight * (1 - fraction);
  };

  context.font = `10px ${mono}`;
  context.textBaseline = "middle";
  context.lineWidth = 1;

  for (let tick = 0; tick <= 4; tick += 1) {
    const y = top + plotHeight * tick / 4;
    context.globalAlpha = tick === 0 || tick === 4 ? 0.8 : 0.38;
    context.strokeStyle = colors.border;
    context.beginPath();
    context.moveTo(left, y);
    context.lineTo(left + plotWidth, y);
    context.stroke();
    context.globalAlpha = 1;
    context.fillStyle = colors.muted;
    context.textAlign = "right";
    context.fillText(`${(dbRange.max - (dbRange.max - dbRange.min) * tick / 4).toFixed(0)} dB`, left - 8, y);
    context.textAlign = "left";
    context.fillText(`${Math.round(phaseRange.max - (phaseRange.max - phaseRange.min) * tick / 4)}°`, left + plotWidth + 8, y);
  }

  // Frequency ticks sit on decades (10, 100, 1k, ...) so each label reads as a round value,
  // and a label is dropped when it would run into the one before it.
  const lowDecade = Math.ceil(Math.log10(result.start));
  const highDecade = Math.floor(Math.log10(result.stop));
  const frequencyTicks = [];
  for (let decade = lowDecade; decade <= highDecade; decade += 1) frequencyTicks.push(10 ** decade);
  let previousEnd = -Infinity;
  for (const frequency of [result.start, ...frequencyTicks, result.stop]) {
    const x = left + plotWidth * (Math.log(frequency / result.start) / span);
    const label = formatSi(frequency, "Hz", 2);
    const half = context.measureText(label).width / 2;
    const fits = x - half >= 0 && x + half <= width;
    if (!fits || x - half <= previousEnd + 6) continue;
    context.globalAlpha = 0.38;
    context.strokeStyle = colors.border;
    context.beginPath();
    context.moveTo(x, top);
    context.lineTo(x, top + plotHeight);
    context.stroke();
    context.globalAlpha = 1;
    context.fillStyle = colors.muted;
    context.textAlign = "center";
    context.fillText(label, x, top + plotHeight + 14);
    previousEnd = x + half;
  }

  const trace = (values, range, color) => {
    context.beginPath();
    values.forEach((value, index) => {
      const x = xAt(index);
      const y = yAt(value, range);
      if (index === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    });
    context.strokeStyle = color;
    context.lineWidth = 2;
    context.lineJoin = "round";
    context.lineCap = "round";
    context.stroke();
  };

  trace(degrees, phaseRange, colors.warning);
  trace(decibels, dbRange, colors.primary);

  let peakIndex = 0;
  for (let index = 1; index < decibels.length; index += 1) if (decibels[index] > decibels[peakIndex]) peakIndex = index;
  context.beginPath();
  context.arc(xAt(peakIndex), yAt(decibels[peakIndex], dbRange), 3.2, 0, Math.PI * 2);
  context.fillStyle = colors.primary;
  context.fill();

  context.font = `10px ${mono}`;
  context.textAlign = "left";
  context.fillStyle = colors.primary;
  context.fillRect(left, 11, 12, 3);
  context.fillStyle = colors.muted;
  const magnitudeLabel = `|H| dB · node ${node}`;
  context.fillText(magnitudeLabel, left + 18, 12);
  const phaseX = left + 18 + context.measureText(magnitudeLabel).width + 14;
  context.fillStyle = colors.warning;
  context.fillRect(phaseX, 11, 12, 3);
  context.fillStyle = colors.muted;
  context.fillText("phase", phaseX + 18, 12);
}

function measureProbe(series, stepSize) {
  let peak = -Infinity;
  let min = Infinity;
  for (const value of series) {
    if (value > peak) peak = value;
    if (value < min) min = value;
  }
  const finalValue = series[series.length - 1];
  const crossing = level => {
    for (let index = 1; index < series.length; index += 1) {
      if (series[index] >= level) {
        if (series[index - 1] >= level) return index - 1;
        const span = series[index] - series[index - 1];
        const fraction = span > 0 ? (level - series[index - 1]) / span : 0;
        return index - 1 + fraction;
      }
    }
    return null;
  };
  let rise = null;
  if (finalValue > 0) {
    const low = crossing(0.1 * finalValue);
    const high = crossing(0.9 * finalValue);
    if (low !== null && high !== null && high > low) rise = (high - low) * stepSize;
  }
  return { finalValue, peak, min, rise, overshoot: finalValue !== 0 ? (peak - finalValue) / Math.abs(finalValue) * 100 : null };
}

let labBridge = null;

export function loadCircuitIntoLab(rawParts, options = {}) {
  if (!labBridge) return false;
  labBridge.load(rawParts, options);
  return true;
}

export function initCircuitLab() {
  const form = document.getElementById("lab-form");
  if (!form) return;

  const container = document.getElementById("lab-parts");
  const presetSelect = document.getElementById("lab-preset");
  const durationInput = document.getElementById("lab-duration");
  const stepsInput = document.getElementById("lab-steps");
  const sweepStart = document.getElementById("lab-sweep-start");
  const sweepStop = document.getElementById("lab-sweep-stop");
  const status = document.getElementById("lab-status");
  const storageStatus = document.getElementById("lab-storage-status");
  const transientWrap = document.getElementById("lab-transient");
  const probeSelect = document.getElementById("lab-probe");
  const canvas = document.getElementById("lab-plot");
  const plotWrap = document.getElementById("lab-plot-wrap");
  const windowNote = document.getElementById("lab-window");
  const exportButton = document.getElementById("lab-export");
  const copyButton = document.getElementById("lab-copy");
  const nodeBody = document.getElementById("lab-node-body");
  const elementBody = document.getElementById("lab-element-body");
  const netlistView = document.getElementById("lab-netlist");
  const review = document.getElementById("lab-review");

  const state = { parts: [], result: null, probe: 1 };

  const setStatus = (message, kind = "") => {
    status.textContent = message;
    if (kind) status.dataset.state = kind;
    else delete status.dataset.state;
  };

  const nodeOptions = () => {
    const options = [];
    for (let node = 0; node <= NODE_MAX; node += 1) {
      const option = document.createElement("option");
      option.value = String(node);
      option.textContent = node === 0 ? "GND" : `Node ${node}`;
      options.push(option);
    }
    return options;
  };

  const nodeSelect = (name, value, index) => {
    const select = document.createElement("select");
    select.className = "lab-control";
    select.setAttribute("aria-label", `${name} for part ${index + 1}`);
    select.append(...nodeOptions());
    select.value = value;
    return select;
  };

  const field = (text, control) => {
    const label = document.createElement("label");
    label.className = "lab-field";
    label.append(document.createTextNode(text), control);
    return label;
  };

  function renderParts() {
    container.replaceChildren();
    const refs = refsFor(state.parts);
    state.parts.forEach((part, index) => {
      const card = document.createElement("div");
      card.className = "lab-card";
      card.dataset.index = String(index);

      const head = document.createElement("div");
      head.className = "lab-card-head";
      const ref = document.createElement("strong");
      ref.textContent = refs[index];
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "lab-remove";
      remove.textContent = "Remove";
      remove.setAttribute("aria-label", `Remove ${refs[index]}`);
      remove.addEventListener("click", () => {
        state.parts.splice(index, 1);
        renderParts();
        markStale();
        save();
      });
      head.append(ref, remove);

      const type = document.createElement("select");
      type.className = "lab-control";
      type.setAttribute("aria-label", `Type for ${refs[index]}`);
      Object.entries(TYPE_LABELS).forEach(([value, label]) => {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = label;
        type.appendChild(option);
      });
      type.value = part.type;

      let value = null;
      let model = null;
      if (part.type === "diode") {
        model = document.createElement("select");
        model.className = "lab-control";
        model.setAttribute("aria-label", `Model for ${refs[index]}`);
        Object.entries(DIODE_MODELS).forEach(([key, preset]) => {
          const option = document.createElement("option");
          option.value = key;
          option.textContent = preset.short;
          model.appendChild(option);
        });
        model.value = part.model || "led-blue";
        model.addEventListener("change", () => {
          part.model = model.value;
          markStale();
          save();
        });
      } else {
        value = document.createElement("input");
        value.type = "text";
        value.inputMode = "decimal";
        value.autocomplete = "off";
        value.spellcheck = false;
        value.className = "lab-control lab-value";
        value.value = part.value ?? "";
        value.placeholder = VALUE_RULES[part.type].example;
        value.setAttribute("aria-label", `Value for ${refs[index]}`);
        value.addEventListener("input", () => {
          part.value = value.value;
          markStale();
          save();
        });
      }

      const a = nodeSelect("Node A", part.a, index);
      const b = nodeSelect("Node B", part.b, index);

      type.addEventListener("change", () => {
        part.type = type.value;
        if (part.type === "diode") part.model = part.model || "led-blue";
        else if (!part.value) part.value = VALUE_RULES[part.type].example;
        renderParts();
        markStale();
        save();
      });
      a.addEventListener("change", () => {
        part.a = a.value;
        markStale();
        save();
      });
      b.addEventListener("change", () => {
        part.b = b.value;
        markStale();
        save();
      });

      const grid = document.createElement("div");
      grid.className = "lab-card-grid";
      const detail = part.type === "diode" ? field("Model", model) : field("Value", value);
      grid.append(field("Type", type), detail, field("Node A", a), field("Node B", b));
      card.append(head, grid);
      container.appendChild(card);
    });
  }

  function markStale() {
    if (!state.result) return;
    document.getElementById("lab-solution").dataset.stale = "true";
    plotWrap.dataset.stale = "true";
    exportButton.disabled = true;
    setStatus("Parts changed. Solve the network to refresh the solution.");
  }

  function collect() {
    const parts = [];
    const errors = [];
    state.parts.forEach((part, index) => {
      const a = Number(part.a);
      const b = Number(part.b);
      const card = container.querySelector(`.lab-card[data-index="${index}"]`);
      const control = card ? card.querySelector(".lab-value") : null;
      let problem = "";
      let numeric = 0;
      if (part.type === "diode") {
        if (!DIODE_MODELS[part.model]) problem = "Choose a diode model.";
      } else {
        numeric = parseValue(part.type, part.value);
        if (!Number.isFinite(numeric)) problem = `Enter a numeric ${VALUE_RULES[part.type].label}, such as ${VALUE_RULES[part.type].example}.`;
        else if (part.type !== "voltage" && part.type !== "current" && numeric <= 0) problem = "Use a value greater than zero.";
      }
      if (!problem && a === b) problem = "A part needs two different nodes.";
      if (problem) {
        errors.push({ index, problem });
        if (control) control.setAttribute("aria-invalid", "true");
      }
      parts.push(part.type === "diode" ? { type: "diode", model: part.model, a, b } : { type: part.type, value: numeric, a, b });
    });
    if (!state.parts.length) errors.push({ index: -1, problem: "Add at least one part." });
    return { parts, errors };
  }

  function renderNodes(voltages) {
    nodeBody.replaceChildren();
    const rows = [{ node: 0, value: 0 }];
    for (let node = 1; node < voltages.length; node += 1) rows.push({ node, value: voltages[node] });
    for (const row of rows) {
      const tr = document.createElement("tr");
      const name = document.createElement("td");
      name.textContent = row.node === 0 ? "GND" : `Node ${row.node}`;
      const value = document.createElement("td");
      value.textContent = formatSi(row.value, "V");
      tr.append(name, value);
      nodeBody.appendChild(tr);
    }
  }

  function renderElements(elements) {
    elementBody.replaceChildren();
    for (const element of elements) {
      const tr = document.createElement("tr");
      const cells = [
        element.ref,
        TYPE_LABELS[element.type],
        element.valueText,
        formatSi(element.across, "V"),
        formatSi(element.current, "A"),
        formatSi(element.peak, "A")
      ];
      cells.forEach(text => {
        const td = document.createElement("td");
        td.textContent = text;
        tr.appendChild(td);
      });
      elementBody.appendChild(tr);
    }
  }

  function setMetric(index, label, value) {
    document.getElementById(`lab-label-${index}`).textContent = label;
    document.getElementById(`lab-metric-${index}`).textContent = value;
  }

  function populateProbe(nodeCount) {
    const previous = probeSelect.value;
    probeSelect.replaceChildren();
    for (let node = 1; node <= nodeCount; node += 1) {
      const option = document.createElement("option");
      option.value = String(node);
      option.textContent = `Node ${node}`;
      probeSelect.appendChild(option);
    }
    const wanted = Number(previous) >= 1 && Number(previous) <= nodeCount ? String(previous) : String(nodeCount);
    probeSelect.value = wanted;
    state.probe = Number(wanted);
  }

  function render(result) {
    state.result = result;
    document.getElementById("lab-solution").dataset.stale = "false";
    plotWrap.dataset.stale = "false";
    netlistView.textContent = result.netlist;

    if (result.mode === "ac") {
      renderNodes(result.dc.voltages);
      renderElements(result.dc.elements);
      transientWrap.hidden = false;
      populateProbe(result.nodeCount);
      windowNote.textContent = `${formatSi(result.start, "Hz")} to ${formatSi(result.stop, "Hz")} · ${result.points} points · small-signal sweep`;
      exportButton.disabled = false;
      review.dataset.state = "success";
      renderAc();
      setStatus(`Swept ${result.points} points from ${formatSi(result.start, "Hz")} to ${formatSi(result.stop, "Hz")} across ${result.nodeCount} node${result.nodeCount === 1 ? "" : "s"}.`, "success");
      return;
    }

    if (result.mode === "transient") {
      renderNodes(Array.from({ length: result.nodeCount + 1 }, (_, node) => (node ? result.nodeSeries[node][result.steps] : 0)));
      renderElements(result.elements);
      transientWrap.hidden = false;
      populateProbe(result.nodeCount);
      windowNote.textContent = `${formatSi(result.duration, "s")} window · ${result.steps} steps of ${formatSi(result.stepSize, "s")} · startup transient`;
      exportButton.disabled = false;
      renderProbe();
      review.textContent = "The transient starts from rest: every source steps from 0 V to its entered value at t = 0, capacitors begin uncharged, and inductors begin at zero current. Backward Euler is stable but damps peaks slightly, so check timing-critical peaks against a finer step count.";
      review.dataset.state = "success";
      setStatus(`Solved ${result.nodeCount} node${result.nodeCount === 1 ? "" : "s"} over ${formatSi(result.duration, "s")} in ${result.steps} steps.`, "success");
      return;
    }

    renderNodes(result.voltages);
    renderElements(result.elements);
    transientWrap.hidden = true;
    exportButton.disabled = true;
    const largest = result.voltages.reduce((best, value, node) => (Math.abs(value) > Math.abs(best.value) ? { node, value } : best), { node: 0, value: 0 });
    review.textContent = largest.node
      ? `Operating point solved. Node ${largest.node} sits at ${formatSi(largest.value, "V")}, the largest magnitude in the network. Capacitors are open and inductors are shorts at DC, so a node that reaches ground only through a capacitor has no operating point.`
      : "Operating point solved; every node sits at ground potential.";
    review.dataset.state = "success";
    setStatus(`Solved the operating point of ${result.elements.length} part${result.elements.length === 1 ? "" : "s"} across ${result.nodeCount} node${result.nodeCount === 1 ? "" : "s"}.`, "success");
  }

  function renderProbe() {
    const result = state.result;
    if (!result || result.mode !== "transient") return;
    const node = Math.min(Math.max(1, state.probe), result.nodeCount);
    const series = result.nodeSeries[node];
    const metrics = measureProbe(series, result.stepSize);
    setMetric(1, "Final value", formatSi(metrics.finalValue, "V"));
    setMetric(2, "Peak", formatSi(metrics.peak, "V"));
    setMetric(3, "Peak overshoot", metrics.overshoot === null ? "—" : `${metrics.overshoot.toLocaleString("en-US", { maximumFractionDigits: 1 })}%`);
    setMetric(4, "10–90% rise", metrics.rise === null ? "—" : formatSi(metrics.rise, "s"));
    drawPlot(canvas, result, node, `Node ${node} voltage`);
    canvas.setAttribute("aria-label", `Node ${node} voltage against time over ${formatSi(result.duration, "s")}; final ${formatSi(metrics.finalValue, "V")}, peak ${formatSi(metrics.peak, "V")}.`);
  }

  function measureBode(result, node) {
    const magnitudes = result.magnitudeSeries[node];
    const phases = result.phaseSeries[node];
    const db = Array.from(magnitudes, value => 20 * Math.log10(Math.max(value, 1e-12)));
    let peakIndex = 0;
    for (let index = 1; index < db.length; index += 1) if (db[index] > db[peakIndex]) peakIndex = index;
    const peak = db[peakIndex];
    // The -3 dB point is measured from the passband: the low-frequency gain for a
    // low-pass, the peak for a band-pass. The crossing is interpolated on log frequency
    // so the answer does not snap to the sweep grid.
    const reference = peakIndex === 0 ? db[0] : peak;
    const target = reference - 3;
    let corner = null;
    for (let index = 1; index < db.length; index += 1) {
      const from = db[index - 1];
      const to = db[index];
      if ((from - target) * (to - target) <= 0 && from !== to) {
        const fraction = (target - from) / (to - from);
        const logLow = Math.log10(result.frequencies[index - 1]);
        const logHigh = Math.log10(result.frequencies[index]);
        corner = 10 ** (logLow + fraction * (logHigh - logLow));
        break;
      }
    }
    return { low: db[0], peak, peakIndex, peakFrequency: result.frequencies[peakIndex], corner, phase: phases[0], db };
  }

  function aspect(result, node, metrics) {
    const parts = [`Node ${node} measures ${metrics.low.toFixed(1)} dB at ${formatSi(result.start, "Hz")}, with a peak of ${metrics.peak.toFixed(1)} dB near ${formatSi(metrics.peakFrequency, "Hz")}.`];
    if (metrics.corner !== null) parts.push(`The response is 3 dB below its passband at ${formatSi(metrics.corner, "Hz")}.`);
    else if (metrics.peakIndex === 0) parts.push("The response does not fall 3 dB below its passband within the sweep, so raise the stop frequency to find the corner.");
    parts.push(`The sweep applies 1 ${result.drive === "voltage" ? "V" : "A"} of small-signal drive and linearizes every diode at its operating point (${formatSi(result.dc.voltages[node], "V")} at node ${node}), so it describes the filter or bias point rather than a large-signal step.`);
    return parts.join(" ");
  }

  function renderAc() {
    const result = state.result;
    if (!result || result.mode !== "ac") return;
    const node = Math.min(Math.max(1, state.probe), result.nodeCount);
    const metrics = measureBode(result, node);
    setMetric(1, "Low-frequency gain", `${metrics.low.toFixed(1)} dB`);
    setMetric(2, "Peak gain", `${metrics.peak.toFixed(1)} dB`);
    setMetric(3, "Peak frequency", formatSi(metrics.peakFrequency, "Hz"));
    setMetric(4, "Phase at start", `${metrics.phase.toFixed(0)}°`);
    drawBode(canvas, result, node);
    review.textContent = aspect(result, node, metrics);
    review.dataset.state = "success";
    canvas.setAttribute("aria-label", `Node ${node} frequency response from ${formatSi(result.start, "Hz")} to ${formatSi(result.stop, "Hz")}; ${metrics.low.toFixed(1)} dB at the start, peak ${metrics.peak.toFixed(1)} dB at ${formatSi(metrics.peakFrequency, "Hz")}.`);
  }

  function redraw() {
    if (!state.result) return;
    if (state.result.mode === "ac") renderAc();
    else renderProbe();
  }

  function run(mode) {
    const { parts, errors } = collect();
    if (errors.length) {
      const first = errors[0];
      setStatus(first.index >= 0 ? `${TYPE_REFS[state.parts[first.index].type] || "Part"}${first.index + 1}: ${first.problem}` : first.problem, "error");
      return false;
    }
    try {
      if (mode === "ac") {
        const startValue = parseFrequency(sweepStart.value);
        const stopValue = parseFrequency(sweepStop.value);
        if (!(startValue > 0) || !Number.isFinite(startValue)) throw new RangeError("Enter a sweep start such as 10.");
        if (!(stopValue > startValue) || !Number.isFinite(stopValue)) throw new RangeError("Enter a sweep stop above the start, such as 1M.");
        state.result = solveAc(parts, { start: startValue, stop: stopValue, points: 61 });
      } else if (mode === "transient") {
        const duration = parseSeconds(durationInput.value);
        if (!(duration > 0) || !Number.isFinite(duration)) throw new RangeError("Enter a transient window such as 5m.");
        const steps = Number(stepsInput.value);
        state.result = solveTransient(parts, { duration, steps });
      } else {
        state.result = solveDc(parts);
      }
      render(state.result);
      save();
      return true;
    } catch (error) {
      state.result = null;
      transientWrap.hidden = true;
      exportButton.disabled = true;
      nodeBody.replaceChildren();
      elementBody.replaceChildren();
      netlistView.textContent = "";
      review.textContent = error.message || "The network could not be solved.";
      review.dataset.state = "error";
      setStatus(error.message || "The network could not be solved.", "error");
      return false;
    }
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ parts: state.parts, duration: durationInput.value, steps: stepsInput.value, sweepStart: sweepStart.value, sweepStop: sweepStop.value }));
      storageStatus.textContent = "Network saved in this browser.";
    } catch {
      storageStatus.textContent = "Browser storage is unavailable; this network will not persist.";
    }
  }

  function restore() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      if (!saved || !Array.isArray(saved.parts)) return false;
      state.parts = saved.parts
        .filter(part => part && TYPE_LABELS[part.type])
        .slice(0, 24)
        .map(part => ({
          type: part.type,
          value: String(part.value ?? ""),
          model: DIODE_MODELS[part.model] ? part.model : "led-blue",
          a: String(part.a ?? "0"),
          b: String(part.b ?? "0")
        }));
      if (typeof saved.duration === "string") durationInput.value = saved.duration;
      if (typeof saved.steps === "string") stepsInput.value = saved.steps;
      if (typeof saved.sweepStart === "string") sweepStart.value = saved.sweepStart;
      if (typeof saved.sweepStop === "string") sweepStop.value = saved.sweepStop;
      return state.parts.length > 0;
    } catch {
      return false;
    }
  }

  function exportCsv() {
    const current = state.result;
    if (current && current.mode === "ac") {
      const header = ["frequency_hz"];
      for (let node = 1; node <= current.nodeCount; node += 1) header.push(`node${node}_db`, `node${node}_deg`);
      const lines = [header.join(",")];
      const stride = Math.max(1, Math.ceil(current.points / 400));
      for (let index = 0; index < current.points; index += stride) {
        const row = [current.frequencies[index]];
        for (let node = 1; node <= current.nodeCount; node += 1) {
          row.push(20 * Math.log10(Math.max(current.magnitudeSeries[node][index], 1e-12)), current.phaseSeries[node][index]);
        }
        lines.push(row.map(value => Number(value).toPrecision(6)).join(","));
      }
      try {
        const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = "numi-ac-sweep.csv";
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        setStatus("Frequency sweep exported as CSV.", "success");
      } catch {
        setStatus("Export failed in this browser. Run the sweep again, then retry.", "error");
      }
      return;
    }
    if (!current || current.mode !== "transient") return;
    const result = current;
    const stride = Math.max(1, Math.ceil(result.times.length / 600));
    const header = ["time_s"];
    for (let node = 1; node <= result.nodeCount; node += 1) header.push(`node${node}_v`);
    const lines = [header.join(",")];
    for (let index = 0; index < result.times.length; index += stride) {
      const row = [result.times[index]];
      for (let node = 1; node <= result.nodeCount; node += 1) row.push(result.nodeSeries[node][index]);
      lines.push(row.map(value => Number(value).toPrecision(6)).join(","));
    }
    try {
      const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "numi-circuit-lab.csv";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus("Transient exported as CSV.", "success");
    } catch {
      setStatus("Export failed in this browser. Solve the network again, then retry.", "error");
    }
  }

  async function copyNetlist() {
    if (!state.result) return;
    try {
      await navigator.clipboard.writeText(state.result.netlist);
      setStatus("Netlist copied to the clipboard.", "success");
    } catch {
      setStatus("Clipboard access is unavailable here. Select the netlist text instead.", "error");
    }
  }

  function addPart(type = "resistor") {
    if (state.parts.length >= 24) {
      setStatus("This lab holds up to 24 parts.", "error");
      return;
    }
    const used = new Set(state.parts.flatMap(part => [Number(part.a), Number(part.b)]));
    let a = 1;
    while (a <= NODE_MAX && used.has(a)) a += 1;
    if (a > NODE_MAX) {
      setStatus(`All ${NODE_MAX} nodes are in use. Connect a part to an existing node.`, "error");
      return;
    }
    const part = type === "diode"
      ? { type, model: "led-blue", a: String(a), b: "0" }
      : { type, value: VALUE_RULES[type].example, a: String(a), b: "0" };
    state.parts.push(part);
    renderParts();
    markStale();
    save();
    const refs = refsFor(state.parts);
    setStatus(`Added ${refs[refs.length - 1]}. Solve the network to include it.`);
  }

  presetSelect.replaceChildren();
  Object.entries(PRESETS).forEach(([key, preset]) => {
    const option = document.createElement("option");
    option.value = key;
    option.textContent = preset.name;
    presetSelect.appendChild(option);
  });

  document.getElementById("lab-add").addEventListener("click", () => addPart());
  document.getElementById("lab-add-led").addEventListener("click", () => addPart("diode"));
  labBridge = {
    load(rawParts, options = {}) {
      state.parts = rawParts.map(part => ({
        type: part.type,
        value: part.value == null ? "" : String(part.value),
        model: part.model || "led-blue",
        a: String(part.a ?? 0),
        b: String(part.b ?? 0)
      }));
      if (options.duration) durationInput.value = String(options.duration);
      if (options.steps) stepsInput.value = String(options.steps);
      probeSelect.value = "";
      renderParts();
      run(options.mode === "transient" ? "transient" : "dc");
    }
  };
  document.getElementById("lab-preset-load").addEventListener("click", () => {
    const preset = PRESETS[presetSelect.value];
    if (!preset) return;
    state.parts = preset.parts.map(part => ({ ...part }));
    durationInput.value = preset.duration;
    stepsInput.value = preset.steps;
    probeSelect.value = "";
    renderParts();
    run("transient");
  });
  document.getElementById("lab-clear").addEventListener("click", () => {
    state.parts = [];
    state.result = null;
    renderParts();
    container.replaceChildren();
    nodeBody.replaceChildren();
    elementBody.replaceChildren();
    netlistView.textContent = "";
    transientWrap.hidden = true;
    exportButton.disabled = true;
    review.textContent = "Clear. Add parts, then solve the operating point or the startup transient.";
    review.dataset.state = "";
    setStatus("Cleared. Add a part or load a preset to start again.");
    save();
  });

  document.getElementById("lab-run-dc").addEventListener("click", () => run("dc"));
  document.getElementById("lab-run-transient").addEventListener("click", () => run("transient"));
  document.getElementById("lab-run-ac").addEventListener("click", () => run("ac"));
  form.addEventListener("submit", event => {
    event.preventDefault();
    run("dc");
  });

  probeSelect.addEventListener("change", () => {
    state.probe = Number(probeSelect.value) || 1;
    redraw();
  });

  exportButton.addEventListener("click", exportCsv);
  copyButton.addEventListener("click", copyNetlist);

  if (typeof ResizeObserver === "function") {
    let lastWidth = 0;
    const observer = new ResizeObserver(entries => {
      const width = Math.round(entries[0].contentRect.width);
      if (!width || width === lastWidth) return;
      lastWidth = width;
      redraw();
    });
    observer.observe(plotWrap);
  } else {
    let timer = 0;
    window.addEventListener("resize", () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(redraw, 160);
    });
  }

  new MutationObserver(redraw).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  const restored = restore();
  renderParts();
  if (restored) {
    run("dc");
    setStatus("Restored the last local network and solved its operating point.");
  } else {
    const preset = PRESETS.divider;
    state.parts = preset.parts.map(part => ({ ...part }));
    durationInput.value = preset.duration;
    stepsInput.value = preset.steps;
    renderParts();
    run("dc");
    setStatus("Loaded the divider example. Solve the startup transient to watch the capacitor charge through 10 kΩ.");
  }
  window.requestAnimationFrame(redraw);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(redraw);
}
