# Numi Electrical Design Workbench

Numi is an offline-first workbench for sizing and checking a simple LED current-limiter circuit. It combines bounded calculations, manual bench records, build notes, local datasheet reading, and a first-order transient solver in one browser workspace.

## Run

Use **Run** in FreeMilk, or serve this folder with any static-file server. No build step, package installation, account, API key, backend, or connected AI model is required. Keep the `vendor/` directory beside `index.html`; the PDF and OCR modules load from those local files when needed.

## Workbench features

- Calculate an E24 series resistor and estimate nominal and entered worst-case current and power corners.
- Run local design checks, record manual meter readings, and compare a bench run with the current design.
- Review a perspective assembly illustration, bill of materials, and exportable Markdown build package.
- Estimate a loaded voltage divider: output voltage and corner range, source and load current, Thevenin resistance, and resistor heating.
- Solve the step, square-wave, or sine response of an RC network with a parallel load, plot voltage and current, and export the waveform as CSV.
- Build any network up to 8 nodes from resistors, capacitors, inductors, sources, and diode/LED models: solve the operating point, the startup transient, or a log frequency sweep, read element voltages, currents, and power, copy the netlist, and export waveforms or sweeps as CSV.
- Send a finished LED design straight to the lab, which solves the real diode junction instead of assuming a fixed forward drop.
- Keep multiple project drafts in this browser. Project inputs and bench records use browser storage and are not synced.
- Ask the deterministic local copilot about the current circuit. It is a rules-based helper, not a connected AI model.

## Transient simulation

Enter the drive amplitude and waveform, the series resistor R1, the capacitor C1, and an optional load resistor R2. The section solves the single capacitive node exactly, not by time stepping:

- R1 charges C1 with time constant τ = C1 · (R1 ∥ R2), and the −3 dB corner is 1 / (2π R1 C1) for the unloaded case.
- A step runs for eight time constants, so the window always covers the settling region. Square and sine drives run for three periods.
- The plot shows the output voltage on the left axis and the source current on the right axis. Both axes switch to a symmetric range when a waveform goes negative, the fill and dashed line mark zero, and changed inputs dim the plot until the next run.
- Results report τ, the corner, the steady-state or AC output level, the 10–90% rise time, peak source and capacitor current, charge moved through the source, and the energy stored at the end of the window. The caption below the plot states the run window and drive, and the waveform downloads as CSV.

Drive and network limits are 0.1–24 V, 1 Ω to 10 MΩ for each resistor, 1 pF to 10 mF for C1, and 0.1 Hz to 1 MHz for square and sine drives. The model uses an ideal source and tolerance-free passives; it does not model source impedance, capacitor ESR or ESL, temperature, or layout parasitics. Enter Ω values with k and M suffixes or `Ω`/`ohm`; capacitance accepts p, n, u, and m with an optional `F`; frequency accepts k, M, and an optional `Hz`.

## Circuit lab

The lab generalizes the guided tools into one solver: add up to 24 parts between nodes 0–8, where node 0 is ground. It solves the network with modified nodal analysis, so the answer is the circuit you drew rather than a closed-form formula for one topology.

Diodes and LEDs are Shockley junctions, `I = Is·(exp((V − I·Rs)/(n·Vt)) − 1)`, with `Vt = 25.85 mV` at 300 K. Each model is calibrated so it reaches its stated forward voltage at 20 mA: red 1.8 V, yellow 2.0 V, green 2.1 V, blue and white 3.2 V, or a silicon signal diode at 0.65 V. The solver linearizes every junction and iterates with Newton, limited to 0.2 V per step, so 5 V into 120 Ω and a blue LED lands at about 3.13 V and 15.6 mA rather than a guessed 10.7 mA.

