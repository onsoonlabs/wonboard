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

test("all-document backup reads the open saved document again, but keeps unsaved edits", async ({ page, context, request }) => {
  await context.setExtraHTTPHeaders(headers);
  expect((await request.post("/__sites-test/reset")).status()).toBe(204);
  expect((await request.post("/api/sites/setup", { headers, data: { accepted: true, locale: "en" } })).status()).toBe(200);
  async function backup() {
    await page.getByRole("button", { name: "Save to PC", exact: true }).click();
    const downloading = page.waitForEvent("download");
    await page.getByRole("button", { name: "Back up all documents (.zip)", exact: true }).click();
    const entries = unzipSync(new Uint8Array(await readFile((await (await downloading).path())!)));
    const manifest = JSON.parse(strFromU8(entries["manifest.json"]));
    await page.keyboard.press("Escape");
    return { titles: manifest.documents.map((item: { title: string }) => item.title), skipped: manifest.skipped, entries };
  }
  await page.goto("/");
  const title = page.getByRole("textbox", { name: "Add title" });
  await expect(title).toBeVisible();
  // 첫 화면의 빈 글은 저장된 적이 없다.
  expect(await backup()).toMatchObject({ titles: [], skipped: [] });

  const document = { ...newDraft("en").document, documentId: "open", title: "Opened" };
  const save = (data: object) => request.put("/api/documents/open", { headers, data });
  expect((await save(document)).status()).toBe(200);
  await page.reload();
  await expect(title).toHaveValue("Opened");
  expect((await save({ ...document, revision: 1, title: "Edited on another device" })).status()).toBe(200);
  const edited = await backup();
  expect(edited).toMatchObject({ titles: ["Edited on another device"], skipped: [] });
  expect(JSON.parse(strFromU8(unzipSync(edited.entries["open.zip"])["document.json"])).title).toBe("Edited on another device");
  await expect(title).toHaveValue("Opened");

  const trashedAt = new Date().toISOString();
  expect((await save({ ...document, revision: 2, title: "Edited on another device", trashedAt })).status()).toBe(200);
  expect(await backup()).toMatchObject({ titles: [], skipped: [] });

  // 저장하지 못한 수정은 저장소에 없으니 화면의 내용을 담는다.
  await page.route("**/api/documents/open", route => route.request().method() === "PUT" ? route.abort() : route.continue());
  await title.fill("Only here");
  await expect(page.getByRole("alert").filter({ hasText: "Could not save. Your changes" })).toBeVisible();
  expect((await backup()).titles).toEqual(["Only here"]);
});
