import { z } from "zod";
import { companySchema, defaults, inputSchema } from "../valuation/schema";
import type { Case } from "./contracts";

export const maxImportBytes = 256 * 1024;
const text = (max: number) => z.string().trim().min(1).max(max);
const optionalAmount = z.number().finite().nullable();
const instant = z.iso.datetime({ offset: true });
const link = z.url({ protocol: /^https$/ });
const historical = z.object({
  period: text(30),
  end: z.iso.date(),
  availableAt: instant,
  revenue: z.number().positive(),
  ebit: z.number(),
  da: optionalAmount,
  operatingCash: optionalAmount,
  capex: optionalAmount,
  cash: optionalAmount,
  equity: optionalAmount,
  netIncome: optionalAmount,
  url: link.optional(),
});
const evidence = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_.-]{1,80}$/),
  at: instant,
  title: text(150),
  category: z.enum([
    "Governance",
    "Capital allocation",
    "Intangible",
    "Operations",
    "Filing",
  ]),
  fact: text(2500),
  treatment: text(700),
  url: link.optional(),
});
const close = z.object({
  date: z.iso.date(),
  close: z.number().min(0.0001).max(1e7),
  availableAt: instant,
  url: link,
});
const bundleSchema = z
  .object({
    input: inputSchema,
    evidence: z.array(evidence).max(100).default([]),
    historical: z.array(historical).max(60).default([]),
    prices: z.array(close).max(365).default([]),
  })
  .superRefine(({ input, evidence, historical, prices }, ctx) => {
    const cutoff = Date.parse(input.company.asOf);
    const ids = new Set<string>();
    evidence.forEach((row, index) => {
      if (Date.parse(row.at) > cutoff)
        ctx.addIssue({
          code: "custom",
          path: ["evidence", index, "at"],
          message: "Filing is later than the valuation cutoff.",
        });
      if (ids.has(row.id))
        ctx.addIssue({
          code: "custom",
          path: ["evidence", index, "id"],
          message: "Duplicate filing ID.",
        });
      ids.add(row.id);
    });
    for (const [index, row] of historical.entries()) {
      const at = Date.parse(row.availableAt);
      if (at > cutoff || at < Date.parse(row.end))
        ctx.addIssue({
          code: "custom",
          path: ["historical", index, "availableAt"],
          message:
            "Statement must be available after the period ends and by the valuation cutoff.",
        });
    }
    const sessions = new Set<string>();
    for (const [index, row] of prices.entries()) {
      const at = Date.parse(row.availableAt);
      if (at > cutoff || at < Date.parse(row.date + "T15:30:00+05:30"))
        ctx.addIssue({
          code: "custom",
          path: ["prices", index, "availableAt"],
          message:
            "Close must be available after session close and by the valuation cutoff.",
        });
      if (sessions.has(row.date))
        ctx.addIssue({
          code: "custom",
          path: ["prices", index, "date"],
          message: "Duplicate trading date.",
        });
      sessions.add(row.date);
    }
  });

export function readSnapshot(raw: unknown) {
  const wrapped = raw !== null && typeof raw === "object" && "input" in raw;
  const payload = wrapped
    ? raw
    : {
        input: {
          company: raw,
          assumptions: defaults,
          solveFor: "growth",
          overlay: null,
        },
      };
  const parsed = bundleSchema.safeParse(payload);
  if (!parsed.success) return parsed;
  return { success: true as const, data: parsed.data };
}

export function toPrivateCase(data: z.infer<typeof bundleSchema>): Case {
  return {
    id: "import",
    mode: "import",
    company: companySchema.parse(data.input.company),
    defaults: data.input.assumptions,
    description: data.evidence.length
      ? "Imported valuation and filings"
      : "Analyst-supplied snapshot",
    historical: data.historical,
    prices: [...data.prices].sort((a, b) => a.date.localeCompare(b.date)),
    evidence: data.evidence,
    bridgeNotes: [
      "Opening balance and claims use the imported INR-crore inputs. The source has not been independently reconciled.",
      data.input.company.source,
      ...(data.evidence.length
        ? [
            "Imported filings are evidence only. No valuation adjustments are applied automatically.",
          ]
        : []),
    ],
  };
}
