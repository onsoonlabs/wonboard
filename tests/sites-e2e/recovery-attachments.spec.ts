import { expect, test } from "@playwright/test";
import { newDraft } from "@wonboard/document";
import { syntheticPng } from "../helpers/sites-runtime";

const headers = { "X-Wonboard-Test-User": "owner-fixture", Origin: "http://127.0.0.1:5174" };

test("attachments stay locked with the editor until a recovery copy is recovered or discarded", async ({ page, context, request }) => {
  expect((await request.post("/__sites-test/reset")).status()).toBe(204);
  await context.setExtraHTTPHeaders(headers);
  expect((await request.post("/api/sites/setup", { headers, data: { accepted: true, locale: "en" } })).status()).toBe(200);
  const document = { ...newDraft("en").document, title: "Private draft" }, path = `/api/documents/${document.documentId}`;
  expect((await request.put(path, { headers, data: document })).status()).toBe(200);
  await page.goto("/");
  await page.route(`**${path}`, route => route.request().method() === "PUT"
    ? route.fulfill({ status: 503, json: { error: "storageFailed" } }) : route.continue());
  await page.locator(".tiptap").fill("Unsent edits");
  await expect(page.locator(".notice.error")).toBeVisible();
  await page.close();
  page = await context.newPage();
  await page.goto("/");
  await expect(page.locator(".recovery-notice")).toHaveCount(1);
  await page.getByRole("tab", { name: "Attachments 0", exact: true }).click();
  const drop = page.locator(".attachment-drop"), choose = page.getByRole("button", { name: "Choose files" });
  const dropPhoto = () => drop.evaluate((node, bytes) => {
    const data = new DataTransfer();
    data.items.add(new File([new Uint8Array(bytes)], "photo.png", { type: "image/png" }));
    node.dispatchEvent(new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true }));
  }, [...syntheticPng]);
  await expect(choose).toBeDisabled();
  await expect(page.getByRole("button", { name: "Insert video" })).toBeDisabled();
  await dropPhoto();
  await page.waitForTimeout(500);
  await expect(page.locator(".tiptap .wb-media")).toHaveCount(0);
  await page.getByRole("button", { name: "Discard copy" }).click();
  await expect(choose).toBeEnabled();
  await dropPhoto();
  await expect(page.locator(".tiptap .wb-media img")).toHaveCount(1);
  await expect(page.getByText("Saved to my Site", { exact: true })).toBeVisible();
  expect(Object.keys((await (await request.get(path, { headers })).json()).media)).toHaveLength(1);
});
