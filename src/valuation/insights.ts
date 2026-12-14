import { analyse, solveLabels } from "./analysis";
import { num, pct, rupee, signedPct } from "./format";
import type { Input } from "./schema";

export function explain(input: Input, results: ReturnType<typeof analyse>) {
  const { company, assumptions, solveFor, overlay } = input;
  const { solution, thesis, priced, priceGap } = results;
  const statements: string[] = [];
  if (solution.value !== null && priced) {
    const value =
      solveFor === "salesToCapital"
        ? num(solution.value, 2) + "×"
        : pct(solution.value);
    statements.push(
      "At " +
        rupee(company.price) +
        ", the market price is consistent with " +
        value +
        " " +
        solveLabels[solveFor].toLowerCase() +
        ", holding the other inputs fixed. The implied baseline full-forecast revenue CAGR is " +
        pct(priced.base.forecastCagr) +
        ".",
    );
    if (priceGap !== null && Math.abs(priceGap) > 0.0001) {
      const gap =
        solveFor === "salesToCapital"
          ? num(Math.abs(priceGap), 2) + "×"
          : num(Math.abs(priceGap) * 100, 1) + " percentage points";
      statements.push(
        "That input is " +
          gap +
          (priceGap > 0 ? " above" : " below") +
          " the thesis assumption.",
      );
    }
  } else if (solution.status === "multiple") {
    statements.push(
      "The price fits multiple values of this assumption. A unique expectation cannot be inferred.",
    );
  } else if (
    solution.status === "indeterminate" ||
    solution.status === "insensitive"
  ) {
    statements.push(
      "This setup is insensitive to the selected assumption within the tested range.",
    );
  } else {
    statements.push(
      "No price-matching root was found within the tested assumption range. The sampled prices range from " +
        rupee(solution.minPrice) +
        " to " +
        rupee(solution.maxPrice) +
        ".",
    );
  }
  const terminal = thesis.base.terminalShare;
  if (terminal !== null) {
    statements.push(
      "Terminal cash flows represent " +
        pct(terminal) +
        " of baseline enterprise value. The WACC–growth spread is " +
        num((assumptions.wacc - assumptions.terminalGrowth) * 100, 1) +
        " percentage points." +
        (terminal > 0.75
          ? " The result is particularly exposed to terminal assumptions."
          : ""),
    );
  }
  statements.push(
    "Thesis value is " +
      rupee(thesis.expectedPrice) +
      " per share, " +
      signedPct(results.upside) +
      " versus the reference price.",
  );
  if (overlay && thesis.event) {
    statements.push(
      overlay.label +
        " contributes " +
        rupee(thesis.weighted) +
        " per share at a " +
        pct(overlay.probability) +
        " probability. This is an analyst scenario, not a realised result.",
    );
    if (thesis.event.tenderShortfall > 0)
      statements.push(
        "Tender proceeds exceed modeled excess cash by " +
          num(thesis.event.tenderShortfall) +
          " crore; the bridge assumes the shortfall can be funded without changing WACC.",
      );
  }
  return statements;
}
