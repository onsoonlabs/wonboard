import { expect, test, type APIRequestContext, type BrowserContext } from "@playwright/test";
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
