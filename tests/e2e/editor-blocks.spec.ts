import type { Locator, Page } from "@playwright/test";
import { exportBackup, newDraft, type ContentNode } from "@wonboard/document";
import { syntheticPng } from "../helpers/sites-runtime";
import { test, expect, reloadAfterFonts } from "./fixtures";

const bodyOf = (page: Page) => page.getByRole("textbox", { name: "Document body" });
const settingsOf = (page: Page) => page.getByRole("complementary", { name: "Settings", exact: true });
async function paste(page: Page, data: Record<string, string>) {
  await page.locator(".tiptap").evaluate((element, data) => {
    const transfer = new DataTransfer();
    for (const [type, value] of Object.entries(data)) transfer.setData(type, value);
    const event = new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true });
    // Firefox는 만들어 낸 붙여넣기 이벤트에 넘긴 clipboardData를 버린다(spelling.spec.ts와 같은 우회).
    if (Object.entries(data).some(([type, value]) => event.clipboardData?.getData(type) !== value))
      Object.defineProperty(event, "clipboardData", { value: transfer });
    element.dispatchEvent(event);
  }, data);
}
async function slash(page: Page, query: string) {
  await page.keyboard.press("Enter");
  await page.keyboard.press("/");
  await page.keyboard.insertText(query);
}
async function expectInside(locator: Locator, width: number) {
  const box = (await locator.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width + 0.5);
}

test("style applies only to dragged text, or to the paragraph at the cursor", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto("/");
  const body = bodyOf(page), settings = settingsOf(page);
  await body.click();
  await page.keyboard.type("첫 줄");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("둘째 줄 강조");
  await page.keyboard.press("Shift+ArrowLeft");
  await page.keyboard.press("Shift+ArrowLeft");
  await expect(settings.getByText("Applies to the selected text.")).toBeVisible();
  await settings.getByRole("button", { name: "Display", exact: true }).click();
  await expect(body.locator('span[data-wb-variant="display"]')).toHaveText("강조");
  await expect(body.locator('span[data-wb-variant="display"]')).toHaveCSS("font-size", "36px");
  await expect(body.locator("p")).not.toHaveCSS("font-size", "36px");
  await page.keyboard.press("ArrowRight");
  await expect(settings.getByText(/Applies to this whole paragraph/)).toBeVisible();
  await settings.getByRole("button", { name: "Subtitle", exact: true }).click();
  await expect(body.locator("p")).toHaveCSS("font-style", "italic");
  await expect(page.getByRole("status").last()).toHaveText("Saved locally");
  await page.reload();
  await expect(bodyOf(page).locator('span[data-wb-variant="display"]')).toHaveText("강조");
  await expect(bodyOf(page).locator("p")).toHaveCSS("font-style", "italic");
  expect(errors).toEqual([]);
});

test("text box and table are created from the slash menu, styled, saved and previewed", async ({ page }) => {
  await page.goto("/");
  const body = bodyOf(page), settings = settingsOf(page);
  await body.click();
  await page.keyboard.type("공지 내용");
  await slash(page, "글사");
  const inserter = page.getByRole("dialog", { name: "Block Inserter" });
  await expect(inserter.getByRole("option")).toHaveText(["Text box"]);
  // 한글 입력기는 조합 중인 "사"를 "상"으로 바꾼 뒤 "자"를 잇는다.
  await page.keyboard.press("Backspace");
  await page.keyboard.insertText("상자");
  await expect(inserter.getByRole("option")).toHaveText(["Text box"]);
  await page.keyboard.press("Enter");
  await page.keyboard.type("상자 안의 글");
  await expect(body.locator(".wb-text-box p")).toHaveText("상자 안의 글");
  await expect(body.locator(".wb-text-box")).not.toContainText("/");
  await settings.getByRole("button", { name: "#e8f3ff", exact: true }).click();
  await expect(body.locator(".wb-text-box")).toHaveCSS("background-color", "rgb(232, 243, 255)");
  await body.getByText("공지 내용").click();
  await page.keyboard.press("End");
  await slash(page, "table");
  await page.keyboard.press("Enter");
  await expect(body.locator("table tr")).toHaveCount(3);
  await expect(body.locator("table th")).toHaveCount(3);
  await page.keyboard.type("이름");
  await body.locator("table td").first().click({ button: "right" });
  const menu = page.getByRole("menu", { name: "Edit menu" });
  await menu.getByRole("menuitem", { name: "Add row below" }).click();
  await expect(body.locator("table tr")).toHaveCount(4);
  await expect(page.getByRole("status").last()).toHaveText("Saved locally");
  await page.reload();
  await expect(bodyOf(page).locator(".wb-text-box")).toHaveCSS("background-color", "rgb(232, 243, 255)");
  await expect(bodyOf(page).locator("table th").first()).toHaveText("이름");
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  const preview = page.getByRole("dialog", { name: "Preview" });
  await expect(preview.locator("[data-wb-text-box]")).toHaveCSS("background-color", "rgb(232, 243, 255)");
  await expect(preview.locator("table tr")).toHaveCount(4);
});

