import "fake-indexeddb/auto";
import { mkdtempSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { limits, validateDocument } from "@wonboard/document";
import { getSchema } from "../../packages/editor/node_modules/@tiptap/core/dist/index.js";
import { EditorState, type Plugin } from "../../packages/editor/node_modules/@tiptap/pm/dist/state/index.js";
import StarterKit from "../../packages/editor/node_modules/@tiptap/starter-kit/dist/index.js";
import { loadDraft, openStorage, saveDraft } from "../../apps/client/src/storage";
import { openDesktopStore } from "../../apps/desktop/src/store";
import { handleSitesRequest } from "../../apps/server/src/sites/worker";
import { documentSizeLimit, jsonBytes } from "../../packages/editor/src/documentSize";
import { documentOfSize } from "../helpers/large-document";
import { createSitesTestRuntime } from "../helpers/sites-runtime";

// revision이 9에서 10이 되면 한 바이트 늘어난다. 늘어난 글은 다시 읽을 수 없으니 저장하지 않는다.
const full = documentOfSize(limits.documentBytes, 9);

it("한도에 꽉 찬 글의 다음 판을 브라우저에 덮어쓰지 않는다", async () => {
  expect(() => validateDocument(full)).not.toThrow();
  const db = await openStorage(crypto.randomUUID());
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction("drafts", "readwrite");
      transaction.objectStore("drafts").put({ document: full, blobs: {} });
      transaction.oncomplete = () => resolve(); transaction.onerror = () => reject(transaction.error);
    });
    await expect(saveDraft(db, { document: full, blobs: {} }, 9)).rejects.toMatchObject({ code: "archiveLimit" });
    expect((await loadDraft(db, full.documentId)).document.revision).toBe(9);
  } finally { db.close(); }
}}, 60_000);

it("한도에 꽉 찬 글의 다음 판을 데스크톱에 덮어쓰지 않는다", () => {
  const directory = mkdtempSync(join(tmpdir(), "wonboard-size-")), store = openDesktopStore(directory);
  const rows = new DatabaseSync(join(directory, "documents.sqlite"));
  try {
    // 큰 글을 아홉 번 저장하면 느린 CI에서 시간을 넘긴다. 아홉 번 저장한 줄을 바로 만든다.
    rows.prepare("INSERT INTO documents (id, revision, body) VALUES (?, 9, ?)").run(full.documentId, JSON.stringify(full));
    expect(() => store.save({ document: full, blobs: {} }, 9)).toThrow("archiveLimit");
    expect(store.load(full.documentId).document.revision).toBe(9);
  } finally { rows.close(); store.close(); }
}}, 60_000);

it("한도에 꽉 찬 글의 다음 판을 Sites에 덮어쓰지 않는다", async () => {
  const runtime = createSitesTestRuntime(), origin = "https://personal.wonboard.test";
  const call = (path: string, method = "GET", body?: unknown) => handleSitesRequest(new Request(origin + path, { method,
    headers: { "oai-authenticated-user-id": "owner-fixture", ...(method === "GET" ? {} : { Origin: origin, "Content-Type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body) }), runtime.env);
  try {
    expect((await call("/api/sites/setup", "POST", { accepted: true, locale: "ko" })).status).toBe(200);
    const path = `/api/documents/${full.documentId}`;
    expect((await call(path, "PUT", { ...full, title: "", revision: 0 })).status).toBe(200);
    runtime.sqlite.prepare("UPDATE documents SET revision = 9, body = ? WHERE id = ?").run(JSON.stringify(full), full.documentId);
    const response = await call(path, "PUT", full);
    expect([response.status, (await response.json()).error]).toEqual([400, "archiveLimit"]);
    expect((await (await call(path)).json()).revision).toBe(9);
  } finally { runtime.close(); }
}, 60_000);

it("저장할 수 없게 커지는 변경은 편집기에서 거절하고 줄이는 변경은 받는다", () => {
  const schema = getSchema([StarterKit]), rejected = vi.fn();
  const link = (title: string) => schema.text("가", [schema.mark("link", { href: "https://example.org/", title })]);
  const paragraphs = Array.from({ length: 3600 }, () => schema.node("paragraph", null, [link("가".repeat(3000))]));
  const doc = schema.node("doc", null, paragraphs);
  expect(jsonBytes(doc)).toBeGreaterThanOrEqual(new TextEncoder().encode(JSON.stringify(doc.toJSON())).byteLength);
  expect(jsonBytes(doc)).toBeLessThan(new TextEncoder().encode(JSON.stringify(doc.toJSON())).byteLength + 100);
  const plugins = [documentSizeLimit(() => ({ title: "제목" }), rejected)] as unknown as Plugin[];
  const state = EditorState.create({ doc, plugins });
  expect(state.applyTransaction(state.tr.insertText("짧은 글", 1)).transactions).toHaveLength(1);
  expect(rejected).not.toHaveBeenCalled();
  expect(state.applyTransaction(state.tr.insert(0, paragraphs.slice(0, 100))).transactions).toHaveLength(0);
  expect(rejected).toHaveBeenCalledOnce();
  const over = EditorState.create({ doc: schema.node("doc", null, [...paragraphs, ...paragraphs.slice(0, 100)]), plugins });
  expect(over.applyTransaction(over.tr.delete(0, paragraphs[0].nodeSize)).transactions).toHaveLength(1);
  expect(over.applyTransaction(over.tr.insertText("짧은 글", 1)).transactions).toHaveLength(0);
});
