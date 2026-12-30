import { serializeDocument, withoutUnusedMedia, type Draft } from "@wonboard/document";

export class StorageConflict extends Error {
  constructor() {
    super("storageConflict");
  }
}
export function openStorage(
  name = "wonboard-writer-v1",
  onBlocked?: () => void,
  onVersionChange?: () => void,
): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 2);
    request.onupgradeneeded = event => {
      const db = request.result;
      const binaries = db.createObjectStore("binaries");
      if (event.oldVersion === 0) {
        db.createObjectStore("drafts", { keyPath: "document.documentId" });
        return;
      }
      // The versionchange transaction rolls the whole move back on abort.
      // Copy every original, including unknown fields in newer documents.
      const read = request.transaction!.objectStore("drafts").openCursor();
      read.onsuccess = () => {
        const cursor = read.result;
        if (!cursor) return;
        const record = cursor.value;
        if (record.blobs && typeof record.blobs === "object" && !Array.isArray(record.blobs)) {
          const ids = Object.keys(record.blobs);
          for (const id of ids) binaries.put({ id, value: record.blobs[id] }, [cursor.primaryKey, id]);
          cursor.update({ ...record, blobs: {}, binaryIds: ids });
        }
        cursor.continue();
      };
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => {
        request.result.close();
        onVersionChange?.();
      };
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
    // The request is still live; closing the blocking tab lets it succeed.
    request.onblocked = () => onBlocked?.();
  });
}
export const newestDraftFirst = (a: Draft, b: Draft) =>
  Date.parse(b.document.updatedAt) - Date.parse(a.document.updatedAt);
type StoredDraft = Draft & { blobs: Record<string, Blob | ArrayBuffer> };
const storedBinary = new WeakMap<Blob, Promise<ArrayBuffer>>();
export function bytesForStorage(blob: Blob): Promise<ArrayBuffer> {
  const cached = storedBinary.get(blob);
  if (cached) return cached;
  const pending = blob.arrayBuffer().catch((error) => {
    storedBinary.delete(blob);
    throw error;
  });
  storedBinary.set(blob, pending);
  return pending;
}
export function toDraft(stored: StoredDraft): Draft {
  // 변환이 던지는 것만 걸러서는 부족하다. `blobs` 가 멀쩡해도 `updatedAt` 이 없거나
  // 문자열이 아니면 목록을 정렬하는 쪽에서 던져, 결국 같은 자리로 돌아온다 —
  // 초기화가 빈 초안으로 물러나며 멀쩡한 문서까지 전부 가려진다.
  const document = stored?.document;
  if (
    !document ||
    typeof document !== "object" ||
    typeof document.documentId !== "string" ||
    typeof document.updatedAt !== "string" ||
    !Number.isFinite(Date.parse(document.updatedAt)) ||
    (document.trashedAt !== undefined && (typeof document.trashedAt !== "string" ||
      !Number.isFinite(Date.parse(document.trashedAt)))) ||
    typeof document.title !== "string" ||
    typeof document.media !== "object" ||
    document.media === null
  )
    throw new Error("malformedRecord");
  return {
    document: stored.document,
    blobs: Object.fromEntries(
      Object.entries(stored.blobs).map(([id, value]) => [
        id,
        value instanceof Blob
          ? value
          : new Blob([value], { type: stored.document.media[id]?.mime ?? stored.document.files?.[id]?.mime }),
      ]),
    ),
  };
}
type DraftRecord = StoredDraft & { binaryIds?: string[] };
const originals = (id: string) => IDBKeyRange.bound([id], [id, []]);

function readOriginals(tx: IDBTransaction, stored: DraftRecord, done: (draft: Draft) => void) {
  const draft = toDraft(stored);
  if (!stored.binaryIds?.length) return done(draft);
  const request = tx.objectStore("binaries").getAll(originals(stored.document.documentId));
  request.onsuccess = () => {
    const blobs = Object.fromEntries(request.result.map(({ id, value }) => [id, value]));
    done(toDraft({ document: stored.document, blobs }));
  };
}