test("right-click menu formats the selection and Shift+right-click leaves the native menu", async ({ page }) => {
  await page.goto("/");
  const body = bodyOf(page);
  await body.click();
  await page.keyboard.type("오른쪽 클릭");
  await body.locator("p").dblclick({ position: { x: 5, y: 5 } });
  await body.locator("p").click({ button: "right", position: { x: 5, y: 5 } });
  const menu = page.getByRole("menu", { name: "Edit menu" });
  await expect(menu.getByRole("menuitem", { name: "Copy" })).toBeEnabled();
  await expect(menu).toContainText("Shift+right-click opens the standard menu.");
  await menu.getByRole("menuitem", { name: "Bold" }).click();
  await expect(menu).toHaveCount(0);
  await expect(body.locator("strong")).toHaveText("오른쪽");
  await body.locator("p").click({ button: "right", modifiers: ["Shift"] });
  await expect(menu).toHaveCount(0);
  await body.locator("p").click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Quote" }).click();
  await expect(body.locator("blockquote p")).toHaveText("오른쪽 클릭");
});

test("selection toolbar appears over dragged text", async ({ page }) => {
  await page.goto("/");
  const body = bodyOf(page);
  await body.click();
  await page.keyboard.type("선택 막대");
  await expect(page.getByRole("status").last()).toHaveText("Saved locally");
  for (let i = 0; i < 5; i++) await page.keyboard.press("Shift+ArrowLeft");
  const bar = page.getByRole("toolbar", { name: "Selected text formatting" });
  await expect(bar).toBeVisible();
  await bar.getByRole("button", { name: "Italic" }).click();
  await expect(body.locator("em")).toHaveText("선택 막대");
  await page.keyboard.press("ArrowRight");
  await expect(bar).toBeHidden();
});

test("block handle moves and duplicates blocks", async ({ page }) => {
  await page.goto("/");
  const body = bodyOf(page);
  await body.click();
  await page.keyboard.type("하나");
  await page.keyboard.press("Enter");
  await page.keyboard.type("둘");
  await body.locator("p").nth(1).hover();
  const handle = page.getByRole("button", { name: "Drag to move. Click for block options." });
  await handle.click();
  await page.getByRole("menu").getByRole("menuitem", { name: "Move block up" }).click();
  await expect(body.locator("p")).toHaveText(["둘", "하나"]);
  await page.keyboard.press("Alt+Shift+ArrowDown");
  await expect(body.locator("p")).toHaveText(["하나", "둘"]);
  await body.locator("p").first().hover();
  await handle.click();
  await page.getByRole("menu").getByRole("menuitem", { name: "Duplicate" }).click();
  await expect(body.locator("p")).toHaveText(["하나", "하나", "둘"]);
  await body.locator("p").nth(2).hover();
  await handle.dragTo(body.locator("p").first(), { targetPosition: { x: 2, y: 2 } });
  await expect(body.locator("p")).toHaveText(["둘", "하나", "하나"]);
});

test("the block menu opens from the keyboard for the block with the caret", async ({ page }) => {
  await page.goto("/");
  const body = bodyOf(page), blocks = body.locator("p");
  await body.click();
  for (const text of ["하나", "둘", "셋"]) { await page.keyboard.type(text); if (text !== "셋") await page.keyboard.press("Enter"); }
  // 마우스는 첫 블록에 두고 커서는 마지막 블록에 있다.
  await blocks.first().hover();
  const handle = page.getByRole("button", { name: "Drag to move. Click for block options." });
  const beside = async (index: number) => Math.abs((await handle.boundingBox())!.y - (await blocks.nth(index).boundingBox())!.y);
  await expect.poll(() => beside(0)).toBeLessThan(3);
  // 본문에서 Shift+Tab 두 번: 제목, 손잡이.
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(handle).toBeFocused();
  await expect.poll(() => beside(2)).toBeLessThan(3);
  await page.keyboard.press("Enter");
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem", { name: "Move block up" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(body).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Space");
  await menu.getByRole("menuitem", { name: "Duplicate" }).press("Enter");
  await expect(blocks).toHaveText(["하나", "둘", "셋", "셋"]);
  await expect(body).toBeFocused();
});

