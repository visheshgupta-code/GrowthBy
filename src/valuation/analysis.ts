import { branches, referenceEV } from "./model";
import { invert } from "./solver";
import { inputSchema, type Input, type SolveMode } from "./schema";

export const solveLabels: Record<SolveMode, string> = {
  growth: "Stage-one revenue growth",
  margin: "Stage-one EBIT margin",
  salesToCapital: "Sales / invested capital",
  terminalRoic: "Terminal ROIC",
};
export function analyse(input: Input) {
  const solution = invert(input);
  const reverseInput =
    solution.value === null
      ? null
      : {
          ...input,
          assumptions: {
            ...input.assumptions,
            [input.solveFor]: solution.value,
          },
        };
  const thesis = branches(input);
  const priced = reverseInput ? branches(reverseInput) : null;
  const baselineSolution = input.overlay?.probability
    ? invert({ ...input, overlay: null })
    : solution;
  const reference = input.company.price;
  const upside = thesis.expectedPrice / reference - 1;
  const priceGap =
    solution.value === null
      ? null
      : solution.value - input.assumptions[input.solveFor];
  return {
    solution,
    thesis,
    priced,
    baselineSolution,
    priceGap,
    reference,
    upside,
    referenceEnterpriseValue: referenceEV(input.company),
  };
}

const clamp = (x: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, x));
const gapWacc = (input: Input, wacc: number) =>
  clamp(wacc, Math.max(0.025, input.assumptions.terminalGrowth + 0.005), 0.45);
export function stressInput(
  input: Input,
  growth: number,
  margin: number,
  wacc: number,
): Input {
  const a = input.assumptions;
  return {
    ...input,
    assumptions: {
      ...a,
      growth: clamp(a.growth + growth, -0.6, 1.5),
      margin: clamp(a.margin + margin, -0.5, 0.8),
      wacc: gapWacc(input, a.wacc + wacc),
    },
  };
}
export const scenarioDefaults = [
  { label: "Bear", growth: -0.05, margin: -0.04, wacc: 0.015, weight: 25 },
  { label: "Base", growth: 0, margin: 0, wacc: 0, weight: 50 },
  { label: "Bull", growth: 0.05, margin: 0.04, wacc: -0.015, weight: 25 },
];
export type Scenario = (typeof scenarioDefaults)[number];
export function scenarios(input: Input, cases: Scenario[]) {
  const total = cases.reduce((sum, scenario) => sum + scenario.weight, 0);
  const rows = cases.map((scenario) => {
    const changed = stressInput(
      input,
      scenario.growth,
      scenario.margin,
      scenario.wacc,
    );
    const value = branches(changed).expectedPrice;
    return {
      ...scenario,
      assumptions: changed.assumptions,
      value,
      upside: value / input.company.price - 1,
      probability: total > 0 ? scenario.weight / total : null,
    };
  });
  return {
    rows,
    expected:
      total > 0
        ? rows.reduce((sum, row) => sum + row.value * (row.probability ?? 0), 0)
        : null,
    total,
  };
}

export function sensitivity(input: Input) {
  const offsets = [-2, -1, 0, 1, 2];
  const wacc = [
    ...new Set(
      offsets.map((i) => gapWacc(input, input.assumptions.wacc + i * 0.01)),
    ),
  ];
  const margins = [
    ...new Set(
      offsets.map((i) => clamp(input.assumptions.margin + i * 0.02, -0.5, 0.8)),
    ),
  ];
  return {
    wacc,
    margins,
    rows: wacc.map((rate) =>
      margins.map((margin) => {
        const changed: Input = {
          ...input,
          solveFor: "growth",
          assumptions: { ...input.assumptions, wacc: rate, margin },
        };
        const projection = branches(changed);
        const inversion = invert(changed);
        return {
          value: projection.expectedPrice,
          upside: projection.expectedPrice / input.company.price - 1,
          terminalShare: projection.base.terminalShare,
          equity: projection.base.equityValue,
          impliedGrowth: inversion.value,
        };
      }),
    ),
  };
}

export function tornado(input: Input) {
  const bands = [
    { key: "growth", label: "Revenue growth", step: 0.04 },
    { key: "margin", label: "EBIT margin", step: 0.035 },
    { key: "wacc", label: "Discount rate", step: 0.01 },
    { key: "terminalGrowth", label: "Terminal growth", step: 0.01 },
    { key: "salesToCapital", label: "Sales / capital", step: 0.35 },
    { key: "terminalRoic", label: "Terminal ROIC", step: 0.035 },
  ] as const;
  const price = branches(input).expectedPrice;
  return bands
    .flatMap(({ key, label, step }) => {
      const values = [-1, 1]
        .map((sign) =>
          inputSchema.safeParse({
            ...input,
            assumptions: {
              ...input.assumptions,
              [key]: input.assumptions[key] + sign * step,
            },
          }),
        )
        .map((result) =>
          result.success ? branches(result.data).expectedPrice : null,
        );
      if (values.every((v) => v === null)) return [];
      const low = Math.min(price, ...values.map((v) => v ?? price));
      const high = Math.max(price, ...values.map((v) => v ?? price));
      return [
        { label, low, high, price, truncated: values.some((v) => v === null) },
      ];
    })
    .sort((a, b) => b.high - b.low - (a.high - a.low));
}

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let n = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    n ^= n + Math.imul(n ^ (n >>> 7), 61 | n);
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
}
export function simulate(
  input: Input,
  config: {
    seed: number;
    draws: number;
    growth: number;
    margin: number;
    wacc: number;
    correlation: number;
  },
) {
  const random = rng(config.seed);
  const normal = () =>
    Math.sqrt(-2 * Math.log(Math.max(1e-15, random()))) *
    Math.cos(2 * Math.PI * random());
  let bounded = 0;
  const n = clamp(Math.trunc(config.draws), 1, 10000);
  const values = Array.from({ length: n }, () => {
    const g = normal();
    const growth = g * config.growth;
    const margin =
      (config.correlation * g +
        Math.sqrt(1 - config.correlation ** 2) * normal()) *
      config.margin;
    const wacc = normal() * config.wacc;
    const changed = stressInput(input, growth, margin, wacc);
    if (
      Math.abs(changed.assumptions.wacc - (input.assumptions.wacc + wacc)) >
        1e-12 ||
      Math.abs(
        changed.assumptions.growth - (input.assumptions.growth + growth),
      ) > 1e-12 ||
      Math.abs(
        changed.assumptions.margin - (input.assumptions.margin + margin),
      ) > 1e-12
    )
      bounded++;
    const result = branches(changed);
    return result.event && random() < (input.overlay?.probability ?? 0)
      ? result.event.valuePerShare
      : result.base.valuePerShare;
  }).sort((a, b) => a - b);
  const quantile = (p: number) => {
    const i = p * (values.length - 1),
      lo = Math.floor(i);
    return values[lo] + (values[Math.ceil(i)] - values[lo]) * (i - lo);
  };
  const min = values[0],
    max = values.at(-1)!;
  const span = Math.max(1e-8, max - min),
    width = span / 20;
  const histogram = Array.from({ length: 20 }, (_, i) => ({
    x: min + i * width,
    count: 0,
  }));
  values.forEach(
    (value) =>
      histogram[Math.min(19, Math.floor((value - min) / width))].count++,
  );
  return {
    histogram,
    width,
    min,
    max,
    p05: quantile(0.05),
    p50: quantile(0.5),
    p95: quantile(0.95),
    bounded,
    downsideProbability:
      values.filter((v) => v < input.company.price).length / n,
    draws: n,
  };
}
