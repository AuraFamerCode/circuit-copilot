const STORAGE_KEY = "numi-voltage-divider-v1";
const EXAMPLE = {
  supply: "5.0",
  supplyTolerance: "5",
  upperResistance: "10k",
  lowerResistance: "20k",
  loadResistance: "100k",
  resistorTolerance: "5",
  resistorRating: "0.125"
};

const FIELD_RULES = {
  supply: { id: "divider-supply", errorId: "divider-supply-error", label: "Supply voltage", min: 0.1, max: 24, unit: "V" },
  supplyTolerance: { id: "divider-supply-tolerance", errorId: "divider-supply-tolerance-error", label: "Supply tolerance", min: 0, max: 20, unit: "%" },
  upperResistance: { id: "divider-upper-resistance", errorId: "divider-upper-resistance-error", label: "Upper resistor R1", min: 0.1, max: 10000000, unit: "Ω", resistance: true },
  lowerResistance: { id: "divider-lower-resistance", errorId: "divider-lower-resistance-error", label: "Lower resistor R2", min: 0.1, max: 10000000, unit: "Ω", resistance: true },
  loadResistance: { id: "divider-load-resistance", errorId: "divider-load-resistance-error", label: "Load resistance", min: 0.1, max: 10000000, unit: "Ω", resistance: true, optional: true },
  resistorTolerance: { id: "divider-resistor-tolerance", errorId: "divider-resistor-tolerance-error", label: "Resistor tolerance", min: 0, max: 20, unit: "%" },
  resistorRating: { id: "divider-resistor-rating", errorId: "divider-resistor-rating-error", label: "Power rating per resistor", min: 0.01, max: 5, unit: "W" }
};

const parallel = (first, second) => first * second / (first + second);

export function calculateVoltageDivider(input) {
  const supply = Number(input.supply);
  const supplyTolerance = Number(input.supplyTolerance);
  const upperResistance = Number(input.upperResistance);
  const lowerResistance = Number(input.lowerResistance);
  const loadResistance = input.loadResistance === "" || input.loadResistance == null ? null : Number(input.loadResistance);
  const resistorTolerance = Number(input.resistorTolerance);
  const resistorRating = Number(input.resistorRating);

  if (![supply, supplyTolerance, upperResistance, lowerResistance, resistorTolerance, resistorRating].every(Number.isFinite)) {
    throw new TypeError("Enter numeric divider values.");
  }
  if (loadResistance !== null && !Number.isFinite(loadResistance)) {
    throw new TypeError("Load resistance must be a number or left blank.");
  }
  if (supply <= 0 || upperResistance <= 0 || lowerResistance <= 0 || (loadResistance !== null && loadResistance <= 0)) {
    throw new RangeError("Supply and resistance values must be greater than zero.");
  }
  if (supplyTolerance < 0 || supplyTolerance > 20 || resistorTolerance < 0 || resistorTolerance > 20) {
    throw new RangeError("Tolerances must be between 0% and 20%.");
  }
  if (resistorRating <= 0) throw new RangeError("Resistor power rating must be greater than zero.");

  const supplyLow = supply * (1 - supplyTolerance / 100);
  const supplyHigh = supply * (1 + supplyTolerance / 100);
  const upperLow = upperResistance * (1 - resistorTolerance / 100);
  const upperHigh = upperResistance * (1 + resistorTolerance / 100);
  const lowerLow = lowerResistance * (1 - resistorTolerance / 100);
  const lowerHigh = lowerResistance * (1 + resistorTolerance / 100);

  const evaluate = (voltage, upper, lower) => {
    const effectiveLower = loadResistance === null ? lower : parallel(lower, loadResistance);
    const outputVoltage = voltage * effectiveLower / (upper + effectiveLower);
    return {
      outputVoltage,
      supplyCurrent: voltage / (upper + effectiveLower),
      upperPower: (voltage - outputVoltage) ** 2 / upper,
      lowerPower: outputVoltage ** 2 / lower
    };
  };

  const nominal = evaluate(supply, upperResistance, lowerResistance);
  const corners = [];
  for (const voltage of [supplyLow, supplyHigh]) {
    for (const upper of [upperLow, upperHigh]) {
      for (const lower of [lowerLow, lowerHigh]) {
        corners.push(evaluate(voltage, upper, lower));
      }
    }
  }

  const outputVoltages = corners.map(corner => corner.outputVoltage);
  const upperPowers = corners.map(corner => corner.upperPower);
  const lowerPowers = corners.map(corner => corner.lowerPower);
  const loadCurrent = loadResistance === null ? null : nominal.outputVoltage / loadResistance;
  const powerLimit = resistorRating * 0.5;

  return {
    nominalOutput: nominal.outputVoltage,
    outputMin: Math.min(...outputVoltages),
    outputMax: Math.max(...outputVoltages),
    supplyCurrent: nominal.supplyCurrent,
    loadCurrent,
    theveninResistance: parallel(upperResistance, lowerResistance),
    upperPowerMax: Math.max(...upperPowers),
    lowerPowerMax: Math.max(...lowerPowers),
    powerLimit,
    powerWithinGuide: Math.max(...upperPowers, ...lowerPowers) <= powerLimit,
    loadResistance
  };
}

