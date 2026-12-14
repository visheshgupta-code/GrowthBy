import { expect, test } from "@playwright/test";
import { execFileSync, spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";

test("ticker-only lookup loads a private snapshot on loopback", async ({
  page,
  request,
}, info) => {
  const publicResponse = await request.post("/api/local-nse", {
    data: { ticker: "EXAMPLE" },
  });
  expect(publicResponse.status()).toBe(404);
  const root = await mkdtemp(join(tmpdir(), "impliedby-nse-test-"));
  const port = 3270 + info.parallelIndex;
  const origin = "http://127.0.0.1:" + port;
  let app: ReturnType<typeof spawn> | undefined;
  try {
    execFileSync("python3", ["test/nse_lookup_test.py", root]);
    app = spawn(
      process.execPath,
      ["scripts/start-local-nse.mjs", "start", String(port)],
      {
        env: {
          ...process.env,
          IMPLIEDBY_NSE_CONFIG: join(root, "impliedby-nse.config.json"),
        },
        stdio: "ignore",
      },
    );
    await expect
      .poll(async () => (await request.get(origin).catch(() => null))?.status())
      .toBe(200);
    for (const headers of [
      { origin: "https://example.com" },
      {},
      { origin, "sec-fetch-site": "cross-site" },
    ]) {
      const response = await request.post(origin + "/api/local-nse", {
        headers: headers as Record<string, string>,
        data: { ticker: "EXAMPLE" },
      });
      expect(response.status()).toBe(404);
    }
    await page.goto(origin);
    await page.getByRole("button", { name: "Search snapshots" }).click();
    const ticker = page.getByRole("textbox", { name: "Ticker or issuer" });
    await ticker.fill("wrong");
    await page.getByRole("button", { name: "Load from NSE" }).click();
    await expect(page.getByRole("dialog").getByRole("alert")).toHaveText(
      /No supported audited annual filing/,
    );
    await ticker.fill("example");
    await ticker.press("Enter");
    await expect(
      page.getByRole("heading", { name: "Example Industries" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Financials" }).click();
    await expect(
      page.getByRole("heading", { name: "Historical financials" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Reference price history" }),
    ).toBeVisible();
    const registry = await (await request.get(origin + "/api/cases")).text();
    expect(registry).not.toContain("Example Industries");
    expect(
      await page.evaluate(() => JSON.stringify(localStorage)),
    ).not.toContain("Example Industries");
    expect(page.url()).toBe(origin + "/");
  } finally {
    if (app?.pid && app.exitCode === null && app.signalCode === null) {
      const exit = once(app, "exit");
      app.kill("SIGTERM");
      await exit;
    }
    await rm(root, { recursive: true, force: true });
  }
});
