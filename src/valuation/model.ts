import type { Assumptions, Company, Input, Overlay } from "./schema";

export const CRORE = 10_000_000;
export const referenceEV = (c: Company) =>
  (c.price * c.shares) / CRORE + c.debt + c.otherClaims - c.cash;
export function modelTax(ebit: number, tax: number) {
  return ebit - Math.max(0, ebit) * tax;
}
function lerp(start: number, end: number, fraction: number) {
  return start + (end - start) * fraction;
}

export function project(
  c: Company,
  a: Assumptions,
  overlay: Overlay | null = null,
) {
  const tender = overlay?.kind === "tender" ? overlay : null;
  const op = overlay?.kind === "operating" ? overlay : null;
  const cost = tender ? (tender.sharesRetired * tender.tenderPrice) / CRORE : 0;
  const shares = c.shares - (tender?.sharesRetired ?? 0);
  let coreRevenue = c.revenue;
  let previousRevenue = c.revenue;
  let investedCapital = c.investedCapital ?? null;
  let ev = 0,
    explicit = 0;
  const rows = Array.from({ length: a.years }, (_, i) => {
    const year = i + 1;
    const fade = Math.max(
      0,
      (year - a.stageOneYears) / (a.years - a.stageOneYears),
    );
    const stageMargin = lerp(
      c.ebit / c.revenue,
      a.margin,
      Math.min(1, year / a.stageOneYears),
    );
    const active = !!op && year >= op.start && year < op.start + op.duration;
    const growth =
      lerp(a.growth, a.terminalGrowth, fade) + (active ? op.growthDelta : 0);
    const margin =
      lerp(stageMargin, a.terminalMargin, fade) + (active ? op.marginDelta : 0);
    const coreChange = coreRevenue * growth;
    coreRevenue += coreChange;
    const revenue = coreRevenue + (active ? op.incrementalRevenue : 0);
    const sbcAdjustment = coreRevenue * a.sbcDelta;
    const ebit =
      coreRevenue * margin -
      sbcAdjustment +
      (active ? op.incrementalRevenue * op.incrementalMargin : 0);
    const nopat = modelTax(ebit, a.tax);
    const coreReinvestment = Math.max(0, coreChange) / a.salesToCapital;
    const workingCapital = coreReinvestment * a.workingCapitalShare;
    const netCapex = coreReinvestment - workingCapital;
    const eventInvestment = active
      ? op.annualInvestment + (year === op.start ? op.oneTimeInvestment : 0)
      : 0;
    const fcff = nopat - workingCapital - netCapex - eventInvestment;
    const roic = investedCapital ? nopat / investedCapital : null;
    if (investedCapital !== null)
      investedCapital += coreReinvestment + eventInvestment;
    const t = year - (a.midYear ? 0.5 : 0);
    const discount = (1 + a.wacc) ** t;
    const shareFactor = (1 + a.dilution) ** t;
    const pv = fcff / discount;
    ev += pv;
    explicit += pv / shareFactor;
    const reportedGrowth = revenue / previousRevenue - 1;
    previousRevenue = revenue;
    return {
      year,
      revenue,
      growth: reportedGrowth,
      margin: ebit / revenue,
      ebit,
      sbcAdjustment,
      nopat,
      roic,
      workingCapital,
      netCapex,
      eventInvestment,
      fcff,
      pv,
      shares: shares * shareFactor,
    };
  });
  const terminalNopat = modelTax(
    coreRevenue * (1 + a.terminalGrowth) * (a.terminalMargin - a.sbcDelta),
    a.tax,
  );
  const terminalReinvestment =
    (Math.max(0, terminalNopat) * a.terminalGrowth) / a.terminalRoic;
  const terminalFcff = terminalNopat - terminalReinvestment;
  const terminalPV =
    terminalFcff /
    (a.wacc - a.terminalGrowth) /
    (1 + a.wacc) ** (a.years - (a.midYear ? 0.5 : 0));
  const terminalShareFactor = (1 + a.dilution) ** a.years;
  const evTotal = ev + terminalPV;
  const equityBridge = c.cash - c.debt - c.otherClaims - cost;
  return {
    rows,
    explicitPV: ev,
    terminalPV,
    terminalFcff,
    terminalReinvestment,
    enterpriseValue: evTotal,
    equityValue: evTotal + equityBridge,
    equityBridge,
    explicitPerShare: (explicit * CRORE) / shares,
    terminalPerShare: ((terminalPV / terminalShareFactor) * CRORE) / shares,
    bridgePerShare: (equityBridge * CRORE) / shares,
    valuePerShare:
      ((explicit + terminalPV / terminalShareFactor + equityBridge) * CRORE) /
      shares,
    terminalShare: evTotal > 0 ? terminalPV / evTotal : null,
    forecastCagr: (rows.at(-1)!.revenue / c.revenue) ** (1 / a.years) - 1,
    tenderCost: cost,
    tenderShortfall: Math.max(0, cost - c.cash),
  };
}
export function perShare(input: Input) {
  const base = project(input.company, input.assumptions);
  if (!input.overlay?.probability) return base.valuePerShare;
  return (
    base.valuePerShare +
    input.overlay.probability *
      (project(input.company, input.assumptions, input.overlay).valuePerShare -
        base.valuePerShare)
  );
}
export function branches(input: Input) {
  const base = project(input.company, input.assumptions);
  const event = input.overlay
    ? project(input.company, input.assumptions, input.overlay)
    : null;
  const effect = event ? event.valuePerShare - base.valuePerShare : 0;
  const weighted = effect * (input.overlay?.probability ?? 0);
  return {
    base,
    event,
    weighted,
    expectedPrice: base.valuePerShare + weighted,
  };
}
