import { test, expect } from "./fixtures";
import { syntheticPng } from "../helpers/sites-runtime";

test("replace all preserves combining marks and following text and undoes in one step", async ({ page }) => {
  await page.goto("/");
  const body = page.getByRole("textbox", { name: "Document body" });
  const original = "q 앞 q\u0301\u0301뒤 q 끝";
  await body.fill(original);
  await body.press("ControlOrMeta+f");
  const find = page.getByRole("search", { name: "Find" });
  await find.getByRole("textbox", { name: "Find" }).fill("q");
  await find.getByRole("textbox", { name: "Replace with" }).fill("x");
  await find.getByRole("button", { name: "Replace all" }).click();
  await expect(body).toHaveText("x 앞 q\u0301\u0301뒤 x 끝");
  await body.press("ControlOrMeta+z");
  await expect(body).toHaveText(original);
});

test("new drafts use Nanum Myeongjo and supplemental font notice is acknowledged once", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto("/");
  const toolbar = page.getByRole("toolbar", { name: "Writing tools", exact: true });
  const font = toolbar.getByRole("combobox", { name: "Font family" });
  const body = page.getByRole("textbox", { name: "Document body" });
  await expect(font).toHaveValue("nanum-serif");
  await expect(font.locator('optgroup[label="Community fonts"] option')).toHaveCount(4);
  await expect(font.locator('optgroup[label="Writing fonts"] option')).toHaveCount(7);
  await body.fill("한글로 쓰는 즐거움. Writing with Wonboard.");
  await expect(body).toHaveCSS("font-family", /Nanum Myeongjo/);
  await page.screenshot({ path: "test-results/wonboard-nanum-default.png" });
  await body.press("ControlOrMeta+a");
  for (const id of ["system", "dotum", "nanum-gothic"]) await font.selectOption(id);
  await expect(body.locator("span")).toHaveCSS("font-family", /Nanum Gothic/);
  expect(await page.evaluate(async () => (await document.fonts.load('20px "Nanum Gothic"', '한글')).length)).toBeGreaterThan(0);
  await expect(toolbar.getByRole("button", { name: "Got it" })).toHaveCount(0);
  await font.selectOption("soft");
  await expect(toolbar.getByRole("status")).toContainText("External communities may replace");
  await page.screenshot({ path: "test-results/wonboard-font-notice-desktop.png" });
  await toolbar.getByRole("button", { name: "Got it" }).click();
  await expect(page.getByRole("status").last()).toHaveText("Saved locally");
  await page.reload();
  await body.click();
  await body.press("ControlOrMeta+a");
  await font.selectOption("manrope");
  await expect(toolbar.getByRole("status")).toHaveCount(0);
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Preview" }).locator(".preview-page")).toHaveCSS("font-family", /Nanum Myeongjo/);
  await page.getByRole("dialog", { name: "Preview" }).getByRole("button", { name: "Back to editing", exact: true }).click();
  await page.getByRole("combobox", { name: "Interface language" }).selectOption("ko");
  await page.evaluate(() => localStorage.removeItem("wonboard:supplemental-font-notice:v1"));
  const koreanToolbar = page.getByRole("toolbar", { name: "글쓰기 도구", exact: true });
  await koreanToolbar.getByRole("combobox", { name: "글꼴 선택" }).selectOption("serif");
  await expect(koreanToolbar.getByRole("status")).toContainText("글을 쓰는 즐거움");
  await page.screenshot({ path: "test-results/wonboard-font-notice-korean.png" });
  await koreanToolbar.getByRole("button", { name: "알겠어요" }).click();
  // 좁은 화면 확인은 마지막 새로 고침 뒤에 둔다. 이 Playwright WebKit은 글꼴을 바꾸고
  // 화면 크기를 바꾼 다음 새로 고치면 시험이 끝난 뒤 창을 닫는 데 45초 넘게 걸린다.
  await page.getByRole("combobox", { name: "화면 언어" }).selectOption("en");
  await page.evaluate(() => localStorage.removeItem("wonboard:supplemental-font-notice:v1"));
  await font.selectOption("soft");
  await expect(toolbar.getByRole("status")).toContainText("External communities may replace");
  await page.getByRole("button", { name: "Close Settings", exact: true }).click();
  await page.getByRole("button", { name: "Close document list", exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  const noticeBox = await toolbar.getByRole("status").boundingBox();
  expect(noticeBox!.x).toBeGreaterThanOrEqual(0);
  expect(noticeBox!.x + noticeBox!.width).toBeLessThanOrEqual(390);
  await page.screenshot({ path: "test-results/wonboard-font-notice-mobile.png" });
  expect(errors).toEqual([]);
});

test("toolbar and inspector share formatting and attachments work without the sidebar", async ({ page }) => {
  await page.goto("/");
  const body = page.getByRole("textbox", { name: "Document body" });
  const toolbar = page.getByRole("toolbar", { name: "Writing tools", exact: true });
  const inspector = page.getByRole("toolbar", { name: "Text formatting", exact: true });
  await body.fill("한글 English");
  await body.press("ControlOrMeta+a");
  await toolbar.getByRole("combobox", { name: "Font family" }).selectOption("serif");
  await toolbar.getByRole("button", { name: "Got it" }).click();
  await expect(inspector.getByRole("combobox", { name: "Font family" })).toHaveValue("serif");
  await inspector.getByRole("spinbutton", { name: "Text size (px)" }).fill("24");
  await inspector.getByRole("spinbutton", { name: "Text size (px)" }).press("Enter");
  await expect(toolbar.getByRole("spinbutton", { name: "Text size (px)" })).toHaveValue("24");
  await expect(body.locator("span")).toHaveCSS("font-size", "24px");
  await page.getByRole("button", { name: "Close Settings", exact: true }).click();
  await toolbar.getByRole("button", { name: "Center", exact: true }).click();
  await expect(body.locator("p")).toHaveCSS("text-align", "center");
  await toolbar.getByRole("button", { name: "Attachments", exact: true }).click();
  const attachments = page.getByRole("dialog", { name: "Attachments", exact: true });
  await expect(attachments.getByRole("textbox", { name: "YouTube or Vimeo URL" })).toBeVisible();
  await attachments.press("Escape");
  await expect(attachments).toHaveCount(0);
  await toolbar.getByRole("button", { name: "Selection settings", exact: true }).click();
  const settings = page.getByRole("dialog", { name: "Selection settings", exact: true });
  await settings.getByRole("button", { name: "Bold", exact: true }).click();
  await expect(body.locator("strong")).toHaveText("한글 English");
  await settings.getByRole("button", { name: "Close Settings", exact: true }).click();
  await expect(page.getByRole("complementary", { name: "Settings", exact: true })).toHaveCount(0);
  await toolbar.getByRole("button", { name: "Link", exact: true }).click();
  const link = page.getByRole("dialog", { name: "Link", exact: true });
  await link.getByRole("textbox", { name: "Link URL", exact: true }).fill("https://example.com/");
  await link.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(body.locator("a")).toHaveAttribute("href", "https://example.com/");
  await page.getByRole("button", { name: "Close document list", exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await toolbar.getByRole("button", { name: "Attachments", exact: true }).click();
  await expect(attachments).toBeVisible();
  const toolbarBox = await toolbar.boundingBox();
  const panelBox = await attachments.boundingBox();
  expect(panelBox!.y).toBeGreaterThanOrEqual(toolbarBox!.y + toolbarBox!.height);
  expect(panelBox!.x).toBeGreaterThanOrEqual(0);
  expect(panelBox!.x + panelBox!.width).toBeLessThanOrEqual(390);
  expect(panelBox!.y + panelBox!.height).toBeLessThanOrEqual(844);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("bundled fonts and inline sizes survive undo, save, preview and reload", async ({ page }) => {
  await page.goto("/");
  const body = page.getByRole("textbox", { name: "Document body" });
  const toolbar = page.getByRole("toolbar", { name: "Writing tools" });
  await expect(toolbar).toBeVisible();
  await expect(toolbar.getByRole("combobox", { name: "Font family" }).locator("option")).toHaveCount(11);
  await body.fill("한글 English");
  await body.press("ControlOrMeta+a");
  for (const [id, family] of [["serif", "Noto Serif KR Variable"], ["soft", "Gowun Dodum"], ["mono", "Nanum Gothic Coding"], ["noto-sans", "Noto Sans KR Variable"], ["nanum-serif", "Nanum Myeongjo"], ["gowun-serif", "Gowun Batang"], ["manrope", "Manrope Variable"], ["sans", "Pretendard Variable"]]) {
    await toolbar.getByRole("combobox", { name: "Font family" }).selectOption(id);
    if (id === "serif") await toolbar.getByRole("button", { name: "Got it" }).click();
    await expect(body.locator("span")).toHaveCSS("font-family", new RegExp(family));
    expect(await page.evaluate(async family => (await document.fonts.load(`24px "${family}"`, "English")).length > 0, family)).toBe(true);
  }
  await toolbar.getByRole("combobox", { name: "Font family" }).selectOption("serif");
  const size = toolbar.getByRole("spinbutton", { name: "Text size (px)" });
  await size.fill("24");
  await size.press("Enter");
  await expect(body.locator("span")).toHaveCSS("font-size", "24px");
  await toolbar.getByRole("button", { name: "Bold", exact: true }).click();
  await expect(body.locator("strong")).toHaveText("한글 English");
  await body.press("ControlOrMeta+z");
  await expect(body.locator("strong")).toHaveCount(0);
  await expect(page.getByRole("status").last()).toHaveText("Saved locally");
  await page.reload();
  await expect(body.locator("span")).toHaveCSS("font-family", /Noto Serif KR Variable/);
  await expect(body.locator("span")).toHaveCSS("font-size", "24px");
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  const preview = page.getByRole("dialog", { name: "Preview" });
  await expect(preview.locator(".tiptap span")).toHaveText("한글 English");
  await expect(preview.locator(".tiptap span")).toHaveCSS("font-size", "24px");
});

test("clear formatting works at the cursor, preserves links and supports undo and partial selection", async ({ page }) => {
  await page.goto("/");
  const body = page.getByRole("textbox", { name: "Document body" });
  const toolbar = page.getByRole("toolbar", { name: "Writing tools", exact: true });
  await body.fill("Hello world");
  await body.press("ControlOrMeta+a");
  await toolbar.getByRole("combobox", { name: "Font family" }).selectOption("gowun-serif");
  await toolbar.getByRole("button", { name: "Got it" }).click();
  await toolbar.getByRole("button", { name: "Bold", exact: true }).click();
  await toolbar.getByRole("button", { name: "Link", exact: true }).click();
  const link = page.getByRole("dialog", { name: "Link", exact: true });
  await link.getByRole("textbox", { name: "Link URL" }).fill("https://example.com/");
  await link.getByRole("button", { name: "Apply", exact: true }).click();
  await body.press("ArrowRight");
  await toolbar.getByRole("button", { name: "Clear text formatting", exact: true }).click();
  await expect(body.locator("span, strong")).toHaveCount(0);
  await expect(body.locator("a")).toHaveText("Hello world");
  await body.press("ControlOrMeta+z");
  await expect(body.locator("strong")).toHaveText("Hello world");
  await expect(body.locator("span")).toHaveCSS("font-family", /Gowun Batang/);
  await body.press("ControlOrMeta+a");
  // WebKit은 문단 전체를 고른 선택을 글자로 바꿀 때 끝에 줄바꿈을 붙인다.
  await expect.poll(() => page.evaluate(() => window.getSelection()?.toString().trimEnd())).toBe("Hello world");
  // 선택이 편집기에 닿아 자리를 잡으면 선택 서식 막대가 뜬다. 그 뒤에 커서를 옮긴다.
  await expect(page.getByRole("toolbar", { name: "Selected text formatting", exact: true })).toBeVisible();
  await body.press("ArrowLeft");
  await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe("");
  for (let i = 0; i < 5; i++) {
    await body.press("Shift+ArrowRight");
    await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe("Hello".slice(0, i + 1));
  }
  await toolbar.getByRole("button", { name: "Clear text formatting", exact: true }).click();
  await expect(body.locator("strong")).toHaveText(" world");
  await expect(body).toHaveText("Hello world");
  await expect(body.locator("a")).toHaveAttribute("href", "https://example.com/");
});

test("Markdown input still produces headings, lists and inline marks", async ({ page }) => {
  await page.goto("/");
  const body = page.getByRole("textbox", { name: "Document body" });
  await body.click();
  await body.pressSequentially("## Heading");
  await expect(body.locator("h2")).toHaveText("Heading");
  await body.press("Enter");
  await body.pressSequentially("**bold** and *italic*");
  await expect(body.locator("strong")).toHaveText("bold");
  await expect(body.locator("em")).toHaveText("italic");
  await body.press("Enter");
  await body.pressSequentially("- List");
  await expect(body.locator("ul li")).toContainText("List");
  await body.press("Shift+Enter");
  await body.pressSequentially("next line");
  await expect(body.locator("ul li br")).toHaveCount(1);
});

test("a paste too large to save is refused with a reason, and the text before it stays", async ({ page }) => {
  await page.goto("/");
  const editor = page.locator(".tiptap");
  await editor.fill("Before the paste");
  await editor.evaluate(node => {
    const data = new DataTransfer(), title = "가".repeat(3000);
    data.setData("text/html", Array.from({ length: 3700 }, () => `<p><a href="https://example.org/" title="${title}">가나</a></p>`).join(""));
    // Firefox는 생성자에 전달한 clipboardData를 빈 값으로 바꾼다.
    const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: data });
    node.dispatchEvent(event);
  });
  const notice = page.getByRole("status").filter({ hasText: "too large to save" });
  await expect(notice).toBeVisible();
  await expect(editor).toHaveText("Before the paste");
  await editor.press("End");
  await page.keyboard.type(" and after");
  await expect(editor).toHaveText("Before the paste and after");
  await expect(page.locator(".save-state")).toHaveText(/^Saved /);
});

test("a photo that would no longer fit in a full document is refused with a reason", async ({ page }) => {
  test.slow();
  await page.goto("/");
  const editor = page.locator(".tiptap"), notice = page.getByRole("status").filter({ hasText: "too large to save" });
  await editor.fill("Before the photo");
  // 거절될 때까지 점점 짧은 링크를 붙여 한도 바로 아래까지 채운다.
  const paragraphs = await editor.evaluate(node => {
    const paste = (count: number, length: number) => {
      const before = node.childElementCount, data = new DataTransfer(), title = "가".repeat(length);
      data.setData("text/html", Array.from({ length: count }, () => `<p><a href="https://example.org/" title="${title}">가</a></p>`).join("") + "<p>끝</p>");
      const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true });
      Object.defineProperty(event, "clipboardData", { value: data });
      node.dispatchEvent(event);
      return node.childElementCount > before;
    };
    paste(3570, 3000);
    for (const length of [3000, 1000, 300, 100, 30, 10, 1]) while (paste(1, length));
    return node.childElementCount;
  });
  expect(paragraphs).toBeGreaterThan(3570);
  await page.getByRole("button", { name: "Close" }).first().click();
  await expect(notice).toHaveCount(0);
  await page.locator('.visually-hidden[type=file][accept="image/png,image/jpeg"]').setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: Buffer.from(syntheticPng) });
  await expect(notice).toBeVisible();
  await expect(editor.locator(".wb-media")).toHaveCount(0);
  await expect(editor.locator(":scope > *")).toHaveCount(paragraphs);
  await expect(page.locator(".save-state")).toHaveText(/^Saved /, { timeout: 20000 });
});