test("the block menu keeps the block it was opened for", async ({ page }) => {
  await page.goto("/");
  const body = bodyOf(page), blocks = body.locator("p");
  await body.click();
  await paste(page, { "text/plain": "", "text/html": "<p>앞</p><hr><p>뒤</p>" });
  await expect(blocks).toHaveText(["앞", "뒤"]);
  const handle = page.getByRole("button", { name: "Drag to move. Click for block options." }), menu = page.getByRole("menu");
  // 구분선 메뉴를 마우스로 열고 Shift+Tab으로 손잡이에 돌아와도 대상은 구분선이다.
  await body.locator("hr").hover();
  await handle.click();
  await expect(menu.getByRole("menuitem", { name: "Move block up" })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(handle).toBeFocused();
  await menu.getByRole("menuitem", { name: "Delete", exact: true }).press("Enter");
  await expect(body.locator("hr")).toHaveCount(0);
  await expect(blocks).toHaveText(["앞", "뒤"]);
});

test("the block menu closes when the document changes or focus leaves it", async ({ page }) => {
  await page.goto("/");
  const body = bodyOf(page), blocks = body.locator("p");
  await body.click();
  await page.keyboard.type("하나");
  await page.keyboard.press("Enter");
  await page.keyboard.type("둘");
  const handle = page.getByRole("button", { name: "Drag to move. Click for block options." }), menu = page.getByRole("menu");
  await handle.focus();
  await page.keyboard.press("Enter");
  await expect(menu).toBeVisible();
  // 메뉴가 열린 채 본문이 바뀐다. 사진 넣기나 되돌리기처럼 초점 없이 들어오는 변경이다.
  await body.evaluate(element => element.dispatchEvent(new InputEvent("beforeinput", { inputType: "historyUndo", bubbles: true, cancelable: true })));
  await expect(blocks).not.toHaveText(["하나", "둘"]);
  await expect(menu).toHaveCount(0);
  await expect(body).toBeFocused();
  await handle.focus();
  await page.keyboard.press("Enter");
  await expect(menu).toBeVisible();
  await page.getByRole("textbox", { name: "Add title" }).focus();
  await expect(menu).toHaveCount(0);
});

const blockHandle = (page: Page) => page.getByRole("button", { name: "Drag to move. Click for block options." });
/** 글자를 누르고, 편집기가 그 자리를 읽은 뒤 키보드로 블록 메뉴를 연다. */
async function openMenuAt(page: Page, text: string) {
  await bodyOf(page).locator("p, h2").filter({ hasText: text }).last().click();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await blockHandle(page).focus();
  await page.keyboard.press("Enter");
  return page.getByRole("menu");
}

test("the block menu describes and converts the first paragraph, however it is opened", async ({ page }) => {
  await page.goto("/");
  const body = bodyOf(page);
  await body.click();
  await paste(page, { "text/plain": "", "text/html": "<blockquote><h2>first</h2><p>second</p><ul><li>item</li><li>next</li></ul></blockquote><p>after</p>" });
  // 커서가 둘째 문단이나 인용 안의 목록에 있어도 대상은 첫 문단이다. 고르지 않은 항목은 인용에 남는다.
  let menu = await openMenuAt(page, "item");
  await expect(menu.getByRole("menuitem", { name: "Heading 2" })).toHaveAttribute("aria-pressed", "true");
  await menu.getByRole("menuitem", { name: "Heading 3" }).press("Enter");
  await expect(body.locator("blockquote h3")).toHaveText("first");
  await expect(body.locator("blockquote li")).toHaveText(["item", "next"]);
  await body.locator("blockquote").hover();
  await blockHandle(page).click();
  menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem", { name: "Heading 3" })).toHaveAttribute("aria-pressed", "true");
  await menu.getByRole("menuitem", { name: "Heading 2" }).click();
  await expect(body.locator("blockquote h2")).toHaveText("first");
  await expect(body.locator("blockquote > p")).toHaveText("second");
});

test("the block menu converts beside a table and offers nothing where the first paragraph cannot change", async ({ page }) => {
  await page.goto("/");
  const body = bodyOf(page), table = "<table><tbody><tr><td>cell</td><td>other</td></tr></tbody></table>", box = body.locator(".wb-text-box");
  await body.click();
  await paste(page, { "text/plain": "", "text/html": `<p>top</p><div data-wb-text-box=""><p>first</p>${table}</div>` });
  let menu = await openMenuAt(page, "cell");
  await menu.getByRole("menuitem", { name: "Heading 2" }).press("Enter");
  await expect(box.locator("h2")).toHaveText("first");
  await expect(box.locator("table td")).toHaveText(["cell", "other"]);
  for (const [html, text] of [[`<div data-wb-text-box="">${table}<p>last</p></div>`, "cell"], ['<div data-wb-text-box=""><hr><p>last</p></div>', "last"],
    ["<blockquote><ul><li>item</li><li>next</li></ul></blockquote>", "item"]]) {
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("ControlOrMeta+a");
    await paste(page, { "text/plain": "", "text/html": `<p>top</p>${html}` });
    menu = await openMenuAt(page, text);
    await expect(menu.getByRole("menuitem", { name: "Duplicate" })).toBeEnabled();
    await expect(menu.getByRole("group", { name: "Turn into" })).toHaveCount(0);
    await page.keyboard.press("Escape");
  }
});

test("starting a drag closes the block menu and leaves other paragraphs alone", async ({ page }) => {
  await page.goto("/");
  const body = bodyOf(page);
  await body.click();
  await paste(page, { "text/plain": "", "text/html": '<blockquote><p>first</p><p><a href="https://example.com/">linked</a></p></blockquote>' });
  const menu = await openMenuAt(page, "linked"), handle = blockHandle(page);
  await expect(menu).toBeVisible();
  await handle.hover();
  await page.mouse.down();
  await page.mouse.move(5, 5, { steps: 5 });
  await expect(menu).toHaveCount(0);
  await page.mouse.up();
  await expect(menu).toHaveCount(0);
  await body.locator("blockquote").hover();
  await handle.click();
  await menu.getByRole("menuitem", { name: "Code", exact: true }).click();
  await expect(body.locator("blockquote pre")).toHaveText("first");
  await expect(body.locator('blockquote a[href="https://example.com/"]')).toHaveText("linked");
});

test("closing the block menu without a command brings the selection back", async ({ page }) => {
  await page.goto("/");
  const body = bodyOf(page), handle = blockHandle(page), menu = page.getByRole("menu");
  const selected = () => page.evaluate(() => getSelection()!.toString());
  await body.click();
  await paste(page, { "text/plain": "", "text/html": "<p>one</p><p>two</p><p>three</p>" });
  await body.getByText("three").click();
  // 아래에서 위로 골라, 방향까지 돌아오는지 본다.
  await page.keyboard.press("Shift+ArrowUp");
  await page.keyboard.press("Shift+ArrowUp");
  await expect.poll(selected).toContain("two");
  const before = await selected();
  await handle.focus();
  await page.keyboard.press("Enter");
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(body).toBeFocused();
  await expect.poll(selected).toBe(before);
  // 같은 손잡이를 다시 눌러 닫아도 같다.
  await body.getByText("two").hover();
  await handle.click();
  await expect(menu).toBeVisible();
  await handle.click();
  await expect(menu).toHaveCount(0);
  await expect.poll(selected).toBe(before);
  await page.keyboard.press("Shift+ArrowDown");
  await expect.poll(async () => (await selected()).length).toBeLessThan(before.length);
});

test("closing the block menu without a command keeps bold turned on for the next letters", async ({ page }) => {
  await page.goto("/");
  const body = bodyOf(page), menu = page.getByRole("menu");
  await body.click();
  await page.keyboard.type("plain");
  await page.keyboard.press("ControlOrMeta+b");
  await blockHandle(page).focus();
  await page.keyboard.press("Enter");
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.type("bold");
  await expect(body.locator("strong")).toHaveText("bold");
});

const bodyShape = (page: Page) => bodyOf(page).evaluate(body => Array.from(body.children, node => `${node.tagName} ${node.textContent}`));
async function importContent(page: Page, content: ContentNode[]) {
  const draft = newDraft("en");
  draft.document.content = { type: "doc", content };
  await page.locator('input[accept=".zip,application/zip"]').setInputFiles({ name: "document.zip", mimeType: "application/zip",
    buffer: Buffer.from(await (await exportBackup(draft)).arrayBuffer()) });
  await expect(page.getByText("Backup restored as a new document.")).toBeVisible();
}

for (const command of ["Duplicate", "Delete", "Move block down", "Heading 2"]) for (const all of [false, true])
  test(`typing after ${command} from the block menu keeps the ${all ? "whole selected document" : "selected paragraphs"}`, async ({ page }) => {
    await page.goto("/");
    const body = bodyOf(page);
    await body.click();
    await paste(page, { "text/plain": "", "text/html": "<p>one</p><p>two</p><p>three</p>" });
    const before = await bodyShape(page);
    // 셋째 문단에서 위로 골라 첫 문단이 대상이 되게 한다.
    await body.getByText("three").click();
    if (all) await page.keyboard.press("ControlOrMeta+a");
    else for (let i = 0; i < 2; i++) await page.keyboard.press("Shift+ArrowUp");
    await expect.poll(() => page.evaluate(() => getSelection()!.toString())).toContain("two");
    await blockHandle(page).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("menuitem", { name: command, exact: true }).press("Enter");
    await expect.poll(() => bodyShape(page)).not.toEqual(before);
    const after = await bodyShape(page);
    await page.keyboard.type("X");
    await expect(body).toContainText("X");
    expect((await bodyShape(page)).map(text => text.replace("X", ""))).toEqual(after);
  });

for (const command of ["Duplicate", "Delete"]) for (const kind of ["divider", "photo"])
  test(`${command} on a ${kind} leaves other text alone and is undone in one step`, async ({ page }) => {
    await page.goto("/");
    const body = bodyOf(page), block = body.locator(kind === "photo" ? ".wb-media" : "hr");
    // 되돌리기는 0.5초 안에 이어진 일을 한 번으로 묶는다. 명령만 따로 되돌리게 띄운다.
    const separate = () => page.waitForTimeout(600);
    await body.click();
    await page.keyboard.type("above");
    if (kind === "photo") await page.locator('input[type=file][accept="image/png,image/jpeg"]').setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: Buffer.from(syntheticPng) });
    else await paste(page, { "text/plain": "", "text/html": "<hr><p>below</p>" });
    await expect(block).toHaveCount(1);
    // 다른 글까지 모두 고른 채 이 블록의 메뉴를 마우스로 연다.
    await body.getByText("above").click();
    await page.keyboard.press("ControlOrMeta+a");
    await expect.poll(() => page.evaluate(() => getSelection()!.toString())).toContain("above");
    await separate();
    const before = await bodyShape(page);
    await block.hover();
    await blockHandle(page).click();
    await page.getByRole("menuitem", { name: command, exact: true }).press("Enter");
    await expect(block).toHaveCount(command === "Delete" ? 0 : 2);
    const after = await bodyShape(page);
    await separate();
    await page.keyboard.type("X");
    await expect(body).toContainText("X");
    expect((await bodyShape(page)).map(text => text.replace("X", ""))).toEqual(after);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => bodyShape(page)).toEqual(after);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => bodyShape(page)).toEqual(before);
  });

