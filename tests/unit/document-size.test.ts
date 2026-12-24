import "fake-indexeddb/auto";
import { mkdtempSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { limits, newDraft, serializeDocument, validateDocument, type WriterDocument } from "@wonboard/document";
import { getSchema } from "../../packages/editor/node_modules/@tiptap/core/dist/index.js";
import { EditorState, type Plugin } from "../../packages/editor/node_modules/@tiptap/pm/dist/state/index.js";
import { DocumentLimits } from "../../packages/editor/src";
import { FileNode } from "../../packages/editor/src/FileNode";
import { TextBox, tableExtensions } from "../../packages/editor/src/blocks";
import { WritingHistory } from "../../packages/editor/src/history";
import { undoNoScroll, redoNoScroll } from "../../packages/editor/node_modules/@tiptap/pm/dist/history/index.js";
import { Fragment, type Node as PMNode } from "../../packages/editor/node_modules/@tiptap/pm/dist/model/index.js";
import StarterKit from "../../packages/editor/node_modules/@tiptap/starter-kit/dist/index.js";
import { loadDraft, openStorage, saveDraft } from "../../apps/client/src/storage";
import { openDesktopStore } from "../../apps/desktop/src/store";
import { handleSitesRequest } from "../../apps/server/src/sites/worker";
import { documentSizeLimit, jsonBytes, roughBytes } from "../../packages/editor/src/documentSize";
import { documentOfSize } from "../helpers/large-document";
import { createSitesTestRuntime } from "../helpers/sites-runtime";

const realBytes = (node: PMNode) => new TextEncoder().encode(JSON.stringify(node.toJSON())).byteLength;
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
}, 60_000);

it("한도에 꽉 찬 글의 다음 판을 데스크톱에 덮어쓰지 않는다", () => {
  const directory = mkdtempSync(join(tmpdir(), "wonboard-size-")), store = openDesktopStore(directory);
  const rows = new DatabaseSync(join(directory, "documents.sqlite"));
  try {
    // 큰 글을 아홉 번 저장하면 느린 CI에서 시간을 넘긴다. 아홉 번 저장한 줄을 바로 만든다.
    rows.prepare("INSERT INTO documents (id, revision, body) VALUES (?, 9, ?)").run(full.documentId, JSON.stringify(full));
    expect(() => store.save({ document: full, blobs: {} }, 9)).toThrow("archiveLimit");
    expect(store.load(full.documentId).document.revision).toBe(9);
  } finally { rows.close(); store.close(); }
}, 60_000);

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
  expect(jsonBytes(doc)).toBe(realBytes(doc));
  const plugins = [documentSizeLimit(() => newDraft("ko").document, rejected)] as unknown as Plugin[];
  const state = EditorState.create({ doc, plugins });
  expect(state.applyTransaction(state.tr.insertText("짧은 글", 1)).transactions).toHaveLength(1);
  expect(rejected).not.toHaveBeenCalled();
  expect(state.applyTransaction(state.tr.insert(0, paragraphs.slice(0, 100))).transactions).toHaveLength(0);
  expect(rejected).toHaveBeenCalledOnce();
  const over = EditorState.create({ doc: schema.node("doc", null, [...paragraphs, ...paragraphs.slice(0, 100)]), plugins });
  expect(over.applyTransaction(over.tr.delete(0, paragraphs[0].nodeSize)).transactions).toHaveLength(1);
  expect(over.applyTransaction(over.tr.insertText("짧은 글", 1)).transactions).toHaveLength(0);
});

it("저장할 수 있는 큰 글은 지운 문단을 실행 취소로 되돌리고 다시 실행한다", () => {
  const schema = getSchema([StarterKit]), rejected = vi.fn(), { document } = newDraft("ko");
  const link = schema.text("가", [schema.mark("link", { href: "https://example.org/", title: "가".repeat(3000) })]);
  const count = 3640, doc = schema.node("doc", null, Array.from({ length: count }, () => schema.node("paragraph", null, [link])));
  // 저장한 그대로의 글이 한도 안이지만 여유 자리 128KiB는 없다.
  const saved = () => serializeDocument({ ...document, content: doc.toJSON() });
  expect(saved).not.toThrow();
  expect(new TextEncoder().encode(saved()).byteLength).toBeGreaterThan(limits.documentBytes - 128 * 1024);
  const plugins = [...(WritingHistory.config.addProseMirrorPlugins as () => unknown[])(), documentSizeLimit(() => document, rejected)] as Plugin[];
  let state = EditorState.create({ doc, plugins });
  state = state.apply(state.tr.delete(0, doc.firstChild!.nodeSize));
  expect(state.doc.childCount).toBe(count - 1);
  undoNoScroll(state, tr => { state = state.apply(tr); });
  expect(state.doc.eq(doc)).toBe(true);
  redoNoScroll(state, tr => { state = state.apply(tr); });
  expect(state.doc.childCount).toBe(count - 1);
  expect(rejected).not.toHaveBeenCalled();
});

