import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { getSchema } from "../../packages/editor/node_modules/@tiptap/core/dist/index.js";
import type { Node as PMNode } from "../../packages/editor/node_modules/@tiptap/pm/dist/model/index.js";
import { EditorState, TextSelection, type Command, type Plugin } from "../../packages/editor/node_modules/@tiptap/pm/dist/state/index.js";
import { history, undo, redo, undoDepth } from "../../packages/editor/node_modules/@tiptap/pm/dist/history/index.js";
import { DocumentLimits } from "../../packages/editor/src";
import { FileNode } from "../../packages/editor/src/FileNode";
import StarterKit from "../../packages/editor/node_modules/@tiptap/starter-kit/dist/index.js";
import {
  exportBackup,
  importBackup,
  newDraft,
  plainText,
  sha256,
  validateDocument,
  type ContentNode,
} from "@wonboard/document";
import { PortableDocumentBody } from "@wonboard/renderer";
import { TextBox, tableExtensions } from "../../packages/editor/src/blocks";
import { TextStyle } from "../../packages/editor/src/TextStyle";
import { matchesInsertType } from "../../packages/editor/src/blockActions";
import { looksLikeMarkdown, markdownToHtml } from "../../packages/editor/src/markdown";
import { Decoration } from "../../packages/editor/node_modules/@tiptap/pm/dist/view/index.js";
import { Find, findKey, findMatches } from "../../packages/editor/src/find";

const paragraph = (text: string): ContentNode => ({ type: "paragraph", content: [{ type: "text", text }] });
const cell = (type: string, text: string, attrs: Record<string, unknown> = {}): ContentNode => ({
  type, attrs: { colspan: 1, rowspan: 1, colwidth: null, align: null, ...attrs }, content: [paragraph(text)],
});
const table: ContentNode = {
  type: "table",
  content: [
    { type: "tableRow", content: [cell("tableHeader", "이름"), cell("tableHeader", "값")] },
    { type: "tableRow", content: [cell("tableCell", "공격력"), cell("tableCell", "120", { align: "right" })] },
  ],
};
const textBox: ContentNode = {
  type: "textBox",
  attrs: { backgroundColor: "#e8f3ff", borderColor: "#88aadd", borderWidth: 2, padding: 20 },
  content: [paragraph("공지"), { type: "bulletList", content: [{ type: "listItem", content: [paragraph("항목")] }] }],
};
const withContent = (...content: ContentNode[]) => {
  const draft = newDraft();
  draft.document.content = { type: "doc", content };
  return draft;
};

describe("첨부가 든 문단의 서식", () => {
  const schema = getSchema([StarterKit, TextStyle, FileNode]);
  const plugins = DocumentLimits.config.addProseMirrorPlugins as () => Plugin[];

  it("저장된 굵게는 첨부에서만 지우고 일반 입력과 줄바꿈에는 정리 작업을 더하지 않는다", () => {
    const initial = EditorState.create({ schema, plugins: plugins() });
    const bold = schema.mark("bold");
    const stored = initial.applyTransaction(initial.tr.addStoredMark(bold));
    expect(stored.transactions).toHaveLength(1);
    const typed = stored.state.applyTransaction(stored.state.tr.insertText("가"));
    expect(typed.transactions).toHaveLength(1);
    const line = typed.state.applyTransaction(typed.state.tr.replaceSelectionWith(schema.node("hardBreak")));
    expect(line.transactions).toHaveLength(1);
    expect(line.state.doc.firstChild!.lastChild!.marks).toEqual([bold]);
    validateDocument(withContent(line.state.doc.firstChild!.toJSON()).document);
    const file = schema.node("fileRef", { fileId: "report", label: "보고서" });
    const insert = stored.state.tr.replaceSelectionWith(file);
    expect(insert.doc.firstChild!.firstChild!.marks).toEqual([bold]);
    expect(stored.state.apply(insert).doc.firstChild!.firstChild!.eq(file)).toBe(true);
  });

  it.each([
    ["bold", {}], ["textStyle", { color: "#123456" }], ["link", { href: "https://example.com" }],
  ] as const)("%s 서식은 앞뒤 글자에만 남고 백업과 실행 취소가 된다", async (name, attrs) => {
    const file = { type: "fileRef", attrs: { fileId: "report", label: "보고서" } };
    const draft = withContent({ type: "paragraph", content: [
      { type: "text", text: "앞" }, file, { type: "text", text: "뒤" },
    ] });
    const blob = new Blob(["abc"], { type: "text/plain" });
    draft.blobs.report = blob;
    draft.document.files = { report: { id: "report", originalName: "report.txt", mime: blob.type, size: blob.size, sha256: await sha256(await blob.arrayBuffer()) } };
    const doc = schema.nodeFromJSON(draft.document.content);
    const selection = TextSelection.create(doc, 1, 4);
    const initial = EditorState.create({ doc, selection, plugins: [...plugins(), history()] });
    const mark = schema.mark(name, attrs);
    const formatted = initial.apply(initial.tr.addMark(selection.from, selection.to, mark));
    draft.document.content = formatted.doc.toJSON();
    validateDocument(draft.document);
    expect(draft.document.content.content![0].content).toEqual([
      { type: "text", text: "앞", marks: [mark.toJSON()] }, file, { type: "text", text: "뒤", marks: [mark.toJSON()] },
    ]);
    expect(formatted.selection.eq(selection)).toBe(true);
    expect((await importBackup(await exportBackup(draft))).document).toEqual(draft.document);
    let state = formatted;
    expect(undo(state, tr => { state = state.apply(tr); })).toBe(true);
    expect(state.doc.eq(doc)).toBe(true);
    expect(redo(state, tr => { state = state.apply(tr); })).toBe(true);
    expect(state.doc.eq(formatted.doc)).toBe(true);
  });
});

