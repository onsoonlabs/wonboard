import { expect, test } from "@playwright/test";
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
