import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { readSnapshot, toPrivateCase } from "../src/data/import-snapshot";
import { analyse } from "../src/valuation/analysis";

const example = JSON.parse(
  readFileSync("examples/manual-snapshot.json", "utf8"),
);
const row = {
  id: "board-1",
  at: example.input.company.asOf,
  title: "Board considers licensing agreement",
  category: "Intangible",
  fact: "The board discussed the contract.",
  treatment: "No pricing terms disclosed.",
  url: "https://example.com/fictional-filing",
};
const statement = {
  period: "LTM",
  end: "2025-09-30",
  availableAt: "2025-11-12T12:00:00+05:30",
  revenue: 12000,
  ebit: 1750,
  da: null,
  operatingCash: null,
  capex: null,
  cash: null,
  equity: null,
  netIncome: null,
};

test("manual template and bare input work with no account or provider", () => {
  for (const raw of [example, example.input.company]) {
    const outcome = readSnapshot(raw);
    assert.ok(outcome.success);
    assert.equal(toPrivateCase(outcome.data).mode, "import");
    assert.ok(
      Number.isFinite(analyse(outcome.data.input).thesis.base.valuePerShare),
    );
  }
});

test("point-in-time evidence stays descriptive and round-trips", () => {
  const outcome = readSnapshot({
    ...example,
    evidence: [{ ...row, overlay: { kind: "tender" } }],
    historical: [statement],
  });
  assert.ok(outcome.success);
  const snapshot = toPrivateCase(outcome.data);
  assert.deepEqual(snapshot.evidence, [row]);
  assert.deepEqual(snapshot.historical, [statement]);
  assert.equal(
    analyse(outcome.data.input).thesis.expectedPrice,
    analyse(example.input).thesis.expectedPrice,
  );
  assert.deepEqual(readSnapshot(outcome.data), outcome);
});

test("rejects later evidence, later historical data, unsafe citation and duplicate identifiers", () => {
  for (const evidence of [
    [{ ...row, at: "2025-12-12T18:01:00+05:30" }],
    [{ ...row, url: "javascript:alert(1)" }],
    [row, row],
  ]) {
    assert.equal(readSnapshot({ ...example, evidence }).success, false);
  }
  for (const availableAt of [
    "2025-12-13T12:00:00+05:30",
    "2025-06-13T12:00:00+05:30",
  ]) {
    assert.equal(
      readSnapshot({ ...example, historical: [{ ...statement, availableAt }] })
        .success,
      false,
    );
  }
});

test("dated closes round-trip without admitting late prices or duplicate sessions", () => {
  const row = {
    date: "2025-12-12",
    close: 300,
    availableAt: "2025-12-12T16:00:00+05:30",
    url: "https://example.com/close",
  };
  const imported = readSnapshot({ ...example, prices: [row] });
  assert.ok(imported.success);
  assert.deepEqual(toPrivateCase(imported.data).prices, [row]);
  for (const prices of [
    [row, row],
    [{ ...row, availableAt: "2025-12-12T10:00:00+05:30" }],
    [{ ...row, availableAt: "2025-12-13T16:00:00+05:30" }],
  ]) {
    assert.equal(readSnapshot({ ...example, prices }).success, false);
  }
});