describe("첨부가 든 문단과 코드 블록", () => {
  const schema = getSchema([StarterKit, TextStyle, FileNode]);
  const plugins = DocumentLimits.config.addProseMirrorPlugins as () => Plugin[];
  const file = schema.node("fileRef", { fileId: "report", label: "보고서" });
  const line = (...content: PMNode[]) => schema.node("paragraph", null, content);
  const mixed = line(schema.text("앞"), file, schema.text("뒤"));
  const code = schema.node("codeBlock", null, [schema.text("abc")]);
  const start = (nodes: PMNode[], from: number, to = from) => {
    const doc = schema.node("doc", null, nodes);
    return EditorState.create({ doc, selection: TextSelection.create(doc, from, to), plugins: [...plugins(), history()] });
  };
  const after = (state: EditorState, command: Command) => { command(state, tr => { state = state.apply(tr); }); return state; };
  const toCode: Command = (state, dispatch) => { dispatch!(state.tr.setBlockType(state.selection.from, state.selection.to, schema.nodes.codeBlock)); return true; };
  const deleteSelected: Command = (state, dispatch) => { dispatch!(state.tr.deleteSelection()); return true; };

  it.each([["첨부 앞의 커서", [mixed], 1, 1], ["첨부 뒤의 커서", [mixed], 4, 4], ["문단 전체", [mixed], 1, 4],
    ["여러 문단", [line(schema.text("첫째")), mixed, line(schema.text("끝"))], 1, 10],
    ["첨부만 둘", [line(file, file)], 1, 1],
  ] as const)("%s에서 코드 블록으로 바꾸지 않는다", (_, nodes, from, to) => {
    const state = start([...nodes], from, to);
    const next = after(state, toCode);
    expect(next.doc.eq(state.doc)).toBe(true);
    expect(next.selection.eq(state.selection)).toBe(true);
    expect(undoDepth(next)).toBe(0);
  });
  it("앞의 코드 블록에 합치지 않는다", () => {
    const state = start([code, mixed], 6);
    expect(state.apply(state.tr.join(5)).doc.eq(state.doc)).toBe(true);
    const plain = start([code, line(schema.text("뒤"))], 6);
    expect(plain.apply(plain.tr.join(5)).doc.firstChild!.textContent).toBe("abc뒤");
  });
  it("첨부 없는 문단은 바꾸고 되돌리며, 직접 고른 첨부는 지울 수 있다", () => {
    const plain = start([line(schema.text("가"))], 1);
    const changed = after(plain, toCode);
    expect(changed.doc.firstChild!.type.name).toBe("codeBlock");
    expect(after(changed, undo).doc.eq(plain.doc)).toBe(true);
    expect(after(start([mixed], 2, 3), deleteSelected).doc.textContent).toBe("앞뒤");
    expect(after(start([code, mixed], 3, 8), deleteSelected).doc.textContent).toBe("ab뒤");
  });
  it("코드 블록을 바꾸고 첨부를 넣은 변경을 한 번에 취소한다", () => {
    const state = start([code], 1);
    const tr = state.tr.setBlockType(1, 1, schema.nodes.paragraph);
    const next = state.apply(tr.insert(4, file));
    expect(next.doc.firstChild!.childCount).toBe(2);
    expect(after(next, undo).doc.eq(state.doc)).toBe(true);
  });
});

