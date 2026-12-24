import { expect, it, vi } from "vitest";
import { newDraft, type ContentNode } from "@wonboard/document";
import { Schema } from "../../packages/editor/node_modules/@tiptap/pm/dist/model/index.js";
import { searchDrafts } from "../../apps/client/src/writingSearch";
import { findMatches } from "../../packages/editor/src/find";

function article(title: string, ...content: ContentNode[]) {
  const draft = newDraft();
  draft.document.title = title;
  draft.document.content = { type: "doc", content };
  return draft;
}

it("제목 일치를 먼저 놓고 각 그룹의 최근순을 지킨다", () => {
  const body = article("", { type: "text", text: "Road" });
  const older = article("road map");
  const newer = article("ROAD");
  older.document.updatedAt = "2020-01-01T00:00:00Z";
  newer.document.updatedAt = "2021-01-01T00:00:00Z";
  expect(searchDrafts([body, older, newer], "road", "en").map(row => row.draft))
    .toEqual([newer, older, body]);
});

it("사진 설명과 첨부 이름도 찾는다", () => {
  const photo = article("", { type: "media", attrs: { caption: "제주" } });
  const file = article("", { type: "fileRef", attrs: { label: "지도.pdf" } });
  expect(searchDrafts([photo, file], "제주", "ko")[0].draft).toBe(photo);
  expect(searchDrafts([photo, file], "PDF", "ko")[0].draft).toBe(file);
});

it("İ 뒤에서 풀어 쓴 한글과 그 다음 단어를 원문 그대로 표시한다", () => {
  const place = "한강".normalize("NFD");
  const draft = article("", { type: "text", text: `İ ${"앞".repeat(1021)}${place} Park 뒤` });
  expect(searchDrafts([draft], "한강", "ko")[0].match).toBe(place);
  expect(searchDrafts([draft], "park", "en")[0].match).toBe("Park");
  const emoji = article("", { type: "text", text: "🌱".repeat(20) + "a한강" });
  expect(searchDrafts([emoji], "한강", "ko")[0].before).toBe("…" + "🌱".repeat(9) + "a");
});

it("미래 형식과 손상된 본문도 제목으로 찾는다", () => {
  const future = article("여행", { type: "text", text: "unknown" });
  Object.assign(future.document, { schemaVersion: 2 });
  const broken = article("여행");
  Object.assign(broken.document.content, { content: 1 });
  expect(searchDrafts([future, broken], "여행", "ko")).toHaveLength(2);
  expect(searchDrafts([future, broken], "unknown", "en")).toHaveLength(0);
});

it("저장 전 같은 revision의 새 본문으로 검색 결과가 바뀐다", () => {
  const draft = article("", { type: "text", text: "서울" });
  expect(searchDrafts([draft], "서울", "ko")).toHaveLength(1);
  draft.document.content = article("", { type: "text", text: "부산" }).document.content;
  expect(searchDrafts([draft], "서울", "ko")).toHaveLength(0);
  expect(searchDrafts([draft], "부산", "ko")[0].match).toBe("부산");
});

it("검색어가 그대로면 바뀌지 않은 글의 본문을 다시 찾지 않는다", () => {
  const text = ("바람이 분다. ".repeat(20) + "여행 번호").normalize("NFD");
  const list = Array.from({ length: 5 }, () => article("", { type: "text", text }));
  const rows = searchDrafts(list, "여행", "ko");
  const normalize = vi.spyOn(String.prototype, "normalize");
  try {
    list[0].document.title = "고친 제목";
    expect(searchDrafts(list, "여행", "ko").map(row => row.match)).toEqual(rows.map(row => row.match));
    // 제목 비교에만 쓴다: 글마다 제목과 검색어 한 번씩.
    expect(normalize.mock.calls.length).toBe(list.length * 2);
    expect(searchDrafts(list, "바람", "ko")[0].match).toBe("바람".normalize("NFD"));
    expect(searchDrafts(list, "여행", "en")[0].match).toBe("여행".normalize("NFD"));
    expect(searchDrafts(list, "없는말", "ko")).toEqual([]);
    expect(searchDrafts(list, "없는말", "ko")).toEqual([]);
  } finally { normalize.mockRestore(); }
});

it("목록이 보여 주는 일치는 편집기 찾기의 첫 일치와 같다", () => {
  const schema = new Schema({ nodes: { doc: { content: "paragraph+" }, paragraph: { content: "text*" }, text: {} } });
  const decomposed = "한글".normalize("NFD");
  for (const [text, query, expected] of [
    ["한글👩‍💻", "👩", undefined], [`${decomposed}👩‍💻`, "👩", undefined], [`${decomposed}👩‍💻`, "👩‍💻", "👩‍💻"],
    ["İ i", "i", "i"], ["ΟΣΑ", "ος", "ΟΣ"], [`${decomposed} 제목`, "글", "글".normalize("NFD")], ["Road road", "ROAD", "Road"],
  ] as const) {
    const rows = searchDrafts([article("", { type: "text", text })], query, "ko");
    expect(rows[0]?.match).toBe(expected);
    const doc = schema.node("doc", null, [schema.node("paragraph", null, [schema.text(text)])]);
    const [match] = findMatches(doc, query);
    expect(match && doc.textBetween(match.from, match.to)).toBe(expected);
    if (match) expect(match.from - 1).toBe(rows[0].before!.length);
  }
});
