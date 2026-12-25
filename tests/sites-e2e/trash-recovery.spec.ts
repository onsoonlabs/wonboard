import { test, expect, type Page, type APIRequestContext } from "@playwright/test";
import { newDraft, type WriterDocument } from "@wonboard/document";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { syntheticPng } from "../helpers/sites-runtime";
import { unzipSync, strFromU8 } from "../../packages/document/node_modules/fflate/esm/index.mjs";

const headers = { "X-Wonboard-Test-User": "owner-fixture", Origin: "http://127.0.0.1:5174" };
test.beforeEach(async ({ request, context }) => {
  expect((await request.post("/__sites-test/reset")).status()).toBe(204);
  await context.setExtraHTTPHeaders(headers);
  expect((await request.post("/api/sites/setup", { headers, data: { accepted: true, locale: "en" } })).status()).toBe(200);
});
async function seed(request: APIRequestContext, photo = false) {
  const draft = newDraft("en"); draft.document.title = "Private draft";
  draft.document.content.content = [{ type: "paragraph", content: [{ type: "text", text: "Saved original" }] }];
  const id = draft.document.documentId;
  if (photo) {
    const hash = createHash("sha256").update(syntheticPng).digest("hex");
    expect((await request.put("/api/media/photo", { headers: { ...headers, "Content-Type": "image/png" }, data: syntheticPng })).status()).toBe(200);
    draft.document.media.photo = { id: "photo", originalName: "p.png", mime: "image/png", width: 1, height: 1, size: syntheticPng.length, sha256: hash };
    draft.document.content.content.push({ type: "media", attrs: { mediaId: "photo" } });
  }
  expect((await request.put(`/api/documents/${id}`, { headers, data: draft.document })).status()).toBe(200);
  let url = "";
  if (photo) {
    const variant = await (await request.put(`/api/documents/${id}/media/photo/variant`, { headers: { ...headers, "Content-Type": "image/png" }, data: syntheticPng })).json();
    const result = await request.post(`/api/documents/${id}/publish`, { headers, data: { revision: 1, variants: { photo: variant.hash } } });
    expect(result.status()).toBe(200); url = (await result.json()).urls.photo;
  }
  return { id, url };
}
async function expectCachedEdits(page: Page, text: string, present = true) {
  await expect.poll(() => page.evaluate(async expected => {
    const moduleUrl = "/apps/client/src/recoveryCache.ts";
    const { listRecovery } = await import(moduleUrl);
    return (await listRecovery()).some((copy: { draft: unknown }) => JSON.stringify(copy.draft).includes(expected));
  }, text)).toBe(present);
}
for (const action of ["update", "trash", "delete"] as const) test(`resume reconciles a clean current draft after remote ${action}`, async ({ page, request }) => {
  const { id } = await seed(request), path = `/api/documents/${id}`;
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Document body" });
  await expect(editor).toContainText("Saved original");
  const stored = await (await request.get(path, { headers })).json();
  if (action === "delete") expect((await request.delete(path, { headers, data: { revision: stored.revision, deletionIntent: "manual" } })).status()).toBe(200);
  else expect((await request.put(path, { headers, data: { ...stored,
    ...(action === "trash" ? { trashedAt: new Date().toISOString() } : {
      content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Remote saved version" }] }] },
    }),
  } })).status()).toBe(200);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  if (action === "update") await expect(editor).toContainText("Remote saved version");
  else {
    await expect(editor).not.toContainText("Saved original");
    await expect(page.locator('.document-list[aria-label="My writing"] > button')).toHaveCount(1);
    if (action === "trash") { await openTrash(page); await expect(page.locator(".trash-row")).toHaveCount(1); }
  }
});
test("resume creates a fallback in the current interface language", async ({ page, request }) => {
  const { id } = await seed(request), path = `/api/documents/${id}`;
  await page.goto("/");
  await expect(page.getByRole("textbox", { name: "Document body" })).toContainText("Saved original");
  await page.locator(".app-bar select").selectOption("ko");
  const stored = await (await request.get(path, { headers })).json();
  expect((await request.delete(path, { headers, data: { revision: stored.revision, deletionIntent: "manual" } })).status()).toBe(200);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.locator(".tiptap")).not.toContainText("Saved original");
  await page.locator(".tiptap").fill("현재 언어로 작성");
  await expect.poll(async () => (await (await request.get("/api/documents", { headers })).json()).documents.some(
    (document: { locale: string; content: unknown }) => document.locale === "ko" && JSON.stringify(document.content).includes("현재 언어로 작성"),
  )).toBe(true);
});
test("resume preserves edits made while the clean current document is reloading", async ({ page, request }) => {
  const { id } = await seed(request), path = `/api/documents/${id}`;
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Document body" });
  await expect(editor).toContainText("Saved original");
  const stored = await (await request.get(path, { headers })).json();
  expect((await request.put(path, { headers, data: { ...stored, title: "Remote update" } })).status()).toBe(200);
  let loading = false;
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route(`**${path}`, async route => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await route.fetch(); loading = true; await pending;
    await route.fulfill({ response });
  });
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect.poll(() => loading).toBe(true);
  await editor.fill("My new edits");
  release();
  await expect(editor).toContainText("My new edits");
  await expect(page.getByRole("alert")).toContainText("Another tab changed this document");
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download original document JSON" }).click();
  const download = await downloading;
  expect(await readFile((await download.path())!, "utf8")).toContain("My new edits");
  expect(JSON.stringify(await (await request.get(path, { headers })).json())).toContain("Saved original");
});
async function move(page: Page) {
  await page.locator(".document-row-actions button").click();
}
async function openTrash(page: Page, locale = "en") {
  await page.locator(".writing-library > footer").getByRole("button", { name: locale === "en" ? /^Trash/ : /^휴지통/ }).click();
}
test("a stale trash restore keeps the current document editable", async ({ page, request }) => {
  const { id } = await seed(request);
  const { document } = newDraft("en"), path = `/api/documents/${document.documentId}`;
  const trashed = await request.put(path, { headers, data: { ...document, title: "Document B", trashedAt: new Date().toISOString() } });
  expect(trashed.status()).toBe(200);
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Document body" });
  await expect(editor).toContainText("Saved original");
  await editor.fill("Editing A");
  await expect(page.locator(".save-state")).toHaveText("Saved to my Site");
  await openTrash(page);
  await expect(page.locator(".trash-row")).toContainText("Document B");
  const { trashedAt: _trashedAt, ...restored } = await trashed.json();
  expect((await request.put(path, { headers, data: restored })).status()).toBe(200);
  await page.getByRole("button", { name: "Restore document", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("The selected document changed elsewhere");
  await expect(page.locator(".trash-row")).toHaveCount(0);
  await page.getByRole("button", { name: "Back to my writing", exact: true }).click();
  await expect(page.locator(".document-list")).toContainText("Document B");
  await expect(editor).toContainText("Editing A");
  await editor.fill("Continued editing");
  await expect.poll(async () => JSON.stringify(await (await request.get(`/api/documents/${id}`, { headers })).json())).toContain("Continued editing");
});
test("resume refreshes a suspended monotonic clock, fails closed and retries without revoking photos", async ({ page, request }) => {
  const { id, url } = await seed(request, true);
  await page.addInitScript(() => Object.defineProperty(performance, "now", { value: () => 1000 }));
  await page.goto("/");
  await move(page);
  await page.getByRole("dialog", { name: "Move to trash" }).getByRole("button", { name: "Move to trash" }).click();
  await openTrash(page);
  await expect(page.locator(".trash-row")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Restore document", exact: true })).toBeEnabled();
  expect((await request.post(`/__sites-test/advance-clock/${31 * 86400000}`)).status()).toBe(204);
  let syncAttempts = 0;
  const listPath = /\/api\/documents(?:\?.*)?$/;
  await page.route(listPath, route => { syncAttempts++; return route.abort(); });
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect.poll(() => syncAttempts).toBeGreaterThan(0);
  await expect(page.getByRole("button", { name: "Restore document", exact: true })).toBeDisabled();
  await expect(page.locator(".trash-row")).toHaveCount(1);
  expect((await request.get(`/api/documents/${id}`, { headers })).status()).toBe(410);
  expect((await request.get(url)).status()).toBe(200);
  await page.unroute(listPath);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.locator(".trash-row")).toHaveCount(0);
  await expect.poll(async () => (await request.get(`/api/documents/${id}`, { headers })).status()).toBe(404);
  expect((await request.get(url)).status()).toBe(200);
});
for (const offsetDays of [-31, 31]) test(`Sites trash uses server time with device skew ${offsetDays} days`, async ({ page, request }) => {
  const { id, url } = await seed(request, true);
  await page.clock.setFixedTime(new Date(Date.now() + offsetDays * 86400000));
  await page.goto("/");
  await move(page);
  await page.getByRole("dialog", { name: "Move to trash" }).getByRole("button", { name: "Move to trash" }).click();
  await expect(page.getByRole("dialog", { name: "Move to trash" })).toHaveCount(0);
  await expect.poll(async () => (await (await request.get(`/api/documents/${id}`, { headers })).json()).trashedAt).toBeDefined();
  await page.reload();
  await expect(page.getByRole("textbox", { name: "Document body" })).toBeVisible();
  expect((await request.get(`/api/documents/${id}`, { headers })).status()).toBe(200);
  await openTrash(page);
  await expect(page.locator(".trash-row")).toHaveCount(1);
  await page.getByRole("button", { name: "Restore document", exact: true }).click();
  await expect(page.locator(".trash-row")).toHaveCount(0);
  expect((await (await request.get(`/api/documents/${id}`, { headers })).json()).trashedAt).toBeUndefined();
  await page.reload();
  await move(page);
  await page.getByRole("dialog", { name: "Move to trash" }).getByRole("button", { name: "Move to trash" }).click();
  await openTrash(page);
  await page.getByRole("button", { name: "Delete permanently now", exact: true }).click();
  await page.getByRole("dialog", { name: "Delete permanently now" }).getByRole("button", { name: "Delete permanently now" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect((await request.get(`/api/documents/${id}`, { headers })).status()).toBe(404);
  expect((await request.get(url)).status()).toBe(200);
});
test("expired drafts remain discoverable for cleanup retry without returning content or withdrawing photos", async ({ page, request }) => {
  const { id, url } = await seed(request, true), path = `/api/documents/${id}`;
  expect((await request.post(`/__sites-test/expired-document/${id}`)).status()).toBe(204);
  expect((await request.get(path, { headers })).status()).toBe(410);
  let failedDeletes = 0;
  await page.route(`**${path}`, route => {
    if (route.request().method() === "DELETE") {
      failedDeletes++;
      return route.fulfill({ status: 503, json: { error: "storageFailed" } });
    }
    return route.continue();
  });
  await page.goto("/");
  await expect(page.getByRole("textbox", { name: "Document body" })).toBeVisible();
  // The app retries cleanup after resume events, so one or more failed DELETEs are expected.
  await expect.poll(() => failedDeletes).toBeGreaterThanOrEqual(1);
  await openTrash(page);
  await expect(page.locator(".trash-row")).toHaveCount(0);
  const retained = (await (await request.get("/api/documents", { headers })).json()).documents;
  expect(retained).toHaveLength(1);
  expect(retained[0].title).toBe("");
  expect(JSON.stringify(retained)).not.toContain("Saved original");
  expect((await request.get(url)).status()).toBe(200);
  await page.unroute(`**${path}`);
  await page.reload();
  await expect(page.getByRole("textbox", { name: "Document body" })).toBeVisible();
  expect((await request.get(path, { headers })).status()).toBe(404);
  expect((await request.get(url)).status()).toBe(200);
});
test("draft trash and deletion preserve photos until separate library withdrawal", async ({ page, request }) => {
    const { url } = await seed(request, true); await page.goto("/"); await move(page);
    let dialog = page.getByRole("dialog", { name: "Move to trash" });
    await expect(dialog.getByRole("checkbox")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Move to trash" }).click();
    await expect(dialog).toHaveCount(0);
    expect((await request.get(url)).status()).toBe(200);
    await openTrash(page);
    await page.getByRole("button", { name: "Delete permanently now", exact: true }).click();
    dialog = page.getByRole("dialog", { name: "Delete permanently now" });
    await expect(dialog.getByRole("checkbox")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Delete permanently now" }).click();
    await expect(dialog).toHaveCount(0);
    expect((await request.get(url)).status()).toBe(200);
    await page.getByRole("button", { name: "Back to my writing", exact: true }).click();
    await page.locator(".writing-library").getByRole("button", { name: "File library", exact: true }).click();
    const library = page.getByRole("dialog", { name: "File library", exact: true });
    await library.getByRole("button", { name: "Distributed copies", exact: true }).click();
    await library.getByRole("button", { name: "Revoke link", exact: true }).click();
    await expect(library.getByText("Revoked or expired", { exact: true })).toBeVisible();
    expect((await request.get(url)).status()).toBe(404);
});
test("offline editing can be recovered explicitly after reopening online", async ({ page, context, request }) => {
  const { id } = await seed(request); await page.goto("/");
  await expect(page.getByRole("textbox", { name: "Document body" })).toContainText("Saved original");
  await context.setOffline(true);
  await page.getByRole("textbox", { name: "Document body" }).fill("Offline recovery text");
  await expect(page.locator(".notice.error")).toBeVisible();
  await expectCachedEdits(page, "Offline recovery text");
  await page.close(); await context.setOffline(false);
  page = await context.newPage(); await page.goto("/");
  await expect(page.getByRole("button", { name: "Recover edits", exact: true })).toBeVisible();
  await expect(page.locator(".tiptap")).toHaveAttribute("contenteditable", "false");
  await expect(page.getByRole("button", { name: "Share", exact: true })).toBeDisabled();
  await page.getByRole("tab", { name: "Attachments 0", exact: true }).click();
  await expect(page.locator(".attachments-panel").getByRole("button", {name:"File library",exact:true})).toHaveCount(0);
  await page.getByRole("button", { name: "Recover edits", exact: true }).click();
  await expect(page.locator(".recovery-notice")).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Document body" })).toContainText("Offline recovery text");
  expect(JSON.stringify(await (await request.get(`/api/documents/${id}`, { headers })).json())).toContain("Offline recovery text");
});
const documentPath = "**/api/documents/*";
async function failDocumentPuts(page: Page) {
  await page.route(documentPath, route => route.request().method() === "PUT"
    ? route.fulfill({ status: 503, json: { error: "storageFailed" } }) : route.continue());
}
async function leaveUnsentEditsInFirstTab(page: Page, other: Page) {
  for (const tab of [page, other]) {
    await tab.goto("/");
    await expect(tab.getByRole("textbox", { name: "Document body" })).toContainText("Saved original");
  }
  await failDocumentPuts(page);
  await page.getByRole("textbox", { name: "Document body" }).fill("Unsent from A");
  await expect(page.locator(".notice.error")).toBeVisible();
  await expectCachedEdits(page, "Unsent from A");
}
async function expectBothBodies(request: APIRequestContext, id: string) {
  const { documents }: { documents: WriterDocument[] } = await (await request.get("/api/documents", { headers })).json();
  expect(documents).toHaveLength(2);
  expect(JSON.stringify(documents.find(d => d.documentId === id)?.content)).toContain("Edited in B");
  expect(JSON.stringify(documents.find(d => d.documentId !== id)?.content)).toContain("Unsent from A");
}
test("two tabs keep unsent edits when the other tab saves the same document", async ({ page, context, request }) => {
  const { id } = await seed(request), other = await context.newPage();
  await leaveUnsentEditsInFirstTab(page, other);
  await other.getByRole("textbox", { name: "Document body" }).fill("Edited in B");
  await expect(other.getByText("Saved to my Site", { exact: true })).toBeVisible();
  await expectCachedEdits(other, "Edited in B", false);
  await expectCachedEdits(other, "Unsent from A");
  await page.close();
  await other.reload();
  await expect(other.getByRole("textbox", { name: "Document body" })).toContainText("Edited in B");
  await other.getByRole("button", { name: "Recover as new document" }).click();
  await expect(other.locator(".recovery-notice")).toHaveCount(0);
  await expect(other.getByRole("textbox", { name: "Document body" })).toContainText("Unsent from A");
  await expectBothBodies(request, id);
});
test("two tabs recover newest in place and retry the older copy as a new document", async ({ page, context, request }) => {
  const { id } = await seed(request), other = await context.newPage();
  await leaveUnsentEditsInFirstTab(page, other);
  await page.close();
  await failDocumentPuts(other);
  await other.getByRole("textbox", { name: "Document body" }).fill("Edited in B");
  await expect(other.locator(".notice.error")).toBeVisible();
  await expectCachedEdits(other, "Edited in B");
  await other.close();
  const reopened = await context.newPage(); await reopened.goto("/");
  const recover = reopened.getByRole("button", { name: "Recover edits", exact: true });
  await expect(recover).toHaveCount(2);
  await recover.first().click();
  const asNew = reopened.getByRole("button", { name: "Recover as new document" });
  // 저장 직후 방금 복구한 사본이 목록에서 빠지기 전까지는 단추가 잠깐 둘이다.
  await expect(asNew).toHaveCount(1);
  await expect(asNew).toBeEnabled();
  await expect(reopened.locator(".tiptap")).toContainText("Edited in B");
  await expect(reopened.locator(".tiptap")).toHaveAttribute("contenteditable", "false");
  await failDocumentPuts(reopened);
  await asNew.click();
  await expect(reopened.locator(".notice.error")).toBeVisible();
  await expectCachedEdits(reopened, "Unsent from A");
  await reopened.unroute(documentPath);
  await asNew.click();
  await expect(reopened.locator(".recovery-notice")).toHaveCount(0);
  await expect(reopened.locator(".tiptap")).toHaveAttribute("contenteditable", "true");
  await expectBothBodies(request, id);
});
for (const status of [503, 409, 200]) test(`edits made while a save is pending are kept when that save ends with ${status}`, async ({ page, context, request }) => {
  const { id } = await seed(request);
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Document body" });
  await expect(editor).toContainText("Saved original");
  let release = () => {}, puts = 0;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route(documentPath, async route => {
    if (route.request().method() !== "PUT") return route.continue();
    if (++puts > 1) return route.continue();
    await held;
    return status === 200 ? route.continue() : route.fulfill({ status, json: { error: status === 409 ? "storageConflict" : "storageFailed" } });
  });
  await editor.fill("First edit");
  await expect.poll(() => puts).toBe(1);
  await editor.fill("Second edit");
  await expectCachedEdits(page, "Second edit");
  expect(puts).toBe(1);
  release();
  if (status === 200) {
    await expect.poll(async () => JSON.stringify(await (await request.get(`/api/documents/${id}`, { headers })).json())).toContain("Second edit");
    await expectCachedEdits(page, "Second edit", false);
    await page.reload();
    await expect(editor).toContainText("Second edit");
    await expect(page.locator(".recovery-notice")).toHaveCount(0);
    return;
  }
  await expect(page.locator(".notice.error")).toBeVisible();
  expect(puts).toBe(1);
  // 페이지를 정상으로 닫을 때의 기록에 기대지 않도록, 닫기 전에 이미 남아 있는지 본다.
  await expectCachedEdits(page, "Second edit");
  await page.close();
  const reopened = await context.newPage(); await reopened.goto("/");
  await reopened.getByRole("button", { name: "Recover edits", exact: true }).click();
  await expect(reopened.locator(".recovery-notice")).toHaveCount(0);
  await expect(reopened.getByRole("textbox", { name: "Document body" })).toContainText("Second edit");
});
test("leaving the page during a save does not leave a copy of saved work behind", async ({ page, request }) => {
  const { id } = await seed(request);
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Document body" });
  await expect(editor).toContainText("Saved original");
  let release = () => {}, puts = 0;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route(documentPath, async route => {
    if (route.request().method() === "PUT") { puts++; await held; }
    return route.continue();
  });
  await editor.fill("Only edit");
  await expect.poll(() => puts).toBe(1);
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await expectCachedEdits(page, "Only edit");
  release();
  await expect.poll(async () => JSON.stringify(await (await request.get(`/api/documents/${id}`, { headers })).json())).toContain("Only edit");
  await expectCachedEdits(page, "Only edit", false);
});
test("edits come back to a post whose attachment was removed from the library", async ({ page, context, request }) => {
  const { id } = await seed(request), path = `/api/documents/${id}`, bytes = Buffer.from("private notes");
  expect((await request.put("/api/files/notes?name=notes.txt", { headers: { ...headers, "Content-Type": "text/plain" }, data: bytes })).status()).toBe(201);
  const stored = await (await request.get(path, { headers })).json();
  stored.files = { notes: { id: "notes", originalName: "notes.txt", mime: "text/plain", size: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") } };
  stored.content.content.push({ type: "paragraph", content: [{ type: "fileRef", attrs: { fileId: "notes", label: "notes.txt" } }] });
  expect((await request.put(path, { headers, data: stored })).status()).toBe(200);
  await page.goto("/");
  await expect(page.getByRole("textbox", { name: "Document body" })).toContainText("notes.txt");
  await failDocumentPuts(page);
  await page.getByRole("textbox", { name: "Add title" }).fill("Edited title");
  await expect(page.locator(".notice.error")).toBeVisible();
  await expectCachedEdits(page, "Edited title");
  await page.close();
  // 다른 글을 먼저 열어 두면 이 글의 첨부는 아직 읽지 않은 상태다.
  const other = newDraft("en").document;
  expect((await request.put(`/api/documents/${other.documentId}`, { headers, data: { ...other, title: "Other post" } })).status()).toBe(200);
  expect((await request.patch("/api/files/notes", { headers, data: { revision: 1, trashedAt: "requested" } })).status()).toBe(200);
  expect((await request.delete("/api/files/notes", { headers, data: { revision: 2 } })).status()).toBe(200);
  page = await context.newPage(); await page.goto("/");
  await expect(page.getByRole("textbox", { name: "Add title" })).toHaveValue("Other post");
  await page.getByRole("button", { name: "Recover edits", exact: true }).click();
  await expect(page.locator(".recovery-notice")).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Add title" })).toHaveValue("Edited title");
  expect((await (await request.get(path, { headers })).json()).title).toBe("Edited title");
  expect(await (await request.get(`${path}/files/notes`, { headers })).text()).toBe("private notes");
  expect(await (await request.get("/api/files", { headers })).json()).toEqual([]);
});
test("a copy that could not be recovered can be told apart and saved as a ZIP", async ({ page, context, request }) => {
  await seed(request);
  const other = await context.newPage();
  for (const tab of [page, other]) {
    await tab.goto("/");
    await expect(tab.getByRole("textbox", { name: "Document body" })).toContainText("Saved original");
    await failDocumentPuts(tab);
  }
  for (const [tab, text] of [[page, "Copy one"], [other, "Copy two"]] as const) {
    await tab.getByRole("textbox", { name: "Document body" }).fill(text);
    await expect(tab.locator(".notice.error")).toBeVisible();
    await expectCachedEdits(tab, text);
  }
  await page.close(); await other.close();
  page = await context.newPage(); await failDocumentPuts(page); await page.goto("/");
  const notice = page.locator(".recovery-notice").filter({ hasText: "Copy one" });
  await expect(page.locator(".recovery-notice")).toHaveCount(2);
  await expect(notice.locator("time")).toBeVisible();
  await notice.getByRole("button", { name: "Recover edits", exact: true }).click();
  await expect(page.locator(".notice.error")).toBeVisible();
  const downloading = page.waitForEvent("download");
  await notice.getByRole("button", { name: "Download backup (.zip)", exact: true }).click();
  const entries = unzipSync(new Uint8Array(await readFile((await (await downloading).path())!)));
  expect(strFromU8(entries["document.json"])).toContain("Copy one");
  await expect(page.locator(".recovery-notice")).toHaveCount(2);
  await expectCachedEdits(page, "Copy one");
});
test("signing out waits until a copy that could not be recovered is recovered or discarded", async ({ page, context, request }) => {
  await seed(request); await page.goto("/");
  await expect(page.getByRole("textbox", { name: "Document body" })).toContainText("Saved original");
  await failDocumentPuts(page);
  await page.getByRole("textbox", { name: "Document body" }).fill("Only copy");
  await expect(page.locator(".notice.error")).toBeVisible();
  await expectCachedEdits(page, "Only copy");
  await page.close();
  page = await context.newPage();
  let signOuts = 0;
  await page.route("**/signout-with-chatgpt**", route => { signOuts++; return route.fulfill({ body: "signed out" }); });
  await failDocumentPuts(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Recover edits", exact: true }).click();
  await expect(page.locator(".notice.error")).toBeVisible();
  const signOut = page.getByRole("button", { name: "Log out", exact: true });
  await signOut.click();
  await expect(page.getByRole("alert").filter({ hasText: "Before you log out" })).toBeVisible();
  await expectCachedEdits(page, "Only copy");
  expect(signOuts).toBe(0);
  await page.getByRole("button", { name: "Discard copy", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Before you log out" })).toHaveCount(0);
  await signOut.click();
  await expect(page.getByText("signed out", { exact: true })).toBeVisible();
  expect(signOuts).toBe(1);
});
test("a failed save writes its recovery copy again on retry and when the page is hidden", async ({ page, request }) => {
  await seed(request); await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Document body" });
  await expect(editor).toContainText("Saved original");
  await failDocumentPuts(page);
  await editor.fill("Keep me");
  await expect(page.locator(".notice.error")).toBeVisible();
  await expectCachedEdits(page, "Keep me");
  // 브라우저가 저장소를 비운 상황. 화면의 글은 그대로 있다.
  const evict = () => page.evaluate(async () => {
    const moduleUrl = "/apps/client/src/recoveryCache.ts";
    await (await import(moduleUrl)).clearRecovery();
  });
  await evict();
  await expectCachedEdits(page, "Keep me", false);
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expectCachedEdits(page, "Keep me");
  await expect(page.locator(".save-state")).toHaveText("Unsaved changes");
  await evict();
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await expectCachedEdits(page, "Keep me");
  await page.unroute(documentPath);
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.locator(".save-state")).toHaveText("Saved to my Site");
  await expectCachedEdits(page, "Keep me", false);
});
test("a recovery copy never silently revives a document moved to trash elsewhere", async ({ page, context, request }) => {
  const { id } = await seed(request); await page.goto("/");
  await expect(page.getByRole("textbox", { name: "Document body" })).toBeVisible();
  await context.setOffline(true); await page.getByRole("textbox", { name: "Document body" }).fill("My previous edits");
  await expect(page.locator(".notice.error")).toBeVisible();
  await expectCachedEdits(page, "My previous edits");
  await page.close(); await context.setOffline(false);
  const other = await context.newPage(); await other.goto("/");
  await move(other);
  await expect(other.getByRole("button", { name: "Undo move" })).toBeVisible();
  await other.close(); page = await context.newPage(); await page.goto("/");
  await expect(page.getByRole("button", { name: "Recover edits", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Recover as new document" }).click();
  await expect(page.locator(".recovery-notice")).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Document body" })).toContainText("My previous edits");
  expect((await (await request.get(`/api/documents/${id}`, { headers })).json()).trashedAt).toBeDefined();
  const listed = await (await request.get("/api/documents", { headers })).json();
  expect(listed.documents.filter((d: { trashedAt?: string }) => !d.trashedAt)).toHaveLength(1);
});
test("trash rows and photo confirmation dialogs fit Korean and English at desktop and mobile widths", async ({ page, request }, testInfo) => {
  const measurements: unknown[] = [];
  for (const locale of ["ko", "en"] as const) for (const width of [1440, 390]) {
    const { id } = await seed(request, true);
    await page.setViewportSize({ width: 1440, height: 900 }); await page.goto("/");
    await page.locator(".app-bar select").selectOption(locale);
    await page.setViewportSize({ width, height: 900 });
    await move(page);
    const dialog = page.locator(".trash-dialog");
    await expect(dialog).toBeVisible();
    async function capture(name: string, selector: string) {
      const values = await page.locator(selector).evaluateAll(nodes => nodes.map(node => ({
        scrollWidth: node.scrollWidth, clientWidth: node.clientWidth, x: node.getBoundingClientRect().x, right: node.getBoundingClientRect().right
      })));
      expect(values.length).toBeGreaterThan(0);
      for (const value of values) { expect(value.scrollWidth).toBeLessThanOrEqual(value.clientWidth); expect(value.x).toBeGreaterThanOrEqual(0); expect(value.right).toBeLessThanOrEqual(width); }
      measurements.push({ locale, width, name, values });
      await page.screenshot({ path: testInfo.outputPath(`trash-${locale}-${width}-${name}.png`) });
    }
    await capture("move", ".trash-dialog");
    await dialog.getByRole("button", { name: locale === "en" ? "Move to trash" : "휴지통으로 이동", exact: true }).click();
    await expect(dialog).toHaveCount(0); await openTrash(page, locale);
    await expect(page.locator(".trash-row")).toContainText(locale === "en" ? "Cannot restore in 30 days" : "30일 뒤 복원 불가");
    await capture("list", ".trash-row");
    await page.locator(".trash-row").last().getByRole("button", { name: locale === "en" ? "Delete permanently now" : "지금 영구 삭제", exact: true }).click();
    await expect(dialog).toBeVisible(); await capture("remove", ".trash-dialog");
    await dialog.getByRole("button", { name: locale === "en" ? "Delete permanently now" : "지금 영구 삭제", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect((await request.get(`/api/documents/${id}`, { headers })).status()).toBe(404);
  }
  expect(measurements).toHaveLength(12);
  await testInfo.attach("trash-layout-measurements", { body: JSON.stringify(measurements, null, 2), contentType: "application/json" });
});
test("a recovery copy whose body cannot be read still leaves the editor and its backup reachable", async ({ page, request }) => {
  await seed(request);
  await page.goto("/");
  await expect(page.locator(".tiptap")).toContainText("Saved original");
  await page.evaluate(async drafts => {
    const moduleUrl = "/apps/client/src/recoveryCache.ts";
    const { cacheRecovery } = await import(moduleUrl);
    for (const document of drafts) await cacheRecovery({ document, blobs: {} });
    // 시각이 망가진 사본도 버리지 않고 제목만 보여 준다.
    await new Promise<void>((resolve, reject) => {
      const open = indexedDB.open("wonboard-sites-recovery-v1");
      open.onsuccess = () => {
        const tx = open.result.transaction("copies", "readwrite"), store = tx.objectStore("copies"), all = store.getAll();
        all.onsuccess = () => { for (const copy of all.result) if (copy.draft.document.title === "Future two") store.put({ ...copy, cachedAt: "broken" }); };
        tx.oncomplete = () => { open.result.close(); resolve(); };
        tx.onabort = () => reject(tx.error);
      };
    });
  }, [
    { ...newDraft("en").document, title: "Future one", schemaVersion: 2, content: { type: "doc", content: "A newer body" } },
    { ...newDraft("en").document, title: "Future two", schemaVersion: 2, content: { type: "doc", content: [{ type: "text", text: "Unknown meaning" }] } },
    { ...newDraft("en").document, title: "Readable copy", content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Readable body" }] }] } },
  ]);
  await page.reload();
  const notice = (title: string) => page.locator(".recovery-notice").filter({ hasText: title });
  await expect(page.locator(".recovery-notice")).toHaveCount(3);
  await expect(notice("Readable copy")).toContainText("Readable body");
  await expect(notice("Future two")).not.toContainText("Unknown meaning");
  await expect(page.locator(".tiptap")).toContainText("Saved original");
  const downloading = page.waitForEvent("download");
  await notice("Future one").getByRole("button", { name: "Backup" }).click();
  const zip = unzipSync(new Uint8Array(await readFile((await (await downloading).path())!)));
  expect(JSON.parse(strFromU8(zip["document.json"])).content).toEqual({ type: "doc", content: "A newer body" });
});
test("retrying a failed recovery as a new document neither piles up attachments nor saves twice", async ({ page, request }) => {
  const bytes = Buffer.from("private notes");
  expect((await request.put("/api/files/notes?name=notes.txt", { headers: { ...headers, "Content-Type": "text/plain" }, data: bytes })).status()).toBe(201);
  const { document } = newDraft("en"), path = `/api/documents/${document.documentId}`;
  document.title = "With notes";
  document.files = { notes: { id: "notes", originalName: "notes.txt", mime: "text/plain", size: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") } };
  document.content = { type: "doc", content: [{ type: "paragraph", content: [{ type: "fileRef", attrs: { fileId: "notes", label: "notes.txt" } }] }] };
  expect((await request.put(path, { headers, data: document })).status()).toBe(200);
  await page.goto("/");
  await expect(page.getByRole("textbox", { name: "Add title" })).toHaveValue("With notes");
  // 서버의 글이 앞서 나가 복구본은 새 글로만 되살릴 수 있다.
  await page.evaluate(async ({ document, text }) => {
    const moduleUrl = "/apps/client/src/recoveryCache.ts";
    const { cacheRecovery } = await import(moduleUrl);
    await cacheRecovery({ document: { ...document, revision: 0, title: "Unsent" }, blobs: { notes: new Blob([text], { type: "text/plain" }) } });
  }, { document, text: bytes.toString() });
  await page.reload();
  const asNew = page.getByRole("button", { name: "Recover as new document" });
  const files = async () => (await (await request.get("/api/files", { headers })).json()).length;
  const titles = async () => (await (await request.get("/api/documents", { headers })).json()).documents.map((item: WriterDocument) => item.title).sort();
  let attempts = 0;
  await page.route("**/api/documents/*", async route => {
    if (route.request().method() !== "PUT" || attempts >= 4) return route.continue();
    if (++attempts < 4) return route.fulfill({ status: 503, json: { error: "storageFailed" } });
    // 네 번째는 서버에 저장됐지만 응답이 오지 않았다.
    await route.fetch();
    await route.abort("connectionreset");
  });
  for (let attempt = 1; attempt <= 4; attempt++) {
    await asNew.click();
    await expect.poll(() => attempts).toBe(attempt);
    await expect(asNew).toBeEnabled();
    expect(await files()).toBe(2);
  }
  expect(await titles()).toEqual(["Unsent", "With notes"]);
  await asNew.click();
  await expect(page.locator(".recovery-notice")).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Add title" })).toHaveValue("Unsent");
  expect(await titles()).toEqual(["Unsent", "With notes"]);
  expect(await files()).toBe(2);
});
test("every recovery copy can be told apart and reached on a small screen", async ({ page, request }) => {
  await seed(request);
  await page.goto("/");
  await expect(page.locator(".tiptap")).toContainText("Saved original");
  const long = "Long title ".repeat(300);
  await page.evaluate(async drafts => {
    const moduleUrl = "/apps/client/src/recoveryCache.ts";
    const { cacheRecovery } = await import(moduleUrl);
    // 빠른 컴퓨터에서는 저장 시각이 겹쳐 순서가 정해지지 않는다. 앞의 둘은 일부러 겹치게 둔다.
    const iso = Date.prototype.toISOString, start = Date.now();
    for (const [index, document] of drafts.entries()) {
      Date.prototype.toISOString = () => iso.call(new Date(start + Math.max(0, index - 1) * 1000));
      await cacheRecovery({ document, blobs: {} });
    }
    Date.prototype.toISOString = iso;
  }, [`${long}one`, "Second copy", "Third copy", `${long}four`].map((title, index) => ({ ...newDraft("en").document, documentId: `copy-${index}`, title })));
  await page.setViewportSize({ width: 390, height: 600 });
  await page.reload();
  const notices = page.locator(".recovery-notice"), group = page.locator(".recovery-notices");
  await expect(notices).toHaveCount(4);
  // 안내가 화면을 다 차지하지 않고, 마지막 사본까지 영역 안에서 스크롤된다.
  expect((await group.boundingBox())!.height).toBeLessThanOrEqual(600 * 0.4 + 1);
  expect((await page.locator(".writing-workspace").boundingBox())!.height).toBeGreaterThan(150);
  expect(await group.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  const described = await notices.getByRole("button", { name: "Discard copy" }).evaluateAll(buttons =>
    buttons.map(button => document.getElementById(button.getAttribute("aria-describedby")!)!.textContent!));
  expect(new Set(described).size).toBe(4);
  for (const text of described) expect(text.length).toBeLessThan(200);
  await group.hover(); await page.mouse.wheel(0, 20000);
  const last = notices.last().getByRole("button", { name: "Discard copy" });
  await expect(last).toBeInViewport({ ratio: 1 });
  // 하나를 처리하면 초점이 남은 사본으로, 모두 처리하면 편집기로 간다.
  const token = (index: number) => notices.nth(index).getByRole("button").first().getAttribute("aria-describedby");
  const next = await token(2);
  await notices.nth(1).getByRole("button", { name: "Discard copy" }).press("Enter");
  await expect(notices).toHaveCount(3);
  await expect(notices.nth(1).getByRole("button").first()).toBeFocused();
  expect(await token(1)).toBe(next);
  await notices.filter({ hasText: /Second copy|Third copy/ }).first().getByRole("button", { name: "Recover as new document" }).press("Enter");
  await expect(notices).toHaveCount(2);
  await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest(".recovery-notice"))).toBe(true);
  for (const left of [1, 0]) {
    await notices.last().getByRole("button", { name: "Discard copy" }).press("Enter");
    await expect(notices).toHaveCount(left);
  }
  await expect(page.locator(".tiptap")).toBeFocused();
  await page.keyboard.type("Continued ");
  await expect(page.locator(".tiptap")).toContainText("Continued");
});
test("a copy that could not be discarded keeps the focus on Discard copy", async ({ page, request }) => {
  await seed(request);
  await page.goto("/");
  await expect(page.locator(".tiptap")).toContainText("Saved original");
  await page.evaluate(async document => {
    const moduleUrl = "/apps/client/src/recoveryCache.ts";
    await (await import(moduleUrl)).cacheRecovery({ document, blobs: {} });
  }, { ...newDraft("en").document, documentId: "copy-0", title: "Unsent" });
  await page.reload();
  const notice = page.locator(".recovery-notice"), discard = notice.getByRole("button", { name: "Discard copy" });
  await expect(notice).toHaveCount(1);
  await page.evaluate(() => {
    const remove = IDBObjectStore.prototype.delete;
    IDBObjectStore.prototype.delete = function(...args) {
      if (this.name === "copies") { IDBObjectStore.prototype.delete = remove; throw new DOMException("Test failure", "UnknownError"); }
      return remove.apply(this, args);
    };
  });
  await discard.press("Enter");
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(discard).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(notice).toHaveCount(0);
  await expect(page.locator(".tiptap")).toBeFocused();
});
