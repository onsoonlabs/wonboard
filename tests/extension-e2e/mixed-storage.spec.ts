import { expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { unzipSync, strFromU8 } from "../../packages/document/node_modules/fflate/esm/index.mjs";
import { syntheticPng } from "../helpers/sites-runtime";
import { openEditor, test } from "./fixture";

type Layout = Record<string, { inline: number; moved: number }>;
/** 원본이 기록 안과 따로 둔 곳 중 어디에 있는지 글 제목별로 센다. 양쪽에 있거나 양쪽에 없거나 주인이 없으면 던진다. */
const layout = (page: Page) => page.evaluate(async () => {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("wonboard-writer-v1");
    request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
  });
  const transaction = db.transaction(["drafts", "binaries"]);
  const read = (request: IDBRequest) => new Promise<any[]>(resolve => { request.onsuccess = () => resolve(request.result); });
  const [records, keys, rows] = await Promise.all([read(transaction.objectStore("drafts").getAll()),
    read(transaction.objectStore("binaries").getAllKeys()), read(transaction.objectStore("binaries").getAll())]);
  db.close();
  const result: Layout = {};
  let owned = 0;
  for (const { document, blobs } of records) {
    const inline = Object.keys(blobs), moved = keys.filter(([id]) => id === document.documentId).map(([, id]) => id);
    owned += moved.length;
    for (const { id, size } of [...Object.values<any>(document.media), ...Object.values<any>(document.files ?? {})]) {
      if (inline.includes(id) === moved.includes(id)) throw new Error(`${document.title}: ${id} is in ${inline.includes(id) ? "both places" : "neither place"}`);
      const bytes = blobs[id] ?? rows[keys.findIndex(key => key[0] === document.documentId && key[1] === id)].value;
      if (bytes.byteLength !== size) throw new Error(`${document.title}: ${id} changed`);
    }
    result[document.title] = { inline: inline.length, moved: moved.length };
  }
  if (owned !== keys.length) throw new Error("orphaned originals");
  return result;
});

