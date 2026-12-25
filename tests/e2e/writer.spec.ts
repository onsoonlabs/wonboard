import { test, expect } from "./fixtures";
import { newDraft } from "@wonboard/document";

test("title input stops at the document limit and remains saveable and restorable", async ({ page }) => {
  await page.goto("/");
  const title = page.getByRole("textbox", { name: "Add title" });
  await expect(title).toHaveAttribute("maxlength", "10000");
  const longTitle = "한글 English ".repeat(1000);
  await title.fill(longTitle);
  await expect(title).toHaveValue(longTitle.slice(0, 10000));
  await expect(page.getByRole("status").last()).toHaveText("Saved locally");
  await page.reload();
  await expect(title).toHaveValue(longTitle.slice(0, 10000));
  await page.getByRole("button", { name: "Save to PC", exact: true }).click();
  const downloaded = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download backup (.zip)", exact: true }).click();
  await page.locator('input[accept=".zip,application/zip"]').setInputFiles((await (await downloaded).path())!);
  await expect(page.getByText("Backup restored as a new document.")).toBeVisible();
  await expect(title).toHaveValue(longTitle.slice(0, 10000));
});

test("writes Korean, preserves blank paragraphs, changes UI language and restores after reload", async ({
  page,
}) => {
  await page.goto("/");
  const title = page.getByRole("textbox", { name: "Add title" });
  await title.fill("한글과 English");
  const body = page.getByRole("textbox", { name: "Document body" });
  await body.fill("첫 문단 한글");
  await body.press("Enter");
  await body.press("Enter");
  await body.press("Shift+Enter");
  await body.pressSequentially("English");
  await expect(page.getByRole("status").last()).toHaveText("Saved locally");
  const text = await body.innerText();
  await page
    .getByRole("combobox", { name: "Interface language" })
    .selectOption("ko");
  await expect(page.getByRole("textbox", { name: "문서 본문" })).toHaveText(
    /첫 문단 한글/,
  );
  await page.reload();
  await expect(page.getByRole("textbox", { name: "제목 추가" })).toHaveValue(
    "한글과 English",
  );
  expect(
    await page.getByRole("textbox", { name: "문서 본문" }).innerText(),
  ).toBe(text);
  await page.getByRole("button", { name: "미리보기", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "미리보기" })).toContainText(
    "첫 문단 한글",
  );
});

test("real image insertion, resize, caption, backup and restore into a second document", async ({
  page,
}) => {
  page.on("console", (message) => {
    if (message.type() === "warning" || message.type() === "error")
      console.log(message.text());
  });
  await page.goto("/");
  await page
    .getByRole("textbox", { name: "Add title" })
    .fill("사진 보존 테스트");
  const png = await page.screenshot({
    clip: { x: 0, y: 0, width: 320, height: 160 },
  });
  await page
    .locator('input[type=file][accept="image/png,image/jpeg"]')
    .setInputFiles({
      name: "스크린샷.png",
      mimeType: "image/png",
      buffer: png,
    });
  const image = page.locator(".tiptap .wb-media img");
  await expect(image).toHaveCount(1);
  await image.click();
  await page.getByLabel("Width (px)").fill("320");
  await page.getByLabel("Caption", { exact: true }).fill("사진 설명");
  await expect(page.getByRole("status").last()).toHaveText("Saved locally");
  await page.reload();
  await expect(page.locator(".wb-media figcaption")).toHaveText("사진 설명");
  expect(
    await page.locator(".wb-media figure").evaluate((e) => e.style.width),
  ).toBe("320px");
  await page.getByRole("button", { name: "Save to PC", exact: true }).click();
  const downloaded = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Download backup (.zip)", exact: true })
    .click();
  const archive = await downloaded;
  const path = await archive.path();
  await page
    .locator('input[type=file][accept=".zip,application/zip"]')
    .setInputFiles(path!);
  await expect(
    page.getByText("Backup restored as a new document."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).last().click();
  await page
    .getByRole("button", { name: "Documents", exact: true })
    .first()
    .click();
  await expect(page.locator(".document-list>button")).toHaveCount(2);
});

test("blocks stale tab writes, keeping the first document intact", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await page.getByRole("textbox", { name: "Add title" }).fill("initial");
  await expect(page.getByRole("status").last()).toHaveText("Saved locally");
  const other = await context.newPage();
  await other.goto("/");
  await expect(other.getByRole("textbox", { name: "Add title" })).toHaveValue(
    "initial",
  );
  await page.getByRole("textbox", { name: "Add title" }).fill("first tab");
  await expect(page.getByRole("status").last()).toHaveText("Saved locally");
  await other.getByRole("textbox", { name: "Add title" }).fill("stale tab");
  await expect(other.getByRole("alert")).toContainText("Another tab changed");
  await other.getByRole("button", { name: "New document", exact: true }).first().click();
  await other.getByRole("textbox", { name: "Add title" }).fill("다른 문서");
  await expect(other.getByRole("status").last()).toHaveText("Saved locally");
  await other.getByRole("button", { name: "Documents", exact: true }).first().click();
  await other.locator(".document-list>button").filter({ hasText: "stale tab" }).click();
  await expect(other.getByRole("alert")).toContainText("Another tab changed");
  // Switching away must keep the unsaved conflicting copy available for recovery.
  const download = other.waitForEvent("download");
  await other.locator(".unsupported").getByRole("button", { name: "Download backup (.zip)" }).click();
  expect((await download).suggestedFilename()).toMatch(/\.zip$/);
  await page.reload();
  await page.getByRole("button", { name: "Documents", exact: true }).first().click();
  await page.locator(".document-list>button").filter({ hasText: "first tab" }).click();
  await expect(page.getByRole("textbox", { name: "Add title" })).toHaveValue(
    "first tab",
  );
});

