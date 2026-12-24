import { expect, type BrowserContext } from "@playwright/test";
import { readFileSync } from "node:fs";
import { unzipSync } from "../../packages/document/node_modules/fflate/esm/index.mjs";
import { openEditor, test } from "./fixture";

async function openBoard(context: BrowserContext) {
  const board = await context.newPage();
  await board.route("https://board.test/**", route => route.fulfill({
    contentType: "text/html", body: '<div contenteditable="true"></div>',
  }));
  await board.goto("https://board.test/");
  const field = board.locator("[contenteditable]");
  await field.evaluate(node => node.addEventListener("paste", event => {
    node.setAttribute("data-plain", (event as ClipboardEvent).clipboardData!.getData("text/plain"));
  }));
  return async () => {
    await board.bringToFront();
    // 입력으로 지우면 Chrome이 앞서 붙인 소제목 틀을 남긴다.
    await field.evaluate(node => node.replaceChildren());
    await field.press("ControlOrMeta+v");
    return field;
  };
}

test("paste formatting or plain text from a narrow side panel", async ({ extension: { context, id } }) => {
  const page = await openEditor(context, id, "?view=panel", 360);
  const editor = page.locator(".tiptap");
  await editor.click();
  await editor.evaluate(node => {
    const data = new DataTransfer();
    data.setData("text/html", '<h2>Garden</h2><p><strong>Spring</strong> <a href="https://example.org/">Guide</a></p>' +
      "<h3>Plants</h3><table><tbody><tr><td>Rose</td></tr></tbody></table>");
    node.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(editor.locator("table td")).toHaveText("Rose");
  await page.getByRole("button", { name: "Share", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Transfer to a board" });
  const row = dialog.getByRole("listitem", { name: "Text 1" });
  const formatted = row.getByRole("button", { name: "Copy with formatting" });
  const plain = row.getByRole("button", { name: "Copy plain text" });
  await expect(dialog).toContainText("Some boards may remove part of the formatting.");
  for (const width of [320, 400, 360]) {
    await page.setViewportSize({ width, height: 860 });
    const box = (await dialog.boundingBox())!;
    for (const button of [formatted, plain]) {
      const rect = (await button.boundingBox())!;
      expect(rect.x).toBeGreaterThanOrEqual(box.x);
      expect(rect.x + rect.width).toBeLessThanOrEqual(Math.min(width, box.x + box.width));
    }
  }
  const paste = await openBoard(context);
  await page.bringToFront();
  await formatted.click();
  await expect(row.getByRole("status")).toHaveText("Copied.");
  const rich = await paste();
  await expect(rich.locator("strong")).toHaveText("Spring");
  await expect(rich.locator("h2, h3")).toHaveText(["Garden", "Plants"]);
  await expect(rich.locator("a[href]")).toHaveAttribute("href", "https://example.org/");
  await expect(rich.locator("table td")).toHaveText("Rose");
  await expect(rich).toHaveAttribute("data-plain", /Guide \(https:\/\/example.org\/\)/);

  await page.bringToFront();
  await page.evaluate(() => { navigator.clipboard.write = async () => { throw new DOMException("Denied", "NotAllowedError"); }; });
  await formatted.click();
  await expect(row.getByRole("status")).toHaveText("Could not copy. Select the text or save the photo instead.");
  await plain.click();
  await expect(row.getByRole("status")).toHaveText("Copied.");
  const text = await paste();
  await expect(text).toContainText("Guide (https://example.org/)");
  await expect(text.locator("strong, h2, h3, a, table")).toHaveCount(0);
});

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
  await expect(dialog.getByRole("spinbutton")).toHaveCount(0);
  await expect(rows).toHaveCount(4);
  await expect(rows.first()).toHaveAccessibleName("Title");
  await expect(rows.first().getByRole("button")).toHaveText("Copy plain text");
  await expect(rows.nth(1)).toContainText("Before the photo");
  await expect(rows.last()).toContainText("After the photo");

  const paste = await openBoard(context);
  await page.bringToFront();
  await rows.first().getByRole("button").click();
  await expect(rows.first().getByRole("status")).toHaveText("Copied.");
  await expect(await paste()).toHaveText("Garden");
  await page.bringToFront();
  await dialog.getByRole("button", { name: "Copy photo" }).click();
  await expect(rows.nth(2).getByRole("status")).toHaveText("Copied.");
  const board = await paste();
  await expect.poll(() => board.locator("img").evaluateAll(images =>
    images.map(image => image instanceof HTMLImageElement ? image.naturalWidth : 0))).toEqual([160]);

  await page.bringToFront();
  for (const [action, filename] of [["Save photo", "Garden_001.jpg"], ["Download all photos (.zip)", "Garden-photos.zip"]]) {
    const downloading = page.waitForEvent("download");
    await dialog.getByRole("button", { name: action }).click();
    expect((await downloading).suggestedFilename()).toBe(filename);
  }
});

test("split photos into posts, remember the last valid limit and clear it", async ({ extension: { context, id } }) => {
  const page = await openEditor(context, id, "?view=panel", 360);
  await page.getByRole("textbox", { name: "Add title" }).fill("Garden");
  const buffer = await page.screenshot({ clip: { x: 0, y: 0, width: 160, height: 90 } });
  await page.locator('input[type=file][accept="image/png,image/jpeg"]').setInputFiles(
    [1, 2, 3].map(n => ({ name: `${n}.png`, mimeType: "image/png", buffer })));
  await expect(page.locator(".tiptap img")).toHaveCount(3);
  const share = page.getByRole("button", { name: "Share", exact: true });
  const dialog = page.getByRole("dialog", { name: "Transfer to a board" });
  const close = dialog.getByRole("button", { name: "Close", exact: true });
  const limit = dialog.getByRole("spinbutton", { name: "Photos per post" });
  const headings = dialog.getByRole("heading", { level: 3 });
  await share.click();
  await expect(limit).toHaveValue("");
  await page.setViewportSize({ width: 320, height: 860 });
  await limit.fill("2");
  await expect(headings).toHaveText(["Part 1 · 2 photos", "Part 2 · 1 photo"]);
  await expect(dialog.getByRole("listitem", { name: "Title" })).toHaveCount(1);
  expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  const downloading = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Download all photos (.zip)" }).click();
  const zip = unzipSync(new Uint8Array(readFileSync((await (await downloading).path())!)));
  expect(Object.keys(zip)).toEqual(["part-1/Garden_001.png", "part-1/Garden_002.png", "part-2/Garden_003.png"]);

  for (const value of ["0", "101", "1.5"]) {
    await limit.fill(value);
    await expect(limit).toHaveAttribute("aria-invalid", "true");
    await expect(limit).toHaveAccessibleDescription("Enter a number from 1 to 100.");
    await expect(headings).toHaveCount(0);
  }
  await close.click();
  await share.click();
  await expect(limit).toHaveValue("2");
  await expect(headings).toHaveCount(2);
  await limit.clear();
  await expect(headings).toHaveCount(0);
  await close.click();
  await share.click();
  await expect(limit).toHaveValue("");
  await expect(headings).toHaveCount(0);
});
