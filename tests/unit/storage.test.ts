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

describe("a store where only some posts have moved their originals", () => {
  const bytes = { photo: Uint8Array.of(1, 2, 3), notes: Uint8Array.of(7, 8) };
  const hash = "b".repeat(64);
  /** 버전 1이 남긴 모양 그대로 만든다. 원본은 글 기록 안에 있다. */
  async function legacy(...titles: string[]) {
    const name = crypto.randomUUID();
    const drafts = titles.map(title => {
      const { document } = newDraft();
      document.title = title; document.revision = 1;
      document.media.photo = { id: "photo", originalName: "photo.jpg", mime: "image/jpeg", width: 1, height: 1, size: 3, sha256: hash };
      document.files = { notes: { id: "notes", originalName: "notes.txt", mime: "text/plain", size: 2, sha256: hash } };
      document.content.content!.push({ type: "media", attrs: { mediaId: "photo" } },
        { type: "paragraph", content: [{ type: "fileRef", attrs: { fileId: "notes", label: "notes.txt" } }] });
      return document;
    });
    const old = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(name, 1);
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore("drafts", { keyPath: "document.documentId" });
        for (const document of drafts) store.put({ document, blobs: { photo: bytes.photo.buffer, notes: new Blob([bytes.notes], { type: "text/plain" }) } });
      };
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    });
    old.close();
    return { name, ids: drafts.map(document => document.documentId) };
  }
  /** 글마다 원본이 기록 안(inline)과 따로 둔 곳(moved) 중 어디에 있는지 읽는다. */
  async function layout(db: IDBDatabase) {
    const read = (store: string, method: "getAll" | "getAllKeys") => new Promise<any[]>((resolve, reject) => {
      const request = db.transaction(store).objectStore(store)[method]();
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    });
    const keys = await read("binaries", "getAllKeys") as [string, string][];
    return { rows: keys.length, posts: Object.fromEntries((await read("drafts", "getAll")).map(record => [record.document.documentId,
      { inline: Object.keys(record.blobs).sort(), moved: keys.filter(([id]) => id === record.document.documentId).map(([, id]) => id).sort() }])) };
  }
  const inline = { inline: ["notes", "photo"], moved: [] }, moved = { inline: [], moved: ["notes", "photo"] };
  async function expectOriginals(draft: { blobs: Record<string, Blob> }) {
    expect(new Uint8Array(await draft.blobs.photo.arrayBuffer())).toEqual(bytes.photo);
    expect(new Uint8Array(await draft.blobs.notes.arrayBuffer())).toEqual(bytes.notes);
    expect([draft.blobs.photo.type, draft.blobs.notes.type]).toEqual(["image/jpeg", "text/plain"]);
  }

  it("opens without moving anything, then moves only the post that is saved", async () => {
    const { name, ids: [edited, untouched] } = await legacy("Edited", "Untouched");
    const db = await openStorage(name);
    try {
      expect(await layout(db)).toEqual({ rows: 0, posts: { [edited]: inline, [untouched]: inline } });
      const saved = await saveDraft(db, await loadDraft(db, edited), 1);
      expect(await layout(db)).toEqual({ rows: 2, posts: { [edited]: moved, [untouched]: inline } });
      // 옮긴 글은 본문만 고치면 원본을 다시 쓰지 않는다.
      const put = vi.spyOn(IDBObjectStore.prototype, "put");
      await saveDraft(db, { ...saved, document: { ...saved.document, title: "Edited again" } }, 2);
      expect(put.mock.contexts.map(store => (store as IDBObjectStore).name)).toEqual(["drafts"]);
      put.mockRestore();
      for (const id of [edited, untouched]) await expectOriginals(await loadDraft(db, id));
      const whole = await loadDrafts(db);
      expect(whole.map(draft => draft.document.title).sort()).toEqual(["Edited again", "Untouched"]);
      for (const draft of whole) await expectOriginals(draft);
      const listed = await loadDrafts(db, true);
      expect(listed.map(draft => draft.blobs)).toEqual([{}, {}]);
      expect(await unreadableDrafts(db, listed)).toEqual([]);
    } finally { db.close(); }
  });
  it("drops an original that is no longer used from either place", async () => {
    const { name, ids: [first, second] } = await legacy("First", "Second");
    const db = await openStorage(name);
    try {
      await saveDraft(db, await loadDraft(db, first), 1);
      for (const [id, revision] of [[first, 2], [second, 1]] as const) {
        const draft = await loadDraft(db, id);
        await saveDraft(db, { ...draft, document: { ...draft.document, content: { type: "doc", content: [{ type: "media", attrs: { mediaId: "photo" } }] } } }, revision);
      }
      const photoOnly = { inline: [], moved: ["photo"] };
      expect(await layout(db)).toEqual({ rows: 2, posts: { [first]: photoOnly, [second]: photoOnly } });
    } finally { db.close(); }
  });
  it("deletes moved and unmoved posts without touching the other's originals", async () => {
    const { name, ids: [a, b, c, d] } = await legacy("a", "b", "c", "d");
    const db = await openStorage(name);
    try {
      for (const id of [a, b]) await saveDraft(db, await loadDraft(db, id), 1);
      await expect(removeDraft(db, a, 1)).rejects.toBeInstanceOf(StorageConflict);
      await removeDraft(db, a, 2); await removeDraft(db, c, 1);
      expect(await layout(db)).toEqual({ rows: 2, posts: { [b]: moved, [d]: inline } });
      await expectOriginals(await loadDraft(db, b)); await expectOriginals(await loadDraft(db, d));
    } finally { db.close(); }
  });
  it.each(["originals", "post"] as const)("leaves the post as it was when the move stops after writing the %s", async step => {
    const { name, ids: [id] } = await legacy("Only");
    const db = await openStorage(name);
    try {
      const draft = await loadDraft(db, id), put = IDBObjectStore.prototype.put;
      let stopped = 0;
      const stop = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function(this: IDBObjectStore, ...args) {
        const request = put.apply(this, args);
        // 쓰기가 실제로 끝난 뒤에 멈춘다.
        if (this.name === (step === "post" ? "drafts" : "binaries")) request.addEventListener("success", () => { stopped++; this.transaction.abort(); });
        return request;
      });
      try { await expect(saveDraft(db, { ...draft, document: { ...draft.document, title: "Lost" } }, 1)).rejects.toBeTruthy(); }
      finally { stop.mockRestore(); }
      expect(stopped).toBe(1);
      expect(await layout(db)).toEqual({ rows: 0, posts: { [id]: inline } });
      const kept = await loadDraft(db, id);
      expect(kept.document).toEqual(draft.document);
      await expectOriginals(kept);
      await saveDraft(db, kept, 1);
      expect(await layout(db)).toEqual({ rows: 2, posts: { [id]: moved } });
    } finally { db.close(); }
  });
  it("lets only one of two windows move the same post", async () => {
    const { name, ids: [id] } = await legacy("Shared");
    const [one, two] = await Promise.all([openStorage(name), openStorage(name)]);
    try {
      const drafts = await Promise.all([loadDraft(one, id), loadDraft(two, id)]);
      const writes = await Promise.allSettled([saveDraft(one, drafts[0], 1), saveDraft(two, drafts[1], 1)]);
      expect(writes.map(write => write.status).sort()).toEqual(["fulfilled", "rejected"]);
      expect((writes.find(write => write.status === "rejected") as PromiseRejectedResult).reason).toBeInstanceOf(StorageConflict);
      expect(await layout(two)).toEqual({ rows: 2, posts: { [id]: moved } });
      await expectOriginals(await loadDraft(two, id));
      await removeDraft(two, id, 2);
      expect(await layout(one)).toEqual({ rows: 0, posts: {} });
    } finally { one.close(); two.close(); }
  });
});
