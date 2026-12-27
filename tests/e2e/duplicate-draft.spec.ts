import { test, expect, startTitleComposition } from "./fixtures";
import { checkDuplicateFailure, duplicateThenDeleteSource } from "../helpers/duplicate-draft";

test("a local duplicate keeps its text, photo and attachment after deleting the source", async ({ page }) => {
  await duplicateThenDeleteSource(page);
});

for (const stage of ["source", "copy"]) test(`a quota error saving the ${stage} keeps the selected local edits`, async ({ page }) => {
  await page.addInitScript(stage => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (this.name === "drafts" && (stage === "source" ? value.document.revision > 1 : value.document.title === "Original copy"))
        throw new DOMException("Test quota exhausted", "QuotaExceededError");
      return put.call(this, value, key);
    };
  }, stage);
  await checkDuplicateFailure(page, stage);
});

test("글 복제는 한글 조합이 끝나야 활성화된다", async ({ page }) => {
  await page.goto("/");
  await page.locator(".app-bar select").selectOption("ko");
  const title = page.getByRole("textbox", { name: "제목 추가" });
  const duplicate = page.getByRole("button", { name: "글 복제" });
  await expect(duplicate).toBeEnabled();
  await startTitleComposition(title, "공략");
  await expect(duplicate).toBeDisabled();
  await title.dispatchEvent("compositionend");
  // 조합 종료가 예약한 자동 저장 중에는 복제 버튼이 다시 잠긴다.
  await expect(page.locator(".save-state")).toHaveText("브라우저에 저장됨");
  await expect(duplicate).toBeEnabled();
  await duplicate.click();
  await expect(title).toHaveValue("공략 사본");
  await expect(title).toBeFocused();
});