for (const where of ["toolbar", "inspector"] as const)
  test(`passing the font size field in the ${where} with the keyboard keeps the sizes of the selection`, async ({ page }) => {
    await page.goto("/");
    const editor = page.locator(".tiptap");
    await editor.click();
    await editor.evaluate(node => {
      const data = new DataTransfer();
      data.setData("text/html", '<p><span style="font-size: 24px">ABC</span><span style="font-size: 12px">DEF</span></p>');
      const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true });
      Object.defineProperty(event, "clipboardData", { value: data });
      node.dispatchEvent(event);
    });
    const sizes = () => editor.locator("span[style*=font-size]").evaluateAll(items => items.map(item => (item as HTMLElement).style.fontSize));
    expect(await sizes()).toEqual(["24px", "12px"]);
    await editor.press("ControlOrMeta+a");
    if (where === "inspector") await page.getByRole("tab", { name: "Block", exact: true }).click();
    const size = page.locator(where === "toolbar" ? ".writing-toolbar:not(.writing-toolbar-expanded) .writing-size" : ".writing-toolbar-expanded .writing-size");
    for (const key of ["Tab", "Shift+Tab", "Enter"]) {
      await size.focus();
      await size.press(key);
      await expect(size).not.toBeFocused();
      expect(await sizes()).toEqual(["24px", "12px"]);
    }
    // 고치다 만 값은 Escape로 버린다.
    await size.fill("40");
    await size.press("Escape");
    expect(await sizes()).toEqual(["24px", "12px"]);
    // 직접 고치면 한 번만 적용되고, 지우면 기본 크기로 돌아간다.
    await size.fill("30");
    await size.press("Tab");
    expect(await sizes()).toEqual(["30px"]);
    await size.fill("18");
    await size.press("Enter");
    expect(await sizes()).toEqual(["18px"]);
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    expect(await sizes()).toEqual(["30px"]);
    await size.fill("");
    await size.press("Tab");
    expect(await sizes()).toEqual([]);
  });
