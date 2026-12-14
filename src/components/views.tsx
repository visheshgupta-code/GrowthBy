"use client";

import { useMemo, useState } from "react";
import { ArrowRight, ExternalLink, Plus, Trash2 } from "lucide-react";
import type { Case } from "@/data/contracts";
import {
  sensitivity,
  simulate,
  scenarios,
  tornado,
  type Scenario,
  type analyse,
} from "@/valuation/analysis";
import { dateLabel, num, pct, rupee, signedPct } from "@/valuation/format";
import { operatingOverlay, type Input, type Overlay } from "@/valuation/schema";
import { invert } from "@/valuation/solver";
import { Distribution, ForecastChart } from "./chart";
import { OverlayControls, Range } from "./controls";

export function Overview({
  snapshot,
  input,
  result,
  notes,
}: {
  snapshot: Case;
  input: Input;
  result: ReturnType<typeof analyse>;
  notes: string[];
}) {
  const thesis = result.thesis.base;
  return (
    <>
      <ForecastChart
        analysis={result}
        historical={snapshot.historical}
        symbol={input.company.symbol}
      />
      <div className="analysis-columns">
        <section className="band split-section">
          <div className="section-heading">
            <div>
              <span className="eyebrow">Model attribution</span>
              <h2>Valuation bridge</h2>
            </div>
            <span className="micro">INR / share</span>
          </div>
          <dl className="bridge">
            {[
              ["PV of forecast FCFF", thesis.explicitPerShare],
              ["PV of terminal value", thesis.terminalPerShare],
              ["Net equity bridge", thesis.bridgePerShare],
              ["Weighted event branch", result.thesis.weighted],
              ["Thesis fair value", result.thesis.expectedPrice],
            ].map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{rupee(value as number)}</dd>
              </div>
            ))}
          </dl>
        </section>
        <section className="band split-section">
          <div className="section-heading">
            <div>
              <span className="eyebrow">Research commentary</span>
              <h2>Market read-through</h2>
            </div>
          </div>
          <ul className="insight-list">
            {notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </section>
      </div>
      <details className="band diagnostics">
        <summary>Solver diagnostics</summary>
        <dl className="detail-grid">
          <div>
            <dt>Status</dt>
            <dd>{result.solution.status}</dd>
          </div>
          <div>
            <dt>Roots in tested range</dt>
            <dd>
              {result.solution.roots.map((x) => num(x, 7)).join(", ") || "None"}
            </dd>
          </div>
          <div>
            <dt>Newton / bisection steps</dt>
            <dd>
              {result.solution.newtonSteps} / {result.solution.bisectionSteps}
            </dd>
          </div>
          <div>
            <dt>Price residual</dt>
            <dd>{rupee(result.solution.residual, 7)}</dd>
          </div>
        </dl>
      </details>
    </>
  );
}

type HeatMode =
  "value" | "impliedGrowth" | "terminalShare" | "upside" | "equity";