function parseDecimal(raw) {
  const normalized = String(raw).trim().replace(",", ".");
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized)) return NaN;
  return Number(normalized);
}

function parseResistance(raw) {
  const normalized = String(raw).trim().replace(/[\sΩΩ]/g, "").replace(",", ".");
  const match = normalized.match(/^(\d+(?:\.\d*)?|\.\d+)([kKmM]?)$/);
  if (!match) return NaN;
  const multiplier = match[2].toLowerCase() === "k" ? 1e3 : match[2] === "M" ? 1e6 : 1;
  return Number(match[1]) * multiplier;
}

function parseField(name, raw) {
  if (FIELD_RULES[name].resistance) return parseResistance(raw);
  return parseDecimal(raw);
}

function formatNumber(value, digits = 3) {
  return Number(value).toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: 0 });
}

function formatVoltage(value) {
  return `${formatNumber(value, 3)} V`;
}

function formatResistance(value) {
  if (!Number.isFinite(value)) return "—";
  if (value >= 1e6) return `${formatNumber(value / 1e6, 3)} MΩ`;
  if (value >= 1e3) return `${formatNumber(value / 1e3, 3)} kΩ`;
  return `${formatNumber(value, 3)} Ω`;
}

function formatCurrent(value) {
  if (value === null) return "Not included";
  if (value < 1e-6) return `${formatNumber(value * 1e9, 3)} nA`;
  if (value < 0.001) return `${formatNumber(value * 1e6, 3)} µA`;
  if (value < 1) return `${formatNumber(value * 1e3, 3)} mA`;
  return `${formatNumber(value, 3)} A`;
}

function formatPower(value) {
  if (value < 0.001) return `${formatNumber(value * 1e6, 3)} µW`;
  if (value < 1) return `${formatNumber(value * 1e3, 3)} mW`;
  return `${formatNumber(value, 3)} W`;
}

function formatInputResistance(raw) {
  if (!raw) return "No external load entered";
  return formatResistance(parseResistance(raw));
}

