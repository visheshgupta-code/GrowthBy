"use client";

import { useId, useRef, useState } from "react";
import { Expand, ImageDown, X } from "lucide-react";
import { compact, num, pct, rupee } from "@/valuation/format";
import type { analyse } from "@/valuation/analysis";
import type { Historical } from "@/data/contracts";

export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
type Series = {
  label: string;
  values: number[];
  color: string;
  dashed?: boolean;
};
type Metric = "revenue" | "growth" | "margin" | "fcff" | "roic";
const metrics: { key: Metric; label: string }[] = [
  { key: "revenue", label: "Revenue" },
  { key: "growth", label: "Growth" },
  { key: "margin", label: "Margin" },
  { key: "fcff", label: "FCFF" },
  { key: "roic", label: "ROIC" },
];
const main = "#23846c",
  muted = "#687d93",
  event = "#b57637";

function SeriesSvg({
  series,
  labels,
  formatTick,
  formatPoint,
  graph,
  name,
}: {
  series: Series[];
  labels: string[];
  formatTick: (n: number) => string;
  formatPoint: (n: number) => string;
  graph: React.RefObject<SVGSVGElement | null>;
  name: string;
}) {
  const id = useId();
  const [cursor, setCursor] = useState<number | null>(null);
  const values = series.flatMap((s) => s.values);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const spread = Math.max(high - low, Math.abs(high) * 0.05, 0.001);
  const min = low - spread * 0.14,
    max = high + spread * 0.12;
  const start = 63,
    end = 715,
    top = 12,
    bottom = 211;
  const n = labels.length;
  const x = (i: number) => start + (i / Math.max(1, n - 1)) * (end - start);
  const y = (v: number) => bottom - ((v - min) / (max - min)) * (bottom - top);
  const segments = (s: Series) =>
    s.values
      .map((v, i) => [x(i), y(v)].map((point) => point.toFixed(2)).join(","))
      .join(" ");
  const active = cursor === null ? null : Math.min(n - 1, Math.max(0, cursor));
  return (
    <div className="chart-canvas">
      <svg
        ref={graph}
        viewBox="0 0 740 245"
        width="740"
        height="245"
        role="img"
        aria-label={name}
        tabIndex={0}
        onBlur={() => setCursor(null)}
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
          e.preventDefault();
          setCursor((i) =>
            Math.max(
              0,
              Math.min(n - 1, (i ?? 0) + (e.key === "ArrowRight" ? 1 : -1)),
            ),
          );
        }}
        onPointerLeave={() => setCursor(null)}
        onPointerMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          setCursor(
            Math.round(
              ((((e.clientX - box.left) / box.width) * 740 - start) /
                (end - start)) *
                (n - 1),
            ),
          );
        }}
      >
        <defs>
          <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
            <stop stopColor={main} stopOpacity=".18" />
            <stop offset="1" stopColor={main} stopOpacity=".01" />
          </linearGradient>
        </defs>
        {Array.from({ length: 5 }, (_, i) => {
          const v = max - ((max - min) * i) / 4,
            h = y(v);
          return (
            <g key={i}>
              <line
                stroke="var(--line, #d9dfdb)"
                x1={start}
                x2={end}
                y1={h}
                y2={h}
              />
              <text className="axis" x={start - 9} y={h + 4} textAnchor="end">
                {formatTick(v)}
              </text>
            </g>
          );
        })}
        <polygon
          fill={"url(#" + id + ")"}
          points={
            start +
            "," +
            bottom +
            " " +
            segments(series[0]) +
            " " +
            x(n - 1) +
            "," +
            bottom
          }
        />
        {series.map((s, i) => (
          <polyline
            key={s.label}
            fill="none"
            stroke={s.color}
            strokeWidth={i === 0 ? 2.6 : 1.8}
            strokeDasharray={s.dashed ? "5 5" : undefined}
            strokeLinecap="round"
            strokeLinejoin="round"
            points={segments(s)}
          />
        ))}
        {labels.map((label, i) =>
          i % Math.max(1, Math.ceil((n - 1) / 10)) === 0 || i === n - 1 ? (
            <text key={i} className="axis" x={x(i)} y={232} textAnchor="middle">
              {label}
            </text>
          ) : null,
        )}
        {active !== null && (
          <g>
            <line
              x1={x(active)}
              x2={x(active)}
              y1={top}
              y2={bottom}
              stroke="var(--muted, #657168)"
              strokeDasharray="4 4"
            />
            {series.map((s) => (
              <circle
                key={s.label}
                cx={x(active)}
                cy={y(s.values[active])}
                r={4}
                fill={s.color}
                stroke="var(--surface, #fff)"
                strokeWidth={1.5}
              />
            ))}
          </g>
        )}
      </svg>
      {active !== null && (
        <div
          className={"graph-tooltip" + (active > (n - 1) / 2 ? " left" : "")}
        >
          <strong>{labels[active]}</strong>
          {series.map((s) => (
            <div key={s.label}>
              <span>{s.label}</span>
              <span className="numeric">{formatPoint(s.values[active])}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
export function ForecastChart({
  analysis,
  historical,
  symbol,
}: {
  analysis: ReturnType<typeof analyse>;
  historical: Historical[];
  symbol: string;
}) {
  const [metric, setMetric] = useState<Metric>("revenue");
  const [expanded, setExpanded] = useState(false);
  const svg = useRef<SVGSVGElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const rows = analysis.thesis.base.rows;
  const available =
    rows[0]?.roic != null ? metrics : metrics.filter((m) => m.key !== "roic");
  const current = available.some((m) => m.key === metric) ? metric : "revenue";
  const rate =
    current === "growth" || current === "margin" || current === "roic";
  const metricValues = (values: typeof rows) =>
    values.map((r) => r[current] ?? 0);
  const series: Series[] = [
    {
      label: analysis.priced ? "Market-implied baseline" : "Thesis baseline",
      color: main,
      values: metricValues(analysis.priced?.base.rows ?? rows),
    },
  ];
  if (analysis.priced)
    series.push({
      label: "Thesis baseline",
      values: metricValues(rows),
      color: muted,
      dashed: true,
    });
  if (analysis.thesis.event)
    series.push({
      label: "Conditional event thesis",
      values: metricValues(analysis.thesis.event.rows),
      color: event,
      dashed: true,
    });
  const lastAnnual = historical.filter((h) => /^FY\d+$/.test(h.period)).at(-1);
  const title =
    available.find((item) => item.key === current)!.label + " trajectory";
  function saveChart() {
    const copy = svg.current?.cloneNode(true) as SVGSVGElement | undefined;
    if (!copy) return;
    copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    copy.querySelectorAll("text").forEach((el) => {
      el.setAttribute("fill", "#454e49");
      el.setAttribute("font-size", "11");
      el.setAttribute("font-family", "sans-serif");
    });
    download(
      new Blob([new XMLSerializer().serializeToString(copy)], {
        type: "image/svg+xml",
      }),
      symbol + "-" + current + ".svg",
    );
  }
  const content = (
    <>
      <div className="chart-legend">
        {series.map((s) => (
          <span key={s.label}>
            <i style={{ background: s.color }} />
            {s.label}
          </span>
        ))}
        <span className="legend-unit">{rate ? "%" : "INR crore"}</span>
      </div>
      <SeriesSvg
        series={series}
        labels={rows.map((r) => "Y" + r.year)}
        formatTick={rate ? (n) => pct(n, 2) : compact}
        formatPoint={rate ? pct : (n) => "₹" + num(n, 0) + " cr"}
        graph={svg}
        name={title}
      />
      {lastAnnual && (
        <p className="chart-note">
          {lastAnnual.period} as filed: ₹{num(lastAnnual.revenue, 0)} cr revenue{" "}
          <span>·</span> {pct(lastAnnual.ebit / lastAnnual.revenue)} EBIT margin
        </p>
      )}
    </>
  );
  return (
    <section className="band forecast-chart">
      <div className="section-heading">
        <div>
          <span className="eyebrow">Explicit forecast</span>
          <h2>{title}</h2>
        </div>
        <div className="toolbar">
          <button
            className="icon-button"
            title="Export chart SVG"
            aria-label="Export chart SVG"
            onClick={saveChart}
          >
            <ImageDown size={16} />
          </button>
          <button
            className="icon-button"
            title="Expand chart"
            aria-label="Expand chart"
            onClick={() => {
              setExpanded(true);
              dialog.current?.showModal();
            }}
          >
            <Expand size={16} />
          </button>
        </div>
      </div>
      <div className="segmented" aria-label="Forecast metric">
        {available.map((m) => (
          <button
            key={m.key}
            aria-pressed={current === m.key}
            className={current === m.key ? "selected" : ""}
            onClick={() => setMetric(m.key)}
          >
            {m.label}
          </button>
        ))}
      </div>
      {!expanded && content}
      <dialog
        ref={dialog}
        className="wide-modal"
        onClose={() => setExpanded(false)}
        aria-label={title}
      >
        <div className="section-heading">
          <h2>{title}</h2>
          <button
            className="icon-button"
            aria-label="Close chart"
            onClick={() => dialog.current?.close()}
          >
            <X size={17} />
          </button>
        </div>
        {expanded && content}
      </dialog>
    </section>
  );
}
export function Distribution({
  result,
  reference,
}: {
  result: ReturnType<typeof import("@/valuation/analysis").simulate>;
  reference: number;
}) {
  const peak = Math.max(1, ...result.histogram.map((b) => b.count));
  const bar = 670 / result.histogram.length;
  const range = result.width * result.histogram.length;
  const line = 40 + ((reference - result.min) / range) * 670;
  return (
    <svg
      className="distribution"
      viewBox="0 0 740 216"
      role="img"
      aria-label="Simulated distribution of intrinsic value"
    >
      <line x1="40" x2="710" y1="180" y2="180" stroke="var(--line)" />
      {result.histogram.map(({ x, count }, i) => (
        <rect
          key={i}
          fill={x + result.width < reference ? "var(--amber)" : "var(--accent)"}
          x={40 + i * bar + 2}
          y={180 - (145 * count) / peak}
          width={bar - 4}
          height={(145 * count) / peak}
          rx="2"
        >
          <title>
            {rupee(x)}–{rupee(x + result.width)}: {count} draws
          </title>
        </rect>
      ))}
      {line >= 40 && line <= 710 && (
        <line
          x1={line}
          x2={line}
          y1="25"
          y2="180"
          stroke="var(--ink)"
          strokeDasharray="4 4"
        />
      )}
      {[40, 375, 710].map((x, i) => (
        <text
          key={x}
          className="axis"
          x={x}
          y="203"
          textAnchor={i === 0 ? "start" : i === 2 ? "end" : "middle"}
        >
          {rupee(result.min + (range * i) / 2, 0)}
        </text>
      ))}
    </svg>
  );
}
