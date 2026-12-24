import { test, expect } from "@playwright/test";
import { checkDuplicateFailure, duplicateThenDeleteSource } from "../helpers/duplicate-draft";

test.beforeEach(async ({ request, context }) => {
  const headers = { "X-Wonboard-Test-User": "owner-fixture", Origin: "http://127.0.0.1:5174" };
  expect((await request.post("/__sites-test/reset")).status()).toBe(204);
  await context.setExtraHTTPHeaders(headers);
  expect((await request.post("/api/sites/setup", { headers, data: { accepted: true, locale: "en" } })).status()).toBe(200);
});

test("a Sites duplicate keeps its text, photo and attachment after deleting the source", async ({ page }) => {
  await duplicateThenDeleteSource(page);
});

test("a conflict saving the new document leaves the Sites source selected and editable", async ({ page, request }) => {
  await page.route("**/api/documents/*", async route => {
    const req = route.request();
    if (req.method() === "PUT" && req.postDataJSON().title === "Original copy") {
      await expect(page.getByRole("button", { name: "Duplicate post" })).toBeDisabled();
      await route.fulfill({ status: 409, json: { error: "storageConflict" } });
    } else await route.continue();
  });
  await checkDuplicateFailure(page);
  const { documents } = await (await request.get("/api/documents", { headers: { "X-Wonboard-Test-User": "owner-fixture" } })).json();
  expect(documents).toHaveLength(1);
  expect(JSON.stringify(documents[0].content)).toContain("Latest edits");
});
