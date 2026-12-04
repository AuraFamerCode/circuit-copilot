const STORAGE_KEY = "numi-transient-v1";
const SAMPLE_COUNT = 2400;

const EXAMPLE = {
  supply: "5.0",
  waveform: "step",
  frequency: "1k",
  duty: "50",
  seriesResistance: "1k",
  capacitance: "1u",
  loadResistance: ""
};

const FIELD_RULES = {
  supply: { id: "transient-supply", errorId: "transient-supply-error", label: "drive amplitude", min: 0.1, max: 24, unit: "V", message: "Use a drive amplitude from 0.1 to 24 V." },
  frequency: { id: "transient-frequency", errorId: "transient-frequency-error", label: "frequency", min: 0.1, max: 1e6, unit: "Hz", hertz: true, message: "Use a frequency from 0.1 Hz to 1 MHz." },
  duty: { id: "transient-duty", errorId: "transient-duty-error", label: "duty cycle", min: 1, max: 99, unit: "%", message: "Use a duty cycle from 1% to 99%." },
  seriesResistance: { id: "transient-series-resistance", errorId: "transient-series-resistance-error", label: "series resistance", min: 1, max: 1e7, unit: "Ω", resistance: true, message: "Use R1 from 1 Ω to 10 MΩ." },
  capacitance: { id: "transient-capacitance", errorId: "transient-capacitance-error", label: "capacitance", min: 1e-12, max: 0.01, unit: "F", farads: true, message: "Use C1 from 1 pF to 10 mF." },
  loadResistance: { id: "transient-load-resistance", errorId: "transient-load-resistance-error", label: "load resistance", min: 1, max: 1e7, unit: "Ω", resistance: true, optional: true, message: "Use R2 from 1 Ω to 10 MΩ, or leave it blank." }
};

const RESISTANCE_SCALE = { k: 1e3, K: 1e3, M: 1e6, m: 1e-3 };
const CAPACITANCE_SCALE = { p: 1e-12, n: 1e-9, u: 1e-6, "µ": 1e-6, "μ": 1e-6, m: 1e-3 };
const HERTZ_SCALE = { k: 1e3, K: 1e3, M: 1e6, m: 1e-3 };

function parseDecimal(raw) {
  const normalized = String(raw).trim().replace(/\s/g, "").replace(",", ".");
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized)) return NaN;
  return Number(normalized);
}

function parseScaled(raw, scaleTable, unitWords) {
  let normalized = String(raw).trim().replace(/\s/g, "").replace(",", ".");
  for (const word of unitWords) normalized = normalized.replace(new RegExp(word, "gi"), "");
  normalized = normalized.replace(/Ω/g, "");
  const match = normalized.match(/^(\d+(?:\.\d*)?|\.\d+)([a-zA-Zµμ]?)$/);
  if (!match) return NaN;
  const suffix = match[2];
  if (!suffix) return Number(match[1]);
  const scale = scaleTable[suffix];
  if (!scale) return NaN;
  return Number(match[1]) * scale;
}

function parseField(name, raw) {
  const rule = FIELD_RULES[name];
  if (rule.resistance) return parseScaled(raw, RESISTANCE_SCALE, ["ohm"]);
  if (rule.farads) return parseScaled(raw, CAPACITANCE_SCALE, ["farad", "f"]);
  if (rule.hertz) return parseScaled(raw, HERTZ_SCALE, ["hertz", "hz"]);
  return parseDecimal(raw);
}

const SI_PREFIXES = [
  [1e9, "G"],
  [1e6, "M"],
  [1e3, "k"],
  [1, ""],
  [1e-3, "m"],
  [1e-6, "µ"],
  [1e-9, "n"],
  [1e-12, "p"],
  [1e-15, "f"]
];