describe("글상자와 표가 문서 형식을 통과한다", () => {
  it("저장·백업을 거쳐도 그대로 남는다", async () => {
    const draft = withContent(textBox, table, { type: "textBox", content: [table] });
    validateDocument(draft.document);
    expect((await importBackup(await exportBackup(draft))).document).toEqual(draft.document);
  });
  it("편집기가 만드는 기본 속성을 문서 검증이 받는다", () => {
    const schema = getSchema([StarterKit, TextStyle, TextBox, ...tableExtensions]);
    const json = schema.nodeFromJSON({
      type: "doc",
      content: [
        { type: "textBox", content: [{ type: "paragraph" }] },
        { type: "table", content: [{ type: "tableRow", content: [{ type: "tableHeader", content: [{ type: "paragraph" }] }] }] },
      ],
    }).toJSON() as ContentNode;
    expect(() => validateDocument({ ...newDraft().document, content: json })).not.toThrow();
    // 칸 정렬은 TipTap 칸 확장에서 물려받는다. 빠지면 불러온 문서의 정렬이 다음 저장에서 사라진다.
    expect(Object.keys(schema.nodes.tableCell.spec.attrs ?? {})).toContain("align");
    expect(Object.keys(schema.nodes.tableHeader.spec.attrs ?? {})).toContain("align");
  });
  it("병합·열 너비·칸 안의 목록·빈 글상자·잘못된 색은 거부한다", () => {
    const bad: ContentNode[] = [
      { type: "table", content: [{ type: "tableRow", content: [cell("tableCell", "가", { colspan: 2 })] }] },
      { type: "table", content: [{ type: "tableRow", content: [cell("tableCell", "가", { colwidth: [120] })] }] },
      { type: "table", content: [{ type: "tableRow", content: [{ type: "tableCell", content: [{ type: "bulletList", content: [{ type: "listItem", content: [paragraph("가")] }] }] }] }] },
      { type: "table", content: [paragraph("가")] },
      { type: "textBox", content: [] },
      { type: "textBox", attrs: { backgroundColor: "red;background:url(x)" }, content: [paragraph("가")] },
      { type: "table", content: [{ type: "tableRow", content: [cell("tableCell", "가", { colspan: null })] }] },
    ];
    for (const node of bad) expect(() => validateDocument(withContent(node).document)).toThrow();
  });
  it("드래그한 글자의 스타일 값은 정해진 세 가지만 받는다", () => {
    const styled = (variant: unknown) => withContent({ type: "paragraph", content: [{ type: "text", text: "가", marks: [{ type: "textStyle", attrs: { variant } }] }] });
    for (const variant of ["display", "subtitle", "annotation", null]) expect(() => validateDocument(styled(variant).document)).not.toThrow();
    for (const variant of ["default", "huge", 1]) expect(() => validateDocument(styled(variant).document)).toThrow();
  });
  it("글 목록 미리보기에서 표 칸은 탭으로 나뉜다", () => {
    expect(plainText({ type: "doc", content: [table] })).toBe("이름\t값\n공격력\t120");
  });
  it("게시판용 HTML은 class 없이 인라인 스타일로만 글상자와 표를 그린다", () => {
    const html = renderToStaticMarkup(PortableDocumentBody({ document: withContent(textBox, table).document, mediaUrls: {} }));
    expect(html).not.toContain("class=");
    expect(html).toContain("background-color:#e8f3ff");
    expect(html).toContain("border:2px solid #88aadd");
    expect(html).toMatch(/<table style="[^"]*border-collapse:collapse/);
    expect(html).toMatch(/<th style="[^"]*background-color:#f2f4f7/);
    expect(html).toMatch(/<td style="[^"]*text-align:right[^"]*"><p style="(?![^"]*text-align)[^"]*">120/);
  });
  it("드래그한 글자의 스타일은 게시판용 HTML에서도 보인다", () => {
    const html = renderToStaticMarkup(PortableDocumentBody({ document: withContent({ type: "paragraph", content: [
      { type: "text", text: "보통 " }, { type: "text", text: "강조", marks: [{ type: "textStyle", attrs: { variant: "display" } }] },
    ] }).document, mediaUrls: {} }));
    expect(html).toMatch(/<span style="font-size:36px;font-weight:500" data-wb-variant="display">강조<\/span>/);
    expect(html).not.toMatch(/<p style="[^"]*font-size/);
  });
});

