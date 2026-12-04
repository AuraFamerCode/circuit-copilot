const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_PDF_PAGES = 8;
const MAX_PAGE_TEXT = 20000;
const MAX_TOTAL_TEXT = 160000;
const MAX_OCR_PIXELS = 3500000;
const MAX_IMAGE_SIDE = 2200;

let pdfJsPromise = null;
let tesseractScriptPromise = null;

const targets = [
  { key: "source", label: "Supply voltage", units: ["v", "mv"], displayUnit: "V" },
  { key: "led", label: "LED forward voltage", units: ["v", "mv"], displayUnit: "V" },
  { key: "current", label: "Target / maximum current", units: ["ma", "a"], displayUnit: "mA" },
  { key: "rating", label: "Resistor rating", units: ["w", "mw"], displayUnit: "W" },
  { key: "sourceTolerance", label: "Supply tolerance", units: ["%"], displayUnit: "%" },
  { key: "resistorTolerance", label: "Resistor tolerance", units: ["%"], displayUnit: "%" },
  { key: "ledVfMin", label: "LED Vf minimum", units: ["v", "mv"], displayUnit: "V" },
  { key: "ledVfMax", label: "LED Vf maximum", units: ["v", "mv"], displayUnit: "V" }
];

function classifyFile(file) {
  const name = file.name.toLocaleLowerCase();
  if (file.type === "application/pdf" || name.endsWith(".pdf")) return "pdf";
  if ([".png", ".jpg", ".jpeg", ".webp"].some(extension => name.endsWith(extension))) return "image";
  return "";
}

function pdfJs() {
  if (!pdfJsPromise) {
    pdfJsPromise = import("./vendor/pdfjs/pdf.min.mjs").then(module => {
      module.GlobalWorkerOptions.workerSrc = new URL("./vendor/pdfjs/pdf.worker.min.mjs", document.baseURI).href;
      return module;
    }).catch(error => {
      pdfJsPromise = null;
      throw error;
    });
  }
  return pdfJsPromise;
}

function tesseract() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (!tesseractScriptPromise) {
    tesseractScriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = new URL("./vendor/ocr/tesseract.min.js", document.baseURI).href;
      script.async = true;
      script.onload = () => window.Tesseract ? resolve(window.Tesseract) : reject(new Error("OCR engine unavailable"));
      script.onerror = () => {
        script.remove();
        reject(new Error("OCR engine could not be loaded"));
      };
      document.head.appendChild(script);
    }).catch(error => {
      tesseractScriptPromise = null;
      throw error;
    });
  }
  return tesseractScriptPromise;
}

function quantityMatches(line) {
  const matches = [];
  const pattern = /([-+]?(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:[eE][-+]?\d+)?)\s*(mV|mA|mW|V|A|W|%)(?![A-Za-z])/gi;
  for (const match of line.matchAll(pattern)) {
    const rawValue = Number(match[1].replace(",", "."));
    const unit = match[2].toLocaleLowerCase();
    if (!Number.isFinite(rawValue)) continue;
    let value = rawValue;
    if (unit === "mv" || unit === "mw") value /= 1000;
    if (unit === "a") value *= 1000;
    matches.push({ value, unit });
  }
  return matches;
}

function matchesUnit(quantity, target) {
  return target.units.includes(quantity.unit);
}

