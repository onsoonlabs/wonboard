import { expect } from "@playwright/test";
import { test, openEditor } from "./fixture";

test("continuous typing reaches disk before the panel closes", async ({ extension: { context, id } }) => {
  const page = await openEditor(context, id);
  await context.newPage();
  await page.bringToFront();
  const body = page.locator(".tiptap");
  await body.click();
  const text = "0123456789".repeat(5);
  await page.keyboard.type(text, { delay: 100 });
  await page.close({ runBeforeUnload: false });
  const reopened = await openEditor(context, id);
  await expect(reopened.locator(".tiptap")).toContainText(text.slice(0, 20));
});

test("pausing on the first Korean syllable after a space keeps the composition editable and saved", async ({ extension: { context, id } }) => {
  const page = await openEditor(context, id);
  await context.newPage();
  await page.bringToFront();
  await page.locator(".tiptap").click();
  const input = await context.newCDPSession(page);
  await input.send("Input.insertText", { text: "한글로 쓰는 글 " });
  for (const text of ["ㄴ", "나"]) {
    await input.send("Input.imeSetComposition", { text, selectionStart: 1, selectionEnd: 1 });
  }
  await expect(page.locator(".tiptap")).toHaveText("한글로 쓰는 글 나");
  await expect(page.locator(".save-state")).toHaveText("Saved locally", { timeout: 6000 });
  await input.send("Input.imeSetComposition", { text: "난", selectionStart: 1, selectionEnd: 1 });
  await expect(page.locator(".tiptap")).toHaveText("한글로 쓰는 글 난");
  await expect(page.locator(".save-state")).toHaveText("Saved locally", { timeout: 6000 });
  await page.close({ runBeforeUnload: false });
  const reopened = await openEditor(context, id);
  await expect(reopened.locator(".tiptap")).toHaveText("한글로 쓰는 글 난");
});