export function SensitivityView({ input }: { input: Input }) {
  const matrix = useMemo(() => sensitivity(input), [input]);
  const risks = useMemo(() => tornado(input), [input]);
  const [mode, setMode] = useState<HeatMode>("value");
  const figure = (x: number | null) =>
    mode === "value" ? rupee(x, 0) : mode === "equity" ? num(x, 0) : pct(x);
  const magnitude = Math.max(
    1,
    ...risks.map((r) => Math.max(r.price - r.low, r.high - r.price)),
  );
  return (
    <>
      <section className="band">
        <div className="section-heading">
          <div>
            <span className="eyebrow">Two-factor stress</span>
            <h2>WACC × operating margin</h2>
          </div>
          <label className="inline-select">
            <span className="sr-only">Sensitivity metric</span>
            <select
              value={mode}
              onChange={(e) => setMode(e.currentTarget.value as HeatMode)}
            >
              <option value="value">Intrinsic value / share</option>
              <option value="impliedGrowth">Implied stage-one growth</option>
              <option value="upside">Upside / downside</option>
              <option value="terminalShare">Baseline terminal weight</option>
              <option value="equity">Baseline equity (INR cr)</option>
            </select>
          </label>
        </div>
        <div className="scroll-table">
          <table className="heatmap">
            <thead>
              <tr>
                <th scope="col">WACC / EBIT</th>
                {matrix.margins.map((m) => (
                  <th key={m} scope="col">
                    {pct(m)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {matrix.rows.map((row, i) => (
                <tr key={matrix.wacc[i]}>
                  <th scope="row">{pct(matrix.wacc[i])}</th>
                  {row.map((cell, j) => (
                    <td
                      key={j}
                      data-tone={cell.upside >= 0 ? "up" : "down"}
                      style={
                        {
                          "--heat":
                            Math.min(34, 5 + Math.abs(cell.upside) * 35) + "%",
                        } as React.CSSProperties
                      }
                    >
                      {figure(cell[mode])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="chart-note">
          Cell colour: thesis upside or downside versus the reference price.
          Blank values indicate no unique root or a non-positive EV.
        </p>
      </section>
      <section className="band">
        <div className="section-heading">
          <div>
            <span className="eyebrow">One-factor stress</span>
            <h2>Valuation drivers</h2>
          </div>
          <span className="micro">INR / share</span>
        </div>
        <div className="tornado">
          {risks.map((r) => (
            <div className="tornado-row" key={r.label}>
              <span>
                {r.label}
                {r.truncated ? "*" : ""}
              </span>
              <span className="numeric">{rupee(r.low, 0)}</span>
              <div className="tornado-track">
                <i
                  className="tornado-low"
                  style={{ width: ((r.price - r.low) / magnitude) * 50 + "%" }}
                />
                <i
                  className="tornado-high"
                  style={{ width: ((r.high - r.price) / magnitude) * 50 + "%" }}
                />
              </div>
              <span className="numeric">{rupee(r.high, 0)}</span>
            </div>
          ))}
        </div>
        <p className="chart-note">
          * One side of the stress exceeds the model bounds.
        </p>
      </section>
    </>
  );
}

export function ScenariosView({
  input,
  cases,
  edit,
}: {
  input: Input;
  cases: Scenario[];
  edit: (cases: Scenario[]) => void;
}) {
  const r = scenarios(input, cases);
  const [config, set] = useState({
    seed: 3517,
    draws: 1500,
    growth: 0.045,
    margin: 0.03,
    wacc: 0.0125,
    correlation: 0.35,
  });
  const simulated = useMemo(() => simulate(input, config), [input, config]);
  const update = (
    i: number,
    key: "growth" | "margin" | "wacc" | "weight",
    value: number,
  ) => {
    if (!Number.isFinite(value)) return;
    const bounded =
      key === "weight"
        ? Math.max(0, Math.min(100, value))
        : Math.max(-50, Math.min(50, value)) / 100;
    edit(
      cases.map((scenario, index) =>
        index === i ? { ...scenario, [key]: bounded } : scenario,
      ),
    );
  };
  return (
    <>
      <section className="band">
        <div className="section-heading">
          <div>
            <span className="eyebrow">Thesis scenarios</span>
            <h2>Bear / base / bull</h2>
          </div>
          <span className="pill">Weighted {rupee(r.expected)}</span>
        </div>
        <div className="scroll-table">
          <table className="scenario-table">
            <thead>
              <tr>
                {[
                  "Scenario",
                  "Δ Growth (pp)",
                  "Δ Margin (pp)",
                  "Δ WACC (pp)",
                  "Weight",
                  "Value / share",
                  "Upside",
                ].map((item) => (
                  <th scope="col" key={item}>
                    {item}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {r.rows.map((row, i) => (
                <tr key={row.label}>
                  <th scope="row">{row.label}</th>
                  {(["growth", "margin", "wacc", "weight"] as const).map(
                    (key) => (
                      <td key={key}>
                        <input
                          type="number"
                          aria-label={row.label + " " + key}
                          step={key === "weight" ? 1 : 0.25}
                          value={
                            Math.round(
                              row[key] * (key === "weight" ? 1 : 100) * 100,
                            ) / 100
                          }
                          onChange={(e) =>
                            update(i, key, e.currentTarget.valueAsNumber)
                          }
                        />
                      </td>
                    ),
                  )}
                  <td>{rupee(row.value)}</td>
                  <td className={row.upside >= 0 ? "positive" : "negative"}>
                    {signedPct(row.upside)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="chart-note">
          {r.total > 0
            ? "Weights are normalised by their sum (" +
              num(r.total) +
              "). Stress inputs stop at model bounds."
            : "Supply at least one positive weight to calculate a weighted value."}
        </p>
      </section>
      <section className="band">
        <div className="section-heading">
          <div>
            <span className="eyebrow">Monte Carlo</span>
            <h2>Valuation distribution</h2>
          </div>
          <span className="pill">{num(simulated.draws, 0)} draws</span>
        </div>
        <div className="sim-summary">
          {[
            ["P05", rupee(simulated.p05)],
            ["Median", rupee(simulated.p50)],
            ["P95", rupee(simulated.p95)],
            ["Below reference", pct(simulated.downsideProbability)],
          ].map(([k, v]) => (
            <div key={k}>
              <span>{k}</span>
              <strong>{v}</strong>
            </div>
          ))}
        </div>
        <Distribution result={simulated} reference={input.company.price} />
        <div className="simulation-fields">
          <Range
            label="Growth volatility"
            value={config.growth}
            min={0}
            max={0.2}
            step={0.0025}
            set={(n) => set({ ...config, growth: n })}
          />
          <Range
            label="Margin volatility"
            value={config.margin}
            min={0}
            max={0.2}
            step={0.0025}
            set={(n) => set({ ...config, margin: n })}
          />
          <Range
            label="WACC volatility"
            value={config.wacc}
            min={0}
            max={0.08}
            step={0.0025}
            set={(n) => set({ ...config, wacc: n })}
          />
          <Range
            label="Growth–margin correlation"
            unit=""
            value={config.correlation}
            min={-1}
            max={1}
            step={0.05}
            set={(n) => set({ ...config, correlation: n })}
          />
        </div>
        <p className="chart-note">
          Model-conditioned distribution. Seed {config.seed};{" "}
          {simulated.bounded} draws touched input bounds.
        </p>
      </section>
    </>
  );
}

export function EvidenceView({
  snapshot,
  overlay,
  set,
  years,
  result,
  peer,
  input,
}: {
  snapshot: Case;
  overlay: Overlay | null;
  set: (o: Overlay | null) => void;
  years: number;
  result: ReturnType<typeof analyse> | null;
  peer?: Case;
  input: Input | null;
}) {
  return (
    <>
      {peer && input && result && (
        <ReplayComparison
          snapshot={snapshot}
          peer={peer}
          input={input}
          result={result}
        />
      )}
      <section className="band">
        <div className="section-heading">
          <div>
            <span className="eyebrow">Point-in-time record</span>
            <h2>Evidence timeline</h2>
          </div>
          <span className="pill">
            {dateLabel(snapshot.company.asOf)} cutoff
          </span>
        </div>
        {snapshot.evidence.length ? (
          <ol className="timeline">
            {[...snapshot.evidence]
              .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
              .map((item) => (
                <li key={item.id}>
                  <div className="timeline-meta">
                    <time dateTime={item.at}>{dateLabel(item.at)}</time>
                    <span className="pill">{item.category}</span>
                  </div>
                  <h3>{item.title}</h3>
                  <p>{item.fact}</p>
                  <p className="muted">{item.treatment}</p>
                  <div className="inline-actions">
                    {item.url && (
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noreferrer"
                        className="button small"
                      >
                        Filing <ExternalLink size={13} />
                      </a>
                    )}
                    {item.overlay && (
                      <button
                        className="button small"
                        onClick={() => set(item.overlay!)}
                      >
                        {overlay?.id === item.id
                          ? "Reset branch"
                          : "Model branch"}{" "}
                        <ArrowRight size={13} />
                      </button>
                    )}
                  </div>
                </li>
              ))}
          </ol>
        ) : (
          <p className="empty">No evidence records in this snapshot.</p>
        )}
      </section>
      <section className="band">
        <div className="section-heading">
          <div>
            <span className="eyebrow">Analyst hypothesis</span>
            <h2>{overlay ? overlay.label : "Conditional event branch"}</h2>
          </div>
          {overlay ? (
            <button
              className="icon-button"
              title="Remove branch"
              aria-label="Remove branch"
              onClick={() => set(null)}
            >
              <Trash2 size={16} />
            </button>
          ) : (
            <button
              className="button small"
              onClick={() => set(operatingOverlay())}
            >
              <Plus size={15} /> Add operating branch
            </button>
          )}
        </div>
        {overlay && (
          <>
            <OverlayControls overlay={overlay} set={set} years={years} />
            {result && (
              <p className="chart-note">
                Conditional value: {rupee(result.thesis.event?.valuePerShare)}{" "}
                <span>·</span> Weighted contribution:{" "}
                {rupee(result.thesis.weighted)}
              </p>
            )}
          </>
        )}
      </section>
    </>
  );
}

function ReplayComparison({
  snapshot,
  peer,
  input,
  result,
}: {
  snapshot: Case;
  peer: Case;
  input: Input;
  result: ReturnType<typeof analyse>;
}) {
  const peerInput = useMemo(
    () => ({ ...input, company: peer.company, overlay: null }),
    [input, peer],
  );
  const priceOnly = useMemo(() => invert(peerInput), [peerInput]);
  const label = (value: number | null) =>
    input.solveFor === "salesToCapital" && value !== null
      ? num(value, 3) + "×"
      : pct(value, 2);
  const [pre, post] = snapshot.id.endsWith("-pre")
    ? ([
        [snapshot, result.baselineSolution],
        [peer, priceOnly],
      ] as const)
    : ([
        [peer, priceOnly],
        [snapshot, result.baselineSolution],
      ] as const);
  const conditional =
    input.overlay && result.thesis.event ? label(result.solution.value) : "–";
  return (
    <section className="band">
      <div className="section-heading">
        <div>
          <span className="eyebrow">Frozen session comparison</span>
          <h2>Event replay</h2>
        </div>
        <span className="micro">Matched assumptions</span>
      </div>
      <div className="scroll-table">
        <table>
          <thead>
            <tr>
              <th scope="col">Session</th>
              <th scope="col">NSE close</th>
              <th scope="col">Baseline implied</th>
              <th scope="col">With active branch</th>
            </tr>
          </thead>
          <tbody>
            {[pre, post].map(([item, solution]) => (
              <tr key={item.id}>
                <th scope="row">{dateLabel(item.company.asOf)}</th>
                <td>{rupee(item.company.price)}</td>
                <td>{label(solution.value)}</td>
                <td>{item.id === snapshot.id ? conditional : "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="chart-note">
        Observed price move:{" "}
        {signedPct(post[0].company.price / pre[0].company.price - 1)}. This
        comparison does not attribute the move to the disclosure.
      </p>
    </section>
  );
}

export function FinancialsView({
  snapshot,
  result,
}: {
  snapshot: Case;
  result: ReturnType<typeof analyse>;
}) {
  const [branch, setBranch] = useState("thesis");
  const forecast =
    branch === "implied"
      ? (result.priced?.base ?? result.thesis.base)
      : branch === "event"
        ? (result.thesis.event ?? result.thesis.base)
        : result.thesis.base;
  return (
    <>
      <section className="band">
        <div className="section-heading">
          <div>
            <span className="eyebrow">As-filed statements</span>
            <h2>Historical financials</h2>
          </div>
          <span className="micro">INR crore</span>
        </div>
        {snapshot.historical.length > 0 ? (
          <div className="scroll-table">
            <table>
              <thead>
                <tr>
                  {[
                    "Period",
                    "Revenue",
                    "EBIT",
                    "Margin",
                    "D&A",
                    "Operating CF",
                    "Capex",
                    "Cash",
                    "Equity",
                    "Net income",
                    "Source",
                  ].map((t) => (
                    <th scope="col" key={t}>
                      {t}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {snapshot.historical.map((row) => (
                  <tr key={row.period}>
                    <th scope="row">{row.period}</th>
                    <td>{num(row.revenue, 0)}</td>
                    <td>{num(row.ebit, 0)}</td>
                    <td>{pct(row.ebit / row.revenue)}</td>
                    <td>{num(row.da, 0)}</td>
                    <td>{num(row.operatingCash, 0)}</td>
                    <td>{num(row.capex, 0)}</td>
                    <td>{num(row.cash, 0)}</td>
                    <td>{num(row.equity, 0)}</td>
                    <td>{num(row.netIncome, 0)}</td>
                    <td>
                      {row.url ? (
                        <a
                          href={row.url}
                          aria-label={row.period + " filing"}
                          rel="noreferrer"
                          target="_blank"
                        >
                          <ExternalLink size={14} />
                        </a>
                      ) : (
                        "–"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="empty">No historical statements in this snapshot.</p>
        )}
      </section>
      <section className="band">
        <div className="section-heading">
          <div>
            <span className="eyebrow">Projected cash flows</span>
            <h2>Forecast statements</h2>
          </div>
          <label className="inline-select">
            <span className="sr-only">Forecast branch</span>
            <select
              value={branch}
              onChange={(e) => setBranch(e.currentTarget.value)}
            >
              <option value="thesis">Thesis baseline</option>
              {result.priced && (
                <option value="implied">Market-implied baseline</option>
              )}
              {result.thesis.event && (
                <option value="event">Conditional event</option>
              )}
            </select>
          </label>
        </div>
        <div className="scroll-table forecast-scroll">
          <table>
            <thead>
              <tr>
                {[
                  "Year",
                  "Revenue",
                  "EBIT",
                  "NOPAT",
                  "Net capex",
                  "Working cap.",
                  "Event spend",
                  "FCFF",
                  "PV FCFF",
                ].map((t) => (
                  <th scope="col" key={t}>
                    {t}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {forecast.rows.map((row) => (
                <tr key={row.year}>
                  <th scope="row">Y{row.year}</th>
                  {[
                    row.revenue,
                    row.ebit,
                    row.nopat,
                    row.netCapex,
                    row.workingCapital,
                    row.eventInvestment,
                    row.fcff,
                    row.pv,
                  ].map((n, i) => (
                    <td key={i}>{num(n, 0)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {snapshot.prices.length > 0 && (
        <section className="band">
          <div className="section-heading">
            <div>
              <span className="eyebrow">Exchange prints</span>
              <h2>Reference price history</h2>
            </div>
          </div>
          <div className="scroll-table">
            <table>
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">{snapshot.company.exchange} close</th>
                  <th scope="col">Available (IST)</th>
                  <th scope="col">Archive</th>
                </tr>
              </thead>
              <tbody>
                {snapshot.prices.map((p) => (
                  <tr key={p.date}>
                    <th scope="row">{dateLabel(p.date)}</th>
                    <td>{rupee(p.close)}</td>
                    <td>
                      {p.availableAt
                        ? new Intl.DateTimeFormat("en-IN", {
                            dateStyle: "medium",
                            timeStyle: "short",
                            timeZone: "Asia/Kolkata",
                          }).format(Date.parse(p.availableAt))
                        : "\u2013"}
                    </td>
                    <td>
                      <a target="_blank" rel="noreferrer" href={p.url}>
                        Source <ExternalLink size={13} />
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <section className="band">
        <div className="section-heading">
          <div>
            <span className="eyebrow">Reconciliation</span>
            <h2>Opening balance and claims</h2>
          </div>
        </div>
        <dl className="detail-grid">
          <div>
            <dt>Cash in bridge</dt>
            <dd>₹{num(inputCompany(snapshot).cash, 0)} cr</dd>
          </div>
          <div>
            <dt>Debt / net-debt proxy</dt>
            <dd>₹{num(inputCompany(snapshot).debt, 0)} cr</dd>
          </div>
          <div>
            <dt>Other claims</dt>
            <dd>₹{num(inputCompany(snapshot).otherClaims, 0)} cr</dd>
          </div>
          <div>
            <dt>Outstanding shares</dt>
            <dd>{num(inputCompany(snapshot).shares, 0)}</dd>
          </div>
        </dl>
        <ul className="insight-list">
          {snapshot.bridgeNotes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      </section>
    </>
  );
}
const inputCompany = (snapshot: Case) => snapshot.company;
