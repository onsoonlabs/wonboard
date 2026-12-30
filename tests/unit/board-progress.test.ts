import { afterEach, expect, it, vi } from "vitest";
import { newDraft } from "@wonboard/document";
import { boardPosts, type BoardStep } from "../../apps/client/src/pcSave";
import { boardSignature, nextBoardIndex, readBoardProgress, saveBoardProgress } from "../../apps/client/src/boardProgress";

afterEach(() => vi.unstubAllGlobals());

it("마지막으로 끝낸 항목 뒤에서 시작하고, 빠뜨린 항목으로 돌아간다", () => {
  const next = (...indices: number[]) => nextBoardIndex(5, indices.map(index => ({ index, action: "copy" })));
  expect(next()).toBe(0);
  expect(next(0, 1, 3)).toBe(4);
  expect(next(0, 1, 3, 4)).toBe(2);
  expect(next(0, 1, 3, 4, 2)).toBeUndefined();
});

it("복사 내용과 편 경계로 구분하고, 자동 저장·속성 순서·사진 너비는 무시한다", async () => {
  const { document } = newDraft();
  document.title = "바다";
  const text = { type: "text", text: "파도" };
  const photo = { type: "media", attrs: { mediaId: "a", width: 320 } };
  document.content.content = [{ type: "paragraph", content: [text] }, photo, { type: "media", attrs: { mediaId: "b" } }];
  for (const id of ["a", "b"]) document.media[id] = { id, mime: "image/png", originalName: id, size: 1, width: 1, height: 1, sha256: id };
  const signature = (limit?: number) => boardSignature(boardPosts(document, limit), document);
  const initial = await signature();
  document.revision++;
  document.updatedAt = "later";
  photo.attrs.width = 800;
  document.content.content[0].content = [{ text: "파도", type: "text" }];
  expect(await signature()).toBe(initial);
  expect(await signature(1)).not.toBe(initial);
  document.content.content[0].content = [{ ...text, marks: [{ type: "bold" }] }];
  expect(await signature()).not.toBe(initial);
  document.content.content[0].content = [text];
  document.styles = { body: { fontSize: 20 } };
  expect(await signature()).not.toBe(initial);
  delete document.styles;
  document.locale = "en";
  expect(await signature()).not.toBe(initial);
  document.locale = "ko";
  document.media.a.sha256 = "changed";
  expect(await signature()).not.toBe(initial);
  document.media.a.sha256 = "a";
  expect(await signature()).toBe(initial);
});

it("글마다 최근 한 가지 내용만 기억하고 최근 20개와 유효한 항목만 읽는다", () => {
  let value = "{";
  vi.stubGlobal("localStorage", { getItem: () => value, setItem: (_: string, data: string) => { value = data; } });
  const steps: BoardStep[] = [{ type: "title", text: "title" }, { type: "photo", id: "photo" }];
  const read = (id: string, signature = "key") => readBoardProgress(id, signature, steps);
  expect(read("0")).toEqual([]);
  const done = [{ index: 1, action: "save" }] as const;
  for (let i = 0; i <= 20; i++) saveBoardProgress(String(i), "key", [...done]);
  expect(read("0")).toEqual([]);
  expect(read("1", "different")).toEqual([]);
  expect(read("1")).toEqual(done);
  saveBoardProgress("1", "key", []);
  expect(read("1")).toEqual([]);
  expect(read("2")).toEqual(done);
  for (const index of [0, 3]) {
    saveBoardProgress("2", "key", [{ index, action: "save" }]);
    expect(read("2")).toEqual([]);
  }
  const blocked = () => { throw new Error("blocked"); };
  vi.stubGlobal("localStorage", { getItem: blocked, setItem: blocked });
  expect(read("3")).toEqual([]);
  expect(() => saveBoardProgress("3", "key", [...done])).not.toThrow();
});
