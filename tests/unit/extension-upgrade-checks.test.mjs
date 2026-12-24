import assert from "node:assert/strict";
import test from "node:test";
import { onlyAppended, requireMigration } from "../../scripts/extension-upgrade-checks.mjs";

test("저장 형식이 올라가지 않는 비교는 따로 허용할 때만 받는다", () => {
  assert.doesNotThrow(() => requireMigration(1, 2));
  assert.throws(() => requireMigration(1, 1), /형식 이전을 시험하지 못합니다/);
  assert.doesNotThrow(() => requireMigration(1, 1, true));
  assert.throws(() => requireMigration(2, 1, true), /오래됐습니다/);
});

test("문장과 사진의 순서가 바뀌거나 빠지면 받지 않는다", () => {
  const before = ["첫 문장", "사진1", "사진2"];
  assert.ok(onlyAppended(before, [...before, "둘째 문장"], "둘째 문장"));
  assert.ok(onlyAppended(["사진1", "첫 문장"], ["사진1", "첫 문장둘째 문장"], "둘째 문장"));
  for (const after of [before, ["둘째 문장", ...before], ["사진1", "첫 문장", "사진2", "둘째 문장"],
    ["첫 문장", "사진2", "사진1", "둘째 문장"], ["첫 문장", "사진1", "둘째 문장"]])
    assert.equal(onlyAppended(before, after, "둘째 문장"), false);
});
