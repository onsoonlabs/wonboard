import type { Draft } from "@wonboard/document";
import { loadDrafts } from "./storage";

export type UnreadableDraft = { documentId: string; title: string };

/**
 * 목록이 격리해 화면에 나오지 않는 레코드를 찾는다. 저장된 키 가운데 목록에 없는 것만 읽는다.
 * 레코드를 고치거나 지우지 않는다.
 */
export async function unreadableDrafts(db: IDBDatabase, listed: Draft[]): Promise<UnreadableDraft[]> {
  const known = new Set<IDBValidKey>(listed.map(item => item.document.documentId));
  const missing = (await read(db, store => store.getAllKeys())).filter(key => !known.has(key));
  if (!missing.length) return [];
  // 목록을 읽은 뒤 다른 창이 만든 정상 글은 다시 읽은 목록에 나온다.
  const readable = new Set<IDBValidKey>((await loadDrafts(db, true)).map(item => item.document.documentId));
  const found: UnreadableDraft[] = [];
  for (const key of missing) {
    if (readable.has(key)) continue;
    const record = await read(db, store => store.get(key));
    // 그 사이 지워진 글과 휴지통에 있는 것이 확실한 글은 백업 대상이 아니다.
    const { title, trashedAt } = record?.document ?? {};
    if (!record || (typeof trashedAt === "string" && Number.isFinite(Date.parse(trashedAt)))) continue;
    found.push({ documentId: String(key), title: typeof title === "string" ? title : "" });
  }
  return found;
}

function read<T>(db: IDBDatabase, request: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const pending = request(db.transaction("drafts").objectStore("drafts"));
    pending.onsuccess = () => resolve(pending.result);
    pending.onerror = () => reject(pending.error);
  });
}
