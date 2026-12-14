import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.IMPLIEDBY_E2E_PORT ?? 3167);
export default defineConfig({
  testDir: "./test/e2e",
  fullyParallel: true,
  workers: process.env.CI ? 2 : 3,
  reporter: "list",
  use: { baseURL: "http://127.0.0.1:" + port, trace: "retain-on-failure" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 960 } } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: "npm run start -- --hostname 127.0.0.1 --port " + port,
    url: "http://127.0.0.1:" + port,
    reuseExistingServer: false,
  },
});
