import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import { newDraft } from "@wonboard/document";

// 서버 목록은 본문 앞 300자만 준다. 그 뒤에 있는 낱말도 찾아야 한다.
const headers = { "X-Wonboard-Test-User": "owner-fixture", Origin: "http://127.0.0.1:5174" };
test.beforeEach(async ({ request, context }) => {
  expect((await request.post("/__sites-test/reset")).status()).toBe(204);
  await context.setExtraHTTPHeaders(headers);
  expect((await request.post("/api/sites/setup", { headers, data: { accepted: true, locale: "en" } })).status()).toBe(200);
});
async function put(request: APIRequestContext, documentId: string, title: string, text: string, day: number, revision = 0) {
  const document = { ...newDraft("en").document, documentId, title, revision, updatedAt: `2026-01-0${day}T00:00:00.000Z`,
    content: { type: "doc" as const, content: [{ type: "paragraph" as const, content: [{ type: "text" as const, text }] }] } };
  expect((await request.put(`/api/documents/${documentId}`, { headers, data: document })).status()).toBe(200);
}
async function open(page: Page, request: APIRequestContext) {
  await put(request, "long", "Long post", "가".repeat(300) + " harbour", 1);
  await put(request, "short", "Short post", "nothing here", 2);
  await put(request, "open", "Open post", "nothing here either", 3);
  await page.goto("/");
  await expect(page.getByRole("textbox", { name: "Document body" })).toContainText("nothing here either");
}
const search = (page: Page) => page.getByRole("searchbox", { name: "Search titles and text" });
const rows = (page: Page) => page.locator('.document-list[aria-label="My writing"] > button strong');

test("search reaches the text after the first 300 characters of a post that is not open", async ({ page, request }) => {
  const read: string[] = [];
  page.on("request", item => { const id = /\/api\/documents\/(\w+)$/.exec(item.url())?.[1]; if (id && item.method() === "GET") read.push(id); });
  await open(page, request);
  expect(read).toEqual(["open"]);
  await search(page).fill("harbour");
  await expect(rows(page)).toHaveText(["Long post"]);
  await expect(page.locator(".document-list mark")).toHaveText("harbour");
  await search(page).fill("harb");
  await expect(page.locator(".document-list mark")).toHaveText("harb");
  // 짧은 글은 목록으로 충분하고, 한 번 읽은 글은 다시 읽지 않는다.
  expect(read).toEqual(["open", "long"]);
  await rows(page).click();
  await expect(page.getByRole("textbox", { name: "Document body" })).toContainText("harbour");
});

test("search says so when a post could not be read to the end, and tries again next time", async ({ page, request }) => {
  await open(page, request);
  await page.route("**/api/documents/long", route => route.fulfill({ status: 503, json: { error: "storageFailed" } }));
  await search(page).fill("harbour");
  await expect(page.getByText("The full text of 1 post could not be searched.")).toBeVisible();
  await expect(rows(page)).toHaveCount(0);
  await page.unroute("**/api/documents/long");
  await search(page).fill("");
  await expect(page.getByText("could not be searched")).toHaveCount(0);
  await search(page).fill("harbour");
  await expect(rows(page)).toHaveText(["Long post"]);
});

test("search shows that it is still reading long posts", async ({ page, request }) => {
  await open(page, request);
  let release = () => {}, reads = 0;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/documents/long", async route => { reads++; await held; await route.continue(); });
  await search(page).fill("harbour");
  await expect(page.getByText("Searching the rest of long posts…")).toBeVisible();
  // 그동안 열린 글이 저장돼도 읽던 글을 처음부터 다시 읽지 않는다.
  await page.getByRole("textbox", { name: "Document body" }).fill("Editing while searching");
  await expect(page.locator(".save-state")).toHaveText("Saved to my Site");
  release();
  await expect(rows(page)).toHaveText(["Long post"]);
  await expect(page.getByText("Searching the rest of long posts…")).toHaveCount(0);
  expect(reads).toBe(1);
});

test("search uses the newer text after another device changes a long post", async ({ page, request }) => {
  await open(page, request);
  await search(page).fill("harbour");
  await expect(rows(page)).toHaveText(["Long post"]);
  await put(request, "long", "Long post", "가".repeat(300) + " mountain", 1, 1);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(rows(page)).toHaveCount(0);
  await search(page).fill("mountain");
  await expect(rows(page)).toHaveText(["Long post"]);
});

test("search does not show the new text of a post under its old title", async ({ page, request }) => {
  await put(request, "gone", "Gone post", "가".repeat(300) + " old", 1);
  await open(page, request);
  await expect(rows(page)).toHaveCount(4);
  // 다른 기기에서 하나는 고치고 하나는 고쳐서 휴지통에 넣었다. 이 화면의 목록은 아직 옛것이다.
  await put(request, "long", "Renamed post", "가".repeat(300) + " mountain", 1, 1);
  const stored = await (await request.get("/api/documents/gone", { headers })).json();
  expect((await request.put("/api/documents/gone", { headers, data: { ...stored, title: "Trashed post", trashedAt: new Date().toISOString(),
    content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "가".repeat(300) + " mountain" }] }] } } })).status()).toBe(200);
  await search(page).fill("mountain");
  await expect(page.getByText("The full text of 1 post could not be searched.")).toBeVisible();
  await expect(rows(page)).toHaveCount(0);
  await search(page).fill("post");
  await expect(rows(page)).toHaveText(["Open post", "Short post", "Long post"]);
  await search(page).fill("mountain");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(rows(page)).toHaveText(["Renamed post"]);
  await expect(page.getByText("could not be searched")).toHaveCount(0);
});

test("ending a search cancels what it was still reading and lets go of the text", async ({ page, request }) => {
  await open(page, request);
  let release = () => {}, reads = 0, cancelled = 0;
  const held = new Promise<void>(resolve => { release = resolve; });
  page.on("requestfailed", item => { if (item.url().endsWith("/api/documents/long")) cancelled++; });
  await page.route("**/api/documents/long", async route => { reads++; await held; await route.continue().catch(() => {}); });
  for (let round = 1; round <= 3; round++) {
    await search(page).fill("harbour");
    await expect.poll(() => reads).toBe(round);
    await search(page).fill("");
    await expect.poll(() => cancelled).toBe(round);
  }
  await expect(page.getByText("could not be searched")).toHaveCount(0);
  release();
  await search(page).fill("harbour");
  await expect(rows(page)).toHaveText(["Long post"]);
  // 검색어를 고치는 동안은 읽은 본문을 다시 쓰고, 검색을 끝내면 놓아준다.
  await search(page).fill("harb");
  await expect(rows(page)).toHaveText(["Long post"]);
  expect(reads).toBe(4);
  await search(page).fill("");
  await expect(rows(page)).toHaveCount(3);
  await search(page).fill("harbour");
  await expect(rows(page)).toHaveText(["Long post"]);
  expect(reads).toBe(5);
});