for (const [name, last] of Object.entries<ContentNode>({
  heading: { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "end" }] },
  quote: { type: "blockquote", content: [{ type: "paragraph", content: [{ type: "text", text: "end" }] }] },
  divider: { type: "horizontalRule" },
})) test(`looking at the block menu does not change an imported document that ends with a ${name}`, async ({ page }) => {
  await page.goto("/");
  await importContent(page, [{ type: "paragraph", content: [{ type: "text", text: "start" }] }, last]);
  await expect(page.getByRole("status").last()).toHaveText("Saved locally");
  await reloadAfterFonts(page);
  await expect(bodyOf(page)).toContainText("start");
  const menu = page.getByRole("menu"), before = await bodyShape(page);
  expect(before).toHaveLength(2);
  for (const leave of ["Escape", "Shift+Tab"]) {
    await blockHandle(page).focus();
    await page.keyboard.press("Enter");
    await expect(menu).toBeVisible();
    expect(await bodyShape(page)).toEqual(before);
    if (leave === "Escape") await page.keyboard.press("Escape");
    else await page.getByRole("textbox", { name: "Add title" }).focus();
    await expect(menu).toHaveCount(0);
    expect(await bodyShape(page)).toEqual(before);
  }
  // 본문에 들어간 적 없는 글에서 바꿔도 실행 취소 한 번이면 처음 글자로 돌아온다.
  await blockHandle(page).focus();
  await page.keyboard.press("Enter");
  await menu.getByRole("menuitem", { name: "Heading 3" }).press("Enter");
  await expect(bodyOf(page).locator("h3")).toHaveText("start");
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(async () => (await bodyShape(page)).slice(0, 2)).toEqual(before);
});

