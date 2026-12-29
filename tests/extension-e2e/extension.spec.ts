import { expect, type Page } from "@playwright/test";
import { test, openEditor } from "./fixture";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { unzipSync } from "../../packages/document/node_modules/fflate/esm/index.mjs";

// 확장은 압축 해제한 dist-extension/chrome을 띄운다. 크롬 정식판은 137부터 --load-extension을
// 막으므로 Playwright가 받은 Chromium(새 headless 포함)을 쓴다.
const root = resolve("dist-extension");

test("built manifests keep each browser's surface and no page access", () => {
  const read = (target: string) => JSON.parse(readFileSync(resolve(root, target, "manifest.json"), "utf8"));
  const chrome = read("chrome"), whale = read("whale"), safari = read("safari");
  expect(chrome.side_panel?.default_path).toBeTruthy();
  expect(chrome.permissions).toContain("sidePanel");
  expect(whale.sidebar_action?.default_page).toBeTruthy();
  expect(whale).not.toHaveProperty("action");
  expect(safari.action).toBeTruthy();
  for (const manifest of [chrome, whale, safari]) {
    expect(manifest.manifest_version).toBe(3);
    expect(manifest).not.toHaveProperty("host_permissions");
    expect(manifest).not.toHaveProperty("content_scripts");
    // eval 허용은 PDF 글꼴 샌드박스 페이지의 정책에만 둔다. 확장 페이지 정책은 기본값 그대로다.
    expect(Object.keys(manifest.content_security_policy ?? {})).toEqual(manifest === safari ? [] : ["sandbox"]);
    for (const permission of manifest.permissions) expect(["unlimitedStorage", "sidePanel"]).toContain(permission);
  }
  for (const target of ["chrome", "whale", "safari"])
    expect(existsSync(resolve(root, `wonboard-${target}-${JSON.parse(readFileSync("package.json", "utf8")).version}.zip`))).toBe(true);
});

test("writing with a photo survives reload, spelling runs, and nothing leaves the extension", async ({ extension: { context, id } }, testInfo) => {
  const page = await openEditor(context, id);
  await expect(page.getByRole("button", { name: "Log out" })).toHaveCount(0);
  await expect(page.locator(".app-bar .local-mode")).toHaveText("Saved in this browser");
  await page.getByRole("textbox", { name: "Add title" }).fill("확장에서 쓴 글");
  const body = page.getByRole("textbox", { name: "Document body", exact: true });
  await body.click();
  await body.pressSequentially("We can built it. ");
  const png = await page.screenshot({ clip: { x: 0, y: 0, width: 320, height: 160 } });
  await page.locator('input[type=file][accept="image/png,image/jpeg"]').setInputFiles({ name: "사진.png", mimeType: "image/png", buffer: png });
  await expect(page.locator(".tiptap .wb-media img")).toHaveCount(1);
  await expect(page.getByRole("status").last()).toHaveText("Saved locally");

  await page.reload();
  await expect(page.getByRole("textbox", { name: "Add title" })).toHaveValue("확장에서 쓴 글");
  await expect(body).toContainText("We can built it.");
  const image = page.locator(".tiptap .wb-media img");
  await expect(image).toHaveCount(1);
  await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth)).toBeGreaterThan(0);

  await page.getByRole("toolbar", { name: "Writing tools", exact: true }).getByRole("button", { name: "Check spelling", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Check spelling" });
  await expect(dialog.getByRole("status").filter({ hasText: /^Checking…$/ })).toHaveCount(0, { timeout: 30000 });
  await expect(dialog).toContainText("Grammar suggestion: can built");
  await expect(dialog.getByRole("button", { name: "can build", exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("extension-spelling.png") });
  await dialog.getByRole("button", { name: "Close", exact: true }).click();

  await page.getByRole("button", { name: "Share", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "The extension does not upload writing anywhere" })).toBeVisible();
});

async function writeWithPhoto(page: Page, title: string) {
  await page.getByRole("textbox", { name: "Add title" }).fill(title);
  await page.getByRole("textbox", { name: "Document body", exact: true }).fill("한글 문장이 PDF에 들어갑니다.");
  const png = await page.screenshot({ clip: { x: 0, y: 0, width: 200, height: 120 } });
  await page.locator('input[type=file][accept="image/png,image/jpeg"]').setInputFiles({ name: "사진.png", mimeType: "image/png", buffer: png });
  await expect(page.locator(".tiptap .wb-media img")).toHaveCount(1);
  await expect(page.getByRole("status").last()).toHaveText("Saved locally");
}