test("small viewport has no horizontal overflow and inspector can be closed", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Close Settings" }).click();
  await page
    .getByRole("textbox", { name: "Add title" })
    .fill("작은 화면의 한글 문서");
  await page
    .getByRole("textbox", { name: "Document body" })
    .fill("읽고 쓰는 문장 ".repeat(200));
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await expect(page.getByRole("status").last()).toHaveText("Saved locally");
});

test("a long title keeps every line visible after reopening and when the width changes", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto("/");
  const title = page.getByRole("textbox", { name: "Add title" });
  const text = "여러 줄로 이어지는 아주 긴 제목을 다시 열어도 모든 줄이 보여야 합니다 ".repeat(4).trim();
  // 폭이 바뀐 바로 그 순간에 높이를 고치면 브라우저가 ResizeObserver 오류를 낸다.
  await page.addInitScript(() => { Object.assign(window, { failures: [] }); window.addEventListener("error", event => (window as any).failures.push(event.message)); });
  await page.reload();
  const cut = () => title.evaluate(el => el.scrollHeight - el.clientHeight);
  await title.fill(text);
  await expect(page.getByRole("status").last()).toHaveText("Saved locally");
  const wide = (await title.boundingBox())!.height;
  await page.reload();
  await expect(title).toHaveValue(text);
  await expect.poll(cut).toBeLessThanOrEqual(1);
  expect((await title.boundingBox())!.height).toBeGreaterThan(60);
  await page.setViewportSize({ width: 390, height: 900 });
  await expect.poll(async () => (await title.boundingBox())!.height).toBeGreaterThan(wide);
  await expect.poll(cut).toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 1400, height: 900 });
  await expect.poll(async () => (await title.boundingBox())!.height).toBe(wide);
  expect(await page.evaluate(() => (window as any).failures)).toEqual([]);
});

test("full-screen preview is left from the same top-right corner it was opened from, or with Escape", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("textbox", { name: "Add title" }).fill("미리보기에서 나오기");
  const open = page.getByRole("button", { name: "Preview", exact: true });
  const opener = (await open.boundingBox())!;
  await open.click();
  const dialog = page.getByRole("dialog", { name: "Preview" });
  const exit = dialog.getByRole("button", { name: "Back to editing", exact: true });
  await expect(exit).toBeFocused();
  const box = (await exit.boundingBox())!;
  const width = page.viewportSize()!.width;
  expect(box.x).toBeGreaterThan(width / 2);
  expect(opener.x).toBeGreaterThan(width / 2);
  expect(box.y).toBeLessThan(80);
  await exit.click();
  await expect(dialog).toHaveCount(0);
  await expect(open).toBeFocused();
  await open.click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(open).toBeFocused();
});

test("nothing behind the full-screen preview can be reached with Tab", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("textbox", { name: "Add title" }).fill("배경");
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Preview" });
  await expect(dialog.getByRole("button", { name: "Back to editing" })).toBeFocused();
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => document.activeElement === document.body || !!document.activeElement?.closest(".preview-overlay"))).toBe(true);
  }
  await page.keyboard.type("x");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Add title" })).toHaveValue("배경");
});

