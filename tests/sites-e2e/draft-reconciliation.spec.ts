import { expect, test, type APIRequestContext, type BrowserContext, type Page } from "@playwright/test";
import { newDraft } from "@wonboard/document";

test("resume retries a remote read interrupted by IME composition", async ({ page, context, request }) => {
  const headers = { "X-Wonboard-Test-User": "owner-fixture", Origin: "http://127.0.0.1:5174" };
  expect((await request.post("/__sites-test/reset")).status()).toBe(204);
  await context.setExtraHTTPHeaders(headers);
  expect((await request.post("/api/sites/setup", { headers, data: { accepted: true, locale: "en" } })).status()).toBe(200);
  const { document } = newDraft("en");
  const path = `/api/documents/${document.documentId}`;
  async function save(title: string, revision: number) {
    expect((await request.put(path, { headers, data: { ...document, title, revision } })).status()).toBe(200);
  }
  await save("Original", 0);
  await page.goto("/");
  const title = page.getByRole("textbox", { name: "Add title" });
  await expect(title).toHaveValue("Original");

  await page.route(`**${path}`, async route => {
    const response = await route.fetch();
    await title.dispatchEvent("compositionstart");
    await save("Latest", 2);
    await route.fulfill({ response });
  }, { times: 1 });
  const read = page.waitForResponse(response => response.url().endsWith(path));
  await save("Intermediate", 1);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await (await read).finished();
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await expect(title).toHaveValue("Original");
  await title.dispatchEvent("compositionend");
  await expect(title).toHaveValue("Latest");
});

const owner = { "X-Wonboard-Test-User": "owner-fixture", Origin: "http://127.0.0.1:5174" };
async function library(request: APIRequestContext, context: BrowserContext, ...titles: string[]) {
  expect((await request.post("/__sites-test/reset")).status()).toBe(204);
  await context.setExtraHTTPHeaders(owner);
  expect((await request.post("/api/sites/setup", { headers: owner, data: { accepted: true, locale: "en" } })).status()).toBe(200);
  const paths: string[] = [];
  for (const title of titles) {
    const document = { ...newDraft("en").document, title }, path = `/api/documents/${document.documentId}`;
    expect((await request.put(path, { headers: owner, data: document })).status()).toBe(200);
    paths.push(path);
  }
  const read = async (path: string) => (await request.get(path, { headers: owner })).json();
  const change = async (path: string, fields: object) =>
    expect((await request.put(path, { headers: owner, data: { ...await read(path), ...fields } })).status()).toBe(200);
  return { paths, read, change };
}
const trash = () => ({ trashedAt: new Date().toISOString() });

test("emptying the trash removes only the documents shown when it was confirmed", async ({ page, context, request }) => {
  const { paths: [shown, restored, later], read, change } = await library(request, context, "Shown", "Restored", "Later", "Open");
  await change(shown, trash()); await change(restored, trash());
  await page.goto("/");
  await page.locator(".writing-library > footer").getByRole("button", { name: /^Trash/ }).click();
  await expect(page.locator(".trash-row")).toHaveCount(2);
  await page.getByRole("button", { name: "Empty trash", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Empty trash" });
  await expect(dialog).toBeVisible();
  // 확인창을 연 뒤에 다른 화면이 하나를 되살리고 하나를 버린다.
  await change(restored, { trashedAt: undefined }); await change(later, trash());
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.locator(".trash-row").filter({ hasText: "Later" })).toHaveCount(1);
  await dialog.getByRole("button", { name: "Empty trash", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".trash-row")).toHaveText([/Later/]);
  expect((await request.get(shown, { headers: owner })).status()).toBe(404);
  expect((await read(later)).title).toBe("Later");
  expect((await read(restored)).trashedAt).toBeUndefined();
});

for (const when of ["start", "resume"] as const)
  test(`a document moved to trash while it is being read on ${when} does not open for editing`, async ({ page, context, request }) => {
    const { paths: [other, moved], read, change } = await library(request, context, "Other", "Moved");
    const title = page.getByRole("textbox", { name: "Add title" });
    if (when === "resume") {
      await page.goto("/");
      await expect(title).toHaveValue("Moved");
      await change(moved, { title: "Moved again" });
    }
    let raced = false;
    await page.route(`**${moved}`, async route => {
      if (route.request().method() === "GET" && !raced) { raced = true; await change(moved, trash()); }
      await route.continue();
    });
    if (when === "start") await page.goto("/"); else await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(title).toHaveValue("Other");
    expect(raced).toBe(true);
    await title.fill("Other continued");
    await expect.poll(async () => (await read(other)).title).toBe("Other continued");
    expect((await read(moved)).title).toBe(when === "start" ? "Moved" : "Moved again");
  });

const resume = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event("focus")));
/** 처음 여는 동안만 서버가 답하지 못한다. 풀면 그대로 통과시킨다. */
async function outage(page: Page, url: string) {
  let down = true;
  await page.route(url, route => down && route.request().method() === "GET" ? route.fulfill({ status: 503, json: { error: "storageFailed" } }) : route.fallback());
  return () => { down = false; };
}