export function initVoltageDivider() {
  const form = document.getElementById("divider-form");
  if (!form) return;

  const inputs = Object.fromEntries(Object.entries(FIELD_RULES).map(([name, rule]) => [name, document.getElementById(rule.id)]));
  const status = document.getElementById("divider-status");
  const results = document.getElementById("divider-results");
  let currentResult = null;
  let currentInput = null;

  const setStatus = (message, state = "") => {
    status.textContent = message;
    if (state) status.dataset.state = state;
    else delete status.dataset.state;
  };

  function readValues() {
    const values = {};
    const errors = {};
    for (const [name, rule] of Object.entries(FIELD_RULES)) {
      const input = inputs[name];
      input.removeAttribute("aria-invalid");
      document.getElementById(rule.errorId).textContent = "";
      const raw = input.value.trim();
      if (rule.optional && !raw) {
        values[name] = "";
        continue;
      }
      const value = parseField(name, raw);
      if (!Number.isFinite(value)) {
        errors[name] = rule.optional ? "Enter a resistance such as 100k, or leave this blank." : `Enter a numeric ${rule.label.toLowerCase()}.`;
      } else if (value < rule.min || value > rule.max) {
        errors[name] = `${rule.label} must be from ${rule.min} to ${rule.max} ${rule.unit}.`;
      } else {
        values[name] = value;
      }
    }

    if (values.supply !== undefined && values.supplyTolerance !== undefined && !errors.supply && !errors.supplyTolerance) {
      if (values.supply * (1 + values.supplyTolerance / 100) > 24) {
        errors.supplyTolerance = "The upper supply corner must stay at or below 24 V.";
      }
    }
    if (Object.keys(errors).length) {
      for (const [name, message] of Object.entries(errors)) {
        inputs[name].setAttribute("aria-invalid", "true");
        document.getElementById(FIELD_RULES[name].errorId).textContent = message;
      }
      return { values: null, firstInvalid: Object.keys(errors)[0] };
    }
    return { values, firstInvalid: null };
  }

  function render(result) {
    document.getElementById("divider-output-nominal").textContent = formatVoltage(result.nominalOutput);
    document.getElementById("divider-output-corners").textContent = `${formatVoltage(result.outputMin)}–${formatVoltage(result.outputMax)}`;
    document.getElementById("divider-output-source-current").textContent = formatCurrent(result.supplyCurrent);
    document.getElementById("divider-output-load-current").textContent = formatCurrent(result.loadCurrent);
    document.getElementById("divider-output-thevenin").textContent = formatResistance(result.theveninResistance);
    document.getElementById("divider-output-r1-power").textContent = formatPower(result.upperPowerMax);
    document.getElementById("divider-output-r2-power").textContent = formatPower(result.lowerPowerMax);
    document.getElementById("divider-output-power-limit").textContent = formatPower(result.powerLimit);
    const review = document.getElementById("divider-power-review");
    review.textContent = result.powerWithinGuide ? "Within entered 50% guide" : "Review: above entered 50% guide";
    review.dataset.state = result.powerWithinGuide ? "success" : "warning";
    results.dataset.stale = "false";
  }

  function calculate({ focusFirst = true, announce = true } = {}) {
    const { values, firstInvalid } = readValues();
    if (!values) {
      currentResult = null;
      currentInput = null;
      document.getElementById("divider-export").disabled = true;
      results.dataset.stale = "true";
      if (focusFirst) inputs[firstInvalid].focus();
      setStatus("Correct the highlighted values, then calculate again.", "error");
      return false;
    }

    const input = {
      ...values,
      loadResistance: values.loadResistance === "" ? "" : values.loadResistance
    };
    try {
      const result = calculateVoltageDivider(input);
      currentResult = result;
      currentInput = input;
      render(result);
      document.getElementById("divider-export").disabled = false;
      if (announce) setStatus("Calculated using entered supply and resistor bounds. Verify the connected load before using this value.", "success");
      return true;
    } catch (error) {
      setStatus(error.message || "Could not calculate this divider. Check the inputs and try again.", "error");
      return false;
    }
  }

  function saveInputs() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(Object.entries(inputs).map(([name, input]) => [name, input.value]))));
      document.getElementById("divider-storage-status").textContent = "Last values saved in this browser.";
    } catch {
      document.getElementById("divider-storage-status").textContent = "Browser storage is unavailable; these values will not persist.";
    }
  }

  function restoreInputs() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      if (!saved || typeof saved !== "object") return false;
      for (const [name, input] of Object.entries(inputs)) {
        if (typeof saved[name] === "string") input.value = saved[name];
      }
      return true;
    } catch {
      return false;
    }
  }

  form.addEventListener("submit", event => {
    event.preventDefault();
    if (calculate()) saveInputs();
  });

  form.addEventListener("input", event => {
    if (!event.target.matches("input")) return;
    results.dataset.stale = "true";
    document.getElementById("divider-export").disabled = true;
    setStatus("Values changed. Recalculate to refresh the results.");
    saveInputs();
  });

  document.getElementById("divider-reset").addEventListener("click", () => {
    for (const [name, input] of Object.entries(inputs)) input.value = EXAMPLE[name];
    saveInputs();
    calculate({ announce: false });
    setStatus("Example restored: a 5 V source divided to about 3.13 V with a 100 kΩ load.", "success");
  });

  document.getElementById("divider-export").addEventListener("click", () => {
    if (!currentResult || !currentInput || results.dataset.stale === "true") return;
    const result = currentResult;
    const input = currentInput;
    const lines = [
      "# Numi voltage divider calculation",
      "",
      `- Supply: ${formatVoltage(input.supply)} ±${formatNumber(input.supplyTolerance, 2)}%`,
      `- R1 (supply to output): ${formatResistance(input.upperResistance)} ±${formatNumber(input.resistorTolerance, 2)}%`,
      `- R2 (output to ground): ${formatResistance(input.lowerResistance)} ±${formatNumber(input.resistorTolerance, 2)}%`,
      `- Load resistance: ${formatInputResistance(input.loadResistance)}`,
      `- Resistor rating: ${formatPower(input.resistorRating)} each`,
      "",
      "## Results",
      `- Nominal output: ${formatVoltage(result.nominalOutput)}`,
      `- Worst-case output range: ${formatVoltage(result.outputMin)}–${formatVoltage(result.outputMax)}`,
      `- Supply current: ${formatCurrent(result.supplyCurrent)}`,
      `- Load current: ${formatCurrent(result.loadCurrent)}`,
      `- Thevenin resistance (unloaded divider): ${formatResistance(result.theveninResistance)}`,
      `- R1 worst-corner dissipation: ${formatPower(result.upperPowerMax)}`,
      `- R2 worst-corner dissipation: ${formatPower(result.lowerPowerMax)}`,
      `- 50% resistor-rating guide: ${formatPower(result.powerLimit)} per resistor (${result.powerWithinGuide ? "within guide" : "review required"})`,
      "",
      "## Model limits",
      "Steady-state resistive DC estimate. The load is treated as a fixed resistance without tolerance. This does not model ADC sampling current, transient response, source impedance, temperature, PCB parasitics, or manufacturer derating. Confirm input limits and resistor ratings against component datasheets; this tool does not certify a design."
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "numi-voltage-divider.md";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatus("Calculation note downloaded as Markdown.", "success");
  });

  const restored = restoreInputs();
  calculate({ focusFirst: false, announce: false });
  if (restored) setStatus("Restored your last local values. Review the load and limits before using the result.");
  else setStatus("Example loaded: 5 V divided to about 3.13 V with a 100 kΩ load.");
}