function matchesForLine(line) {
  const quantities = quantityMatches(line);
  const voltage = quantities.filter(quantity => ["v", "mv"].includes(quantity.unit));
  const current = quantities.filter(quantity => ["ma", "a"].includes(quantity.unit));
  const power = quantities.filter(quantity => ["w", "mw"].includes(quantity.unit));
  const percent = quantities.filter(quantity => quantity.unit === "%");
  const suggestions = [];
  const hasSupplyVoltage = /\b(?:supply|operating|input)\s+(?:supply\s+)?(?:voltage|range)\b|\bV(?:DD|CC|IN)\b/i.test(line);
  const hasLedForwardVoltage = /\bforward\s+voltage\b|\bV\s*_?\s*F\b/i.test(line);
  const hasCurrentRating = /\b(?:forward\s+current|continuous\s+current|maximum\s+current|current\s+rating)\b|\bI[_ ]?F\b/i.test(line);
  const hasPowerRating = /\b(?:power\s+(?:rating|dissipation)|rated\s+power|resistor\s+(?:power|rating))\b/i.test(line);
  const hasTolerance = /\btolerance\b/i.test(line);

  if (hasSupplyVoltage && voltage.length === 1) suggestions.push({ key: "source", quantity: voltage[0] });
  if (hasLedForwardVoltage && voltage.length === 1) {
    if (/\b(?:min|minimum)\b/i.test(line)) suggestions.push({ key: "ledVfMin", quantity: voltage[0] });
    else if (/\b(?:max|maximum)\b/i.test(line)) suggestions.push({ key: "ledVfMax", quantity: voltage[0] });
    else if (/\b(?:typ|typical|nominal)\b/i.test(line) || /\bforward\s+voltage\b/i.test(line)) suggestions.push({ key: "led", quantity: voltage[0] });
  }
  if (hasCurrentRating && current.length === 1) suggestions.push({ key: "current", quantity: current[0] });
  if (hasPowerRating && power.length === 1) suggestions.push({ key: "rating", quantity: power[0] });
  if (hasTolerance && percent.length === 1) {
    if (/\b(?:supply|source|operating)\b.*\btolerance\b|\bvoltage\s+tolerance\b/i.test(line)) suggestions.push({ key: "sourceTolerance", quantity: percent[0] });
    if (/\bresistor\b.*\btolerance\b/i.test(line)) suggestions.push({ key: "resistorTolerance", quantity: percent[0] });
  }
  return suggestions;
}

function collectSuggestions(pages, limits) {
  const result = [];
  const seen = new Set();
  const counts = new Map();
  const targetByKey = new Map(targets.map(target => [target.key, target]));
  for (const page of pages) {
    for (const sourceLine of page.text.split(/\r?\n/)) {
      const line = sourceLine.trim().replace(/\s+/g, " ");
      if (!line) continue;
      for (const suggestion of matchesForLine(line)) {
        const target = targetByKey.get(suggestion.key);
        const limit = limits[suggestion.key];
        const value = suggestion.quantity.value;
        const count = counts.get(suggestion.key) || 0;
        const dedupeKey = `${suggestion.key}:${value}`;
        if (!target || !limit || !matchesUnit(suggestion.quantity, target) || count >= 3 || seen.has(dedupeKey)) continue;
        if (value < limit.min || value > limit.max) continue;
        const displayValue = `${Number(value.toPrecision(6))} ${target.displayUnit}`;
        result.push({ key: suggestion.key, label: target.label, value: String(Number(value.toPrecision(6))), displayValue, source: page.label, quote: line.length > 240 ? `${line.slice(0, 237)}…` : line });
        counts.set(suggestion.key, count + 1);
        seen.add(dedupeKey);
        if (result.length >= 16) return result;
      }
    }
  }
  return result;
}

function pdfText(content) {
  return content.items.filter(item => typeof item.str === "string").map(item => `${item.str}${item.hasEOL ? "\n" : " "}`).join("").replace(/[ \t]+\n/g, "\n").trim().slice(0, MAX_PAGE_TEXT);
}

function needsOcr(text) {
  return text.replace(/\s/g, "").length < 80 || !/\d/.test(text);
}

async function renderPdfPage(page) {
  const initial = page.getViewport({ scale: 1.5 });
  const scale = Math.min(1.5, Math.sqrt(MAX_OCR_PIXELS / Math.max(1, initial.width * initial.height)));
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.ceil(viewport.width));
  canvas.height = Math.max(1, Math.ceil(viewport.height));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Canvas is unavailable");
  await page.render({ canvasContext: context, viewport, background: "rgb(255, 255, 255)" }).promise;
  return canvas;
}