test("converting the paragraph with the caret keeps the caret and the bold turned on there", async ({ page }) => {
  await page.goto("/");
  const body = bodyOf(page), menu = page.getByRole("menu");
  await body.click();
  await page.keyboard.type("plain");
  await page.keyboard.press("ControlOrMeta+b");
  for (const command of ["Heading 2", "Heading 2"]) {
    await blockHandle(page).focus();
    await page.keyboard.press("Enter");
    await menu.getByRole("menuitem", { name: command }).press("Enter");
    await expect(menu).toHaveCount(0);
  }
  await page.keyboard.type("bold");
  await expect(body.locator("h2")).toHaveText("plainbold");
  await expect(body.locator("h2 strong")).toHaveText("bold");
});

const nested = '<blockquote><p>above</p><ul><li>one</li><li><a href="https://example.com/">two</a></li><li>three</li></ul><p>below</p></blockquote>';
for (const how of ["toolbar", "menu", "shortcut"]) test(`converting a list item in a quote from the ${how} leaves its neighbors in the quote`, async ({ page }) => {
  await page.goto("/");
  const body = bodyOf(page), item = body.locator("li").filter({ hasText: "one" });
  await body.click();
  await paste(page, { "text/plain": "", "text/html": nested });
  await item.click(how === "menu" ? { button: "right" } : undefined);
  // 누른 자리를 편집기가 읽은 뒤에 바꾼다.
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  if (how === "toolbar") await page.getByRole("combobox", { name: "Paragraph style" }).first().selectOption("h2");
  else if (how === "menu") await page.getByRole("menuitem", { name: "Heading 2" }).click();
  else await page.keyboard.press("ControlOrMeta+Alt+2");
  // 바꾼 항목은 인용 안의 제목이 되고, 나머지는 자리와 링크가 그대로다.
  await expect(body.locator("blockquote")).toHaveCount(1);
  await expect(body.locator("blockquote > h2")).toHaveText("one");
  await expect(body.locator("blockquote > ul > li")).toHaveText(["two", "three"]);
  await expect(body.locator('blockquote > ul a[href="https://example.com/"]')).toHaveText("two");
  await expect(body.locator("blockquote > p")).toHaveText(["above", "below"]);
});

