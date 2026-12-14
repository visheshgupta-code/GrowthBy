import { z } from "zod";

const amount = z.number().min(0).max(1e10);
const pct = (min: number, max: number) => z.number().min(min).max(max);
const instant = z.iso.datetime({ offset: true });

export const companySchema = z
  .object({
    symbol: z.string().regex(/^[A-Z0-9][A-Z0-9&.-]{0,19}$/),
    name: z.string().trim().min(1).max(100),
    exchange: z.enum(["NSE", "BSE"]),
    currency: z.literal("INR"),
    asOf: instant,
    periodEnd: z.iso.date(),
    price: z.number().min(0.0001).max(1e7),
    revenue: amount.min(0.0001),
    ebit: z.number().min(-1e10).max(1e10),
    shares: z.number().int().min(1).max(1e13),
    cash: amount,
    debt: amount,
    otherClaims: amount,
    investedCapital: amount.positive().optional(),
    source: z.string().trim().min(1).max(220),
  })
  .superRefine((c, ctx) => {
    if (c.periodEnd > c.asOf.slice(0, 10))
      ctx.addIssue({
        code: "custom",
        path: ["periodEnd"],
        message: "Period end cannot follow the cutoff.",
      });
    if (Math.abs(c.ebit) > c.revenue * 2)
      ctx.addIssue({
        code: "custom",
        path: ["ebit"],
        message: "Opening EBIT exceeds the supported EBIT/revenue bounds.",
      });
    if ((c.price * c.shares) / 1e7 + c.debt + c.otherClaims - c.cash <= 0)
      ctx.addIssue({
        code: "custom",
        path: ["price"],
        message:
          "Positive reference enterprise value is required for this FCFF model.",
      });
  });

export const assumptionsSchema = z
  .object({
    years: z.number().int().min(3).max(25),
    stageOneYears: z.number().int().min(1).max(24),
    growth: pct(-0.6, 1.5),
    margin: pct(-0.5, 0.8),
    tax: pct(0, 0.65),
    wacc: pct(0.025, 0.45),
    terminalGrowth: pct(0, 0.12),
    terminalMargin: pct(0, 0.8),
    terminalRoic: pct(0.01, 1.0),
    salesToCapital: pct(0.15, 20),
    workingCapitalShare: pct(0, 1),
    dilution: pct(-0.05, 0.15),
    sbcDelta: pct(-0.05, 0.1).default(0),
    midYear: z.boolean(),
  })
  .superRefine((a, ctx) => {
    if (a.stageOneYears >= a.years)
      ctx.addIssue({
        code: "custom",
        path: ["stageOneYears"],
        message: "The first stage must end before the forecast.",
      });
    if (a.wacc - a.terminalGrowth < 0.005 - 1e-12)
      ctx.addIssue({
        code: "custom",
        path: ["terminalGrowth"],
        message:
          "WACC must exceed terminal growth by at least 0.5 percentage points.",
      });
    if (a.terminalGrowth > a.terminalRoic)
      ctx.addIssue({
        code: "custom",
        path: ["terminalRoic"],
        message:
          "Terminal ROIC must cover terminal growth (at most 100% reinvestment).",
      });
    if (a.terminalMargin < a.sbcDelta)
      ctx.addIssue({
        code: "custom",
        path: ["terminalMargin"],
        message:
          "Stable-period EBIT margin after SBC adjustment must be non-negative.",
      });
  });

const common = {
  id: z.string().min(1).max(60),
  label: z.string().trim().min(1).max(100),
  probability: pct(0, 1),
};
const driverFields = {
  start: z.number().int().min(1).max(25),
  duration: z.number().int().min(1).max(25),
  growthDelta: pct(-0.25, 0.25),
  marginDelta: pct(-0.25, 0.25),
  incrementalRevenue: amount,
  incrementalMargin: pct(-0.5, 0.8),
  annualInvestment: amount,
  oneTimeInvestment: amount,
};
export const overlaySchema = z.discriminatedUnion("kind", [
  z.object({ ...common, ...driverFields, kind: z.literal("operating") }),
  z.object({
    ...common,
    kind: z.literal("tender"),
    sharesRetired: z.number().int().nonnegative().max(1e13),
    tenderPrice: z.number().nonnegative().max(1e7),
  }),
]);
export const solveModeSchema = z.enum([
  "growth",
  "margin",
  "salesToCapital",
  "terminalRoic",
]);
export const inputSchema = z
  .object({
    company: companySchema,
    assumptions: assumptionsSchema,
    overlay: overlaySchema.nullable(),
    solveFor: solveModeSchema,
  })
  .superRefine(({ company, assumptions, overlay }, ctx) => {
    if (
      overlay?.kind === "operating" &&
      overlay.start + overlay.duration - 1 > assumptions.years
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["overlay", "duration"],
        message: "Event effects must fit inside the forecast.",
      });
    }
    if (overlay?.kind === "tender" && overlay.sharesRetired >= company.shares) {
      ctx.addIssue({
        code: "custom",
        path: ["overlay", "sharesRetired"],
        message: "A tender cannot retire all outstanding shares.",
      });
    }
  });

export type Company = z.infer<typeof companySchema>;
export type Assumptions = z.infer<typeof assumptionsSchema>;
export type Overlay = z.infer<typeof overlaySchema>;
export type SolveMode = z.infer<typeof solveModeSchema>;
export type Input = z.infer<typeof inputSchema>;

export const defaults: Assumptions = {
  years: 10,
  stageOneYears: 5,
  growth: 0.12,
  margin: 0.23,
  tax: 0.25,
  wacc: 0.115,
  terminalGrowth: 0.045,
  terminalMargin: 0.22,
  terminalRoic: 0.17,
  salesToCapital: 2,
  workingCapitalShare: 0.25,
  dilution: 0,
  sbcDelta: 0,
  midYear: true,
};
export function operatingOverlay(
  label = "Analyst operating hypothesis",
): Extract<Overlay, { kind: "operating" }> {
  return {
    id: "analyst-operating",
    label,
    kind: "operating",
    probability: 0.5,
    start: 1,
    duration: 2,
    growthDelta: 0,
    marginDelta: 0,
    incrementalRevenue: 0,
    incrementalMargin: 0,
    annualInvestment: 0,
    oneTimeInvestment: 0,
  };
}