- **Operating point**: capacitors are open and inductors are shorts. The tables report node voltages, then each element's voltage, final current, and power; a source with negative power delivers energy, and a diode's voltage is its real forward drop at that current. A node that reaches ground only through a capacitor has no operating point, and the lab reports that instead of printing a number.
- **Startup transient**: every source steps from zero at t = 0, capacitors begin uncharged, and inductors begin at zero current. The run uses backward Euler over the window and step count you enter, with Newton on the junctions at every step, so a diode with a bypass capacitor shows its real inrush. It is stable for any network, and 400 steps with a diode solve in about 50 ms. The method damps peaks slightly, so raise the step count when a peak matters.
- **AC sweep**: 61 log-spaced points between two frequencies you enter (default 10 Hz to 1 MHz), solved with complex modified nodal analysis where a capacitor is `jωC` and an inductor is `−j/ωL`. The plot shows magnitude in dB on the left and phase in degrees on the right, marks the peak, and the cells report the low-frequency gain, peak gain, peak frequency, and phase at the start. Every diode is linearized at its operating point, so an LED driver reports a small-signal gain rather than a large-signal step. A divider returns exactly −3.52 dB for 10 kΩ over 20 kΩ, an RC at 1 kΩ and 1 µF crosses −3 dB near 159 Hz, and a 10 Ω, 1 mH, 1 µF series network peaks at +10 dB near 5 kHz.
- **Probed node**: choose a node to plot, with final value, peak, overshoot, and 10–90% rise for the transient. The transient exports every node as CSV, the sweep exports frequency, magnitude, and phase, and the netlist copies as `V1 1 0 DC 5` style lines.
- Presets load an LED current limiter, an LED with a bypass capacitor, an RC low-pass, a loaded divider, a series RLC ring, or a current-driven node.
- **Add LED** drops a calibrated LED into the network, and **Solve in circuit lab** in the design section sends the selected resistor and the closest LED model straight to the solver.

The lab accepts the same engineering suffixes as the other tools, keeps its network in this browser, and does not model nonlinear parts, temperature, source impedance, or parasitics.

## Checks

Both solvers are plain ES modules, so their math runs in Node without a browser, and the lab's interface is driven through a small fake DOM:

```sh
node --test tests/transient-sim.test.mjs tests/circuit-lab.test.mjs tests/lab-ui.test.mjs
```

The transient tests pin the textbook values: a 1 ms time constant and 159 Hz corner for 1 kΩ and 1 µF, the 2.20 ms rise and 4.61 ms settling times, 5 µC of charge, 12.5 µJ stored, the loaded divider ratio, the analytic sine amplitude and lag, and the rejection of unusable networks. The lab tests cover a divider operating point, a current-driven node, capacitor charging, inductor ramping, RLC overshoot, LED current between 13 and 18 mA at 5 V and 120 Ω, a reverse-biased junction leaking under a microamp, agreement between the nonlinear transient and the operating point, model selection, an RC sweep through −3 dB at its corner and −56 dB a decade and a half later, the exact divider gain, RLC resonance within 8% at +10 dB, an LED linearized at its bias, and rejection of unusable sweeps.

The interface test builds the lab with the markup from `index.html`, a fake DOM, and storage, then drives the real buttons: it loads the divider preset, sweeps it to −3.5 dB, moves the probe to node 1, solves the 5 V transient, loads the LED preset and reads its −18.7 dB small-signal gain, exports CSV, adds an LED and checks what reached storage, reports a bad window, and clears and rebuilds the network. A broken element id or a throw inside a handler fails it.

## Datasheet reader

Choose a PDF or PNG, JPEG, or WebP image up to 20 MB. PDFs can be limited to a range of up to eight consecutive pages. Numi reads selectable PDF text directly and runs the bundled English OCR model on scanned pages or images. Extraction runs in the browser; files and extracted text are not uploaded or saved.

Review each suggestion with its page and source line. Choosing **Use** places a value in the related design field but does not run the design pass; review the field and run the pass yourself. Suggestions use explicit units and the workbench's input limits, so some datasheet formats may require manual entry from the extracted text.

The OCR engine is Tesseract.js with the English `tessdata_fast` model; PDF text and rendering use Mozilla PDF.js. Their license and notice files are included under `vendor/ocr/` and `vendor/pdfjs/`.

## Engineering limits

The LED calculator covers a single LED and series resistor; it does not model LED I–V curves, temperature, startup transients, layout parasitics, or manufacturer derating curves. The divider and transient tools model ideal passives only. None of these tools certifies a design: verify component limits against their datasheets and validate the assembled circuit on a current-limited, low-voltage bench supply. This workbench is not for mains circuits.