describe("마크다운 붙여넣기", () => {
  it("마크다운으로만 쓰는 표시가 있을 때만 서식으로 바꾼다", () => {
    for (const text of ["# 제목\n본문", "**굵게** 쓴 글", "```\ncode\n```", "| a | b |\n|---|---|\n| 1 | 2 |", "[링크](https://example.com)"])
      expect(looksLikeMarkdown(text), text).toBe(true);
    for (const text of ["#해시태그 오늘도 출근", "1. 첫째\n2. 둘째", "- 사과\n- 배", "> 인용한 댓글", "그냥 글"])
      expect(looksLikeMarkdown(text), text).toBe(false);
  });
  it("표와 서식을 HTML로 옮기고, 섞인 HTML은 실행하지 않는다", () => {
    const html = markdownToHtml("# 제목\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n<img src=x onerror=alert(1)>");
    expect(html).toContain("<h1>제목</h1>");
    expect(html).toContain("<table>");
    expect(html).not.toContain("<img");
    expect(markdownToHtml("**굵게** ![그림](https://example.com/a.png)")).toContain("![그림](https://example.com/a.png)");
  });
});

describe("`/` 메뉴 거르기", () => {
  it("한국어 조합 중간 글자와 영어 이름으로 찾는다", () => {
    expect(matchesInsertType("textBox", "글사")).toBe(true);
    expect(matchesInsertType("textBox", "글ㅅ")).toBe(true);
    expect(matchesInsertType("table", "ㅍ")).toBe(true);
    expect(matchesInsertType("table", "Tab")).toBe(true);
    expect(matchesInsertType("table", "글상자")).toBe(false);
    expect(matchesInsertType("heading", "")).toBe(true);
  });
});