it("편집기가 받는 가장 큰 글이 저장소가 받는 가장 큰 글과 같다", () => {
  const schema = getSchema([StarterKit]), base: WriterDocument = { ...newDraft("ko").document, title: "\"제목\"", revision: 9 };
  const fill = (length: number) => schema.node("paragraph", null, [schema.text("가", [schema.mark("link", { href: "https://example.org/", title: "a".repeat(length) })])]);
  const content = Array.from({ length: 3355 }, () => fill(9800));
  const size = (last: number) => new TextEncoder().encode(JSON.stringify({ ...base, revision: 10, content: schema.node("doc", null, [...content, fill(last)]).toJSON() })).byteLength;
  while (size(1) > limits.documentBytes) content.pop();
  while (size(9999) < limits.documentBytes) content.push(fill(9800));
  const last = 1 + limits.documentBytes - size(1);
  expect(size(last)).toBe(limits.documentBytes);
  for (const [length, allowed] of [[last, true], [last + 1, false]] as const) {
    const state = EditorState.create({ doc: schema.node("doc", null, content), plugins: [documentSizeLimit(() => base, () => {})] as unknown as Plugin[] });
    expect(state.applyTransaction(state.tr.insert(state.doc.content.size, fill(length))).transactions).toHaveLength(allowed ? 1 : 0);
  }
  // 8판에서 9판을 저장하는 동안 친 글은 10판으로 저장된다. 늘어날 한 자리도 미리 센다.
  const saving = EditorState.create({ doc: schema.node("doc", null, content), plugins: [documentSizeLimit(() => ({ ...base, revision: 8 }), () => {})] as unknown as Plugin[] });
  expect(saving.applyTransaction(saving.tr.insert(saving.doc.content.size, fill(last))).transactions).toHaveLength(1);
  expect(saving.applyTransaction(saving.tr.insert(saving.doc.content.size, fill(last + 1))).transactions).toHaveLength(0);
});

it("무작위 글에서 센 크기가 실제로 저장할 JSON과 같고, 어림은 그보다 작지 않다", () => {
  const schema = getSchema([StarterKit, FileNode, TextBox, ...tableExtensions]);
  let seed = 20261225;
  const random = (max: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 2147483648 * max); };
  const pick = <T,>(items: readonly T[]) => items[random(items.length)];
  const text = () => Array.from({ length: 1 + random(12) }, () => pick(["a", "가", "😀", "\"", "\\", "\n", "\u0001", "\u2028", "\ud800", "é", "</p>"])).join("");
  const marks = () => [
    ...(random(3) ? [] : [schema.mark("bold")]), ...(random(3) ? [] : [schema.mark("italic")]),
    ...(random(3) ? [] : [schema.mark("link", { href: "https://example.org/", title: pick([null, text()]) })])];
  const inline = () => Array.from({ length: random(6) }, () => pick([
    () => schema.text(text(), marks()), () => schema.node("hardBreak", null, undefined, marks()),
    () => schema.node("fileRef", { fileId: "file", label: text() })])());
  const block = (depth: number): PMNode => {
    const inner = () => Array.from({ length: 1 + random(3) }, () => block(depth + 1));
    return pick([
      () => schema.node("paragraph", null, inline()), () => schema.node("heading", { level: 1 + random(3) }, inline()),
      () => schema.node("codeBlock", { language: pick([null, text()]) }, random(2) ? [schema.text(text())] : []), () => schema.node("horizontalRule"),
      ...(depth > 3 ? [] : [() => schema.node("blockquote", null, inner()), () => schema.node("textBox", null, inner()),
        () => schema.node("orderedList", { start: 1 + random(900) }, [schema.node("listItem", null, [schema.node("paragraph", null, inline()), ...inner()])]),
        () => schema.node("table", null, [schema.node("tableRow", null, [schema.node("tableCell", null, [schema.node("paragraph", null, inline())])])])]),
    ])();
  };
  for (let round = 0; round < 300; round++) {
    let doc = schema.node("doc", null, Array.from({ length: 1 + random(8) }, () => block(0)));
    for (let edit = 0; edit < 4; edit++) {
      expect(jsonBytes(doc)).toBe(realBytes(doc));
      expect(roughBytes(doc)).toBeGreaterThanOrEqual(realBytes(doc));
      // 앞에서 센 값을 다시 쓰는 경우까지 본다.
      const state = EditorState.create({ doc }), at = random(doc.childCount);
      let from = 0; for (let index = 0; index < at; index++) from += doc.child(index).nodeSize;
      doc = state.apply(random(2) ? state.tr.insert(from, block(0)) : state.tr.replaceWith(from, from + doc.child(at).nodeSize, block(0))).doc;
    }
  }
});

it("한 글자를 칠 때 바뀌지 않은 글과 링크를 다시 읽지 않는다", () => {
  const schema = getSchema([StarterKit, FileNode]), size = documentSizeLimit(() => newDraft("ko").document, () => {});
  const plugins = [...(DocumentLimits.config.addProseMirrorPlugins as () => unknown[])(), size] as Plugin[];
  const links = Array.from({ length: 2900 }, (_, index) => schema.text("가", [schema.mark("link", { href: "https://example.org/", title: "가".repeat(3000) + index })]));
  const encode = vi.spyOn(TextEncoder.prototype, "encode"), compare = vi.spyOn(Fragment.prototype, "findDiffStart");
  try {
    for (const content of [[schema.text("가".repeat(1_900_000))], links]) {
      let state = EditorState.create({ doc: schema.node("doc", null, [schema.node("paragraph", null, content)]), plugins });
      state = state.apply(state.tr.insertText("나", 1));
      encode.mockClear(); compare.mockClear();
      state = state.apply(state.tr.insertText("다", 1));
      expect(encode.mock.calls.reduce((sum, [value]) => sum + (value?.length ?? 0), 0)).toBeLessThan(20_000);
      expect(compare).not.toHaveBeenCalled();
    }
  } finally { encode.mockRestore(); compare.mockRestore(); }
});
