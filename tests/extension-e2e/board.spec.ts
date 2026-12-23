import { expect } from "@playwright/test";
import { openEditor, test } from "./fixture";

test("transfer text, a photo and more text to another origin", async ({ extension: { context, id } }) => {
  const page = await openEditor(context, id);
  await page.getByRole("textbox", { name: "Add title" }).fill("Garden");
  const editor = page.locator(".tiptap");
  await editor.fill("Before the photo");
  await page.keyboard.press("End");
  const jpeg = await page.screenshot({ type: "jpeg", clip: { x: 0, y: 0, width: 160, height: 90 } });
  await page.locator('input[type=file][accept="image/png,image/jpeg"]').setInputFiles({
    name: "garden.jpg", mimeType: "image/jpeg", buffer: jpeg,
  });
  await expect(editor.locator("img")).toHaveCount(1);
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Enter");
  await page.keyboard.insertText("After the photo");
  await page.getByRole("button", { name: "Share", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Transfer to a board" });
  const rows = dialog.getByRole("listitem");
  await expect(rows).toHaveCount(3);
  await expect(rows.first()).toContainText("Before the photo");
  await expect(rows.last()).toContainText("After the photo");

  const board = await context.newPage();
  await board.route("https://board.test/", route => route.fulfill({
    contentType: "text/html", body: '<div contenteditable="true">Paste here</div>',
  }));
  await board.goto("https://board.test/");
  await page.bringToFront();
  await dialog.getByRole("button", { name: "Copy photo" }).click();
  await expect(dialog.getByText("Copied.")).toBeVisible();
  await board.bringToFront();
  await board.locator("div").click();
  await board.keyboard.press("Control+v");
  await expect.poll(() => board.locator("img").evaluateAll(images =>
    images.map(image => image instanceof HTMLImageElement ? image.naturalWidth : 0))).toEqual([160]);

  await page.bringToFront();
  for (const [action, filename] of [["Save photo", "Garden_001.jpg"], ["Download all photos (.zip)", "Garden-photos.zip"]]) {
    const downloading = page.waitForEvent("download");
    await dialog.getByRole("button", { name: action }).click();
    expect((await downloading).suggestedFilename()).toBe(filename);
  }
});
