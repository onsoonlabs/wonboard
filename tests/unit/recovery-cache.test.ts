import "fake-indexeddb/auto";
import { expect, it, vi } from "vitest";
import { newDraft, validateDocument } from "@wonboard/document";
import { cacheRecovery, listRecovery, clearRecovery, discardRecovery, recoveryMode } from "../../apps/client/src/recoveryCache";
import { toDraft } from "../../apps/client/src/storage";
import { recoveredDraft } from "../../apps/client/src/trash";

async function anotherTab() {
  vi.resetModules();
  return import("../../apps/client/src/recoveryCache");
}

async function versionOneStore<T>(action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("wonboard-sites-recovery-v1", 1);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result, tx = db.transaction("copies", "readwrite");
      const result = action(tx.objectStore("copies"));
      tx.oncomplete = () => { db.close(); resolve(result.result); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}

it("offers in-place recovery only for an active matching server revision", async () => {
  await clearRecovery();
  const draft = newDraft(); draft.document.revision = 2;
  await cacheRecovery(draft);
  const copy = (await listRecovery())[0];
  expect(recoveryMode(copy, draft)).toBe("replace");
  expect(recoveryMode(copy)).toBe("new");
  expect(recoveryMode(copy, { ...draft, document: { ...draft.document, revision: 3 } })).toBe("new");
  expect(recoveryMode(copy, { ...draft, document: { ...draft.document, trashedAt: new Date().toISOString() } })).toBe("new");
  await clearRecovery();
});
it("keeps newer recovery bytes when an older save completes", async () => {
  await clearRecovery();
  const draft = newDraft(), old = await cacheRecovery(draft);
  const newer = { ...draft, document: { ...draft.document, title: "newer" } };
  const token = await cacheRecovery(newer);
  await discardRecovery(draft.document.documentId, old);
  expect((await listRecovery()).map(copy => copy.draft.document.title)).toEqual(["newer"]);
  await discardRecovery(draft.document.documentId, token);
  expect(await listRecovery()).toEqual([]);
});

it.each(["A", "B"])("keeps the other tab's edits when tab %s saves successfully", async successful => {
  await clearRecovery();
  const other = await anotherTab(), draft = newDraft(), id = draft.document.documentId;
  draft.document.title = "A";
  const a = await cacheRecovery(draft);
  draft.document.title = "B";
  const b = await other.cacheRecovery(draft);
  if (successful === "A") await discardRecovery(id, a);
  else await other.discardRecovery(id, b);
  const reopened = await anotherTab();
  const copies = await reopened.listRecovery();
  expect(copies.map(copy => [copy.documentId, copy.draft.document.title])).toEqual([[id, successful === "A" ? "B" : "A"]]);
  await reopened.discardRecovery(id, copies[0].token);
  expect(await listRecovery()).toEqual([]);
});

it("offers the latest copy first and keeps the other for recovery as a new document", async () => {
  await clearRecovery();
  const other = await anotherTab(), draft = newDraft();
  draft.document.revision = 1;
  try {
    vi.setSystemTime(new Date("2026-01-01"));
    const first = await cacheRecovery(draft);
    vi.setSystemTime(new Date("2026-01-02"));
    const latest = await other.cacheRecovery(draft);
    const copies = await listRecovery();
    expect(copies.map(copy => copy.token)).toEqual([latest, first]);
    expect(recoveryMode(copies[0], draft)).toBe("replace");
    await discardRecovery(copies[0].documentId, latest);
    draft.document.revision++;
    const remaining = await listRecovery();
    expect(remaining.map(copy => copy.token)).toEqual([first]);
    expect(recoveryMode(remaining[0], draft)).toBe("new");
  } finally { vi.useRealTimers(); await clearRecovery(); }
});

it("reads and discards a legacy copy even after a new session saves the same document", async () => {
  await clearRecovery();
  const draft = newDraft(), documentId = draft.document.documentId, token = crypto.randomUUID();
  draft.document.title = "legacy";
  await versionOneStore(store => store.put({ documentId, baseRevision: 0, cachedAt: new Date().toISOString(), token, draft }));
  draft.document.title = "new";
  const saved = await cacheRecovery(draft);
  await discardRecovery(documentId, saved);
  expect(await listRecovery()).toMatchObject([{ documentId, token, draft: { document: { title: "legacy" } } }]);
  await discardRecovery(documentId, token);
  expect(await listRecovery()).toEqual([]);
});

it("lets a version 1 reader restore a session copy as a new document", async () => {
  await clearRecovery();
  const draft = newDraft();
  draft.document.revision = 1;
  draft.document.title = "unsent";
  await cacheRecovery(draft);
  const [raw] = await versionOneStore(store => store.getAll());
  const copy = { ...raw, draft: toDraft(raw.draft) };
  expect(recoveryMode(copy, [draft].find(item => item.document.documentId === copy.documentId))).toBe("new");
  const restored = recoveredDraft(copy.draft);
  validateDocument(restored.document);
  expect(restored.document.documentId).not.toBe(draft.document.documentId);
  expect(restored.document.title).toBe("unsent");
  await clearRecovery();
});
