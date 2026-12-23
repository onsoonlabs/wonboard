import { test as base, expect, chromium, type BrowserContext, type Page } from "@playwright/test";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

const chromeDir = resolve("dist-extension/chrome");

export const test = base.extend<{ extension: { context: BrowserContext; id: string; outside: string[] } }>({
  extension: async ({}, use, testInfo) => {
    if (!existsSync(resolve(chromeDir, "manifest.json"))) throw new Error("Run `pnpm build:extension` first.");
    const context = await chromium.launchPersistentContext(testInfo.outputPath("profile"), {
      channel: "chromium",
      locale: "en-US",
      viewport: { width: 1200, height: 860 },
      acceptDownloads: true,
      args: [`--disable-extensions-except=${chromeDir}`, `--load-extension=${chromeDir}`],
    });
    // 확장 밖으로 나가는 요청을 모두 모은다. 확장 페이지(chrome-extension://)와 그 안에서 만든
    // data:·blob: 주소만 안쪽이다.
    const outside: string[] = [];
    context.on("request", request => {
      if (!/^(chrome-extension|data|blob):/.test(request.url())) outside.push(request.url());
    });
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
    const id = new URL(worker.url()).host;
    await use({ context, id, outside });
    await context.close();
  },
});

export async function openEditor(context: BrowserContext, id: string, search = "", width = 1200): Promise<Page> {
  const page = context.pages()[0] ?? await context.newPage();
  // 글 목록 서랍은 처음 열 때의 폭(900px 이상)으로 열림을 정한다. 사이드 패널은 처음부터 좁다.
  await page.setViewportSize({ width, height: 860 });
  page.on("console", message => { if (message.type() === "error" || message.type() === "warning") console.log(`[console.${message.type()}] ${message.text()}`); });
  page.on("pageerror", error => console.log(`[pageerror] ${error.stack ?? error.message}`));
  await page.goto(`chrome-extension://${id}/index.html${search}`);
  await expect(page.getByRole("textbox", { name: "Add title" })).toBeVisible({ timeout: 20000 });
  return page;
}