async function imageCanvas(file) {
  let bitmap = null;
  let objectUrl = "";
  let image = null;
  try {
    if (typeof window.createImageBitmap === "function") {
      bitmap = await window.createImageBitmap(file);
    } else {
      objectUrl = URL.createObjectURL(file);
      image = new Image();
      image.src = objectUrl;
      await image.decode();
    }
    const source = bitmap || image;
    const width = source.width || source.naturalWidth;
    const height = source.height || source.naturalHeight;
    if (!width || !height) throw new Error("Image dimensions unavailable");
    const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("Canvas is unavailable");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    if (bitmap) bitmap.close();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

function setProgress(wrapper, progress, labelElement, progressElement, label) {
  wrapper.hidden = false;
  labelElement.textContent = label;
  if (Number.isFinite(progress)) progressElement.value = Math.max(0, Math.min(100, progress));
  else progressElement.removeAttribute("value");
}

function makeOcrWorker(onProgress) {
  return tesseract().then(engine => engine.createWorker("eng", 1, {
    workerPath: new URL("./vendor/ocr/worker.min.js", document.baseURI).href,
    corePath: new URL("./vendor/ocr/core/", document.baseURI).href,
    langPath: new URL("./vendor/ocr/lang/", document.baseURI).href,
    gzip: true,
    cacheMethod: "none",
    workerBlobURL: false,
    logger: onProgress
  }));
}

export function initDatasheetReader({ fields, limits }) {
  const form = document.getElementById("datasheet-form");
  const fileInput = document.getElementById("datasheet-file");
  const rangePanel = document.getElementById("datasheet-range");
  const pageStart = document.getElementById("datasheet-page-start");
  const pageEnd = document.getElementById("datasheet-page-end");
  const rangeError = document.getElementById("datasheet-range-error");
  const submitButton = document.getElementById("read-datasheet");
  const status = document.getElementById("datasheet-status");
  const progressWrap = document.getElementById("datasheet-progress-wrap");
  const progressLabel = document.getElementById("datasheet-progress-label");
  const progress = document.getElementById("datasheet-progress");
  const review = document.getElementById("datasheet-review");
  const empty = document.getElementById("datasheet-empty");
  const suggestionsList = document.getElementById("datasheet-suggestions");
  const extracted = document.getElementById("datasheet-extracted");
  const clearButton = document.getElementById("clear-datasheet");

  function setStatus(message, state = "idle") {
    status.dataset.state = state;
    status.textContent = message;
  }

  function clearResults() {
    suggestionsList.replaceChildren();
    extracted.textContent = "";
    empty.hidden = true;
    review.hidden = true;
  }

  function validateRange() {
    pageStart.removeAttribute("aria-invalid");
    pageEnd.removeAttribute("aria-invalid");
    rangeError.textContent = "";
    const startText = pageStart.value.trim();
    const endText = pageEnd.value.trim();
    const start = /^\d{1,5}$/.test(startText) ? Number(startText) : NaN;
    const end = /^\d{1,5}$/.test(endText) ? Number(endText) : NaN;
    if (!Number.isInteger(start) || start < 1) {
      pageStart.setAttribute("aria-invalid", "true");
      rangeError.textContent = "Enter a first page number of 1 or higher.";
      pageStart.focus();
      return null;
    }
    if (!Number.isInteger(end) || end < 1) {
      pageEnd.setAttribute("aria-invalid", "true");
      rangeError.textContent = "Enter a last page number of 1 or higher.";
      pageEnd.focus();
      return null;
    }
    if (end < start) {
      pageEnd.setAttribute("aria-invalid", "true");
      rangeError.textContent = "Last page must be the same as or after the first page.";
      pageEnd.focus();
      return null;
    }
    if (end - start + 1 > MAX_PDF_PAGES) {
      pageEnd.setAttribute("aria-invalid", "true");
      rangeError.textContent = `Choose no more than ${MAX_PDF_PAGES} consecutive pages.`;
      pageEnd.focus();
      return null;
    }
    return { start, end };
  }

  function renderResults(pages) {
    const suggestions = collectSuggestions(pages, limits);
    suggestionsList.replaceChildren();
    suggestions.forEach(candidate => {
      const item = document.createElement("li");
      item.className = "datasheet-suggestion";
      const copy = document.createElement("div");
      const title = document.createElement("strong");
      title.textContent = `${candidate.label} · ${candidate.displayValue}`;
      const source = document.createElement("span");
      source.className = "sr-only";
      source.textContent = candidate.source;
      copy.append(title, source);
      const button = document.createElement("button");
      button.className = "secondary-button";
      button.type = "button";
      button.textContent = `Use ${candidate.displayValue}`;
      button.setAttribute("aria-label", `Use ${candidate.displayValue} for ${candidate.label}`);
      button.addEventListener("click", () => {
        const input = fields[candidate.key];
        if (!input) return;
        input.value = candidate.value;
        input.dispatchEvent(new Event("input", { bubbles: true }));
        setStatus(`${candidate.displayValue} was placed in ${candidate.label}. Review the value, then run a design pass.`, "success");
        input.focus();
      });
      const quote = document.createElement("blockquote");
      quote.textContent = `${candidate.source}: “${candidate.quote}”`;
      item.append(copy, button, quote);
      suggestionsList.appendChild(item);
    });

    const fullText = pages.map(page => `${page.label}\n${page.text}`).join("\n\n").slice(0, MAX_TOTAL_TEXT);
    extracted.textContent = fullText || "No readable text was found on the selected pages.";
    review.hidden = false;
    empty.hidden = suggestions.length > 0;
    if (!suggestions.length) {
      empty.textContent = fullText
        ? "Text was extracted, but no clear in-range electrical values matched the design fields. Review the source text below and enter values manually."
        : "No readable text was found. Try a sharper scan, another page range, or a higher-resolution source.";
    }
    return { suggestions, hasText: Boolean(fullText) };
  }

  async function runExtraction() {
    const file = fileInput.files?.[0];
    if (!file) {
      setStatus("Choose a PDF or image before starting.", "error");
      fileInput.focus();
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setStatus("This file is over 20 MB. Choose a smaller datasheet or image.", "error");
      fileInput.focus();
      return;
    }
    const kind = classifyFile(file);
    if (!kind) {
      setStatus("Choose a PDF, PNG, JPEG, or WebP file.", "error");
      fileInput.focus();
      return;
    }

    let pageRange = null;
    if (kind === "pdf") {
      pageRange = validateRange();
      if (!pageRange) {
        setStatus("Check the PDF page range, then try again.", "error");
        return;
      }
    }

    clearResults();
    setStatus("Preparing local extraction. Your file is not uploaded or saved.", "loading");
    form.setAttribute("aria-busy", "true");
    fileInput.disabled = true;
    pageStart.disabled = true;
    pageEnd.disabled = true;
    submitButton.disabled = true;
    submitButton.textContent = "Reading locally…";
    const pages = [];
    let pdfDocument = null;
    let worker = null;
    let ocrPages = 0;
    try {
      if (kind === "pdf") {
        setProgress(progressWrap, null, progressLabel, progress, "Opening PDF in this browser…");
        const module = await pdfJs();
        const bytes = new Uint8Array(await file.arrayBuffer());
        pdfDocument = await module.getDocument({ data: bytes }).promise;
        if (pageRange.end > pdfDocument.numPages) {
          pageEnd.setAttribute("aria-invalid", "true");
          rangeError.textContent = `This PDF has ${pdfDocument.numPages} page${pdfDocument.numPages === 1 ? "" : "s"}. Choose a range within that count.`;
          pageEnd.focus();
          setStatus("The selected page range is outside this PDF. Adjust the range and retry.", "error");
          return;
        }
        const total = pageRange.end - pageRange.start + 1;
        for (let index = 0; index < total; index += 1) {
          const pageNumber = pageRange.start + index;
          setProgress(progressWrap, index / total * 100, progressLabel, progress, `Reading page ${pageNumber} of ${pageRange.end}…`);
          const page = await pdfDocument.getPage(pageNumber);
          try {
            let text = pdfText(await page.getTextContent());
            let method = "PDF text";
            if (needsOcr(text)) {
              if (!worker) {
                worker = await makeOcrWorker(message => {
                  const fraction = Number.isFinite(message?.progress) ? Math.max(0, Math.min(1, message.progress)) : 0;
                  const activeProgress = ((index + fraction) / total) * 100;
                  const detail = message?.status ? ` · ${message.status}` : "";
                  setProgress(progressWrap, activeProgress, progressLabel, progress, `Loading local OCR · page ${pageNumber} of ${pageRange.end}${detail}`);
                });
                await worker.setParameters({ tessedit_pageseg_mode: "6", preserve_interword_spaces: "1" });
              }
              let canvas = null;
              try {
                canvas = await renderPdfPage(page);
                const recognized = await worker.recognize(canvas);
                text = String(recognized.data.text || "").trim().slice(0, MAX_PAGE_TEXT);
                method = "OCR";
                ocrPages += 1;
              } finally {
                if (canvas) {
                  canvas.width = 0;
                  canvas.height = 0;
                }
              }
            }
            pages.push({ label: `Page ${pageNumber} · ${method}`, text });
          } finally {
            page.cleanup();
          }
          setProgress(progressWrap, (index + 1) / total * 100, progressLabel, progress, `Processed page ${pageNumber} of ${pageRange.end}`);
        }
      } else {
        setProgress(progressWrap, null, progressLabel, progress, "Loading the local English OCR model…");
        worker = await makeOcrWorker(message => {
          const fraction = Number.isFinite(message?.progress) ? Math.max(0, Math.min(1, message.progress)) : 0;
          const detail = message?.status ? ` · ${message.status}` : "";
          setProgress(progressWrap, fraction * 100, progressLabel, progress, `Recognizing image text${detail}`);
        });
        await worker.setParameters({ tessedit_pageseg_mode: "6", preserve_interword_spaces: "1" });
        setProgress(progressWrap, 20, progressLabel, progress, "Preparing image for local recognition…");
        let canvas = null;
        try {
          canvas = await imageCanvas(file);
          const recognized = await worker.recognize(canvas);
          pages.push({ label: "Image · OCR", text: String(recognized.data.text || "").trim().slice(0, MAX_PAGE_TEXT) });
          ocrPages = 1;
        } finally {
          if (canvas) {
            canvas.width = 0;
            canvas.height = 0;
          }
        }
        setProgress(progressWrap, 100, progressLabel, progress, "Image recognition complete");
      }

      const result = renderResults(pages);
      if (!result.hasText) {
        setStatus("No readable text was found. Try a sharper scan or another page range.", "error");
      } else {
        const pageCount = pages.length;
        const ocrNote = ocrPages ? ` OCR ran on ${ocrPages} page${ocrPages === 1 ? "" : "s"}.` : " Selectable PDF text was used without OCR.";
        setStatus(`Read ${pageCount} page${pageCount === 1 ? "" : "s"} from ${file.name}.${ocrNote} Choose a suggestion to place it in a field; nothing is applied automatically.`, "success");
      }
      setProgress(progressWrap, 100, progressLabel, progress, "Extraction complete");
    } catch {
      setStatus("Could not read this file. Check that it opens normally, then try again with a clearer or smaller source.", "error");
    } finally {
      if (worker) {
        try { await worker.terminate(); } catch { /* Best-effort worker cleanup. */ }
      }
      if (pdfDocument) {
        try { await pdfDocument.destroy(); } catch { /* Best-effort PDF cleanup. */ }
      }
      form.removeAttribute("aria-busy");
      fileInput.disabled = false;
      pageStart.disabled = false;
      pageEnd.disabled = false;
      submitButton.disabled = false;
      submitButton.textContent = "Read datasheet locally";
      if (status.dataset.state === "error") progressWrap.hidden = true;
    }
  }

  fileInput.addEventListener("change", () => {
    clearResults();
    rangeError.textContent = "";
    pageStart.removeAttribute("aria-invalid");
    pageEnd.removeAttribute("aria-invalid");
    const file = fileInput.files?.[0];
    const kind = file ? classifyFile(file) : "";
    rangePanel.hidden = kind !== "pdf";
    if (kind === "pdf") {
      pageStart.value = "1";
      pageEnd.value = "1";
      setStatus(`${file.name} is ready. Choose up to ${MAX_PDF_PAGES} consecutive pages, then read it locally.`);
    } else if (kind === "image") {
      setStatus(`${file.name} is ready for local image recognition.`);
    } else if (file) {
      setStatus("This file type is not supported. Choose a PDF, PNG, JPEG, or WebP file.", "error");
    } else {
      setStatus("Choose a PDF or image before starting.");
    }
  });

  [pageStart, pageEnd].forEach(input => input.addEventListener("input", () => {
    input.removeAttribute("aria-invalid");
    rangeError.textContent = "";
  }));

  form.addEventListener("submit", event => {
    event.preventDefault();
    void runExtraction();
  });

  clearButton.addEventListener("click", () => {
    fileInput.value = "";
    rangePanel.hidden = true;
    pageStart.value = "1";
    pageEnd.value = "1";
    pageStart.removeAttribute("aria-invalid");
    pageEnd.removeAttribute("aria-invalid");
    rangeError.textContent = "";
    progressWrap.hidden = true;
    clearResults();
    setStatus("Extraction cleared. Choose a PDF or image to start again.");
    fileInput.focus();
  });
}
