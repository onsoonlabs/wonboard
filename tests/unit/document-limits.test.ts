import { describe, expect, it } from "vitest";
import { Editor, getSchema } from "../../packages/editor/node_modules/@tiptap/core/dist/index.js";
import type { Node as PMNode } from "../../packages/editor/node_modules/@tiptap/pm/dist/model/index.js";
import { AllSelection, EditorState, type Plugin } from "../../packages/editor/node_modules/@tiptap/pm/dist/state/index.js";
import StarterKit from "../../packages/editor/node_modules/@tiptap/starter-kit/dist/index.js";
import { limits, newDraft, validateDocument, type ContentNode } from "@wonboard/document";
import { DocumentLimits } from "../../packages/editor/src";
import { FileNode } from "../../packages/editor/src/FileNode";
import { TextBox, tableExtensions } from "../../packages/editor/src/blocks";
import { TextStyle } from "../../packages/editor/src/TextStyle";
import { turnInto } from "../../packages/editor/src/blockActions";

// 실제 편집기 상태에 변경을 넣어, 저장 계약을 벗어난 문서가 편집기에 들어오지 못하는지 본다.
const schema = getSchema([StarterKit, TextStyle, FileNode, TextBox, ...tableExtensions]);
const plugins = DocumentLimits.config.addProseMirrorPlugins as () => Plugin[];
const accepts = (...content: PMNode[]) => {
  const state = EditorState.create({ schema, plugins: plugins() });
  const next = state.apply(state.tr.replaceWith(0, state.doc.content.size, content));
  return next !== state;
};
const node = (json: ContentNode) => schema.nodeFromJSON(json);
const paragraph = (text = "가", marks?: ContentNode["marks"]): ContentNode => ({ type: "paragraph", content: [{ type: "text", text, ...(marks && { marks }) }] });
const list = (attrs?: Record<string, unknown>, content = [paragraph()]): ContentNode => ({ type: "orderedList", attrs, content: [{ type: "listItem", content }] });
const link = (attrs: Record<string, unknown>) => paragraph("링크", [{ type: "link", attrs }]);
const style = (attrs: Record<string, unknown>) => paragraph("글자", [{ type: "textStyle", attrs }]);
const file = (attrs: Record<string, unknown>): ContentNode => ({ type: "paragraph", content: [{ type: "fileRef", attrs }] });
const table = (attrs: Record<string, unknown>): ContentNode => ({ type: "table", content: [{ type: "tableRow", content: [{ type: "tableCell", attrs, content: [paragraph()] }] }] });
const long = "x".repeat(limits.attributeText);

