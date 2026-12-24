import { test as base, expect, chromium, type BrowserContext, type Page } from "@playwright/test";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

const chromeDir = resolve("dist-extension/chrome");

export const test = base.extend<{ extension: { context: BrowserContext; id: string; allowed: string[] } }>({
  extension: async ({}, use, testInfo) => {
    if (!existsSync(resolve(chromeDir, "manifest.json"))) throw new Error("Run `pnpm build:extension` first.");
    const context = await chromium.launchPersistentContext(testInfo.outputPath("profile"), {
      channel: "chromium",
      locale: "en-US",
      viewport: { width: 1200, height: 860 },
      acceptDownloads: true,
      args: [`--disable-extensions-except=${chromeDir}`, `--load-extension=${chromeDir}`],
    });
    // 확장 밖으로 나가는 요청은 막고, 끝날 때 하나라도 있으면 실패한다. 확장 페이지(chrome-extension://)와
    // 그 안에서 만든 data:·blob: 주소만 안쪽이다. 시험이 일부러 여는 모의 페이지는 `allowed`에 정확한 주소를 넣고
    // 직접 route로 응답한다(나중에 등록한 route가 먼저 받는다).
    const outside: string[] = [], allowed: string[] = [];
    const external = /^(?!chrome-extension:|data:|blob:|about:)/;
    // 실패 로그에 글 내용이 섞이지 않게 쿼리와 본문은 남기지 않는다.
    const note = (address: string) => { if (!allowed.includes(address)) outside.push(address.replace(/[?#].*$/s, "")); };
    await context.route(external, route => route.abort());
    await context.routeWebSocket(/.*/, socket => { note(socket.url()); void socket.close(); });
    context.on("request", request => { if (external.test(request.url())) note(request.url()); });
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
    const id = new URL(worker.url()).host;
    await use({ context, id, allowed });
    await context.close();
    expect(outside, "확장 밖으로 나간 요청").toEqual([]);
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
