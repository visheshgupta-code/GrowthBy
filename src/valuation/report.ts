import type { analyse } from "./analysis";
import { brandName } from "../brand";
import { explain } from "./insights";
import type { Input } from "./schema";

export const disclaimer =
  "Research tool only. Not investment advice. Scenario outputs depend on assumptions and are not forecasts.";

export function memo(input: Input, result: ReturnType<typeof analyse>) {
  const a = input.assumptions,
    c = input.company;
  return [
    "# " + c.name + " | Reverse DCF",
    "",
    brandName + " | Valuation memorandum",
    "",
    c.exchange + ":" + c.symbol + " | Point-in-time cutoff: " + c.asOf,
    "Reference: INR " + c.price + " | Data: " + c.source,
    "",
    "## Investment research",
    ...explain(input, result),
    "",
    "## Model inputs",
    "Units: INR crore for company amounts, fractions for rates, and actual shares.",
    ...Object.entries({ ...c, ...a, solveFor: input.solveFor }).map(
      ([key, val]) => "- " + key + ": " + val,
    ),
    ...(input.overlay
      ? [
          "",
          "## Analyst event branch",
          ...Object.entries(input.overlay).map(
            ([key, val]) => "- " + key + ": " + val,
          ),
        ]
      : []),
    "",
    "## Price inversion diagnostics",
    "Status: " +
      result.solution.status +
      " | Root(s): " +
      (result.solution.roots.join(", ") || "none"),
    "Newton steps: " +
      result.solution.newtonSteps +
      " | Bisection steps: " +
      result.solution.bisectionSteps,
    "",
    disclaimer,
  ].join("\n");
}

export function csvReport(input: Input, result: ReturnType<typeof analyse>) {
  const head = [
    "branch",
    "symbol",
    "cutoff",
    "year",
    "revenue_inr_cr",
    "growth_fraction",
    "ebit_margin_fraction",
    "ebit_inr_cr",
    "incremental_sbc_expense_inr_cr",
    "nopat_inr_cr",
    "roic_fraction",
    "net_capex_inr_cr",
    "working_capital_inr_cr",
    "event_investment_inr_cr",
    "fcff_inr_cr",
    "pv_fcff_inr_cr",
    "economic_shares",
  ];
  const branchRows = (branch: string, rows: typeof result.thesis.base.rows) =>
    rows.map((r) => [
      branch,
      input.company.symbol,
      input.company.asOf,
      r.year,
      r.revenue,
      r.growth,
      r.margin,
      r.ebit,
      r.sbcAdjustment,
      r.nopat,
      r.roic,
      r.netCapex,
      r.workingCapital,
      r.eventInvestment,
      r.fcff,
      r.pv,
      r.shares,
    ]);
  const rows = [
    ...branchRows("thesis-baseline", result.thesis.base.rows),
    ...(result.thesis.event
      ? branchRows("thesis-event", result.thesis.event.rows)
      : []),
    ...(result.priced
      ? branchRows("implied-baseline", result.priced.base.rows)
      : []),
    ...(result.priced?.event
      ? branchRows("implied-event", result.priced.event.rows)
      : []),
  ];
  return [head, ...rows].map((row) => row.join(",")).join("\r\n") + "\r\n";
}
