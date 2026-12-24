import { expect, it } from "vitest";
import { newDraft, type ContentNode } from "@wonboard/document";
import { searchDrafts } from "../../apps/client/src/writingSearch";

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