test("turning a list item in a quote into a paragraph takes out only that item", async ({ page }) => {
  await page.goto("/");
  const body = bodyOf(page);
  await body.click();
  await paste(page, { "text/plain": "", "text/html": `<p>top</p>${nested}` });
  // 되돌리기는 0.5초 안에 이어진 일을 한 번으로 묶는다. 붙여넣기와 떨어뜨린다.
  await page.waitForTimeout(600);
  await body.locator("li").filter({ hasText: "two" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Paragraph", exact: true }).click();
  await expect(body.locator("> p").filter({ hasText: "two" })).toHaveCount(1);
  await expect(body.locator("blockquote > ul > li")).toHaveText(["one", "three"]);
  await expect(body.locator("blockquote > p")).toHaveText(["above", "below"]);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(body.locator("blockquote > ul > li")).toHaveText(["one", "two", "three"]);
});

test("a table cell stays a paragraph and its table stays in the text box", async ({ page }) => {
  await page.goto("/");
  const body = bodyOf(page), cell = body.locator("td").first(), style = page.getByRole("combobox", { name: "Paragraph style" }).first();
  await body.click();
  await paste(page, { "text/plain": "", "text/html": '<p>top</p><div data-wb-text-box=""><p>first</p><table><tbody><tr><td>cell</td><td>other</td></tr></tbody></table></div>' });
  await cell.click();
  await expect(style).toBeDisabled();
  await expect(page.getByRole("button", { name: "Bulleted list" }).first()).toBeDisabled();
  await page.keyboard.press("ControlOrMeta+Alt+2");
  await page.keyboard.press("ControlOrMeta+Shift+8");
  await cell.click({ button: "right" });
  const group = page.getByRole("menu").getByRole("group", { name: "Turn into" });
  for (const name of ["Heading 2", "Code", "Quote"]) await expect(group.getByRole("menuitem", { name, exact: true })).toBeDisabled();
  await group.getByRole("menuitem", { name: "Paragraph", exact: true }).click();
  await expect(body.locator(".wb-text-box td")).toHaveText(["cell", "other"]);
  await expect(body.locator(".wb-text-box > p")).toHaveText("first");
  await body.locator(".wb-text-box > p").click();
  await expect(style).toBeEnabled();
});

test("the unused block handle stays out of sight until the keyboard reaches it", async ({ page }) => {
  await page.goto("/");
  const handle = page.locator(".block-handle");
  await expect(handle).toHaveCSS("opacity", "0");
  await handle.getByRole("button").focus();
  await expect(handle).toHaveCSS("opacity", "1");
});

test("markdown paste converts markdown but keeps community plain text", async ({ page }) => {
  await page.goto("/");
  const body = bodyOf(page);
  await body.click();
  await paste(page, { "text/plain": "#해시태그 오늘\n1. 첫째 줄" });
  await expect(body.locator("h1, ol")).toHaveCount(0);
  await expect(body).toContainText("#해시태그 오늘");
  await page.keyboard.press("Enter");
  await paste(page, { "text/plain": "## 공략 정리\n\n**핵심**만 적는다.\n\n| 이름 | 값 |\n|---|---|\n| 공격력 | 120 |" });
  await expect(body.locator("h2")).toHaveText("공략 정리");
  await expect(body.locator("strong")).toHaveText("핵심");
  await expect(body.locator("table th")).toHaveText(["이름", "값"]);
  await paste(page, { "text/plain": "**굵게**", "text/html": "<p>웹에서 복사한 글</p>" });
  await expect(body).toContainText("웹에서 복사한 글");
});

test("contents list headings, jump to them and explain the empty state", async ({ page }) => {
  await page.goto("/");
  const body = bodyOf(page);
  await page.getByRole("button", { name: "Contents" }).click();
  const outline = page.getByRole("navigation", { name: "Contents" });
  await expect(outline).toContainText("Headings 1–3 appear here.");
  await body.click();
  await page.keyboard.type("# 첫 장");
  await page.keyboard.press("Enter");
  for (let i = 0; i < 30; i++) { await page.keyboard.type(`본문 ${i}`); await page.keyboard.press("Enter"); }
  await page.keyboard.type("## 둘째 절");
  await page.keyboard.press("Enter");
  await page.keyboard.type("### 셋째 항");
  await expect(outline.getByRole("button")).toHaveText(["첫 장", "둘째 절", "셋째 항"]);
  await expect(outline.locator('li[data-level="3"]')).toHaveCount(1);
  await outline.getByRole("button", { name: "첫 장" }).click();
  await expect(outline.getByRole("button", { name: "첫 장" })).toHaveAttribute("aria-current", "location");
  await expect(body.locator("h1")).toBeInViewport();
});

test("find and replace all is undone in one step", async ({ page }) => {
  await page.goto("/");
  const body = bodyOf(page);
  await body.click();
  await page.keyboard.type("사과와 사과, 그리고 사과");
  await page.keyboard.press("ControlOrMeta+f");
  const find = page.getByRole("search", { name: "Find" });
  const query = find.getByRole("textbox", { name: "Find" });
  const replacement = find.getByRole("textbox", { name: "Replace with" });
  await query.fill("사과");
  await expect(find.getByRole("status")).toHaveText("1 of 3");
  await query.press("Enter");
  await expect(find.getByRole("status")).toHaveText("2 of 3");
  await expect(body.locator(".find-current")).toHaveCount(1);
  await query.press("Shift+Enter");
  await query.press("Shift+Enter");
  await expect(find.getByRole("status")).toHaveText("3 of 3");
  await expect(body.locator(".find-match").nth(2)).toHaveClass(/find-current/);
  await query.press("Enter");
  await expect(find.getByRole("status")).toHaveText("1 of 3");
  await replacement.fill("풋사과");
  await find.getByRole("button", { name: "Replace", exact: true }).click();
  await expect(find.getByRole("status")).toHaveText("2 of 3");
  await expect(body.locator(".find-current")).toHaveCount(1);
  await body.press("ControlOrMeta+z");
  await expect(body).toHaveText("사과와 사과, 그리고 사과");
  await replacement.fill("배");
  await find.getByRole("button", { name: "Replace all" }).click();
  await expect(body).toHaveText("배와 배, 그리고 배");
  await body.press("ControlOrMeta+z");
  await expect(body).toHaveText("사과와 사과, 그리고 사과");
  await find.getByRole("textbox", { name: "Find" }).press("Escape");
  await expect(find).toHaveCount(0);
});

for (const locale of ["ko", "en"] as const)
  for (const width of [390, 1440])
    test(`new menus stay on screen at ${width}px (${locale})`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.goto("/");
      if (locale === "ko") await page.getByRole("combobox", { name: "Interface language" }).selectOption("ko");
      if (width === 390) await page.getByRole("button", { name: locale === "ko" ? "설정 닫기" : "Close Settings" }).click();
      const body = page.getByRole("textbox", { name: locale === "ko" ? "본문" : "Document body" });
      await body.click();
      await page.keyboard.type("오른쪽 끝의 글자를 선택합니다 Select the last words");
      await expect(page.getByRole("status").last()).toHaveText(locale === "ko" ? "브라우저에 저장됨" : "Saved locally");
      await page.keyboard.press("Shift+ArrowLeft");
      await page.keyboard.press("Shift+ArrowLeft");
      await expectInside(page.locator(".selection-menu"), width);
      await page.keyboard.press("ArrowRight");
      await expect(page.locator(".selection-menu")).toBeHidden();
      const box = (await body.locator("p").boundingBox())!;
      await page.mouse.click(box.x + box.width - 4, box.y + 4, { button: "right" });
      const menu = page.locator(".edit-menu");
      await expectInside(menu, width);
      const menuBox = (await menu.boundingBox())!;
      expect(menuBox.y + menuBox.height).toBeLessThanOrEqual(844 + 0.5);
      await page.keyboard.press("Escape");
      await page.keyboard.press("ControlOrMeta+f");
      await expectInside(page.locator(".find-bar"), width);
      await page.keyboard.press("Escape");
      await expect(body).toBeFocused();
      await body.focus();
      await page.keyboard.press("ControlOrMeta+a");
      await page.keyboard.press("Backspace");
      await page.keyboard.press("/");
      await expectInside(page.locator(".inserter"), width);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: `test-results/wonboard-editor-blocks-${locale}-${width}.png` });
    });

