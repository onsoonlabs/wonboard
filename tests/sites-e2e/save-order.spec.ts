import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { newDraft, type WriterDocument } from "@wonboard/document";

// 저장이 늦거나 실패하는 동안 더 쓰고 다른 글로 넘어갈 때, 어떤 내용을 어떤 순서로 보내는지 고정한다.
const headers = { "X-Wonboard-Test-User": "owner-fixture", Origin: "http://127.0.0.1:5174" };
test.beforeEach(async ({ request, context }) => {
  expect((await request.post("/__sites-test/reset")).status()).toBe(204);
  await context.setExtraHTTPHeaders(headers);
  expect((await request.post("/api/sites/setup", { headers, data: { accepted: true, locale: "en" } })).status()).toBe(200);
});
const text = (value: string) => ({ type: "doc" as const, content: [{ type: "paragraph" as const, content: [{ type: "text" as const, text: value }] }] });
async function put(request: APIRequestContext, documentId: string, title: string, updatedAt: string) {
  const document = { ...newDraft("en").document, documentId, title, updatedAt, content: text(`${title} original`) };
  expect((await request.put(`/api/documents/${documentId}`, { headers, data: document })).status()).toBe(200);
}
const stored = async (request: APIRequestContext) =>
  (await (await request.get("/api/documents", { headers })).json()).documents as WriterDocument[];
const words = (document: WriterDocument) => JSON.stringify(document.content).match(/"text":"([^"]*)"/)?.[1] ?? "";

/** Alpha를 연 채 첫 저장을 붙잡고 한 번 더 고친 상태. release가 첫 저장을 끝낸다. */
async function editWhileSaving(page: Page, request: APIRequestContext, status = 200) {
  await put(request, "b", "Beta", "2026-01-01T00:00:00.000Z");
  await put(request, "a", "Alpha", "2026-01-02T00:00:00.000Z");
  const sent: string[] = [];
  let release = () => {};
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/documents/*", async route => {
    if (route.request().method() !== "PUT") return route.continue();
    const document: WriterDocument = route.request().postDataJSON();
    sent.push(`${["a", "b"].includes(document.documentId) ? document.documentId : "new"} r${document.revision} ${words(document)}`.trim());
    if (sent.length > 1) return route.continue();
    await held;
    return status === 200 ? route.continue()
      : route.fulfill({ status, json: { error: status === 409 ? "storageConflict" : "storageFailed" } });
  });
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Document body" });
  await expect(editor).toHaveText("Alpha original");
  await editor.fill("first");
  await expect.poll(() => sent.length).toBe(1);
  await editor.fill("second");
  return { editor, sent, release };
}
/** 읽기 전용이 된 사본은 화면에서 내려받아 확인한다. */
async function frozenCopy(page: Page) {
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download original document JSON", exact: true }).click();
  return words(JSON.parse(await readFile((await (await downloading).path())!, "utf8")));
}
const create = (page: Page) => page.getByRole("button", { name: "New document", exact: true }).first();
const row = (page: Page, title: string) => page.locator('.document-list[aria-label="My writing"] > button').filter({ hasText: title });

test("a new document waits until edits made during a slow save are stored", async ({ page, request }) => {
  const { editor, sent, release } = await editWhileSaving(page, request);
  await create(page).click();
  await expect(editor).toHaveText("second");
  expect(sent).toEqual(["a r1 first"]);
  release();
  await expect(page.getByRole("textbox", { name: "Add title" })).toHaveValue("");
  await expect(page.locator(".save-state")).toHaveText("Saved to my Site");
  expect(sent).toEqual(["a r1 first", "a r2 second", "new r0"]);
  const documents = await stored(request);
  expect(documents).toHaveLength(3);
  expect(documents.find(d => d.documentId === "a")).toMatchObject({ revision: 3, content: { content: [{ content: [{ text: "second" }] }] } });
});

test("edits typed after asking for a new document are stored before it opens", async ({ page, request }) => {
  const { editor, sent, release } = await editWhileSaving(page, request);
  await create(page).click();
  await editor.fill("third");
  release();
  await expect(page.getByRole("textbox", { name: "Add title" })).toHaveValue("");
  await expect(page.locator(".save-state")).toHaveText("Saved to my Site");
  expect(sent).toEqual(["a r1 first", "a r2 third", "new r0"]);
});

test("another document opens only after both edits are stored", async ({ page, request }) => {
  const { editor, sent, release } = await editWhileSaving(page, request);
  await row(page, "Beta").click();
  // 기다리는 동안 더 고칠 수 없다.
  await expect(page.locator(".tiptap")).toHaveAttribute("contenteditable", "false");
  await expect(editor).toHaveText("second");
  release();
  await expect(editor).toHaveText("Beta original");
  await expect(page.locator(".tiptap")).toHaveAttribute("contenteditable", "true");
  expect(sent).toEqual(["a r1 first", "a r2 second"]);
  await row(page, "Alpha").click();
  await expect(editor).toHaveText("second");
});

for (const target of ["new", "Beta"]) test(`a failed save keeps the edited document open instead of ${target}, and the next try stores the latest text`, async ({ page, request }) => {
  const { editor, sent, release } = await editWhileSaving(page, request, 503);
  const open = () => target === "new" ? create(page).click() : row(page, "Beta").click();
  await open();
  release();
  await expect(page.getByRole("alert").filter({ hasText: "Could not save." })).toBeVisible();
  await expect(editor).toHaveText("second");
  await expect(page.locator(".tiptap")).toHaveAttribute("contenteditable", "true");
  expect(sent).toEqual(["a r1 first"]);
  await open();
  await expect(editor).toHaveText(target === "new" ? "" : "Beta original");
  expect(sent.slice(0, 2)).toEqual(["a r1 first", "a r1 second"]);
  expect((await stored(request)).find(d => d.documentId === "a")).toMatchObject({ revision: 2, content: { content: [{ content: [{ text: "second" }] }] } });
});

test("a conflicting save freezes the local copy, and it survives a visit to another document", async ({ page, request }) => {
  const { editor, sent, release } = await editWhileSaving(page, request, 409);
  await row(page, "Beta").click();
  release();
  await expect(page.getByRole("alert").filter({ hasText: "Another tab changed this document" })).toBeVisible();
  expect(await frozenCopy(page)).toBe("second");
  await expect(page.getByText("Read only", { exact: true })).toBeVisible();
  await row(page, "Beta").click();
  await expect(editor).toHaveText("Beta original");
  await expect(page.locator(".tiptap")).toHaveAttribute("contenteditable", "true");
  await row(page, "Alpha").click();
  expect(await frozenCopy(page)).toBe("second");
  await expect(page.getByText("Read only", { exact: true })).toBeVisible();
  expect(sent).toEqual(["a r1 first"]);
});

test("a restored backup waits for the pending edits too", async ({ page, request }) => {
  const { editor, sent, release } = await editWhileSaving(page, request);
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save to PC", exact: true }).click();
  await page.getByRole("button", { name: "Download backup (.zip)", exact: true }).click();
  const backup = await (await downloading).path();
  await page.locator('input[accept=".zip,application/zip"]').last().setInputFiles({ name: "backup.zip", mimeType: "application/zip", buffer: await readFile(backup!) });
  expect(sent).toEqual(["a r1 first"]);
  release();
  await expect.poll(() => sent).toEqual(["a r1 first", "a r2 second", "new r0 second"]);
  await expect(editor).toHaveText("second");
  expect(await stored(request)).toHaveLength(3);
});
