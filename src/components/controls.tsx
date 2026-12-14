"use client";

import { CircleHelp, RotateCcw } from "lucide-react";
import { num, pct } from "@/valuation/format";
import { solveLabels } from "@/valuation/analysis";
import type { Assumptions, Overlay, SolveMode } from "@/valuation/schema";

export function Range({
  label,
  value,
  min,
  max,
  step,
  set,
  hint,
  unit = "%",
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  set: (value: number) => void;
  hint?: string;
  unit?: "%" | "×" | "cr" | "";
}) {
  const fraction = Math.max(
    0,
    Math.min(100, ((value - min) / (max - min)) * 100),
  );
  return (
    <label className="range-field">
      <span className="range-label">
        <span>
          {label}
          {hint && <CircleHelp size={12} aria-label={hint} />}
        </span>
        <span className="numeric">
          {unit === "%"
            ? pct(value, 2)
            : num(value, 2) + (unit ? " " + unit : "")}
        </span>
      </span>
      <input
        aria-label={label}
        title={hint}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ "--range": fraction + "%" } as React.CSSProperties}
        onChange={(event) => set(event.currentTarget.valueAsNumber)}
      />
    </label>
  );
}

export function Numeric({
  label,
  value,
  onChange,
  step = "any",
  min,
  max,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  step?: string | number;
  min?: number;
  max?: number;
}) {
  return (
    <label className="number-field">
      <span>{label}</span>
      <input
        type="number"
        step={step}
        min={min}
        max={max}
        value={Number.isNaN(value) ? "" : value}
        onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
      />
    </label>
  );
}

