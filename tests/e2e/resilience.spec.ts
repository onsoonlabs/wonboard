import { test, expect } from "./fixtures";
import { readFile, writeFile } from "node:fs/promises";
import {
  strFromU8,
  strToU8,
  unzipSync,
  zipSync,
} from "../../packages/document/node_modules/fflate/esm/index.mjs";

test("the untouched bootstrap draft is clean and New stores only the requested draft", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "New document", exact: true }).first().click();
  await expect(page.getByRole("status").last()).toHaveText("Saved locally");
  const stored = await page.evaluate(async () => {
    const request = indexedDB.open("wonboard-writer-v1", 1);
    const db = await new Promise<IDBDatabase>((resolve) => {
      request.onsuccess = () => resolve(request.result);
    });
    const count = db.transaction("drafts").objectStore("drafts").count();
    const result = await new Promise<number>((resolve) => {
      count.onsuccess = () => resolve(count.result);
    });
    db.close();
    return result;
  });
  expect(stored).toBe(1);
});

test("an unsupported newest draft does not trap navigation, creation or backup restore", async ({ page }, testInfo) => {
  await page.goto("/");
  await expect(page.getByRole("textbox", { name: "Add title" })).toBeVisible();
  await page.evaluate(async () => {
    const request = indexedDB.open("wonboard-writer-v1", 1);
    const db = await new Promise<IDBDatabase>((resolve) => { request.onsuccess = () => resolve(request.result); });
    const tx = db.transaction("drafts", "readwrite");
    for (const [id, schemaVersion, date] of [["valid", 1, "2026-01-01"], ["future", 2, "2026-02-01"]] as const) {
      tx.objectStore("drafts").put({
        document: { documentId: id, schemaVersion, title: id, revision: 1,
          locale: "ko", updatedAt: date, media: {},
          content: schemaVersion === 2 ? null : { type: "doc", content: [{ type: "paragraph" }] } },
        blobs: {},
      });
    }
    await new Promise<void>((resolve) => { tx.oncomplete = () => resolve(); });
    db.close();
  });
  await page.reload();
  await expect(page.getByText("Read only", { exact: true })).toBeVisible();
  const chooseFuture = async () => {
    if (!(await page.locator(".writing-library").isVisible()))
      await page.getByRole("button", { name: "Documents", exact: true }).first().click();
    await page.locator(".document-list>button").filter({ hasText: "future" }).click();
    await expect(page.getByText("Read only", { exact: true })).toBeVisible();
  };
  if (!(await page.locator(".writing-library").isVisible()))
    await page.getByRole("button", { name: "Documents", exact: true }).first().click();
  await page.locator(".document-list>button").filter({ hasText: "valid" }).click();
  await expect(page.getByRole("textbox", { name: "Add title" })).toHaveValue("valid");
  await page.getByRole("button", { name: "Save to PC", exact: true }).click();
  const downloaded = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download backup (.zip)", exact: true }).click();
  const path = (await (await downloaded).path())!;
  const entries = unzipSync(new Uint8Array(await readFile(path)));
  const futureDocument = JSON.parse(strFromU8(entries["document.json"]!));
  futureDocument.schemaVersion = 2;
  entries["document.json"] = strToU8(JSON.stringify(futureDocument));
  const futurePath = testInfo.outputPath("future-backup.zip");
  await writeFile(futurePath, zipSync(entries));
  await chooseFuture();
  // 얼어붙은 초안의 백업 단추는 그것을 얼린 검증에서 다시 던져 파일을 못 냈다.
  // 사진이 든 초안에는 온전한 회수 경로가 없었다 — 검증 없는 원본 묶음으로 넘어간다.
  const recovery = page.waitForEvent("download");
  await page.locator(".unsupported").getByRole("button", { name: "Download backup (.zip)", exact: true }).click();
  expect((await recovery).suggestedFilename()).toMatch(/-original\.zip$/);
  await page.getByRole("button", { name: "New document", exact: true }).first().click();
  await page.getByRole("textbox", { name: "Add title" }).fill("created document");
  await expect(page.getByRole("status").last()).toHaveText("Saved locally");
  await chooseFuture();
  await page.locator('input[accept=".zip,application/zip"]').setInputFiles(futurePath);
  // The unsupported-format alert remains the dominant notice, but the backup's
  // title proves that the newer payload replaced the selected stored draft in
  // memory without being rewritten by this older version.
  await expect(page.locator(".document-name")).toHaveText("valid · Post");
  await expect(page.getByText("Read only", { exact: true })).toBeVisible();
  const version = await page.evaluate(async () => {
    const request = indexedDB.open("wonboard-writer-v1", 1);
    const db = await new Promise<IDBDatabase>((resolve) => { request.onsuccess = () => resolve(request.result); });
    const read = db.transaction("drafts").objectStore("drafts").get("future");
    const version = await new Promise<number>((resolve) => { read.onsuccess = () => resolve(read.result.document.schemaVersion); });
    db.close();
    return version;
  });
  expect(version).toBe(2);
});

