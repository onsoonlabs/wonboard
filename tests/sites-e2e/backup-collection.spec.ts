import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { newDraft } from "@wonboard/document";
import { unzipSync, strFromU8 } from "../../packages/document/node_modules/fflate/esm/index.mjs";
import { collectionRoundTrip } from "../helpers/backup-collection";

const headers = { "X-Wonboard-Test-User": "owner-fixture", Origin: "http://127.0.0.1:5174" };

test("all-document backup round trips the Site's documents, photos and attachments", async ({ page, context, request }, testInfo) => {
  test.setTimeout(90_000);
  await context.setExtraHTTPHeaders(headers);
  async function reset() {
    expect((await request.post("/__sites-test/reset")).status()).toBe(204);
    expect((await request.post("/api/sites/setup", { headers, data: { accepted: true, locale: "en" } })).status()).toBe(200);
  }
  await reset();
  await collectionRoundTrip(page, testInfo, "sites", reset);
});

test("backup includes a later document edited between list pages", async ({ page, context, request }) => {
  test.setTimeout(90_000);
  await context.setExtraHTTPHeaders(headers);
  expect((await request.post("/__sites-test/reset")).status()).toBe(204);
  expect((await request.post("/api/sites/setup", { headers, data: { accepted: true, locale: "en" } })).status()).toBe(200);
  // The largest ID is also the oldest document.
  for (let i = 100; i >= 0; i--) {
    const documentId = `d${String(i).padStart(3, "0")}`;
    const data = { ...newDraft("en").document, documentId, title: documentId };
    expect((await request.put(`/api/documents/${documentId}`, { headers, data })).status()).toBe(200);
  }
  await page.goto("/");
  await expect(page.locator(".tiptap")).toBeVisible();
  await page.getByRole("button", { name: "Save to PC", exact: true }).click();
  await page.route(url => url.pathname === "/api/documents", async route => {
    const first = await route.fetch();
    expect((await first.json()).documents).toHaveLength(100);
    const data = { ...newDraft("en").document, documentId: "d100", revision: 1, title: "Edited elsewhere" };
    expect((await request.put("/api/documents/d100", { headers, data })).status()).toBe(200);
    await route.fulfill({ response: first });
  }, { times: 1 });
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Back up all documents (.zip)", exact: true }).click();
  const entries = unzipSync(new Uint8Array(await readFile((await (await downloading).path())!)));
  expect(JSON.parse(strFromU8(unzipSync(entries["d100.zip"])["document.json"]))).toMatchObject({
    documentId: "d100", title: "Edited elsewhere" });
});