test("copied text box and table keep their color and cells when pasted back", async ({ page }) => {
  await page.goto("/");
  const body = bodyOf(page);
  await body.click();
  await paste(page, { "text/html":
    '<div data-wb-text-box="" style="background-color:#e8f3ff;border:2px solid #88aadd;border-radius:8px;padding:20px"><p>공지</p></div>' +
    '<table><tbody><tr><th colspan="2" style="background-color:#f2f4f7">이름</th></tr><tr><td>공격력</td><td style="text-align:right">120</td></tr></tbody></table>' });
  await expect(body.locator(".wb-text-box")).toHaveCSS("background-color", "rgb(232, 243, 255)");
  await expect(body.locator(".wb-text-box")).toHaveCSS("border-top-width", "2px");
  await expect(body.locator("table td")).toHaveText(["공격력", "120"]);
  await expect(body.locator("table [colspan]:not([colspan='1'])")).toHaveCount(0);
  await expect(page.getByRole("status").last()).toHaveText("Saved locally");
  await page.reload();
  await expect(bodyOf(page).locator(".wb-text-box")).toHaveCSS("background-color", "rgb(232, 243, 255)");
});

test("replace moves on even when the replacement still matches", async ({ page }) => {
  await page.goto("/");
  const body = bodyOf(page);
  await body.click();
  await page.keyboard.type("cat cat cat");
  await page.keyboard.press("ControlOrMeta+f");
  const find = page.getByRole("search", { name: "Find" });
  await find.getByRole("textbox", { name: "Find" }).fill("cat");
  await find.getByRole("textbox", { name: "Replace with" }).fill("cats");
  for (let i = 0; i < 3; i++) await find.getByRole("button", { name: "Replace", exact: true }).click();
  await expect(body).toHaveText("cats cats cats");
});