describe("본문 찾기", () => {
  const schema = getSchema([StarterKit]);
  function searchState() {
    const doc = schema.nodeFromJSON({ type: "doc", content: [paragraph("가가가 나")] });
    const plugins = (Find.config.addProseMirrorPlugins as () => Plugin[])();
    const state = EditorState.create({ doc, plugins });
    return state.apply(state.tr.setMeta(findKey, { query: "가", current: 0 }));
  }
  it("앞뒤로 이동할 때 다시 정규화하지 않고 현재 항목 하나만 구분한다", () => {
    let state = searchState();
    const { matches } = findKey.getState(state)!;
    const normalize = vi.spyOn(String.prototype, "normalize");
    try {
      for (const current of [1, 2, 0, 2, 1]) {
        state = state.apply(state.tr.setMeta(findKey, { current }));
        const next = findKey.getState(state)!;
        expect(normalize).not.toHaveBeenCalled();
        expect(next.matches).toBe(matches);
        expect(next.decorations.find()).toEqual(matches.map(({ from, to }, i) =>
          Decoration.inline(from, to, { class: i === current ? "find-match find-current" : "find-match" })));
      }
    } finally {
      normalize.mockRestore();
    }
  });
  it("검색어가 바뀌거나 본문과 현재 항목이 함께 바뀌면 다시 찾는다", () => {
    let state = searchState();
    state = state.apply(state.tr.setMeta(findKey, { query: "나" }));
    expect(findKey.getState(state)!.matches).toEqual([{ from: 5, to: 6 }]);
    state = state.apply(state.tr.insertText("나", 1).setMeta(findKey, { current: 1 }));
    expect(findKey.getState(state)).toMatchObject({
      current: 1, matches: [{ from: 1, to: 2 }, { from: 6, to: 7 }],
    });
  });
  it("조합형으로 들어온 한글과 악센트도 찾고, 문서의 실제 자리를 가리킨다", () => {
    const decomposed = "푸른 하늘 café".normalize("NFD");
    const doc = schema.nodeFromJSON({ type: "doc", content: [paragraph(decomposed)] });
    const [sky] = findMatches(doc, "하늘"), [cafe] = findMatches(doc, "CAFÉ");
    expect(doc.textBetween(sky.from, sky.to)).toBe("하늘".normalize("NFD"));
    expect(doc.textBetween(cafe.from, cafe.to)).toBe("café".normalize("NFD"));
  });
  it.each([
    ["Aᅡ뒤", "a", ["A"]],
    ["Aᅡ뒤", "ᅡ뒤", ["ᅡ뒤"]],
    ["q\u0301\u0301뒤", "\u0301", []],
    ["q\u0301뒤 q", "q", ["q"]],
    ["q\u0301\u0301뒤", "Q\u0301\u0301", ["q\u0301\u0301"]],
    ["é e\u0301", "e", []],
    ["각".normalize("NFD"), "가", []],
    ["가각", "가각".normalize("NFD"), ["가각"]],
    ["İA i\u0307A", "İA", ["İA"]],
    ["İA i\u0307A", "İa", ["İA"]],
    ["ΟΣΑ οσ ος", "οσ", ["ΟΣ", "οσ", "ος"]],
    ["ΟΣΑ", "ΟΣ", ["ΟΣ"]],
    ["🙂👩‍💻끝", "👩‍💻끝", ["👩‍💻끝"]],
    ["👩‍💻", "👩", []],
    ["👩‍👩👩👩", "👩👩", ["👩👩"]],
    ["🙂", "\ud83d", []],
  ] as const)("‘%s’에서 ‘%s’와 맞는 온전한 글자만 찾는다", (text, query, expected) => {
    const doc = schema.nodeFromJSON({ type: "doc", content: [paragraph(text)] });
    expect(findMatches(doc, query).map(({ from, to }) => doc.textBetween(from, to))).toEqual(expected);
  });
  it("서식이 달라도 이어서 찾고, 줄바꿈에서 끊고, 본문에 쓴 U+FFFC만 찾는다", () => {
    const doc = schema.node("doc", null, schema.node("paragraph", null, [
      schema.text("A"), schema.text("b", [schema.mark("bold")]), schema.node("hardBreak"), schema.text("c\ufffc"),
    ]));
    expect(findMatches(doc, "ab")).toEqual([{ from: 1, to: 3 }]);
    expect(findMatches(doc, "\ufffc")).toEqual([{ from: 5, to: 6 }]);
    expect(findMatches(doc, "b\ufffcc")).toEqual([]);
    expect(findMatches(doc, "bc")).toEqual([]);
  });
  it("여러 문자를 섞어도 찾은 범위는 겹치지 않고 원문이 검색어와 일치한다", () => {
    let seed = 42;
    const parts = ["가", "각", "ᄀ", "ᅡ", "ᆨ", "A", "q", "\u0301", "🙂", "\ufffc", null];
    const pick = () => parts[(seed = seed * 16807 % 2147483647) % parts.length];
    for (let i = 0; i < 40; i++) {
      const nodes = Array.from({ length: 30 }, () => {
        const text = pick();
        return text ? schema.text(text) : schema.node("hardBreak");
      });
      const doc = schema.node("doc", null, schema.node("paragraph", null, nodes));
      const query = pick() ?? "가각";
      let end = 0;
      for (const { from, to } of findMatches(doc, query)) {
        expect(from).toBeGreaterThanOrEqual(end);
        expect(to).toBeGreaterThan(from);
        expect(doc.textBetween(from, to, undefined, "\0").normalize("NFC").toLowerCase()).toBe(query.normalize("NFC").toLowerCase());
        end = to;
      }
    }
  });
});