function formatSi(value, unit, digits = 3) {
  if (!Number.isFinite(value)) return "—";
  if (value === 0) return `0 ${unit}`;
  const magnitude = Math.abs(value);
  const entry = SI_PREFIXES.find(([scale]) => magnitude >= scale) || SI_PREFIXES[SI_PREFIXES.length - 1];
  const scaled = value / entry[0];
  const size = Math.abs(scaled);
  const decimals = size >= 100 ? 1 : size >= 10 ? 2 : digits;
  const text = scaled.toLocaleString("en-US", { maximumFractionDigits: decimals, minimumFractionDigits: 0 });
  return `${text} ${entry[1]}${unit}`;
}

function formatNumber(value, digits = 2) {
  return Number(value).toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: 0 });
}

function maxAbs(values) {
  return values.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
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

function squarePhases(duration, period, dutyFraction, level) {
  const phases = [];
  let start = 0;
  while (start < duration - 1e-18) {
    const highEnd = Math.min(duration, start + period * dutyFraction);
    phases.push({ start, end: highEnd, level });
    if (highEnd >= duration - 1e-18) break;
    const lowEnd = Math.min(duration, start + period);
    phases.push({ start: highEnd, end: lowEnd, level: 0 });
    if (lowEnd >= duration - 1e-18) break;
    start = lowEnd;
  }
  return phases;
}

function levelAt(phases, time) {
  for (const phase of phases) if (time < phase.end) return phase.level;
  return phases[phases.length - 1].level;
}

function firstCrossing(times, values, level, limitIndex = values.length) {
  for (let index = 1; index < limitIndex; index += 1) {
    if (values[index] >= level) {
      if (values[index - 1] >= level) return times[index - 1];
      const span = values[index] - values[index - 1];
      const fraction = span > 0 ? (level - values[index - 1]) / span : 0;
      return times[index - 1] + fraction * (times[index] - times[index - 1]);
    }
  }
  return null;
}

export function simulateTransient(input) {
  const supply = Number(input.supply);
  const seriesResistance = Number(input.seriesResistance);
  const capacitance = Number(input.capacitance);
  const loadResistance = input.loadResistance === "" || input.loadResistance == null ? null : Number(input.loadResistance);
  const waveform = input.waveform === "square" || input.waveform === "sine" ? input.waveform : "step";
  const frequency = input.frequency === "" || input.frequency == null ? null : Number(input.frequency);
  const duty = input.duty === "" || input.duty == null ? null : Number(input.duty);

  if (![supply, seriesResistance, capacitance].every(Number.isFinite)) {
    throw new TypeError("Enter numeric drive and network values.");
  }
  if (loadResistance !== null && !Number.isFinite(loadResistance)) {
    throw new TypeError("Load resistance must be a number or left blank.");
  }
  if (supply <= 0 || seriesResistance <= 0 || capacitance <= 0 || (loadResistance !== null && loadResistance <= 0)) {
    throw new RangeError("Drive amplitude, resistances, and capacitance must be greater than zero.");
  }
  if (waveform !== "step" && (!Number.isFinite(frequency) || frequency <= 0)) {
    throw new RangeError("Square and sine drives need a positive frequency.");
  }
  if (waveform === "square" && (!Number.isFinite(duty) || duty <= 0 || duty >= 100)) {
    throw new RangeError("Square-wave duty cycle must be between 1% and 99%.");
  }

  const conductanceSeries = 1 / seriesResistance;
  const conductanceLoad = loadResistance === null ? 0 : 1 / loadResistance;
  const conductanceTotal = conductanceSeries + conductanceLoad;
  const tau = capacitance / conductanceTotal;
  const cutoff = conductanceTotal / (2 * Math.PI * capacitance);
  const steadyState = supply * conductanceSeries / conductanceTotal;
  const duration = waveform === "step" ? 8 * tau : 3 / frequency;

  if (!(tau > 0) || !Number.isFinite(tau) || !(duration > 0) || !Number.isFinite(duration)) {
    throw new RangeError("This network and drive do not produce a finite run window.");
  }

  const times = new Float64Array(SAMPLE_COUNT + 1);
  const sources = new Float64Array(SAMPLE_COUNT + 1);
  const phases = waveform === "square" ? squarePhases(duration, 1 / frequency, duty / 100, supply) : [{ start: 0, end: duration, level: supply }];
  const omega = waveform === "sine" ? 2 * Math.PI * frequency : 0;

  for (let index = 0; index <= SAMPLE_COUNT; index += 1) {
    const time = duration * index / SAMPLE_COUNT;
    times[index] = time;
    if (waveform === "sine") sources[index] = supply * Math.sin(omega * time);
    else if (waveform === "step") sources[index] = supply;
    else sources[index] = levelAt(phases, time);
  }

  const voltages = new Float64Array(SAMPLE_COUNT + 1);
  let acAmplitude = 0;
  let acPhase = 0;
  if (waveform === "sine") {
    acAmplitude = supply * conductanceSeries / Math.hypot(conductanceTotal, omega * capacitance);
    acPhase = -Math.atan2(omega * capacitance, conductanceTotal);
    for (let index = 0; index <= SAMPLE_COUNT; index += 1) {
      const time = times[index];
      voltages[index] = acAmplitude * (Math.sin(omega * time + acPhase) - Math.sin(acPhase) * Math.exp(-time / tau));
    }
  } else if (waveform === "step") {
    for (let index = 0; index <= SAMPLE_COUNT; index += 1) {
      voltages[index] = steadyState * (1 - Math.exp(-times[index] / tau));
    }
  } else {
    let startVoltage = 0;
    let index = 0;
    for (const phase of phases) {
      while (index <= SAMPLE_COUNT && times[index] <= phase.end) {
        const elapsed = Math.max(0, times[index] - phase.start);
        voltages[index] = phase.level + (startVoltage - phase.level) * Math.exp(-elapsed / tau);
        index += 1;
      }
      startVoltage = phase.level + (startVoltage - phase.level) * Math.exp(-(phase.end - phase.start) / tau);
    }
    while (index <= SAMPLE_COUNT) {
      voltages[index] = startVoltage;
      index += 1;
    }
  }

  const currentSource = new Float64Array(SAMPLE_COUNT + 1);
  const currentCapacitor = new Float64Array(SAMPLE_COUNT + 1);
  let charge = 0;
  for (let index = 0; index <= SAMPLE_COUNT; index += 1) {
    currentSource[index] = (sources[index] - voltages[index]) * conductanceSeries;
    currentCapacitor[index] = conductanceSeries * sources[index] - conductanceTotal * voltages[index];
    if (index > 0) {
      const average = (Math.abs(currentSource[index]) + Math.abs(currentSource[index - 1])) / 2;
      charge += average * (times[index] - times[index - 1]);
    }
  }

  let riseTime = null;
  if (waveform !== "sine" && steadyState > 0) {
    let edgeEnd = SAMPLE_COUNT + 1;
    if (waveform === "square") {
      edgeEnd = 1;
      while (edgeEnd <= SAMPLE_COUNT && times[edgeEnd] <= phases[0].end) edgeEnd += 1;
    }
    const low = firstCrossing(times, voltages, 0.1 * steadyState, edgeEnd);
    const high = firstCrossing(times, voltages, 0.9 * steadyState, edgeEnd);
    if (low !== null && high !== null && high > low) riseTime = high - low;
  }

  let settleTime = null;
  if (waveform === "step" && steadyState > 0) {
    const band = 0.01 * steadyState;
    for (let index = SAMPLE_COUNT; index >= 0; index -= 1) {
      if (Math.abs(voltages[index] - steadyState) > band) {
        settleTime = times[Math.min(index + 1, SAMPLE_COUNT)];
        break;
      }
    }
  }

  const finalVoltage = voltages[SAMPLE_COUNT];

  return {
    waveform,
    supply,
    seriesResistance,
    capacitance,
    loadResistance,
    frequency,
    duty,
    duration,
    tau,
    cutoff,
    steadyState,
    acAmplitude,
    acPhase,
    riseTime,
    settleTime,
    peakSourceCurrent: maxAbs(currentSource),
    peakCapacitorCurrent: maxAbs(currentCapacitor),
    peakOutput: voltages.reduce((max, value) => Math.max(max, value), 0),
    finalVoltage,
    energy: 0.5 * capacitance * finalVoltage * finalVoltage,
    charge,
    times,
    sources,
    voltages,
    currentSource,
    currentCapacitor
  };
}

function describeDrive(result) {
  if (result.waveform === "sine") return `${formatSi(result.supply, "V")} sine at ${formatSi(result.frequency, "Hz")}`;
  if (result.waveform === "square") return `${formatNumber(result.duty, 0)}% square wave at ${formatSi(result.frequency, "Hz")}`;
  return `${formatSi(result.supply, "V")} step over ${formatSi(result.duration, "s")}`;
}

function reviewText(result) {
  const parts = [];
  if (result.waveform === "sine") {
    parts.push(`At ${formatSi(result.frequency, "Hz")} the network passes ${formatSi(result.acAmplitude, "V")} of the ${formatSi(result.supply, "V")} drive with ${formatNumber(Math.abs(result.acPhase) * 180 / Math.PI, 1)}° of lag, and the −3 dB corner is ${formatSi(result.cutoff, "Hz")}.`);
    parts.push("A sine drive has no 10–90% edge, so the rise-time cell reads none.");
  } else if (result.waveform === "square") {
    parts.push(`A ${formatSi(result.supply, "V")} square wave at ${formatSi(result.frequency, "Hz")} and ${formatNumber(result.duty, 0)}% duty drives C1 through R1 with τ = ${formatSi(result.tau, "s")}.`);
    parts.push(`The output peaks at ${formatSi(result.peakOutput, "V")} against the ${formatSi(result.steadyState, "V")} it would hold under a steady drive.`);
    parts.push(result.riseTime === null
      ? "Each high phase is shorter than the corner, so no edge reaches 90% of that level; raise the frequency headroom or lower the corner."
      : `10–90% rise time during the first high phase is ${formatSi(result.riseTime, "s")}.`);
  } else {
    parts.push(`A ${formatSi(result.supply, "V")} step charges C1 through R1 toward ${formatSi(result.steadyState, "V")} with τ = ${formatSi(result.tau, "s")}.`);
    parts.push(result.riseTime === null
      ? "The output does not reach 90% of its final level in this window."
      : `10–90% rise time is ${formatSi(result.riseTime, "s")}${result.settleTime === null ? "" : `, and the output settles to ±1% by ${formatSi(result.settleTime, "s")}`}.`);
  }
  parts.push(`Peak source current is ${formatSi(result.peakSourceCurrent, "A")}, C1 holds ${formatSi(result.energy, "J")} at the end of the window, and ${formatSi(result.charge, "C")} of charge moves through the source.`);
  return parts.join(" ");
}

function resolveColor(variable) {
  const probe = document.createElement("span");
  probe.style.cssText = `position:fixed;top:0;left:0;width:0;height:0;opacity:0;pointer-events:none;color:var(${variable});`;
  document.body.appendChild(probe);
  const color = getComputedStyle(probe).color;
  probe.remove();
  return color || "#7f8c96";
}

function drawPlot(canvas, result) {
  if (!canvas) return;
  const context = canvas.getContext("2d");
  if (!context) return;

  const ratio = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
  const width = Math.max(260, Math.round(canvas.clientWidth || 320));
  const height = Math.max(190, Math.round(canvas.clientHeight || 230));
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);

  const styles = getComputedStyle(document.documentElement);
  const colors = {
    primary: resolveColor("--primary"),
    warning: resolveColor("--warning"),
    muted: resolveColor("--muted-foreground"),
    border: resolveColor("--border")
  };
  const mono = styles.getPropertyValue("--font-mono").trim() || "ui-monospace, Menlo, monospace";

  const left = 48;
  const right = 58;
  const top = 26;
  const bottom = 26;
  const plotWidth = Math.max(40, width - left - right);
  const plotHeight = Math.max(40, height - top - bottom);
  const voltageRange = rangeOf(result.voltages);
  const currentRange = rangeOf(result.currentSource);
  const duration = result.duration || 1;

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
    context.fillText(formatSi(voltageRange.max - (voltageRange.max - voltageRange.min) * tick / 4, "V", 2), left - 8, y);
    context.textAlign = "left";
    context.fillText(formatSi(currentRange.max - (currentRange.max - currentRange.min) * tick / 4, "A", 2), left + plotWidth + 8, y);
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
  const yAt = (value, range) => {
    const span = range.max - range.min || 1;
    const fraction = Math.max(0, Math.min(1, (value - range.min) / span));
    return top + plotHeight * (1 - fraction);
  };

  const zeroY = yAt(0, voltageRange);
  context.beginPath();
  for (let index = 0; index < result.times.length; index += 1) {
    const x = xAt(index);
    const y = yAt(result.voltages[index], voltageRange);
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

  if (voltageRange.min < 0) {
    context.setLineDash([4, 4]);
    context.strokeStyle = colors.muted;
    context.globalAlpha = 0.55;
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(left, zeroY);
    context.lineTo(left + plotWidth, zeroY);
    context.stroke();
    context.setLineDash([]);
    context.globalAlpha = 1;
  }

  const strokeTrace = (values, range, color) => {
    context.beginPath();
    for (let index = 0; index < values.length; index += 1) {
      const x = xAt(index);
      const y = yAt(values[index], range);
      if (index === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    }
    context.strokeStyle = color;
    context.lineWidth = 2;
    context.lineJoin = "round";
    context.lineCap = "round";
    context.stroke();
  };

  if (result.tau <= duration) {
    const tauX = left + plotWidth * (result.tau / duration);
    const alignRight = tauX > left + plotWidth - 18;
    context.setLineDash([3, 4]);
    context.strokeStyle = colors.muted;
    context.globalAlpha = 0.5;
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(tauX, top);
    context.lineTo(tauX, top + plotHeight);
    context.stroke();
    context.setLineDash([]);
    context.globalAlpha = 1;
    context.fillStyle = colors.muted;
    context.textAlign = alignRight ? "right" : "left";
    context.fillText("τ", tauX + (alignRight ? -4 : 4), top + 8);
  }

  strokeTrace(result.currentSource, currentRange, colors.warning);
  strokeTrace(result.voltages, voltageRange, colors.primary);

  context.font = `10px ${mono}`;
  context.textAlign = "left";
  context.fillStyle = colors.primary;
  context.fillRect(left, 11, 12, 3);
  context.fillStyle = colors.muted;
  context.fillText("V(C1)", left + 18, 12);
  context.fillStyle = colors.warning;
  context.fillRect(left + 78, 11, 12, 3);
  context.fillStyle = colors.muted;
  context.fillText("I(source)", left + 96, 12);
}

export function initTransientLab() {
  const form = document.getElementById("transient-form");
  if (!form) return;

  const inputs = {
    supply: document.getElementById("transient-supply"),
    frequency: document.getElementById("transient-frequency"),
    duty: document.getElementById("transient-duty"),
    seriesResistance: document.getElementById("transient-series-resistance"),
    capacitance: document.getElementById("transient-capacitance"),
    loadResistance: document.getElementById("transient-load-resistance")
  };
  const waveform = document.getElementById("transient-waveform");
  const frequencyField = document.getElementById("transient-frequency-field");
  const dutyField = document.getElementById("transient-duty-field");
  const status = document.getElementById("transient-status");
  const storageStatus = document.getElementById("transient-storage-status");
  const results = document.getElementById("transient-results");
  const review = document.getElementById("transient-review");
  const canvas = document.getElementById("transient-plot");
  const exportButton = document.getElementById("transient-export");
  const plotWrap = document.getElementById("transient-plot-wrap");
  const windowNote = document.getElementById("transient-window");
  let current = null;

  const setStatus = (message, state = "") => {
    status.textContent = message;
    if (state) status.dataset.state = state;
    else delete status.dataset.state;
  };

  function syncWaveformFields() {
    const mode = waveform.value;
    frequencyField.hidden = mode === "step";
    dutyField.hidden = mode !== "square";
  }

  function readValues({ focusFirst = true } = {}) {
    const mode = waveform.value;
    const values = { waveform: mode, frequency: "", duty: "", loadResistance: "" };
    const errors = {};
    for (const [name, rule] of Object.entries(FIELD_RULES)) {
      const input = inputs[name];
      input.removeAttribute("aria-invalid");
      document.getElementById(rule.errorId).textContent = "";
      if (name === "frequency" && mode === "step") continue;
      if (name === "duty" && mode !== "square") continue;
      const raw = input.value.trim();
      if (rule.optional && !raw) continue;
      const value = parseField(name, raw);
      if (!Number.isFinite(value)) errors[name] = `Enter a numeric ${rule.label}.`;
      else if (value < rule.min || value > rule.max) errors[name] = rule.message;
      else values[name] = value;
    }
    if (Object.keys(errors).length) {
      for (const [name, message] of Object.entries(errors)) {
        inputs[name].setAttribute("aria-invalid", "true");
        document.getElementById(FIELD_RULES[name].errorId).textContent = message;
      }
      if (focusFirst) inputs[Object.keys(errors)[0]].focus();
      return { values: null };
    }
    return { values };
  }

  function render(result) {
    document.getElementById("transient-tau").textContent = formatSi(result.tau, "s");
    document.getElementById("transient-corner").textContent = formatSi(result.cutoff, "Hz");
    const levelLabel = document.getElementById("transient-level-label");
    const level = document.getElementById("transient-level");
    if (result.waveform === "sine") {
      levelLabel.textContent = "AC output amplitude";
      level.textContent = formatSi(result.acAmplitude, "V");
    } else {
      levelLabel.textContent = "Steady-state output";
      level.textContent = formatSi(result.steadyState, "V");
    }
    document.getElementById("transient-rise").textContent = result.riseTime === null ? "No edge" : formatSi(result.riseTime, "s");
    document.getElementById("transient-source-current").textContent = formatSi(result.peakSourceCurrent, "A");
    document.getElementById("transient-cap-current").textContent = formatSi(result.peakCapacitorCurrent, "A");
    document.getElementById("transient-charge").textContent = formatSi(result.charge, "C");
    document.getElementById("transient-energy").textContent = formatSi(result.energy, "J");
    results.dataset.stale = "false";
    plotWrap.dataset.stale = "false";
    windowNote.textContent = `${formatSi(result.duration, "s")} window · ${describeDrive(result)} · ${SAMPLE_COUNT + 1} exact points`;
    canvas.setAttribute("aria-label", `Output voltage and source current for a ${describeDrive(result)}; peak output ${formatSi(result.peakOutput, "V")}, peak source current ${formatSi(result.peakSourceCurrent, "A")}.`);
    review.textContent = reviewText(result);
    review.dataset.state = "success";
    drawPlot(canvas, result);
  }

  function simulate({ announce = true } = {}) {
    const { values } = readValues();
    if (!values) {
      current = null;
      exportButton.disabled = true;
      results.dataset.stale = "true";
      plotWrap.dataset.stale = "true";
      setStatus("Correct the highlighted values, then run the simulation again.", "error");
      return false;
    }
    try {
      const result = simulateTransient(values);
      current = result;
      render(result);
      exportButton.disabled = false;
      if (announce) setStatus(`Solved a ${describeDrive(result)}. Review the plot against the intended drive and network.`, "success");
      return true;
    } catch (error) {
      current = null;
      exportButton.disabled = true;
      results.dataset.stale = "true";
      plotWrap.dataset.stale = "true";
      setStatus(error.message || "Could not simulate this network. Check the inputs.", "error");
      return false;
    }
  }

  function saveInputs() {
    try {
      const saved = Object.fromEntries(Object.entries(inputs).map(([name, input]) => [name, input.value]));
      saved.waveform = waveform.value;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
      storageStatus.textContent = "Last network saved in this browser.";
    } catch {
      storageStatus.textContent = "Browser storage is unavailable; these values will not persist.";
    }
  }

  function restoreInputs() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      if (!saved || typeof saved !== "object") return false;
      for (const [name, input] of Object.entries(inputs)) {
        if (typeof saved[name] === "string") input.value = saved[name];
      }
      if (["step", "square", "sine"].includes(saved.waveform)) waveform.value = saved.waveform;
      return true;
    } catch {
      return false;
    }
  }

  function exportWaveform() {
    if (!current) return;
    const result = current;
    const stride = Math.max(1, Math.ceil(result.times.length / 600));
    const lines = ["time_s,source_v,output_v,source_a,capacitor_a"];
    for (let index = 0; index < result.times.length; index += stride) {
      lines.push([
        result.times[index],
        result.sources[index],
        result.voltages[index],
        result.currentSource[index],
        result.currentCapacitor[index]
      ].map(value => Number(value).toPrecision(6)).join(","));
    }
    try {
      const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "numi-transient.csv";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus("Waveform exported as CSV.", "success");
    } catch {
      setStatus("Export failed in this browser. Run the simulation again, then retry.", "error");
    }
  }

  form.addEventListener("submit", event => {
    event.preventDefault();
    syncWaveformFields();
    if (simulate()) saveInputs();
  });

  form.addEventListener("input", event => {
    if (!event.target.matches("input, select")) return;
    syncWaveformFields();
    results.dataset.stale = "true";
    plotWrap.dataset.stale = "true";
    review.dataset.state = "";
    exportButton.disabled = true;
    setStatus("Values changed. Run the simulation to refresh the response.");
    saveInputs();
  });

  document.getElementById("transient-reset").addEventListener("click", () => {
    for (const [name, input] of Object.entries(inputs)) input.value = EXAMPLE[name];
    waveform.value = EXAMPLE.waveform;
    syncWaveformFields();
    saveInputs();
    simulate({ announce: false });
    setStatus("Example restored: a 5 V step into 1 kΩ and 1 µF gives a 1 ms time constant.", "success");
  });

  exportButton.addEventListener("click", exportWaveform);

  if (typeof ResizeObserver === "function") {
    let lastWidth = 0;
    const observer = new ResizeObserver(entries => {
      const width = Math.round(entries[0].contentRect.width);
      if (!width || width === lastWidth) return;
      lastWidth = width;
      if (current) drawPlot(canvas, current);
    });
    observer.observe(plotWrap);
  } else {
    let resizeTimer = 0;
    window.addEventListener("resize", () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => { if (current) drawPlot(canvas, current); }, 160);
    });
  }

  new MutationObserver(() => { if (current) drawPlot(canvas, current); }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  syncWaveformFields();
  const restored = restoreInputs();
  syncWaveformFields();
  const solved = simulate({ announce: false });
  if (restored && solved) setStatus("Restored the last local network. Review the values before trusting the response.");
  else setStatus("Example: a 5 V step into 1 kΩ and 1 µF gives a 1 ms time constant.", solved ? "success" : "error");
  window.requestAnimationFrame(() => { if (current) drawPlot(canvas, current); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (current) drawPlot(canvas, current); });
}
