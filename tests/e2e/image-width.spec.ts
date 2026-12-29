import type { Page } from "@playwright/test";
import type { Editor } from "../../packages/editor/node_modules/@tiptap/core/dist/index.js";
import { test, expect, collectPageErrors } from "./fixtures";

async function photos(page: Page, count = 1) {
  await page.goto("/");
  const buffer = await page.screenshot({ scale: "css", clip: { x: 0, y: 0, width: 320, height: 60 } });
  const figures = page.locator(".tiptap .wb-media figure");
  await page.locator('input[type=file][accept="image/png,image/jpeg"]').setInputFiles(
    Array.from({ length: count }, (_, i) => ({ name: `photo-${i}.png`, mimeType: "image/png", buffer })),
  );
  await expect(figures).toHaveCount(count);
  await figures.first().locator("img").click();
  const width = page.getByLabel("Width (px)");
  const type = async (text: string) => {
    await width.selectText();
    await width.pressSequentially(text);
  };
  const widths = () => figures.evaluateAll(nodes => nodes.map(node => (node as HTMLElement).style.width));
  return { width, type, widths, figures };
}

test("typing 800 leaves 640 untouched until blur and takes one undo", async ({ page }) => {
  const errors = collectPageErrors(page);
  const { width, widths } = await photos(page);
  await width.fill("640");
  await width.press("Enter");
  await expect.poll(widths).toEqual(["640px"]);
  await width.selectText();
  for (const digit of "800") {
    await width.press(digit);
    expect(await widths()).toEqual(["640px"]);
  }
  await expect(width).toHaveValue("800");
  await width.blur();
  await expect.poll(widths).toEqual(["800px"]);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(widths).toEqual(["640px"]);
  await expect(page.locator(".save-state")).toHaveText("Saved locally");
  expect(errors).toEqual([]);
});

test("width rejects invalid edits, restores an empty field and steps immediately", async ({ page }) => {
  const { width, type, widths } = await photos(page);
  const alert = page.locator(".image-controls").getByRole("alert");
  for (const text of ["20", "9000", "100.5", "1x5", "8x00"]) {
    await type(text);
    await width.blur();
    await expect(width).toHaveValue("320");
    await expect(alert).toHaveText("Enter a whole number from 40 to 8000.");
    expect(await widths()).toEqual(["320px"]);
  }
  await width.selectText();
  await width.press("Backspace");
  await width.blur();
  await expect(width).toHaveValue("320");
  await expect(alert).toHaveCount(0);
  await width.focus();
  await width.blur();
  expect(await widths()).toEqual(["320px"]);
  for (const [key, value] of [["ArrowUp", "321px"], ["ArrowUp", "322px"], ["ArrowDown", "321px"]]) {
    await width.press(key);
    await expect.poll(widths).toEqual([value]);
    await expect(width).toBeFocused();
  }
  for (const value of ["40", "8000"]) {
    await type(value);
    await width.press("Enter");
    await expect.poll(widths).toEqual([value + "px"]);
  }
});

test("clicking another photo commits only to the photo being edited", async ({ page }) => {
  const { figures, type, widths, width } = await photos(page, 2);
  for (const text of ["800", "20"]) {
    if (text === "20") await figures.first().locator("img").click();
    await type(text);
    await figures.last().locator("img").click();
    await expect.poll(widths).toEqual(["800px", "320px"]);
    await expect(width).toHaveValue("320");
    await expect(page.locator(".image-controls").getByRole("alert")).toHaveCount(0);
  }
});

test("a change before the photo moves the target, deleting it cancels the edit", async ({ page }) => {
  const { type, widths, width } = await photos(page, 2);
  const body = page.locator(".tiptap");
  await type("800");
  await body.evaluate(element => {
    const { editor } = element as HTMLElement & { editor: Editor };
    const { tr, schema, selection } = editor.state;
    editor.view.dispatch(tr.insert(selection.from, schema.nodes.paragraph.create()));
  });
  await width.blur();
  await expect.poll(widths).toEqual(["800px", "320px"]);
  await type("500");
  await body.evaluate(element => {
    const { editor } = element as HTMLElement & { editor: Editor };
    const { tr, selection } = editor.state;
    let last = 0;
    tr.doc.descendants((node, pos) => { if (node.type.name === "media") last = pos; });
    editor.chain().deleteRange({ from: selection.from, to: last }).setNodeSelection(selection.from).run();
  });
  await width.blur();
  await expect.poll(widths).toEqual(["320px"]);
  await expect(width).toHaveValue("320");
});

test("a width error preserves the first click on the caption field", async ({ page }) => {
  const { type } = await photos(page);
  const caption = page.getByLabel("Caption", { exact: true });
  const before = await caption.boundingBox();
  await type("20");
  await caption.click();
  await expect(page.locator(".image-controls").getByRole("alert")).toBeVisible();
  await expect(caption).toBeFocused();
  expect(await caption.boundingBox()).toEqual(before);
  await type("20");
  await page.getByRole("tab", { name: "Post", exact: true }).click();
  await expect(page.locator(".post-styles")).toBeVisible();
});

test("dragging replaces a pending width and keeps the field ready for arrows and typing", async ({ page }) => {
  const errors = collectPageErrors(page);
  const { type, width, widths } = await photos(page);
  await type("800");
  const box = (await page.locator(".resize-handle").boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 80, y, { steps: 8 });
  await page.mouse.up();
  await expect.poll(widths).toEqual(["240px"]);
  await expect(width).toHaveValue("240");
  await expect(width).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect.poll(widths).toEqual(["241px"]);
  await expect(width).toBeFocused();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("500");
  await page.keyboard.press("Enter");
  await expect.poll(widths).toEqual(["500px"]);
  await expect(page.locator(".save-state")).toHaveText("Saved locally");
  expect(errors).toEqual([]);
});

test("one undo restores the width after holding ArrowUp", async ({ page }) => {
  const { width, widths } = await photos(page);
  // 삽입과 500ms 이상 띄우고, 실행기 지연이 키 반복을 두 기록으로 가르지 않게 한다.
  await page.clock.setFixedTime(Date.now() + 600);
  await width.focus();
  for (let i = 0; i < 130; i++) await page.keyboard.down("ArrowUp");
  await page.keyboard.up("ArrowUp");
  await expect.poll(widths).toEqual(["450px"]);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(widths).toEqual(["320px"]);
  await expect(page.locator(".save-state")).toHaveText("Saved locally");
});
