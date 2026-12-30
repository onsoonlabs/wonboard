import "fake-indexeddb/auto";
import { describe, it, expect, vi } from "vitest";
import { newDraft } from "@wonboard/document";
import {
  openStorage,
  saveDraft,
  loadDrafts,
  loadDraft,
  removeDraft,
  StorageConflict,
} from "../../apps/client/src/storage";
import { unreadableDrafts } from "../../apps/client/src/unreadableDrafts";

describe("atomic browser draft storage", () => {
  it("lists metadata without retaining binaries and loads an individual draft's originals", async () => {
    const db = await openStorage(crypto.randomUUID());
    try {
      const draft = newDraft();
      draft.document.media.photo = { id: "photo", originalName: "photo.png", mime: "image/png", width: 1, height: 1, size: 3, sha256: "a".repeat(64) };
      draft.document.content.content!.push({ type: "media", attrs: { mediaId: "photo" } });
      draft.blobs.photo = new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" });
      const saved = await saveDraft(db, draft, 0);
      const [metadata] = await loadDrafts(db, true);
      expect(metadata.document).toEqual(saved.document);
      expect(metadata.blobs).toEqual({});
      expect(await (await loadDraft(db, metadata.document.documentId)).blobs.photo.arrayBuffer()).toEqual(await draft.blobs.photo.arrayBuffer());
    } finally { db.close(); }
  });
  it("isolates missing or null binary containers in metadata-only lists", async () => {
    const db = await openStorage(crypto.randomUUID());
    try {
      const good = await saveDraft(db, newDraft(), 0);
      await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction("drafts", "readwrite"), store = transaction.objectStore("drafts");
        store.put({ document: newDraft().document, blobs: null });
        store.put({ document: newDraft().document });
        transaction.oncomplete = () => resolve(); transaction.onerror = () => reject(transaction.error);
      });
      expect((await loadDrafts(db, true)).map(item => item.document.documentId)).toEqual([good.document.documentId]);
    } finally { db.close(); }
  });
  it("finds stored records the list isolates, without trash, new documents or changing them", async () => {
    const db = await openStorage(crypto.randomUUID());
    try {
      await saveDraft(db, newDraft(), 0);
      const all = () => new Promise<unknown[]>((resolve, reject) => {
        const request = db.transaction("drafts").objectStore("drafts").getAll();
        request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
      });
      await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction("drafts", "readwrite"), store = transaction.objectStore("drafts");
        const document = newDraft().document;
        store.put({ document: { ...document, documentId: "a-no-binaries", title: "Lost photos" }, blobs: null });
        store.put({ document: { documentId: "b-no-date", title: 7 }, blobs: {} });
        store.put({ document: { documentId: "c-trash", trashedAt: "2026-01-01T00:00:00.000Z" }, blobs: {} });
        store.put({ document: { documentId: "d-odd-trash", trashedAt: "someday" }, blobs: {} });
        transaction.oncomplete = () => resolve(); transaction.onerror = () => reject(transaction.error);
      });
      const listed = await loadDrafts(db, true), before = await all();
      expect(listed).toHaveLength(1);
      const expected = [{ documentId: "a-no-binaries", title: "Lost photos" }, { documentId: "b-no-date", title: "" }, { documentId: "d-odd-trash", title: "" }];
      expect(await unreadableDrafts(db, listed)).toEqual(expected);
      expect(await unreadableDrafts(db, [])).toEqual(expected);
      expect(await all()).toEqual(before);
    } finally { db.close(); }
  });
  it("keeps a blocked open pending and resolves when the request succeeds", async () => {
    const request = indexedDB.open(crypto.randomUUID(), 1);
    const spy = vi.spyOn(indexedDB, "open").mockReturnValue(request);
    const blocked = vi.fn();
    try {
      const opening = openStorage("blocked-test", blocked);
      let settled = false;
      void opening.then(() => { settled = true; }, () => { settled = true; });
      request.onblocked!(new IDBVersionChangeEvent("blocked"));
      await Promise.resolve();
      expect(blocked).toHaveBeenCalledOnce();
      expect(settled).toBe(false);
      const db = await opening;
      expect(db.objectStoreNames.contains("drafts")).toBe(true);
      db.close();
    } finally {
      spy.mockRestore();
    }
  });
  it("stores binary originals as ArrayBuffers and reconstructs typed Blobs", async () => {
    const db = await openStorage(crypto.randomUUID());
    const draft = newDraft();
    draft.document.media.photo = {
      id: "photo",
      originalName: "한글.png",
      mime: "image/png",
      width: 1,
      height: 1,
      size: 3,
      sha256: "a".repeat(64),
    };
    draft.blobs.photo = new Blob([new Uint8Array([1, 2, 3])], {
      type: "image/png",
    });
    draft.document.content.content!.push({ type: "media", attrs: { mediaId: "photo" } });
    await saveDraft(db, draft, 0);
    const raw = await new Promise<any>((resolve, reject) => {
      const request = db
        .transaction("drafts")
        .objectStore("drafts")
        .get(draft.document.documentId);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    expect(raw.blobs).toEqual({});
    const binary = await new Promise<any>((resolve, reject) => {
      const request = db.transaction("binaries").objectStore("binaries").get([draft.document.documentId, "photo"]);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    expect(binary.value).toBeInstanceOf(ArrayBuffer);
    const restored = (await loadDrafts(db))[0];
    expect(restored.blobs.photo.type).toBe("image/png");
    expect(new Uint8Array(await restored.blobs.photo.arrayBuffer())).toEqual(
      new Uint8Array([1, 2, 3]),
    );
    db.close();
  });
  it("converts an unchanged original only once across text autosaves", async () => {
    const db = await openStorage(crypto.randomUUID());
    const draft = newDraft();
    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" });
    const convert = vi.spyOn(blob, "arrayBuffer");
    draft.document.media.photo = {
      id: "photo",
      originalName: "photo.png",
      mime: "image/png",
      width: 1,
      height: 1,
      size: blob.size,
      sha256: "a".repeat(64),
    };
    draft.document.content.content!.push({
      type: "media",
      attrs: { mediaId: "photo" },
    });
    draft.blobs.photo = blob;
    const saved = await saveDraft(db, draft, 0);
    const put = vi.spyOn(IDBObjectStore.prototype, "put");
    await saveDraft(
      db,
      { ...saved, document: { ...saved.document, title: "글자만 변경" } },
      saved.document.revision,
    );
    expect(convert).toHaveBeenCalledOnce();
    expect(put.mock.contexts.map(store => (store as IDBObjectStore).name)).toEqual(["drafts"]);
    put.mockRestore();
    db.close();
  });
  it("saves and reloads a full document", async () => {
    const db = await openStorage(crypto.randomUUID());
    const draft = newDraft();
    draft.document.title = "한글 초안";
    const saved = await saveDraft(db, draft, 0);
    expect(saved.document.revision).toBe(1);
    expect((await loadDrafts(db))[0]).toEqual(saved);
    db.close();
  });
  it("rejects a stale second tab and preserves the first tab", async () => {
    const db = await openStorage(crypto.randomUUID());
    const draft = newDraft();
    await saveDraft(
      db,
      { ...draft, document: { ...draft.document, title: "먼저 저장" } },
      0,
    );
    await expect(
      saveDraft(
        db,
        { ...draft, document: { ...draft.document, title: "충돌한 글" } },
        0,
      ),
    ).rejects.toThrow("storageConflict");
    expect((await loadDrafts(db))[0].document.title).toBe("먼저 저장");
    db.close();
  });
  it("serialises simultaneous writes so only one version wins", async () => {
    const db = await openStorage(crypto.randomUUID());
    const draft = newDraft();
    const writes = await Promise.allSettled([
      saveDraft(db, draft, 0),
      saveDraft(db, draft, 0),
    ]);
    expect(writes.filter((w) => w.status === "fulfilled")).toHaveLength(1);
    expect(await loadDrafts(db)).toHaveLength(1);
    db.close();
  });
  it("refuses missing media without changing stored document", async () => {
    const db = await openStorage(crypto.randomUUID());
    const original = await saveDraft(db, newDraft(), 0);
    const draft = {
      ...original,
      document: {
        ...original.document,
        content: { type: "doc", content: [{ type: "media", attrs: { mediaId: "x" } }] },
        media: {
          x: {
            id: "x",
            originalName: "x.png",
            mime: "image/png" as const,
            width: 1,
            height: 1,
            size: 1,
            sha256: "a".repeat(64),
          },
        },
      },
    };
    await expect(saveDraft(db, draft, 1)).rejects.toThrow("missingMedia");
    expect((await loadDrafts(db))[0]).toEqual(original);
    db.close();
  });
  it("omits deleted media from saved snapshots but keeps the live originals for undo", async () => {
    const db = await openStorage(crypto.randomUUID());
    const draft = newDraft();
    const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const { sha256, exportBackup, importBackup } = await import("@wonboard/document");
    draft.document.media.photo = {
      id: "photo", originalName: "undo.png", mime: "image/png",
      width: 1, height: 1, size: bytes.length, sha256: await sha256(bytes.buffer),
    };
    draft.blobs.photo = new Blob([bytes], { type: "image/png" });
    const saved = await saveDraft(db, draft, 0);
    expect(saved.document.media).toEqual({});
    expect((await loadDrafts(db))[0].blobs).toEqual({});
    expect((await importBackup(await exportBackup(draft))).document.media).toEqual({});
    expect(draft.blobs.photo.size).toBe(bytes.length);
    draft.document.content.content!.push({ type: "media", attrs: { mediaId: "photo" } });
    await saveDraft(db, draft, saved.document.revision);
    expect((await loadDrafts(db))[0].blobs.photo.size).toBe(bytes.length);
    db.close();
  });
});

it("removes only the expected revision and treats an absent draft as success", async () => {
  const db = await openStorage(crypto.randomUUID());
  try {
    const saved = await saveDraft(db, newDraft(), 0);
    await expect(removeDraft(db, saved.document.documentId, 0)).rejects.toBeInstanceOf(StorageConflict);
    expect(await loadDrafts(db)).toHaveLength(1);
    await removeDraft(db, saved.document.documentId, 1);
    await removeDraft(db, saved.document.documentId, 1);
    expect(await loadDrafts(db)).toHaveLength(0);
    await expect(saveDraft(db, saved, 1)).rejects.toBeInstanceOf(StorageConflict);
  } finally { db.close(); }
});

it("rolls back an interrupted v1 move and opens both windows on the intact v2 data", async () => {
  const name = crypto.randomUUID();
  const draft = newDraft(), id = draft.document.documentId;
  const bytes = Uint8Array.of(1, 2, 3);
  draft.document.revision = 1;
  draft.document.media.photo = { id: "photo", originalName: "photo.jpg", mime: "image/jpeg",
    width: 1, height: 1, size: bytes.length, sha256: "b".repeat(64) };
  draft.document.content.content!.push({ type: "media", attrs: { mediaId: "photo" } });
  function legacy() {
    return new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(name, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore("drafts", { keyPath: "document.documentId" })
          .put({ document: draft.document, blobs: { photo: bytes.buffer } });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  (await legacy()).close();
  const update = IDBCursor.prototype.update;
  const interrupt = vi.spyOn(IDBCursor.prototype, "update").mockImplementationOnce(function(this: IDBCursor, record) {
    const request = update.call(this, record);
    this.request.transaction!.abort();
    return request;
  });
  try { await expect(openStorage(name)).rejects.toMatchObject({ name: "AbortError" }); }
  finally { interrupt.mockRestore(); }
  const old = await legacy();
  expect(old.version).toBe(1);
  expect(old.objectStoreNames.contains("binaries")).toBe(false);
  const read = old.transaction("drafts").objectStore("drafts").get(id);
  await new Promise<void>((resolve, reject) => {
    read.onsuccess = () => resolve();
    read.onerror = () => reject(read.error);
  });
  expect(read.result.blobs.photo).toEqual(bytes.buffer);
  old.onversionchange = () => old.close();
  const [one, two] = await Promise.all([openStorage(name), openStorage(name)]);
  try {
    const first = await loadDraft(one, id), second = await loadDraft(two, id);
    expect(first.document).toEqual(draft.document);
    expect(await first.blobs.photo.arrayBuffer()).toEqual(bytes.buffer);
    const saved = await saveDraft(one, first, 1);
    await expect(saveDraft(two, second, 1)).rejects.toBeInstanceOf(StorageConflict);
    expect(await (await loadDraft(two, id)).blobs.photo.arrayBuffer()).toEqual(bytes.buffer);
    await removeDraft(one, id, saved.document.revision);
    const count = two.transaction("binaries").objectStore("binaries").count();
    await new Promise<void>((resolve, reject) => {
      count.onsuccess = () => resolve();
      count.onerror = () => reject(count.error);
    });
    expect(count.result).toBe(0);
  } finally { one.close(); two.close(); }
});
