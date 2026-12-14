import { test, expect } from "@playwright/test";
import { demoCase } from "../../src/data/demo";
import { defaults } from "../../src/valuation/schema";

const testInput = {
  company: demoCase.company,
  assumptions: defaults,
  overlay: null,
  solveFor: "growth",
};

test("workbench renders and assumptions recalculate without page errors", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await expect(page.locator("h1")).toBeVisible();
  await expect(
    page.getByRole("img", { name: "Revenue trajectory" }),
  ).toBeVisible();
  const metrics = page.locator(".headline-metrics");
  const original = await metrics.textContent();
  await page.getByRole("button", { name: "5Y", exact: true }).click();
  await expect(metrics).not.toHaveText(original!);
  await page.getByLabel("Solve for").selectOption("margin");
  await expect(metrics).toContainText("Stage-one EBIT margin");
  await page.getByRole("button", { name: "Reset assumptions" }).click();
  await expect(metrics).toContainText("Stage-one revenue growth");
  await page.getByRole("button", { name: "Margin", exact: true }).click();
  await expect(
    page.getByRole("img", { name: "Margin trajectory" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Expand chart" }).click();
  await expect(
    page.getByRole("dialog", { name: "Margin trajectory" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close chart" }).click();
  await expect(
    page.getByRole("button", { name: "Expand chart" }),
  ).toBeVisible();
  const width = await page.evaluate(() => ({
    viewport: innerWidth,
    document: document.documentElement.scrollWidth,
  }));
  expect(width.document).toBeLessThanOrEqual(width.viewport);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath("overview.png") });
  expect(errors).toEqual([]);
});

test("scenario, sensitivity, evidence and financial workspaces run", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Sensitivity" }).click();
  await expect(
    page.getByRole("heading", { name: "WACC × operating margin" }),
  ).toBeVisible();
  await page.getByLabel("Sensitivity metric").selectOption("impliedGrowth");
  await expect(page.locator(".heatmap tbody td").first()).toContainText(/%|–/);
  await page.getByRole("button", { name: "Scenarios" }).click();
  await expect(
    page.getByRole("img", {
      name: "Simulated distribution of intrinsic value",
    }),
  ).toBeVisible();
  await page.getByLabel("Bear weight").fill("50");
  await expect(
    page.getByText(/Weights are normalised by their sum \(125\)/),
  ).toBeVisible();
  await page.getByRole("button", { name: /^Evidence/ }).click();
  await expect(
    page.getByRole("heading", { name: "Evidence timeline" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Model branch" }).first().click();
  await expect(page.getByLabel("Event probability")).toBeVisible();
  await page.getByRole("button", { name: "Financials" }).click();
  await expect(
    page.getByRole("heading", { name: "Historical financials" }),
  ).toBeVisible();
  await page.getByLabel("Forecast branch").selectOption("event");
  await expect(
    page.getByRole("heading", { name: "Forecast statements" }),
  ).toBeVisible();
});

test("search, theme, import and PDF export work", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Search snapshots" }).click();
  await page.getByLabel("Ticker or issuer").fill("meridian");
  await page.getByRole("button", { name: /MERIDIAN Enterprise/ }).click();
  await expect(
    page.getByRole("heading", { name: "Meridian Systems" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Dark theme" }).click();
  await expect(page.locator(".terminal")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "Import snapshot" }).click();
  await page.getByRole("button", { name: "Load template" }).click();
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Analyst snapshot" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Research PDF" }).click();
  expect((await download).suggestedFilename()).toBe("ANALYST-reverse-dcf.pdf");
});

test("production route contracts and dataset boundaries", async ({
  request,
  page,
}) => {
  const cases = await request.get("/api/cases");
  expect(cases.ok()).toBeTruthy();
  const casesBody = await cases.json();
  expect(casesBody.cases).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: "demo", mode: "synthetic" }),
  ]));
  const r = await request.post("/api/analysis", { data: { input: testInput } });
  expect(r.status()).toBe(200);
  expect(r.headers()["cache-control"]).toBe("no-store");
  expect((await r.json()).solution.status).toBe("solved");
  const payload = {
    v: 1,
    caseId: "demo",
    assumptions: { ...defaults, years: 6 },
    overlay: null,
    solveFor: "margin",
  };
  const result = await request.post("/api/analysis", {
    data: { session: { ...payload, caseId: "missing" } },
  });
  expect(result.status()).toBe(404);
  expect(
    (
      await request.post("/api/analysis", {
        data: { input: { ...testInput, company: { price: 0 } } },
      })
    ).status(),
  ).toBe(422);
  expect(
    (
      await request.post("/api/analysis", {
        data: Buffer.from("{"),
        headers: { "Content-Type": "application/json" },
      })
    ).status(),
  ).toBe(400);
  expect(
    (
      await request.post("/api/analysis", {
        data: { padding: "x".repeat(13000) },
      })
    ).status(),
  ).toBe(413);
  expect(
    (
      await request.post("/api/export/zip", { data: { input: testInput } })
    ).status(),
  ).toBe(404);
  for (const format of ["csv", "md", "pdf"]) {
    const file = await request.post("/api/export/" + format, {
      data: { input: testInput },
    });
    expect(file.ok()).toBeTruthy();
    expect(file.headers()["content-disposition"]).toContain(
      "MERIDIAN-reverse-dcf." + format,
    );
    expect((await file.body()).length).toBeGreaterThan(100);
  }
  await page.goto("/?snapshot=" + encodeURIComponent(JSON.stringify(payload)));
  await expect(
    page.getByRole("heading", { name: "Meridian Systems" }),
  ).toBeVisible();
  await expect(page.getByLabel("Solve for")).toHaveValue("margin");
  await expect(page.getByLabel("Years", { exact: true })).toHaveValue("6");
});
