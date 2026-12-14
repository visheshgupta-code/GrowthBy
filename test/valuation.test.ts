import assert from "node:assert/strict";
import { test } from "node:test";
import { PDFDocument } from "pdf-lib";
import { demoCase } from "../src/data/demo";
import {
  analyse,
  scenarios,
  scenarioDefaults,
  sensitivity,
  simulate,
} from "../src/valuation/analysis";
import {
  branches,
  CRORE,
  modelTax,
  project,
} from "../src/valuation/model";
import {
  defaults,
  inputSchema,
  operatingOverlay,
  type Input,
} from "../src/valuation/schema";
import { invert, solveRoots } from "../src/valuation/solver";
import {
  inputForSession,
  readSession,
  sessionOf,
} from "../src/valuation/session";
import { csvReport, memo } from "../src/valuation/report";
import { memoPdf } from "../src/server/pdf";

const seed: Input = {
  company: demoCase.company,
  assumptions: { ...defaults },
  overlay: null,
  solveFor: "growth",
};
function near(a: number, b: number, eps = 1e-6) {
  assert.ok(Math.abs(a - b) <= eps, a + " differs from " + b);
}

test("each reverse input recovers a known forward price", () => {
  const expected = project(seed.company, seed.assumptions).valuePerShare;
  for (const solveFor of [
    "growth",
    "margin",
    "salesToCapital",
    "terminalRoic",
  ] as const) {
    const inverse = invert({
      ...seed,
      solveFor,
      company: { ...seed.company, price: expected },
    });
    assert.equal(inverse.status, "solved", solveFor);
    near(inverse.value!, seed.assumptions[solveFor]);
    near(inverse.residual!, 0);
  }
});
test("an independently computed level perpetuity reconciles at both timing conventions", () => {
  const company = {
    ...seed.company,
    ebit: seed.company.revenue * 0.2,
    cash: 0,
    debt: 0,
    otherClaims: 0,
  };
  for (const midYear of [false, true]) {
    const a = {
      ...defaults,
      growth: 0,
      terminalGrowth: 0,
      margin: 0.2,
      terminalMargin: 0.2,
      midYear,
    };
    const r = project(company, a);
    const nopat = company.revenue * 0.2 * (1 - a.tax);
    near(
      r.enterpriseValue,
      (nopat / a.wacc) * (midYear ? Math.sqrt(1 + a.wacc) : 1),
    );
    near(r.valuePerShare, (r.enterpriseValue * CRORE) / company.shares);
    near(
      r.explicitPerShare + r.terminalPerShare + r.bridgePerShare,
      r.valuePerShare,
    );
  }
});
test("terminal reinvestment aligns with growth divided by ROIC", () => {
  const a = defaults;
  const r = project(seed.company, a);
  const nopat =
    r.rows.at(-1)!.revenue *
    (1 + a.terminalGrowth) *
    a.terminalMargin *
    (1 - a.tax);
  near(r.terminalReinvestment, (nopat * a.terminalGrowth) / a.terminalRoic);
  near(r.terminalFcff, nopat - r.terminalReinvestment);
  near(modelTax(-100, 0.3), -100);
});
test("bracketed Newton, bisection, multiple, tangential, flat and absent roots", () => {
  const solved = solveRoots((x) => x ** 3 - 0.35, 0, 1, 1e-10);
  near(solved.roots[0], Math.cbrt(0.35));
  assert.ok(solved.newtonSteps > 0);
  assert.ok(solved.bisectionSteps > 0);
  const two = solveRoots((x) => (x - 0.12345) * (x - 0.12671), 0, 1, 1e-10);
  assert.equal(two.roots.length, 2);
  const touch = solveRoots((x) => (x - 0.33123) ** 2, 0, 1, 1e-10);
  assert.equal(touch.roots.length, 1);
  near(touch.roots[0], 0.33123);
  assert.equal(solveRoots(() => 0, 0, 1, 1e-10).flatMatches, true);
  assert.equal(solveRoots((x) => x * x + 1, -2, 2, 1e-10).roots.length, 0);
  assert.equal(
    invert({
      ...seed,
      solveFor: "terminalRoic",
      assumptions: { ...defaults, terminalGrowth: 0 },
    }).status,
    "insensitive",
  );
});
test("cash-financed tender updates cash and shares together and probability averages prices", () => {
  const overlay = {
    kind: "tender",
    label: "Tender",
    id: "tender",
    probability: 0.4,
    sharesRetired: 10e6,
    tenderPrice: 1400,
  } as const;
  const r = branches({ ...seed, overlay });
  assert.ok(r.event);
  near(r.event.enterpriseValue, r.base.enterpriseValue);
  near(r.event.equityValue, r.base.equityValue - 1400);
  near(
    r.event.valuePerShare,
    ((r.base.equityValue - 1400) * CRORE) / (seed.company.shares - 10e6),
  );
  near(
    r.expectedPrice,
    r.base.valuePerShare * 0.6 + r.event.valuePerShare * 0.4,
  );
});
test("an intangible without a quantified hypothesis has no premium", () => {
  const overlay = operatingOverlay();
  const zero = branches({ ...seed, overlay });
  near(zero.expectedPrice, zero.base.valuePerShare);
  const r = branches({
    ...seed,
    overlay: {
      ...overlay,
      start: 2,
      incrementalRevenue: 3000,
      incrementalMargin: 0.3,
      annualInvestment: 70,
      oneTimeInvestment: 30,
    },
  });
  assert.ok(r.event);
  near(r.event.rows[0].fcff, r.base.rows[0].fcff);
  near(r.event.rows[1].fcff - r.base.rows[1].fcff, 3000 * 0.3 * 0.75 - 100);
  near(r.event.rows[2].fcff - r.base.rows[2].fcff, 3000 * 0.3 * 0.75 - 70);
  near(r.event.rows[3].fcff, r.base.rows[3].fcff);
  near(r.event.terminalPV, r.base.terminalPV);
});
test("dilution reduces per-share value while preserving FCFF and enterprise value", () => {
  const base = project(seed.company, defaults);
  const diluted = project(seed.company, { ...defaults, dilution: 0.03 });
  near(diluted.enterpriseValue, base.enterpriseValue);
  assert.ok(diluted.valuePerShare < base.valuePerShare);
  near(
    diluted.explicitPerShare +
      diluted.terminalPerShare +
      diluted.bridgePerShare,
    diluted.valuePerShare,
  );
});
test("invalid cutoffs, thin discount spreads and excessive tender cannot pass", () => {
  assert.equal(
    inputSchema.safeParse({
      ...seed,
      company: { ...seed.company, periodEnd: "2027-01-01" },
    }).success,
    false,
  );
  assert.equal(
    inputSchema.safeParse({
      ...seed,
      assumptions: { ...defaults, wacc: 0.055, terminalGrowth: 0.053 },
    }).success,
    false,
  );
  assert.equal(
    inputSchema.safeParse({
      ...seed,
      overlay: { ...operatingOverlay(), start: 9, duration: 3 },
    }).success,
    false,
  );
  assert.equal(
    inputSchema.safeParse({
      ...seed,
      overlay: {
        id: "bad",
        label: "bad",
        kind: "tender",
        probability: 1,
        sharesRetired: seed.company.shares,
        tenderPrice: 1,
      },
    }).success,
    false,
  );
});
test("sensitivity and weighted and sampled scenarios reconcile and are repeatable", () => {
  const s = scenarios(seed, scenarioDefaults);
  near(
    s.expected!,
    s.rows.reduce((v, r) => v + r.value * r.probability!, 0),
  );
  assert.equal(
    scenarios(
      seed,
      scenarioDefaults.map((c) => ({ ...c, weight: 0 })),
    ).expected,
    null,
  );
  const m = sensitivity(seed);
  near(m.rows[2][2].value, branches(seed).expectedPrice);
  const config = {
    seed: 333,
    draws: 1000,
    growth: 0.035,
    margin: 0.02,
    wacc: 0.01,
    correlation: 0.5,
  };
  const x = simulate(seed, config);
  assert.deepEqual(x, simulate(seed, config));
  assert.equal(
    x.histogram.reduce((v, b) => v + b.count, 0),
    1000,
  );
  assert.ok(x.p05 < x.p50 && x.p50 < x.p95);
  assert.ok(x.downsideProbability >= 0 && x.downsideProbability <= 1);
});
test("snapshot persistence and outputs carry inputs and a concrete PDF ArrayBuffer", async () => {
  const result = analyse(seed);
  const link = readSession(JSON.stringify(sessionOf("demo", seed)));
  assert.deepEqual(inputForSession(seed.company, link!), seed);
  assert.equal(readSession("not json"), null);
  const md = memo(seed, result);
  assert.match(md, /GrowthBy \| Valuation memorandum/);
  assert.match(md, /Not investment advice/);
  const csv = csvReport(seed, result);
  assert.match(csv, /thesis-baseline,MERIDIAN/);
  const body = await memoPdf(md);
  assert.ok(body instanceof ArrayBuffer);
  assert.match(new TextDecoder().decode(body.slice(0, 8)), /^%PDF-/);
  assert.equal(
    (await PDFDocument.load(body)).getTitle(),
    "GrowthBy | Valuation Memorandum",
  );
  const response = new Response(body);
  assert.ok((await response.arrayBuffer()).byteLength > 1000);
});

test("incremental SBC and ROIC reconcile", () => {
  const adjusted = project(seed.company, {
    ...seed.assumptions,
    sbcDelta: 0.013,
  });
  const base = project(seed.company, seed.assumptions);
  near(adjusted.rows[0].ebit, base.rows[0].ebit - base.rows[0].revenue * 0.013);
  near(
    adjusted.rows[0].roic!,
    adjusted.rows[0].nopat / seed.company.investedCapital!,
  );
  near(
    adjusted.rows[1].roic!,
    adjusted.rows[1].nopat /
      (seed.company.investedCapital! +
        adjusted.rows[0].netCapex +
        adjusted.rows[0].workingCapital),
  );
  assert.equal(adjusted.rows[0].shares, base.rows[0].shares);
  assert.ok(adjusted.valuePerShare < base.valuePerShare);
});