test("legacy timestamp forms sort by time rather than spelling", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("textbox", { name: "Add title" })).toBeVisible();
  await page.evaluate(async () => {
    const request = indexedDB.open("wonboard-writer-v1", 1);
    const db = await new Promise<IDBDatabase>((resolve) => { request.onsuccess = () => resolve(request.result); });
    const tx = db.transaction("drafts", "readwrite");
    for (const [id, updatedAt] of [["iso", "2026-12-31T00:00:00.000Z"], ["legacy-newer", "12/31/2099"]])
      tx.objectStore("drafts").put({
        document: { documentId: id, schemaVersion: 1, title: id, revision: 1,
          locale: "en", updatedAt, media: {},
          content: { type: "doc", content: [{ type: "paragraph" }] } },
        blobs: {},
      });
    await new Promise<void>((resolve) => { tx.oncomplete = () => resolve(); });
    db.close();
  });
  await page.reload();
  await expect(page.getByRole("textbox", { name: "Add title" })).toHaveValue("legacy-newer");
});

test("a storage version change freezes editing with reload guidance", async ({ page }) => {
  await page.goto("/");
  const title = page.getByRole("textbox", { name: "Add title" });
  await title.fill("keep this text");
  await expect(page.getByRole("status").last()).toHaveText("Saved locally");
  await page.evaluate(async () => {
    const request = indexedDB.open("wonboard-writer-v1", 2);
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    db.close();
  });
  await expect(page.getByRole("alert")).toContainText("Storage changed in another tab");
  await expect(page.getByText("Read only", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "keep this text · Post" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "New document", exact: true }).first().click();
  await expect(page.getByText("Read only", { exact: true })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Add title" })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "keep this text · Post" }),
  ).toBeVisible();
});

test("quota failure never claims saved and leaves an exportable in-memory draft", async ({
  page,
}) => {
  await page.addInitScript(() => {
    IDBObjectStore.prototype.put = function () {
      throw new DOMException("Test quota exhausted", "QuotaExceededError");
    };
  });
  await page.goto("/");
  await page.getByRole("textbox", { name: "Add title" }).fill("보존할 초안");
  await expect(page.getByRole("alert")).toContainText("Could not save");
  await expect(page.getByRole("textbox", { name: "Add title" })).toHaveValue(
    "보존할 초안",
  );
  await page.getByRole("button", { name: "Save to PC", exact: true }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download backup (.zip)" }).click();
  expect((await download).suggestedFilename()).toMatch(/\.zip$/);
});

test("a loaded editor saves locally with the network unavailable", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("textbox", { name: "Document body" }),
  ).toBeVisible();
  await context.setOffline(true);
  await page
    .getByRole("textbox", { name: "Document body" })
    .fill("네트워크 없이 작성한 본문");
  await expect(page.getByRole("status").last()).toHaveText("Saved locally");
  await context.setOffline(false);
  await page.reload();
  await expect(
    page.getByRole("textbox", { name: "Document body" }),
  ).toContainText("네트워크 없이 작성한 본문");
});

test("simulated IME composition postpones saving until composition ends (not real OS IME proof)", async ({
  page,
}) => {
  await page.goto("/");
  const title = page.getByRole("textbox", { name: "Add title" });
  await title.fill("original");
  await expect(page.getByRole("status").last()).toHaveText("Saved locally");
  await title.dispatchEvent("compositionstart");
  await title.evaluate((element) => {
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )!.set!.call(element, "조합 중 한글");
    element.dispatchEvent(
      new InputEvent("input", {
        bubbles: true,
        inputType: "insertCompositionText",
        data: "조합 중 한글",
        isComposing: true,
      }),
    );
  });
  await page.waitForTimeout(550);
  await expect(page.getByRole("status").last()).toHaveText("Unsaved changes");
  await title.dispatchEvent("compositionend");
  await expect(page.getByRole("status").last()).toHaveText("Saved locally");
  await page.reload();
  await expect(title).toHaveValue("조합 중 한글");
});