describe("편집기는 저장할 수 없는 변경을 받지 않는다", () => {
  it.each<[string, ContentNode]>([
    ["글자", paragraph()],
    ["번호 목록의 기본 시작값", list()],
    ["번호 목록의 가장 큰 시작값", list({ start: 100000, type: "A" })],
    ["길이 상한의 목록 종류", list({ start: 1, type: long })],
    ["가장 큰 제목", { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "제목" }] }],
    ["링크와 빈 속성", link({ href: "https://example.com", target: null, rel: long })],
    ["글자 서식의 경계값", style({ fontSize: 96, color: "#123456" })],
    ["빈 글자 서식", style({ fontSize: null, color: null })],
    ["첨부", file({ fileId: "report", label: "보고서" })],
    ["글상자", { type: "textBox", attrs: { padding: 80, borderWidth: 8 }, content: [paragraph()] }],
    ["표", table({ colspan: 1, rowspan: 1, colwidth: null, align: "right" })],
  ])("받는다: %s", (_, json) => {
    expect(accepts(node(json))).toBe(true);
  });

  it.each<[string, ContentNode]>([
    ...[0, -1, 100001, 1.5, "1", null].map((start): [string, ContentNode] => [`번호 목록 시작값 ${JSON.stringify(start)}`, list({ start })]),
    ["안쪽 번호 목록 시작값", { type: "blockquote", content: [list({ start: 1 }, [paragraph(), list({ start: 0 })])] }],
    ["너무 긴 목록 종류", list({ start: 1, type: `${long}x` })],
    ["없는 제목 크기", { type: "heading", attrs: { level: 4 }, content: [{ type: "text", text: "제목" }] }],
    ["위험한 링크", link({ href: "javascript:alert(1)" })],
    ["너무 긴 링크 속성", link({ href: "https://example.com", rel: `${long}x` })],
    ["범위 밖 글자 크기", style({ fontSize: 97 })],
    ["잘못된 글자 색", style({ color: "red" })],
    ["이름 없는 첨부", file({ fileId: "report", label: "" })],
    ["범위 밖 글상자 여백", { type: "textBox", attrs: { padding: 81 }, content: [paragraph()] }],
    ["합친 칸", table({ colspan: 2, rowspan: 1, colwidth: null, align: null })],
  ])("거절한다: %s", (_, json) => {
    expect(accepts(node(json))).toBe(false);
    // 잘못된 노드가 맨 앞이 아니어도 찾는다.
    expect(accepts(node(paragraph()), node(json), node(paragraph()))).toBe(false);
  });

  it("알 수 없는 속성을 거절한다", () => {
    const wide = getSchema([StarterKit, DocumentLimits.extend({ addGlobalAttributes: () => [{ types: ["paragraph", "link"], attributes: { future: { default: "keep" } } }] })]);
    const state = EditorState.create({ schema: wide, plugins: plugins() });
    expect(state.apply(state.tr.insertText("가"))).toBe(state);
  });

  it("깊이와 노드 수의 경계가 저장 검사와 같다", () => {
    const saves = (content: PMNode[]) => {
      const { document } = newDraft();
      document.content = schema.node("doc", null, content).toJSON();
      try { validateDocument(document); return true; } catch { return false; }
    };
    // 문서가 0, 인용이 1부터이고 문단과 글자가 두 단계를 더한다.
    const nested = (quotes: number) => {
      let value = node(paragraph());
      for (let depth = 0; depth < quotes; depth++) value = schema.node("blockquote", null, value);
      return [value];
    };
    const lines = (count: number) => Array.from({ length: count }, () => schema.node("paragraph"));
    for (const [content, allowed] of [[nested(37), true], [nested(38), false], [lines(99_998), true], [lines(99_999), false]] as const) {
      expect(accepts(...content)).toBe(allowed);
      expect(saves(content)).toBe(allowed);
    }
  });

  it("블록 메뉴의 변환을 거절한 뒤 친 글자가 고른 글을 지우지 않는다", () => {
    const editor = new Editor({ element: null, extensions: [StarterKit], content: { type: "doc", content: [paragraph(), paragraph("나")] } });
    // 화면에 붙이지 않은 편집기에는 확장의 검사기가 달리지 않아 직접 단다.
    plugins().forEach(plugin => editor.registerPlugin(plugin));
    // 노드 수 한도를 꽉 채워 인용으로 감쌀 자리가 없다.
    const room = limits.nodes - 1 - 5;
    editor.view.dispatch(editor.state.tr.insert(editor.state.doc.content.size, Array.from({ length: room }, () => editor.schema.node("paragraph"))));
    const { doc } = editor.state;
    expect(doc.childCount).toBe(room + 2);
    editor.view.dispatch(editor.state.tr.setSelection(new AllSelection(doc)));
    turnInto(editor, "blockquote", { start: 1, path: [doc.child(0)] });
    expect(editor.state.doc.eq(doc)).toBe(true);
    editor.view.dispatch(editor.state.tr.insertText("X"));
    expect(editor.state.doc.childCount).toBe(room + 2);
    expect(editor.state.doc.child(0).textContent).toBe("X가");
  });

  it("이미 잘못된 문서는 고치는 변경만 받는다", () => {
    const doc = schema.node("doc", null, [node(list({ start: 0 })), node(paragraph())]);
    const state = EditorState.create({ doc, plugins: plugins() });
    expect(state.apply(state.tr.insertText("나", doc.content.size - 1))).toBe(state);
    expect(state.apply(state.tr.setNodeMarkup(0, null, { start: 1, type: null })).doc.firstChild!.attrs.start).toBe(1);
  });
});
