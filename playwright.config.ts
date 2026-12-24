import { defineConfig, devices } from "@playwright/test";
import { baseURL, port } from "./tests/e2e/server.ts";

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 45000,
  fullyParallel: true,
  workers: 2,
  reporter: "list",
  // macOS 전용 절대 경로를 쓰면 /private 이 없는 리눅스에서 만들지 못해 시험이
  // 시작도 못 하고 권한 오류로 죽는다. 저장소 안의 상대 경로로 둔다(gitignore).
  outputDir: "./test-results",
  use: {
    baseURL,
    locale: "en-US",
    viewport: { width: 948, height: 815 },
    screenshot: "only-on-failure",
    // 드물게 나는 실패의 원인(콘솔·요청·DOM)을 남긴다(#60). 통과한 시험의 trace는 지운다.
    trace: "retain-on-failure",
  },
  webServer: {
    command: `node node_modules/vite/bin/vite.js --host 127.0.0.1 --port ${port} --strictPort`,
    url: baseURL,
    reuseExistingServer: false,
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"],
      channel: process.env.WONBOARD_TEST_CHANNEL === "chrome" ? "chrome" : undefined } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
});