test("top menus take focus when opened and give it back when closed", async ({ page }) => {
  await page.goto("/");
  const pcSave = page.getByRole("button", { name: "Save to PC", exact: true }), more = page.getByRole("button", { name: "Options", exact: true });
  await pcSave.press("Enter");
  const menu = page.getByRole("dialog", { name: "Save to PC" });
  await expect(menu.getByRole("button").first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(pcSave).toBeFocused();
  await more.press("Enter");
  const options = page.getByRole("dialog", { name: "Options" });
  await expect(options.locator("button:focus")).toHaveCount(1);
  // 다른 메뉴로 바꾸면 새 메뉴가 초점을 갖는다.
  await pcSave.press("Enter");
  await expect(menu.getByRole("button").first()).toBeFocused();
  await menu.getByRole("button", { name: "Close", exact: true }).press("Enter");
  await expect(pcSave).toBeFocused();
  // 메뉴에서 연 창은 스스로 초점을 갖고, 닫으면 더보기로 돌아온다.
  await more.press("Enter");
  await options.getByRole("button", { name: "File library" }).press("Enter");
  const files = page.getByRole("dialog", { name: "File library" });
  await expect(files).toBeVisible();
  await files.getByRole("button", { name: "Close", exact: true }).press("Enter");
  await expect(more).toBeFocused();
  // 파일을 고르는 숨은 입력은 Tab으로 닿지 않는다.
  await expect(page.locator('input[type="file"][accept*="zip"]')).toHaveAttribute("tabindex", "-1");
});

test("library highlights body matches and follows unsaved edits", async ({ page }) => {
  const start = Date.now();
  await page.clock.install({ time: start });
  await page.goto("/");
  const body = page.getByRole("textbox", { name: "Document body" });
  await body.fill("앞 문장 ".repeat(40) + "İ 한강 Park 산책");
  await expect(page.locator(".save-state")).toHaveText("Saved locally");
  const search = page.getByRole("searchbox", { name: "Search titles and text" });
  await search.fill("park");
  const mark = page.locator(".document-excerpt mark");
  await expect(mark).toHaveText("Park");

  await page.clock.pauseAt(start + 60000);
  await body.fill("제주 바닷가");
  await expect(page.getByText("No documents found.")).toBeVisible();
  await search.fill("바닷가");
  await expect(mark).toHaveText("바닷가");
  await expect(page.locator(".save-state")).toHaveText("Unsaved changes");
});

test("editing next to a long library reuses one date format per language", async ({ page }) => {
  await page.addInitScript(() => {
    const Native = Intl.DateTimeFormat;
    const counter = window as unknown as { listFormats: number };
    counter.listFormats = 0;
    Intl.DateTimeFormat = new Proxy(Native, { construct(target, args) {
      if (args[1]?.month === "short" && args[1]?.minute === "2-digit") counter.listFormats++;
      return Reflect.construct(target, args);
    } });
  });
  const formats = () => page.evaluate(() => (window as unknown as { listFormats: number }).listFormats);
  await page.goto("/");
  await expect(page.getByRole("textbox", { name: "Document body" })).toBeVisible();
  const template = newDraft("en").document;
  template.content.content = [{ type: "paragraph", content: [{ type: "text", text: "Simple text." }] }];
  await page.evaluate(async documents => {
    const url = "/apps/client/src/storage.ts", { openStorage, saveDraft } = await import(url);
    const db = await openStorage();
    for (const document of documents) await saveDraft(db, { document, blobs: {} }, 0);
    db.close();
  }, Array.from({ length: 300 }, (_, i) => ({ ...template, documentId: `long-${i}`, title: `Post ${i}`, updatedAt: new Date(Date.UTC(2026, 10, 15, 0, i)).toISOString() })));
  await page.reload();
  const rows = page.locator('.document-list[aria-label="My writing"] > button');
  await expect(rows).toHaveCount(300);
  const title = page.getByRole("textbox", { name: "Add title" });
  for (const text of ["a", "ab", "abc", "abcd", "abcde"]) await title.fill(text);
  await expect(rows.first().locator("strong")).toHaveText("abcde");
  expect(await formats()).toBe(1);
  await page.getByRole("combobox", { name: "Interface language" }).selectOption("ko");
  await expect(page.locator(".document-list time").last()).toContainText("11월");
  expect(await formats()).toBe(2);
});
