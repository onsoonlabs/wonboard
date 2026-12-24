import { expect, test } from "@playwright/test";

// 백업을 받은 뒤 편집을 복구하면 그 편집은 백업에 없다. 두 언어가 같은 순서로 안내해야 한다.
for (const { heading, steps, stop } of [
  { heading: "#backup", steps: [/모든 기기와 브라우저.*새 글로 복구/s, /휴지통/, /모든 글 백업.*이전 버전.*하나씩/s, /보관함 백업.*이전 버전.*파일 내려받기/s], stop: "지우지 마세요" },
  { heading: "#backup-en", steps: [/every device, browser.*Recover as new document/s, /Trash/, /Back up all documents.*Older versions/s, /Back up library.*older versions.*Download file/s], stop: "do not delete the site" },
]) test(`${heading} recovers unsaved edits before the final backups`, async ({ page }) => {
  await page.goto("/privacy.html");
  const list = page.locator(`${heading} ~ ol`).first();
  await expect(list.locator("li")).toHaveText(steps);
  await expect(page.locator(`${heading} ~ ol + p`).first()).toContainText(stop);
});