test("slash menu in a table cell offers only blocks a cell can hold and keeps the typed text", async ({ page }) => {
  await page.goto("/");
  const body = bodyOf(page);
  await body.click();
  await page.keyboard.press("/");
  await page.keyboard.insertText("table");
  await page.keyboard.press("Enter");
  await expect(body.locator("table")).toHaveCount(1);
  await page.keyboard.press("/");
  const inserter = page.getByRole("dialog", { name: "Block Inserter" });
  await expect(inserter.getByRole("option")).toHaveText(["Paragraph"]);
  await page.keyboard.insertText("heading");
  await expect(inserter).toContainText("No matching blocks");
  await page.keyboard.press("Enter");
  await expect(body.locator("table th").first()).toContainText("/heading");
  await expect(body.locator("table h2")).toHaveCount(0);
});

test("block menu converts a list into a heading", async ({ page }) => {
  await page.goto("/");
  const body = bodyOf(page);
  await body.click();
  await page.keyboard.type("- 목록 항목");
  await expect(body.locator("ul li")).toHaveCount(1);
  await body.locator("ul").hover();
  await page.getByRole("button", { name: "Drag to move. Click for block options." }).click();
  await page.getByRole("menu").getByRole("menuitem", { name: "Heading 2" }).click();
  await expect(body.locator("h2")).toHaveText("목록 항목");
});

test("a slash photo command keeps its text and format until the photo is in place", async ({ page }) => {
  await page.goto("/");
  const body = bodyOf(page), command = body.locator("strong");
  await body.click();
  await page.keyboard.type("앞 문단");
  await page.keyboard.press("Enter");
  await page.keyboard.press("ControlOrMeta+b");
  await page.keyboard.press("/");
  await page.keyboard.insertText("image");
  await expect(command).toHaveText("/image");
  const choose = async (name: string, buffer: Buffer) => {
    const chooser = page.waitForEvent("filechooser");
    await page.keyboard.press("Enter");
    await (await chooser).setFiles({ name, mimeType: "image/png", buffer });
  };
  await choose("broken.png", syntheticPng.subarray(0, 24));
  await expect(page.getByRole("status").filter({ hasText: "Use a valid, static PNG or JPEG" })).toBeVisible();
  await expect(command).toHaveText("/image");
  // 다시 클릭하지 않아도 이어서 칠 수 있다. 글자를 지웠다 다시 쳐서 메뉴를 연다.
  await expect(body).toHaveAttribute("contenteditable", "true");
  for (let i = 0; i < 6; i++) await page.keyboard.press("Backspace");
  await page.keyboard.press("/");
  await page.keyboard.insertText("image");
  // 되돌리기는 0.5초 안에 이어진 입력을 한 번으로 묶는다. 파일을 고르는 동안만큼 띄운다.
  await page.waitForTimeout(600);
  await choose("photo.png", Buffer.from(syntheticPng));
  await expect(body.locator(".wb-media img")).toHaveCount(1);
  await expect(body).not.toContainText("/image");
  await expect(body.locator("p").first()).toHaveText("앞 문단");
  await expect(body).toHaveAttribute("contenteditable", "true");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(body.locator(".wb-media img")).toHaveCount(0);
  await expect(body).toContainText("/image");
});
