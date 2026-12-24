import { test, expect } from "@playwright/test";
import { newDraft } from "@wonboard/document";
import { createHash } from "node:crypto";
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

test("retrying a failed Sites duplicate does not pile up attachments in the library", async ({ page, request }) => {
  const headers = { "X-Wonboard-Test-User": "owner-fixture", Origin: "http://127.0.0.1:5174" };
  const bytes = Buffer.from("private notes");
  expect((await request.put("/api/files/notes?name=notes.txt", { headers: { ...headers, "Content-Type": "text/plain" }, data: bytes })).status()).toBe(201);
  const { document } = newDraft("en");
  document.title = "Original";
  document.files = { notes: { id: "notes", originalName: "notes.txt", mime: "text/plain", size: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") } };
  document.content = { type: "doc", content: [{ type: "paragraph", content: [{ type: "fileRef", attrs: { fileId: "notes", label: "notes.txt" } }] }] };
  expect((await request.put(`/api/documents/${document.documentId}`, { headers, data: document })).status()).toBe(200);
  const files = async () => (await (await request.get("/api/files", { headers })).json()) as { id: string; revision: number }[];
  let attempts = 0;
  await page.route("**/api/documents/*", route => route.request().method() === "PUT"
    ? (attempts++, route.fulfill({ status: 503, json: { error: "storageFailed" } })) : route.continue());
  await page.goto("/");
  const duplicate = page.getByRole("button", { name: "Duplicate post" });
  for (let attempt = 1; attempt <= 3; attempt++) {
    await duplicate.click();
    await expect.poll(() => attempts).toBe(attempt);
    await expect(duplicate).toBeEnabled();
    expect(await files()).toHaveLength(2);
  }
  // 남은 파일을 사용자가 보관함에서 지워도 다음 복제가 막힌 채로 남지 않는다.
  const left = (await files()).find(file => file.id !== "notes")!;
  await request.patch(`/api/files/${left.id}`, { headers, data: { revision: left.revision, trashedAt: "requested" } });
  expect((await request.delete(`/api/files/${left.id}`, { headers, data: { revision: left.revision + 1 } })).status()).toBe(200);
  await request.post("/api/files/cleanup", { headers, data: {} });
  await page.unroute("**/api/documents/*");
  await duplicate.click();
  await expect(page.getByRole("status").filter({ hasText: "Could not duplicate" })).toBeVisible();
  await duplicate.click();
  await expect(page.getByRole("textbox", { name: "Add title" })).toHaveValue("Original copy");
  expect(await files()).toHaveLength(2);
});

test("retrying a Sites duplicate whose response was lost opens the copy that was already saved", async ({ page, request }) => {
  const headers = { "X-Wonboard-Test-User": "owner-fixture", Origin: "http://127.0.0.1:5174" };
  const { document } = newDraft("en");
  document.title = "Original";
  document.content = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Body" }] }] };
  expect((await request.put(`/api/documents/${document.documentId}`, { headers, data: document })).status()).toBe(200);
  const titles = async () => (await (await request.get("/api/documents", { headers })).json()).documents
    .map((item: { title: string }) => item.title).sort();
  let lost = 0, unread = 0;
  await page.route("**/api/documents/*", async route => {
    // 다시 시도할 때 저장된 사본을 확인하는 요청이 한 번 실패한다.
    if (route.request().method() === "GET" && lost && !unread++) return route.fulfill({ status: 503, json: { error: "storageFailed" } });
    if (route.request().method() !== "PUT" || lost) return route.continue();
    lost++;
    await route.fetch();
    await route.abort("connectionreset");
  });
  await page.goto("/");
  const duplicate = page.getByRole("button", { name: "Duplicate post" }), title = page.getByRole("textbox", { name: "Add title" });
  await duplicate.click();
  await expect(page.getByRole("status").filter({ hasText: "Could not duplicate" })).toBeVisible();
  expect(await titles()).toEqual(["Original", "Original copy"]);
  await duplicate.click();
  await expect.poll(() => unread).toBe(1);
  await expect(duplicate).toBeEnabled();
  await duplicate.click();
  await expect(title).toHaveValue("Original copy");
  expect(await titles()).toEqual(["Original", "Original copy"]);
  await expect(page.locator('.document-list[aria-label="My writing"] > button')).toHaveCount(2);
  // 성공한 뒤 원본을 다시 복제하면 새 사본이 생긴다.
  await page.locator('.document-list[aria-label="My writing"] > button').filter({ hasNotText: "Original copy" }).click();
  await expect(title).toHaveValue("Original");
  await duplicate.click();
  await expect.poll(titles).toEqual(["Original", "Original copy", "Original copy"]);
});

test("retrying a lost Sites duplicate keeps the post settings changed in between", async ({ page, request }) => {
  const headers = { "X-Wonboard-Test-User": "owner-fixture", Origin: "http://127.0.0.1:5174" };
  const { document } = newDraft("en"), path = `/api/documents/${document.documentId}`;
  document.title = "Original";
  document.content = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Body" }] }] };
  expect((await request.put(path, { headers, data: document })).status()).toBe(200);
  let lost = 0;
  await page.route("**/api/documents/*", async route => {
    if (route.request().method() !== "PUT" || lost++) return route.continue();
    await route.fetch();
    await route.abort("connectionreset");
  });
  await page.goto("/");
  const duplicate = page.getByRole("button", { name: "Duplicate post" }), title = page.getByRole("textbox", { name: "Add title" });
  await duplicate.click();
  await expect(page.getByRole("status").filter({ hasText: "Could not duplicate" })).toBeVisible();
  const rename = page.locator(".rename-choice input");
  if (!await rename.isVisible()) await page.getByRole("button", { name: /^Attachments/ }).first().click();
  await rename.uncheck();
  await expect.poll(async () => (await (await request.get(path, { headers })).json()).autoRenameAttachments).toBe(false);
  await duplicate.click();
  await expect(title).toHaveValue("Original copy");
  const documents = (await (await request.get("/api/documents", { headers })).json()).documents as { title: string; documentId: string }[];
  const copies = documents.filter(item => item.title === "Original copy");
  const settings = await Promise.all(copies.map(async item => (await (await request.get(`/api/documents/${item.documentId}`, { headers })).json()).autoRenameAttachments));
  expect(settings.sort()).toEqual([false, undefined]);
});
