import { readFile } from "node:fs/promises";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { strFromU8, unzipSync } from "../../packages/document/node_modules/fflate/esm/index.mjs";
import { test, expect, reloadAfterFonts, collectPageErrors } from "./fixtures";

test("post sizes and spacing survive reopening and export to PDF and Word", async ({ page }, info) => {
  test.setTimeout(90000);
  const errors = collectPageErrors(page);
  await page.goto("/");
  const body = page.locator(".tiptap");
  await page.locator(".document-title").fill("겨울 산책");
  await body.click();
  for (const [index, text] of ["숲길", "강가", "집으로"].entries()) {
    await page.locator(".writing-toolbar").first().locator(".writing-block").selectOption(`h${index + 1}`);
    await page.keyboard.insertText(text);
    await page.keyboard.press("Enter");
  }
  await page.keyboard.insertText("First");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.insertText("Next");
  const defaultSize = await body.locator("p").first().evaluate(el => getComputedStyle(el).fontSize);
  const post = page.getByRole("tab", { name: "Post", exact: true });
  await post.click();
  await expect(page.locator(".post-styles h2")).toBeVisible();
  const inputs = page.locator(".post-styles input");
  for (const [index, value] of ["24", "1.75", "42", "32", "28"].entries()) {
    await inputs.nth(index).fill(value);
    await inputs.nth(index).press("Enter");
  }
  const check = async () => {
    for (const [tag, size] of Object.entries({ p: 24, h1: 42, h2: 32, h3: 28 }))
      await expect(body.locator(tag).first()).toHaveCSS("font-size", `${size}px`);
    await expect(body.locator("p").first()).toHaveCSS("line-height", "42px");
  };
  await check();
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(page.locator(".preview-page p").first()).toHaveCSS("line-height", "42px");
  await expect(page.locator(".preview-page h2").first()).toHaveCSS("font-size", "32px");
  await page.getByRole("button", { name: "Back to editing", exact: true }).click();
  await expect(page.locator(".save-state")).toHaveText("Saved locally");
  await reloadAfterFonts(page);
  await check();
  await page.locator(".document-row-actions").getByRole("button", { name: "Move to trash" }).click();
  await page.locator(".writing-library > footer").getByRole("button", { name: /^Trash/ }).click();
  await page.getByRole("button", { name: "Restore document", exact: true }).click();
  await page.getByRole("button", { name: "Back to my writing", exact: true }).click();
  await page.locator(".document-list > button").filter({ hasText: "겨울 산책" }).click();
  await check();
  await post.click();
  for (const width of [1280, 320]) {
    if (width === 320) await page.getByRole("button", { name: "Close document list" }).click();
    await page.setViewportSize({ width, height: 815 });
    for (const locale of ["ko", "en"]) {
      await page.locator(".app-bar select").selectOption(locale);
      await expect(page.locator(".post-styles h2")).toHaveText(locale === "ko" ? "글 전체 서식" : "Post typography");
      await page.evaluate(() => document.fonts.ready);
      for (const row of await page.locator(".post-style-row").all()) {
        const box = (await row.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        expect(await row.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
      }
      await page.screenshot({ path: info.outputPath(`post-${width}-${locale}.png`) });
    }
  }
  await page.setViewportSize({ width: 1280, height: 815 });
  const save = async (name: string) => {
    await page.getByRole("button", { name: "Save to PC", exact: true }).click();
    const downloading = page.waitForEvent("download");
    await page.getByRole("button", { name, exact: true }).click();
    return new Uint8Array(await readFile((await (await downloading).path())!));
  };
  const xml = strFromU8(unzipSync(await save("Save as Word (.docx)"))["word/document.xml"]);
  expect(xml).toContain('w:line="420" w:lineRule="auto"');
  for (const size of [63, 48, 42, 36]) expect(xml).toContain(`<w:sz w:val="${size}"/>`);
  const pdf = await getDocument({ data: await save("Save as PDF"), useSystemFonts: false }).promise;
  const items = (await (await pdf.getPage(1)).getTextContent()).items.filter(item => "str" in item && item.str.trim());
  for (const [letter, size] of [["숲", 31.5], ["강", 24], ["집", 21]] as const) {
    const heading = items.find(item => "str" in item && item.str.startsWith(letter));
    expect(heading && "transform" in heading && heading.transform[0]).toBeCloseTo(size, 1);
  }
  const lines = items.filter(item => "str" in item && /^[FN]/.test(item.str));
  expect(lines).toHaveLength(2);
  const positions = lines.map(item => "transform" in item ? item.transform : []);
  expect(positions[0][0]).toBeCloseTo(18, 1);
  expect(positions[0][5] - positions[1][5]).toBeCloseTo(31.5, 1);
  await page.getByRole("button", { name: "Reset Body (px) to default" }).click();
  await expect(body.locator("p").first()).toHaveCSS("font-size", defaultSize);
  await expect(inputs.nth(1)).toHaveValue("1.75");
  for (const button of (await page.locator(".post-styles button").all()).slice(1)) await button.click();
  await expect(page.locator(".save-state")).toHaveText("Saved locally");
  await reloadAfterFonts(page);
  await post.click();
  for (const input of await inputs.all()) await expect(input).toHaveValue("");
  expect(errors).toEqual([]);
});

test("post size and spacing leave the video card hint unchanged", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("textbox", { name: "Document body" }).fill("Body text");
  await page.getByRole("tab", { name: "Attachments 0" }).click();
  await page.getByLabel("YouTube or Vimeo URL").fill("https://vimeo.com/76979871");
  await page.getByRole("button", { name: "Insert video", exact: true }).click();

  const hint = page.locator(".wb-video-card p");
  const typography = () => hint.evaluate(el => {
    const { fontSize, lineHeight } = getComputedStyle(el);
    return { fontSize, lineHeight };
  });
  const before = await typography();
  await page.getByRole("tab", { name: "Post", exact: true }).click();
  await page.getByLabel("Body (px)", { exact: true }).fill("48");
  await page.getByLabel("Body (px)", { exact: true }).blur();
  await page.getByLabel("Line spacing", { exact: true }).fill("2");
  await page.getByLabel("Line spacing", { exact: true }).blur();
  await expect(page.locator(".tiptap > p").first()).toHaveCSS("line-height", "96px");
  expect.soft(before.fontSize).toBe("12px");
  expect(await typography()).toEqual(before);
  await expect(page.locator(".save-state")).toHaveText("Saved locally");
});

test("typing 120 never applies or saves the intermediate 12", async ({ page }, info) => {
  await page.goto("/");
  await page.getByRole("textbox", { name: "Document body" }).fill("Body text");
  const post = page.getByRole("tab", { name: "Post", exact: true });
  await post.click();
  const size = page.getByLabel("Body (px)", { exact: true });
  const body = page.locator(".tiptap > p").first();
  await size.fill("24");
  await size.press("Enter");
  await expect(body).toHaveCSS("font-size", "24px");
  await expect(page.locator(".save-state")).toHaveText("Saved locally");

  await size.selectText();
  await size.pressSequentially("120");
  await expect(size).toHaveValue("120");
  await expect(body).toHaveCSS("font-size", "24px");
  await size.blur();
  await expect(body).toHaveCSS("font-size", "24px");
  await expect(size).toHaveValue("24");
  const alert = page.locator(".post-styles").getByRole("alert");
  await expect(size).toHaveAccessibleDescription("Enter a whole number from 12 to 96.");
  await page.getByRole("button", { name: "Close document list" }).click();
  await page.setViewportSize({ width: 320, height: 815 });
  for (const locale of ["ko", "en"]) {
    await page.locator(".app-bar select").selectOption(locale);
    await expect(alert).toHaveText(locale === "ko" ? "12~96 사이의 정수를 입력하세요." : "Enter a whole number from 12 to 96.");
    await page.evaluate(() => document.fonts.ready);
    const box = (await alert.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(320);
    expect(await alert.evaluate(el => el.scrollWidth <= el.clientWidth && el.clientHeight <= parseFloat(getComputedStyle(el).lineHeight))).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await page.screenshot({ path: info.outputPath(`range-320-${locale}.png`) });
  }
  await page.setViewportSize({ width: 948, height: 815 });
  await expect(page.locator(".save-state")).toHaveText("Saved locally");
  await reloadAfterFonts(page);
  await post.click();
  await expect(size).toHaveValue("24");
  await expect(body).toHaveCSS("font-size", "24px");
});

test("post styles commit on Enter, blur and each arrow step, with feedback for invalid values", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("textbox", { name: "Document body" }).fill("Body text");
  await page.getByRole("tab", { name: "Post", exact: true }).click();
  const [size, spacing] = await page.locator(".post-styles input").all();
  const body = page.locator(".tiptap > p").first();
  const alert = page.locator(".post-styles").getByRole("alert");
  await size.press("e");
  await size.blur();
  await expect(alert).toBeVisible();
  await size.pressSequentially("24");
  await size.blur();
  await spacing.fill("1.5");
  await spacing.press("Enter");
  await expect(body).toHaveCSS("line-height", "36px");
  await spacing.fill("4");
  await spacing.blur();
  await expect(spacing).toHaveValue("1.5");
  await expect(alert).toHaveText("Enter a number from 1 to 3.");
  await spacing.fill("2");
  await expect(alert).toHaveCount(0);
  await expect(body).toHaveCSS("line-height", "36px");
  await spacing.blur();
  await expect(body).toHaveCSS("line-height", "48px");
  await spacing.press("ArrowUp");
  await expect(body).toHaveCSS("line-height", "72px");
  await spacing.press("ArrowDown");
  await expect(body).toHaveCSS("line-height", "48px");
  await size.press("ArrowUp");
  await expect(body).toHaveCSS("font-size", "25px");
  await size.press("ArrowDown");
  await expect(body).toHaveCSS("font-size", "24px");
  for (const invalid of ["18.5", "e", "12x"]) {
    await size.selectText();
    await size.pressSequentially(invalid);
    await size.press("Enter");
    await expect(size).toHaveValue("24");
    await expect(alert).toHaveText("Enter a whole number from 12 to 96.");
  }
  await size.fill("");
  await size.blur();
  await expect(size).toHaveValue("24");
  await expect(alert).toHaveCount(0);
  await expect(body).toHaveCSS("font-size", "24px");
});

test("a rejected character invalidates the whole edit, including later digits", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("tab", { name: "Post", exact: true }).click();
  const spacing = page.getByLabel("Line spacing", { exact: true });
  await spacing.fill("2");
  await spacing.press("Enter");
  await spacing.selectText();
  await spacing.pressSequentially("1x.5");
  await spacing.press("Enter");
  await expect(spacing).toHaveValue("2");
  await expect(spacing).toHaveAccessibleDescription("Enter a number from 1 to 3.");
  await expect(page.locator(".save-state")).toHaveText("Saved locally");
});

test("showing a size error preserves the first click on a lower reset button", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("tab", { name: "Post", exact: true }).click();
  const [size, , heading] = await page.locator(".post-styles input").all();
  await heading.fill("40");
  await heading.press("Enter");
  await size.pressSequentially("120");
  await page.getByRole("button", { name: "Reset Heading 1 (px) to default" }).click();
  await expect(heading).toHaveValue("");
  await expect(size).toHaveAccessibleDescription("Enter a whole number from 12 to 96.");
  await expect(page.locator(".save-state")).toHaveText("Saved locally");
});