test("a first read that fails is explained, and the posts open once the Site answers again", async ({ page, context, request }) => {
  await library(request, context, "Older", "Newest");
  const restore = await outage(page, "**/api/documents?after=*");
  await page.goto("/");
  const title = page.getByRole("textbox", { name: "Add title" }), rows = page.locator('.document-list[aria-label="My writing"] > button strong');
  await expect(page.getByRole("alert")).toContainText("Could not read your posts from your Site");
  await expect(title).toHaveValue("");
  await resume(page);
  await expect(page.getByRole("alert")).toContainText("Could not read your posts from your Site");
  restore();
  await resume(page);
  await expect(title).toHaveValue("Newest");
  await expect(rows).toHaveText(["Newest", "Older"]);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("writing after a failed first read keeps the new post and brings the others back once it is saved", async ({ page, context, request }) => {
  await library(request, context, "Older", "Newest");
  const restore = await outage(page, "**/api/documents?after=*");
  await page.goto("/");
  const title = page.getByRole("textbox", { name: "Add title" }), rows = page.locator('.document-list[aria-label="My writing"] > button strong');
  await expect(page.getByRole("alert")).toContainText("Could not read your posts from your Site");
  await title.fill("Started offline");
  await expect(page.locator(".save-state")).toHaveText("Saved to my Site");
  // 저장에 성공해도 목록을 읽지 못한 사실을 숨기지 않는다.
  await expect(page.getByRole("alert")).toContainText("Could not read your posts from your Site");
  restore();
  await title.press("End");
  await title.pressSequentially("!");
  await expect(rows).toHaveText(["Started offline!", "Newest", "Older"]);
  await expect(title).toHaveValue("Started offline!");
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("a recovery copy is shown while the Site cannot be read, and is kept until its state is known", async ({ page, context, request }) => {
  const { paths: [path], read } = await library(request, context, "On the Site");
  const document = await read(path);
  await page.goto("/");
  await expect(page.getByRole("textbox", { name: "Add title" })).toHaveValue("On the Site");
  await page.evaluate(async document => {
    const moduleUrl = "/apps/client/src/recoveryCache.ts";
    const { cacheRecovery } = await import(moduleUrl);
    await cacheRecovery({ document: { ...document, title: "Never sent" }, blobs: {} });
  }, document);
  const restore = await outage(page, "**/api/documents?after=*");
  await page.reload();
  const copy = page.locator(".recovery-notice");
  await expect(copy).toContainText("Never sent");
  await expect(copy.getByRole("button", { name: "Recover edits" })).toBeDisabled();
  await expect(copy.getByRole("button", { name: "Recover as new document" })).toHaveCount(0);
  await expect(copy.getByRole("button", { name: "Download backup (.zip)" })).toBeEnabled();
  expect((await read(path)).title).toBe("On the Site");
  restore();
  await resume(page);
  await copy.getByRole("button", { name: "Recover edits" }).click();
  await expect(copy).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Add title" })).toHaveValue("Never sent");
  await expect.poll(async () => (await read(path)).title).toBe("Never sent");
});

test("one post that cannot be read does not hide the others", async ({ page, context, request }) => {
  const { paths: [, broken] } = await library(request, context, "Healthy", "Broken");
  const restore = await outage(page, `**${broken}`);
  await page.goto("/");
  const title = page.getByRole("textbox", { name: "Add title" }), rows = page.locator('.document-list[aria-label="My writing"] > button');
  await expect(page.getByRole("alert")).toContainText("Could not read your posts from your Site");
  await rows.filter({ hasText: "Healthy" }).click();
  await expect(title).toHaveValue("Healthy");
  await expect(page.getByRole("alert")).toHaveCount(0);
  restore();
  await rows.filter({ hasText: "Broken" }).click();
  await expect(title).toHaveValue("Broken");
});