export function loadDrafts(db: IDBDatabase, metadataOnly = false): Promise<Draft[]> {
  return new Promise((resolve, reject) => {
    const drafts: Draft[] = [];
    const tx = db.transaction(metadataOnly ? "drafts" : ["drafts", "binaries"]);
    tx.onabort = () => reject(tx.error ?? new Error("storageFailed"));
    const request = tx.objectStore("drafts").openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return resolve(drafts);
      const stored = cursor.value as DraftRecord;
      try {
        if (!stored?.blobs || typeof stored.blobs !== "object" || Array.isArray(stored.blobs))
          throw new Error("malformedRecord");
        if (!metadataOnly) {
          readOriginals(tx, stored, draft => { drafts.push(draft); cursor.continue(); });
          return;
        }
        drafts.push(toDraft({ ...stored, blobs: {} }));
      } catch (error) {
        console.warn("Wonboard skipped an unreadable stored draft",
          error instanceof Error ? error.message : String(error));
      }
      cursor.continue();
    };
    request.onerror = () => reject(request.error);
  });
}
export function loadDraft(db: IDBDatabase, id: string): Promise<Draft> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(["drafts", "binaries"]);
    tx.onabort = () => reject(tx.error ?? new Error("storageFailed"));
    const request = tx.objectStore("drafts").get(id);
    request.onsuccess = () => {
      try { readOriginals(tx, request.result, resolve); }
      catch (error) { reject(error); }
    };
    request.onerror = () => reject(request.error);
  });
}
export async function saveDraft(
  db: IDBDatabase,
  draft: Draft,
  expectedRevision: number,
): Promise<Draft> {
  // Undo history is session-only. Persist only images used by this snapshot,
  // leaving the live draft's originals intact for undo/redo.
  draft = withoutUnusedMedia(draft);
  for (const media of [...Object.values(draft.document.media), ...Object.values(draft.document.files ?? {})]) {
    if (
      !(draft.blobs[media.id] instanceof Blob) ||
      draft.blobs[media.id].size !== media.size
    )
      return Promise.reject(new Error("missingMedia"));
  }
  const snapshot: Draft = {
    document: { ...draft.document, revision: expectedRevision + 1 },
    blobs: draft.blobs,
  };
  serializeDocument(snapshot.document);
  // Prepare binary data before opening the transaction: awaiting inside it can
  // auto-close IndexedDB transactions. ArrayBuffers also avoid WebKit Blob writes.
  const ids = Object.keys(snapshot.blobs);
  const values = await Promise.all(ids.map(id => bytesForStorage(snapshot.blobs[id])));
  const stored = { document: snapshot.document, blobs: {}, binaryIds: ids };
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(["drafts", "binaries"], "readwrite");
    const store = transaction.objectStore("drafts");
    let conflict = false;
    let writeError: unknown;
    const request = store.get(draft.document.documentId);
    request.onsuccess = () => {
      if ((request.result?.document.revision ?? 0) !== expectedRevision) {
        conflict = true;
        transaction.abort();
        return;
      }
      try {
        const binaries = transaction.objectStore("binaries");
        const previous: DraftRecord | undefined = request.result;
        const documentId = snapshot.document.documentId;
        const previousIds = new Set(previous?.binaryIds);
        for (const id of previousIds) {
          if (!ids.includes(id)) binaries.delete([documentId, id]);
        }
        ids.forEach((id, index) => {
          const old = previous?.document.media[id] ?? previous?.document.files?.[id];
          const next = snapshot.document.media[id] ?? snapshot.document.files?.[id];
          if (previousIds.has(id) && old && next && old.sha256 === next.sha256 && old.size === next.size) return;
          binaries.put({ id, value: values[index] }, [documentId, id]);
        });
        const write = store.put(stored);
        write.onerror = () => {
          writeError = write.error;
        };
      } catch (error) {
        writeError = error;
        transaction.abort();
      }
    };
    transaction.oncomplete = () => resolve(snapshot);
    transaction.onabort = () =>
      reject(
        conflict
          ? new StorageConflict()
          : (writeError ?? transaction.error ?? new Error("storageFailed")),
      );
    transaction.onerror = () =>
      reject(writeError ?? transaction.error ?? new Error("storageFailed"));
  });
}

export function removeDraft(db: IDBDatabase, id: string, revision: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(["drafts", "binaries"], "readwrite");
    const store = transaction.objectStore("drafts");
    let conflict = false;
    const request = store.get(id);
    request.onsuccess = () => {
      if (!request.result) return;
      if (request.result.document.revision !== revision) {
        conflict = true; transaction.abort(); return;
      }
      transaction.objectStore("binaries").delete(originals(id));
      store.delete(id);
    };
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(conflict ? new StorageConflict() : transaction.error ?? new Error("storageFailed"));
    transaction.onerror = () => reject(transaction.error ?? new Error("storageFailed"));
  });
}