export function AssumptionPanel({
  a,
  set,
  solveFor,
  setSolve,
  reset,
}: {
  a: Assumptions;
  set: (a: Assumptions) => void;
  solveFor: SolveMode;
  setSolve: (mode: SolveMode) => void;
  reset: () => void;
}) {
  const update = <K extends keyof Assumptions>(key: K, value: Assumptions[K]) =>
    set({ ...a, [key]: value });
  const years = (n: number) =>
    set({
      ...a,
      years: n,
      stageOneYears: Number.isFinite(n)
        ? Math.min(a.stageOneYears, Math.max(1, n - 1))
        : a.stageOneYears,
    });
  return (
    <aside className="assumptions" id="assumptions" aria-label="Assumptions">
      <div className="panel-heading">
        <div>
          <span className="eyebrow">Model configuration</span>
          <h2>Assumptions</h2>
        </div>
        <button
          className="icon-button"
          type="button"
          title="Reset assumptions"
          aria-label="Reset assumptions"
          onClick={reset}
        >
          <RotateCcw size={16} />
        </button>
      </div>
      <label className="select-field">
        <span>Solve for</span>
        <select
          value={solveFor}
          onChange={(e) => setSolve(e.currentTarget.value as SolveMode)}
        >
          {Object.entries(solveLabels).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <div className="group">
        <span className="eyebrow">Forecast period</span>
        <div className="horizon">
          <button
            className={a.years === 5 ? "selected" : ""}
            aria-pressed={a.years === 5}
            onClick={() => years(5)}
          >
            5Y
          </button>
          <button
            className={a.years === 10 ? "selected" : ""}
            aria-pressed={a.years === 10}
            onClick={() => years(10)}
          >
            10Y
          </button>
          <Numeric
            label="Years"
            value={a.years}
            step={1}
            min={3}
            max={25}
            onChange={years}
          />
        </div>
        <Range
          label="Stage-one years"
          unit=""
          value={a.stageOneYears}
          min={1}
          max={Number.isFinite(a.years) ? Math.max(2, a.years - 1) : 24}
          step={1}
          set={(n) => update("stageOneYears", n)}
        />
        <Range
          label="Thesis revenue growth"
          value={a.growth}
          min={-0.6}
          max={1.5}
          step={0.0025}
          set={(n) => update("growth", n)}
        />
        <Range
          label="Stage-one EBIT margin"
          value={a.margin}
          min={-0.5}
          max={0.8}
          step={0.0025}
          set={(n) => update("margin", n)}
        />
        <Range
          label="Tax rate"
          value={a.tax}
          min={0}
          max={0.65}
          step={0.0025}
          set={(n) => update("tax", n)}
        />
      </div>
      <div className="group">
        <span className="eyebrow">Cost of capital & terminal</span>
        <Range
          label="WACC"
          value={a.wacc}
          min={0.025}
          max={0.45}
          step={0.0025}
          set={(n) => update("wacc", n)}
        />
        <Range
          label="Terminal growth"
          value={a.terminalGrowth}
          min={0}
          max={0.12}
          step={0.0025}
          set={(n) => update("terminalGrowth", n)}
        />
        <Range
          label="Terminal EBIT margin"
          value={a.terminalMargin}
          min={0}
          max={0.8}
          step={0.0025}
          set={(n) => update("terminalMargin", n)}
        />
        <Range
          label="Terminal ROIC"
          value={a.terminalRoic}
          min={0.01}
          max={1}
          step={0.0025}
          set={(n) => update("terminalRoic", n)}
        />
      </div>
      <div className="group">
        <span className="eyebrow">Capital efficiency</span>
        <Range
          label="Sales / capital"
          value={a.salesToCapital}
          min={0.15}
          max={20}
          step={0.05}
          unit="×"
          set={(n) => update("salesToCapital", n)}
        />
        <Range
          label="Working capital share"
          value={a.workingCapitalShare}
          min={0}
          max={1}
          step={0.01}
          set={(n) => update("workingCapitalShare", n)}
        />
        <Range
          label="Incremental SBC / sales"
          hint="Change to the SBC expense already included in the operating margin. Negative values reduce that expense."
          value={a.sbcDelta}
          min={-0.05}
          max={0.1}
          step={0.001}
          set={(n) => update("sbcDelta", n)}
        />
        <Range
          label="Net share dilution"
          value={a.dilution}
          min={-0.05}
          max={0.15}
          step={0.001}
          set={(n) => update("dilution", n)}
        />
        <label className="toggle">
          <input
            type="checkbox"
            checked={a.midYear}
            onChange={(e) => update("midYear", e.currentTarget.checked)}
          />
          <span>Mid-year discounting</span>
        </label>
      </div>
    </aside>
  );
}

export function OverlayControls({
  overlay,
  set,
  years,
}: {
  overlay: Overlay;
  set: (overlay: Overlay) => void;
  years: number;
}) {
  return (
    <div className="overlay-fields">
      <Range
        label="Event probability"
        value={overlay.probability}
        min={0}
        max={1}
        step={0.01}
        set={(n) => set({ ...overlay, probability: n })}
      />
      {overlay.kind === "tender" ? (
        <div className="two-col">
          <Numeric
            label="Shares retired"
            value={overlay.sharesRetired}
            min={0}
            step={1}
            onChange={(n) => set({ ...overlay, sharesRetired: n })}
          />
          <Numeric
            label="Tender price (INR)"
            value={overlay.tenderPrice}
            min={0}
            onChange={(n) => set({ ...overlay, tenderPrice: n })}
          />
        </div>
      ) : (
        <>
          <div className="two-col">
            <Numeric
              label="Start year"
              value={overlay.start}
              min={1}
              max={years}
              step={1}
              onChange={(n) => set({ ...overlay, start: n })}
            />
            <Numeric
              label="Duration (years)"
              value={overlay.duration}
              min={1}
              max={years}
              step={1}
              onChange={(n) => set({ ...overlay, duration: n })}
            />
          </div>
          <div className="two-col">
            <Range
              label="Incremental growth"
              value={overlay.growthDelta}
              min={-0.25}
              max={0.25}
              step={0.0025}
              set={(n) => set({ ...overlay, growthDelta: n })}
            />
            <Range
              label="Incremental EBIT margin"
              value={overlay.marginDelta}
              min={-0.25}
              max={0.25}
              step={0.0025}
              set={(n) => set({ ...overlay, marginDelta: n })}
            />
            <Numeric
              label="Annual incremental sales (INR cr)"
              value={overlay.incrementalRevenue}
              min={0}
              onChange={(n) => set({ ...overlay, incrementalRevenue: n })}
            />
            <Numeric
              label="Incremental sales EBIT margin (%)"
              value={overlay.incrementalMargin * 100}
              min={-50}
              max={80}
              onChange={(n) => set({ ...overlay, incrementalMargin: n / 100 })}
            />
            <Numeric
              label="Annual incremental investment (INR cr)"
              value={overlay.annualInvestment}
              min={0}
              onChange={(n) => set({ ...overlay, annualInvestment: n })}
            />
            <Numeric
              label="One-time investment (INR cr)"
              value={overlay.oneTimeInvestment}
              min={0}
              onChange={(n) => set({ ...overlay, oneTimeInvestment: n })}
            />
          </div>
        </>
      )}
    </div>
  );
}