test("Save to PC downloads a ZIP backup inside the extension", async ({ extension: { context, id } }) => {
  const page = await openEditor(context, id);
  await writeWithPhoto(page, "확장 백업");
  await page.getByRole("button", { name: "Save to PC", exact: true }).click();
  const zipDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download backup (.zip)", exact: true }).click();
  const zipFile = await zipDownload;
  expect(zipFile.suggestedFilename()).toMatch(/\.zip$/);
  const entries = unzipSync(new Uint8Array(readFileSync((await zipFile.path())!)));
  expect(Object.keys(entries)).toContain("document.json");
  expect(Object.keys(entries).filter(name => name.startsWith("media/"))).toHaveLength(1);
});

// PDF 글꼴(WOFF2)은 확장 페이지 정책에 막히는 woff2-encoder 대신 font-sandbox.html 안에서 푼다.
test("Save to PC downloads a PDF with Korean text inside the extension", async ({ extension: { context, id } }) => {
  const page = await openEditor(context, id);
  await writeWithPhoto(page, "확장 PDF");
  await page.getByRole("button", { name: "Save to PC", exact: true }).click();
  const pdfDownload = page.waitForEvent("download", { timeout: 30000 });
  await page.getByRole("button", { name: "Save as PDF", exact: true }).click();
  const pdfFile = await pdfDownload;
  expect(pdfFile.suggestedFilename().normalize("NFC")).toBe("확장 PDF.pdf");
  const pdf = await getDocument({ data: new Uint8Array(readFileSync((await pdfFile.path())!)), useSystemFonts: false }).promise;
  const text = (await (await pdf.getPage(1)).getTextContent()).items.map(item => "str" in item ? item.str : "").join("");
  expect(text).toContain("한글 문장이 PDF에 들어갑니다.");
});

test("side panel width offers a wide tab and keeps the format bar and photo width usable", async ({ extension: { context, id } }, testInfo) => {
  const page = await openEditor(context, id, "?view=panel", 400);
  const png = await page.screenshot({ clip: { x: 0, y: 0, width: 320, height: 200 } });
  await page.locator('input[type=file][accept="image/png,image/jpeg"]').setInputFiles({ name: "사진.png", mimeType: "image/png", buffer: png });
  const image = page.locator(".tiptap .wb-media img");
  await expect(image).toHaveCount(1);
  // 좁은 화면에서 설정 패널은 본문 위에 겹쳐 뜬다. 확장판은 닫힌 채 시작하고, 사진을 고른 뒤 열어 폭을 바꾼다.
  const settings = page.getByRole("button", { name: "Settings", exact: true });
  await expect(settings).toHaveAttribute("aria-pressed", "false");
  await image.click();
  await page.screenshot({ path: testInfo.outputPath("side-panel-400-photo-selected.png") });
  const width = page.getByLabel("Width (px)");
  if (!(await width.isVisible())) await settings.click();
  await width.fill("240");
  await page.screenshot({ path: testInfo.outputPath("side-panel-400-photo-settings.png") });
  await settings.click();
  await expect.poll(() => page.locator(".wb-media figure").evaluate(element => element.style.width)).toBe("240px");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(400);
  await page.screenshot({ path: testInfo.outputPath("side-panel-400.png") });

  // 예전 글을 고른 채 넓게 열면 새 탭도 그 글을 연다(가장 최근 글로 바뀌지 않는다).
  const title = page.getByRole("textbox", { name: "Add title" });
  await title.fill("넓게 열 글");
  await expect(page.getByRole("status").last()).toHaveText("Saved locally");
  await page.getByRole("button", { name: "New document", exact: true }).first().click();
  await title.fill("나중에 쓴 글");
  await expect(page.getByRole("status").last()).toHaveText("Saved locally");
  await page.getByRole("button", { name: "Documents", exact: true }).first().click();
  await page.locator(".document-list>button").filter({ hasText: "넓게 열 글" }).click();
  await expect(title).toHaveValue("넓게 열 글");
  const wide = page.getByRole("button", { name: "Open in a tab", exact: true });
  await expect(wide).toBeVisible();
  const opened = context.waitForEvent("page");
  await wide.click();
  const tab = await opened;
  await tab.waitForLoadState();
  expect(new URL(tab.url()).pathname).toBe("/index.html");
  await expect(tab.getByRole("textbox", { name: "Add title" })).toHaveValue("넓게 열 글");
  await expect(tab.getByRole("button", { name: "Open in a tab", exact: true })).toHaveCount(0);
  await tab.close();

  // 아직 저장하지 않은 빈 새 글을 넓게 열면 다른 글이 아니라 빈 새 글이 열린다.
  await page.getByRole("button", { name: "New document", exact: true }).first().click();
  await expect(title).toHaveValue("");
  const openedBlank = context.waitForEvent("page");
  await wide.click();
  const blank = await openedBlank;
  await expect(blank.getByRole("textbox", { name: "Add title" })).toHaveValue("", { timeout: 20000 });
  await expect(blank.getByRole("textbox", { name: "Document body", exact: true })).toHaveText("");
});