test("large 20000-character / 50-image draft preserves image order and restores", async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.goto("/");
  await page.getByRole("textbox", { name: "Add title" }).fill("큰 문서");
  const body = page.getByRole("textbox", { name: "Document body" });
  await body.fill("한글 English ".repeat(2000).slice(0, 20000));
  const png = await page.screenshot({
    clip: { x: 0, y: 0, width: 120, height: 80 },
  });
  const start = Date.now();
  await page
    .locator('input[type=file][accept="image/png,image/jpeg"]')
    .setInputFiles(
      Array.from({ length: 50 }, (_, i) => ({
        name: `사진-${i}.png`,
        mimeType: "image/png",
        buffer: png,
      })),
    );
  await expect(page.locator(".tiptap .wb-media img")).toHaveCount(50);
  await expect(page.getByRole("status").last()).toHaveText("Saved locally");
  const ids = await page
    .locator(".wb-media")
    .evaluateAll((es) => es.map((e) => e.getAttribute("data-media-id")));
  await page.reload();
  await expect(page.locator(".tiptap .wb-media img")).toHaveCount(50);
  expect(
    await page
      .locator(".wb-media")
      .evaluateAll((es) => es.map((e) => e.getAttribute("data-media-id"))),
  ).toEqual(ids);
  expect((await body.innerText()).replaceAll("\n", "")).toHaveLength(20000);
  console.log(`50-image restore elapsed ${Date.now() - start}ms`);
});

test("formatting survives reload and preview shares the same rendering style", async ({
  page,
}) => {
  await page.goto("/");
  const body = page.getByRole("textbox", { name: "Document body" });
  await body.fill("서식을 유지하는 문단");
  await page.getByRole("button", { name: "Display", exact: true }).click();
  await expect(page.locator(".tiptap>p").first()).toHaveCSS(
    "font-size",
    "36px",
  );
  await expect(page.getByRole("status").last()).toHaveText("Saved locally");
  await page.reload();
  await expect(page.locator(".tiptap>p").first()).toHaveCSS(
    "font-size",
    "36px",
  );
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(page.locator(".preview-page .tiptap>p").first()).toHaveCSS(
    "font-size",
    "36px",
  );
});

test("all-document backup reports stored documents that cannot be opened", async ({ page }, testInfo) => {
  await page.goto("/");
  await page.getByRole("textbox", { name: "Add title" }).fill("healthy");
  await expect(page.getByRole("status").last()).toHaveText("Saved locally");
  await page.evaluate(async () => {
    const url = "/apps/client/src/storage.ts", { openStorage } = await import(url), db: IDBDatabase = await openStorage();
    const tx = db.transaction("drafts", "readwrite");
    tx.objectStore("drafts").put({ document: { documentId: "no-photos", title: "broken photos", updatedAt: "2026-01-01", media: {} }, blobs: null });
    tx.objectStore("drafts").put({ document: { documentId: "no-date", title: "broken date", media: {} }, blobs: {} });
    await new Promise<void>(resolve => { tx.oncomplete = () => resolve(); });
    db.close();
  });
  await page.reload();
  await expect(page.getByRole("textbox", { name: "Add title" })).toHaveValue("healthy");
  await page.getByRole("button", { name: "Save to PC", exact: true }).click();
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Back up all documents (.zip)", exact: true }).click();
  const entries = unzipSync(new Uint8Array(await readFile((await (await downloading).path())!)));
  const manifest = JSON.parse(strFromU8(entries["manifest.json"]!));
  expect(manifest.documents.map((item: { title: string }) => item.title)).toEqual(["healthy"]);
  expect(manifest.skipped).toEqual([
    { documentId: "no-date", title: "broken date", reason: "invalidDocument" },
    { documentId: "no-photos", title: "broken photos", reason: "invalidDocument" },
  ]);
  const notice = page.locator(".notice").filter({ hasText: "Backed up 1 documents." });
  await expect(notice).toContainText("Could not include 2 documents.");
  await page.screenshot({ path: testInfo.outputPath("backup-unreadable.png") });
});
