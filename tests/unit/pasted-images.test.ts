import { expect, test } from "vitest";
import { countMissingImages } from "../../packages/editor/src/pastedImages";

test("두 변 모두 32px 이하인 사진만 제외한다", () => {
  expect(countMissingImages([
    { width: "1", height: "1" },
    { width: "32px", height: "32px" },
    { width: "32px", height: "33" },
    { width: "1" },
    { width: "10%", height: "10%" },
    {},
  ], {})).toBe(4);
});

test("원보드 사진은 현재 초안에 원본이 없을 때만 센다", () => {
  const mediaId = "12345678-1234-4234-8234-123456789abc";
  expect(countMissingImages([{ mediaId }, { mediaId: "other" }, {}], { [mediaId]: {} })).toBe(2);
});