test("a dropped photo goes into the post and another file into the file library, without replacing the extension page", async ({ extension: { context, id } }) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${id}/index.html`);
  await page.getByRole("textbox", { name: "Add title" }).fill("끌어 놓은 사진");
  const prevented = await page.evaluate(async () => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 40, height: 30 });
    canvas.getContext("2d")!.fillRect(0, 0, 40, 30);
    const blob = await new Promise<Blob>(resolve => canvas.toBlob(value => resolve(value!), "image/png"));
    const data = new DataTransfer();
    data.items.add(new File([blob], "dropped.png", { type: "image/png" }));
    data.items.add(new File(["메모 내용"], "memo.txt", { type: "text/plain" }));
    const title = document.querySelector<HTMLElement>("[aria-label='Add title']")!;
    const drop = new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true });
    title.dispatchEvent(new DragEvent("dragover", { dataTransfer: data, bubbles: true, cancelable: true }));
    title.dispatchEvent(drop);
    return drop.defaultPrevented;
  });
  expect(prevented).toBe(true);
  await expect(page).toHaveURL(`chrome-extension://${id}/index.html`);
  await expect(page.getByRole("textbox", { name: "Document body", exact: true }).locator("img")).toHaveCount(1);
  await expect(page.getByRole("status").filter({ hasText: "Files added to the file library: 1." })).toBeVisible();
  await page.getByRole("button", { name: "Open file library", exact: true }).click();
  await expect(page.getByRole("dialog").getByText("memo.txt")).toBeVisible();
});

test("post settings describe extension storage and copying to a board", async ({ extension: { context, id } }) => {
  const page = await openEditor(context, id);
  await page.getByRole("tab", { name: "Post", exact: true }).click();
  const post = page.getByRole("complementary", { name: "Settings" });
  await expect(post).toContainText("Removing the extension also deletes its writing");
  await expect(post).toContainText("copy the text and photos in order");
  await expect(post).not.toContainText("image store");
});

test("photo width feedback fits the 320px panel in both languages", async ({ extension: { context, id } }, info) => {
  const page = await openEditor(context, id, "?view=panel", 320);
  const buffer = await page.screenshot({ clip: { x: 0, y: 0, width: 320, height: 160 } });
  await page.locator('input[type=file][accept="image/png,image/jpeg"]').setInputFiles({ name: "photo.png", mimeType: "image/png", buffer });
  await page.locator(".tiptap .wb-media img").click();
  const width = page.getByLabel("Width (px)");
  if (!(await width.isVisible())) await page.getByRole("button", { name: "Settings", exact: true }).click();
  await width.selectText();
  await width.pressSequentially("20");
  await width.blur();
  const alert = page.locator(".image-controls").getByRole("alert");
  for (const locale of ["en", "ko"]) {
    await page.locator(".app-bar").getByRole("combobox").selectOption(locale);
    await expect(alert).toHaveText(locale === "ko" ? "40~8000 사이의 정수를 입력하세요." : "Enter a whole number from 40 to 8000.");
    await page.evaluate(() => document.fonts.ready);
    await expect(alert).toBeInViewport({ ratio: 1 });
    expect(await alert.evaluate(el => el.scrollWidth <= el.clientWidth && el.clientHeight <= parseFloat(getComputedStyle(el).lineHeight))).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await page.screenshot({ path: info.outputPath(`width-320-${locale}.png`) });
  }
});