test("posts work the same while only some of them have moved their originals", async ({ extension: { context, id } }) => {
  // 앱을 열기 전에 버전 1 저장소를 만든다.
  const watch = await context.newPage();
  await watch.goto(`chrome-extension://${id}/manifest.json`);
  await watch.evaluate(async png => {
    const sha = async (bytes: Uint8Array<ArrayBuffer>) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map(byte => byte.toString(16).padStart(2, "0")).join("");
    const photo = new Uint8Array(png), notes = new TextEncoder().encode("Attachment contents"), hashes = [await sha(photo), await sha(notes)];
    const titles = ["Edited", "Left alone", "Duplicated", "Binned", "Contested", "Old trash"];
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open("wonboard-writer-v1", 1);
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore("drafts", { keyPath: "document.documentId" });
        titles.forEach((title, index) => {
          const updatedAt = new Date(Date.now() - (index + 1) * 60000).toISOString();
          store.put({ blobs: { photo: photo.buffer, notes: notes.buffer }, document: { schemaVersion: 1, documentId: `post-${index}`, title, locale: "en", revision: 1, updatedAt,
            ...(title === "Old trash" ? { trashedAt: updatedAt } : {}),
            content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: `harbour ${index} ` }, { type: "fileRef", attrs: { fileId: "notes", label: "notes.txt" } }] },
              { type: "media", attrs: { mediaId: "photo" } }] },
            media: { photo: { id: "photo", originalName: "photo.png", mime: "image/png", width: 1, height: 1, size: photo.length, sha256: hashes[0] } },
            files: { notes: { id: "notes", originalName: "notes.txt", mime: "text/plain", size: notes.length, sha256: hashes[1] } } } });
        });
      };
      request.onsuccess = () => { request.result.close(); resolve(); }; request.onerror = () => reject(request.error);
    });
  }, [...syntheticPng]);

  const page = await context.newPage();
  await page.goto(`chrome-extension://${id}/index.html`);
  const title = page.getByRole("textbox", { name: "Add title" }), rows = page.locator('.document-list[aria-label="My writing"] > button'), state = page.locator(".save-state");
  const open = async (name: string) => {
    await rows.filter({ has: page.locator("strong", { hasText: new RegExp(`^${name}$`) }) }).click();
    await expect(title).toHaveValue(name);
    await expect(page.locator(".tiptap .wb-media img")).toHaveCount(1);
    await expect.poll(() => page.locator(".tiptap .wb-media img").evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(1);
    await expect(page.locator(".tiptap")).toContainText("notes.txt");
  };
  const inline = { inline: 2, moved: 0 }, moved = { inline: 0, moved: 2 };
  await expect(title).toHaveValue("Edited");
  expect(await layout(watch)).toEqual({ Edited: inline, "Left alone": inline, Duplicated: inline, Binned: inline, Contested: inline, "Old trash": inline });

  // 저장한 글만 옮기고, 옮긴 글과 옮기지 않은 글이 모두 열리고 본문으로 찾아진다.
  await title.fill("Edited now"); await expect(state).toHaveText("Saved locally");
  await open("Left alone"); await open("Edited now");
  const search = page.getByRole("searchbox", { name: "Search titles and text" });
  await search.fill("harbour"); await expect(rows).toHaveCount(5); await search.fill("harbour 1"); await expect(rows).toHaveCount(1); await search.fill("");
  // 복제하면 사본만 새 방식으로 저장된다.
  await open("Duplicated");
  await page.getByRole("button", { name: "Duplicate post" }).click();
  await expect(title).toHaveValue("Duplicated copy");
  await expect.poll(() => layout(watch)).toEqual({ "Edited now": moved, "Left alone": inline, Duplicated: inline, "Duplicated copy": moved, Binned: inline, Contested: inline, "Old trash": inline });

  // 휴지통으로 옮기고 되살리고, 옮긴 글과 옮기지 않은 글을 영구 삭제한다.
  const footer = page.locator(".writing-library > footer"), confirm = page.getByRole("dialog");
  const trashRow = (name: string) => page.locator(".trash-row").filter({ hasText: name });
  await open("Binned"); await page.locator(".document-row-actions button").first().click();
  await footer.getByRole("button", { name: /^Trash/ }).click();
  await trashRow("Binned").getByRole("button", { name: "Restore document", exact: true }).click();
  await expect(trashRow("Binned")).toHaveCount(0);
  await trashRow("Old trash").getByRole("button", { name: "Delete permanently now", exact: true }).click();
  await confirm.getByRole("button", { name: /Delete permanently/ }).click();
  await expect(page.locator(".trash-row")).toHaveCount(0);
  await page.reload();
  await open("Duplicated copy"); await page.locator(".document-row-actions button").first().click();
  await footer.getByRole("button", { name: /^Trash/ }).click();
  await trashRow("Duplicated copy").getByRole("button", { name: "Delete permanently now", exact: true }).click();
  await confirm.getByRole("button", { name: /Delete permanently/ }).click();
  await expect(page.locator(".trash-row")).toHaveCount(0);
  expect(await layout(watch)).toEqual({ "Edited now": moved, "Left alone": inline, Duplicated: inline, Binned: moved, Contested: inline });

  // 두 화면이 아직 옮기지 않은 같은 글을 고치면 한쪽만 옮기고, 다른 쪽은 새 글로 남긴다.
  await page.reload(); await open("Contested");
  const other = await context.newPage();
  await other.goto(`chrome-extension://${id}/index.html`);
  await other.locator('.document-list[aria-label="My writing"] > button').filter({ hasText: "Contested" }).click();
  const theirs = other.getByRole("textbox", { name: "Add title" });
  await expect(theirs).toHaveValue("Contested");
  await page.evaluate(() => {
    const schedule = window.setTimeout.bind(window);
    window.setTimeout = ((fn: TimerHandler, ms?: number, ...args: unknown[]) => schedule(fn, ms === 350 || ms === 3000 || ms === 100 ? 60000 : ms, ...args)) as typeof window.setTimeout;
  });
  await title.fill("Contested mine"); await theirs.fill("Contested theirs");
  await expect(other.locator(".save-state")).toHaveText("Saved locally");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await page.getByRole("button", { name: "Save as new document" }).click();
  await expect(title).toHaveValue("Contested mine"); await expect(state).toHaveText("Saved locally");
  expect(await layout(watch)).toEqual({ "Edited now": moved, "Left alone": inline, Duplicated: inline, Binned: moved, "Contested theirs": moved, "Contested mine": moved });

  // 전체 백업에는 두 방식의 원본이 모두 들어가고, 백업은 아무것도 옮기지 않는다.
  await page.getByRole("button", { name: "Save to PC", exact: true }).click();
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Back up all documents (.zip)", exact: true }).click();
  const archive = unzipSync(new Uint8Array(await readFile((await (await downloading).path())!)));
  expect(JSON.parse(strFromU8(archive["manifest.json"])).skipped).toEqual([]);
  const posts = Object.entries(archive).filter(([name]) => name !== "manifest.json").map(([, bytes]) => unzipSync(bytes));
  expect(posts.map(post => JSON.parse(strFromU8(post["document.json"])).title).sort())
    .toEqual(["Binned", "Contested mine", "Contested theirs", "Duplicated", "Edited now", "Left alone"]);
  for (const post of posts) {
    const photos = Object.keys(post).filter(name => name.startsWith("media/")), files = Object.keys(post).filter(name => name.startsWith("files/"));
    expect(photos).toHaveLength(1); expect(files).toHaveLength(1);
    expect(Buffer.from(post[photos[0]])).toEqual(syntheticPng); expect(strFromU8(post[files[0]])).toBe("Attachment contents");
  }
  expect((await layout(watch))["Left alone"]).toEqual(inline);
});
