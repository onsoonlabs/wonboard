import { newDraft, validateDocument, type ContentNode, type Draft, type Locale, type WriterDocument } from "@wonboard/document";
import { newestDraftFirst } from "./storage";

export const TRASH_RETENTION_MS = 30 * 86400000;
export function trashExpired(document: WriterDocument, now = Date.now()): boolean {
  return document.trashedAt !== undefined && now >= Date.parse(document.trashedAt) + TRASH_RETENTION_MS;
}
export function trashDaysRemaining(document: WriterDocument, now = Date.now()): number {
  return document.trashedAt === undefined ? 0 : Math.min(30, Math.max(0,
    Math.ceil((Date.parse(document.trashedAt) + TRASH_RETENTION_MS - now) / 86400000)));
}
export function findLatestActiveDraft(drafts: Draft[]): Draft | undefined {
  return drafts.filter(d => d.document.trashedAt === undefined).sort(newestDraftFirst)[0];
}
export function latestActiveDraft(drafts: Draft[], locale: Locale): Draft {
  return findLatestActiveDraft(drafts) ?? newDraft(locale);
}
/** fileIds에는 새로 정한 첨부 ID가 남는다. 같은 원본을 다시 복제할 때 넘기면 이미 올린 첨부를 그대로 쓴다. */
export function recoveredDraft(value: Draft, fileIds = new Map<string, string>()): Draft {
  const { trashedAt: _trashedAt, ...document } = value.document;
  let content = document.content, files = document.files, blobs = value.blobs;
  let supported = true;
  try { validateDocument(value.document); } catch { supported = false; }
  if (supported && files && Object.keys(files).length) {
    // A portable copy must not reuse a deleted library entry's tombstone or
    // revive its old public links. Preserve bytes, remap only supported file refs.
    for (const id of Object.keys(files)) if (!fileIds.has(id)) fileIds.set(id, crypto.randomUUID());
    const remap = (node: ContentNode): ContentNode => ({ ...node,
      ...(node.type === "fileRef" ? { attrs: { ...node.attrs, fileId: fileIds.get(String(node.attrs?.fileId)) } } : {}),
      ...(node.content ? { content: node.content.map(remap) } : {}),
    });
    content = remap(content);
    files = Object.fromEntries(Object.entries(files).map(([id, file]) => [fileIds.get(id)!, { ...file, id: fileIds.get(id)! }]));
    blobs = Object.fromEntries(Object.entries(blobs).map(([id, blob]) => [fileIds.get(id) ?? id, blob]));
  }
  return { ...value, blobs, document: { ...document, content, ...(files ? { files } : {}), documentId: crypto.randomUUID(), revision: 0,
    updatedAt: new Date().toISOString() } };
}
