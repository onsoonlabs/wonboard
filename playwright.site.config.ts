import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/site-e2e", workers: 1, fullyParallel: false, timeout: 45_000,
  outputDir: "./test-results/site", reporter: "list",
  use: { baseURL: "http://127.0.0.1:5175", locale: "ko-KR", screenshot: "only-on-failure", serviceWorkers: "block" },
  webServer: {
    command: "node scripts/build-site.mjs && node node_modules/vite/bin/vite.js preview site --host 127.0.0.1 --port 5175 --strictPort",
    url: "http://127.0.0.1:5175/install.html", reuseExistingServer: false,
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"],
    channel: process.env.WONBOARD_TEST_CHANNEL === "chrome" ? "chrome" : undefined } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } }],
});
