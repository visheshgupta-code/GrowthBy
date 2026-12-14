import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

test("public registry serves only synthetic data", async ({
  request,
  page,
}) => {
  const response = await request.get("/api/cases");
  expect(response.ok()).toBeTruthy();
  expect(
    (await response.json()).cases.map(
      ({ id, mode }: { id: string; mode: string }) => ({ id, mode }),
    ),
  ).toEqual([{ id: "demo", mode: "synthetic" }]);
  await page.goto("/");
  await expect(page).toHaveTitle("GrowthBy | India Valuation Workbench");
  await expect(page.getByText("GrowthBy.", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Meridian Systems" }),
  ).toBeVisible();
});

test("private file imports, evidence and report downloads stay in the browser", async ({
  page,
}) => {
  const snapshot = JSON.parse(
    await readFile("examples/manual-snapshot.json", "utf8"),
  );
  snapshot.prices = [
    {
      date: "2025-12-12",
      close: 300,
      availableAt: "2025-12-12T16:00:00+05:30",
      url: "https://example.com/close",
    },
  ];
  snapshot.evidence = [
    {
      id: "trial-1",
      at: snapshot.input.company.asOf,
      title: "Board considers trademark licence",
      category: "Intangible",
      fact: "Fictional announcement for PRIVATE_CITATION_TEST.",
      treatment: "No terms were disclosed.",
    },
  ];
  const outgoing: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET" || r.url().includes("PRIVATE_CITATION_TEST"))
      outgoing.push(r.url());
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Import snapshot" }).click();
  await page.locator('input[type="file"]').setInputFiles({
    name: "trial.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(snapshot)),
  });
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Example Manufacturing (synthetic)" }),
  ).toBeVisible();
  await page.getByRole("button", { name: /^Evidence/ }).click();
  await expect(
    page.getByText("Board considers trademark licence"),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Model branch" })).toHaveCount(
    0,
  );
  await page.getByRole("button", { name: "Financials" }).click();
  await expect(
    page.getByRole("heading", { name: "Reference price history" }),
  ).toBeVisible();
  for (const [name, suffix] of [
    ["Research PDF", ".pdf"],
    ["Forecast CSV", ".csv"],
    ["Save snapshot", ".json"],
  ]) {
    await page.getByRole("button", { name: "Export", exact: true }).click();
    const waiting = page.waitForEvent("download");
    await page.getByRole("button", { name }).click();
    const download = await waiting;
    expect(download.suggestedFilename()).toMatch(
      new RegExp(suffix.replace(".", "[.]") + "$"),
    );
    const content = await readFile(await download.path(), "utf8");
    if (suffix === ".pdf") expect(content).toMatch(/^%PDF-/);
    if (suffix === ".json") {
      expect(JSON.parse(content).evidence).toEqual(snapshot.evidence);
      expect(JSON.parse(content).prices).toEqual(snapshot.prices);
    }
  }
  expect(outgoing).toEqual([]);
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(
    "PRIVATE_CITATION_TEST",
  );
  expect(page.url()).not.toContain("PRIVATE_CITATION_TEST");
});
