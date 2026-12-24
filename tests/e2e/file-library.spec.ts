import { test, expect } from "./fixtures";
import type { Editor } from "../../packages/editor/node_modules/@tiptap/core/dist/index.js";
import { libraryRoundTrip } from "../helpers/library-backup";

test("library backup keeps unattached files, leaves trash out and restores them as new files", async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    const getAll = IDBObjectStore.prototype.getAll;
    IDBObjectStore.prototype.getAll = function (...args) {
      if (this.transaction.db.name === "wonboard-files-v1" && this.name === "files") throw new Error("Unexpected files.getAll()");
      return getAll.apply(this, args);
    };
  });
  await libraryRoundTrip(page, testInfo, "local", () => page.goto("/").then(() => page.evaluate(() => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open("wonboard-files-v1");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const transaction = request.result.transaction("files", "readwrite");
      transaction.objectStore("files").clear();
      transaction.oncomplete = () => { request.result.close(); resolve(); };
      transaction.onerror = () => reject(transaction.error);
    };
  }))));
});

test("file library saves a 32px image together with a text file", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 32;
    return canvas.toDataURL().split(",")[1];
  });
  await page.getByRole("tab", { name: "Attachments 0", exact: true }).click();
  await page.locator(".attachments-panel").getByRole("button", { name: "File library", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "File library", exact: true });
  await panel.locator('input[type="file"][multiple]').setInputFiles([
    { name: "small.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") },
    { name: "one.txt", mimeType: "text/plain", buffer: Buffer.from("one") },
  ]);
  await panel.getByRole("checkbox", { name: "small.png", exact: true }).check();
  await panel.getByRole("checkbox", { name: "one.txt", exact: true }).check();
  await panel.getByRole("button", { name: "Insert selected files" }).click();
  const body = page.getByRole("textbox", { name: "Document body" });
  const checkFiles = async () => {
    await expect(body.locator("img")).toHaveJSProperty("naturalWidth", 32);
    await expect(body.getByRole("link", { name: "one.txt", exact: true })).toBeVisible();
  };
  await checkFiles();
  await expect(page.getByRole("status").last()).toHaveText("Saved locally");
  await page.reload();
  await checkFiles();
});

for (const width of [390, 1440]) for (const locale of ["ko", "en"] as const) {
  test(`library backup controls and scope notice stay inside the panel in ${locale} at ${width}px`, async ({ page }, testInfo) => {
    const text = locale === "ko"
      ? { settings: "설정", attachments: "첨부", library: "파일 보관함", backup: "보관함 백업 (.zip)", restore: "보관함 백업 가져오기", scope: "모든 글 백업", unattached: "휴지통 밖의 보관함 파일" }
      : { settings: "Settings", attachments: "Attachments", library: "File library", backup: "Back up library (.zip)", restore: "Import library backup", scope: "Back up all documents", unattached: "every library file outside the trash" };
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await page.locator(".app-bar select").selectOption(locale);
    if (width > 900) await page.locator(".writing-library").getByRole("button", { name: text.library, exact: true }).click();
    else {
      await page.getByRole("button", { name: text.settings, exact: true }).click();
      await page.getByRole("button", { name: text.attachments, exact: true }).click();
      await page.locator(".attachments-panel").getByRole("button", { name: text.library, exact: true }).click();
    }
    const panel = page.getByRole("dialog", { name: text.library, exact: true });
    const hint = panel.locator("p").filter({ hasText: text.scope });
    await expect(hint).toContainText(text.unattached);
    const frame = (await panel.boundingBox())!;
    for (const target of [panel.getByRole("button", { name: text.backup, exact: true }), panel.getByRole("button", { name: text.restore, exact: true }), hint]) {
      await target.scrollIntoViewIfNeeded();
      const box = (await target.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(frame.x); expect(box.x + box.width).toBeLessThanOrEqual(frame.x + frame.width);
      expect(box.y).toBeGreaterThanOrEqual(0); expect(box.y + box.height).toBeLessThanOrEqual(900);
    }
    expect(await panel.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`library-backup-${width}-${locale}.png`) });
  });
}

for (const width of [1440, 390]) {
  test(`file picker preserves middle selection, inserts together and survives reload at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    const body = page.getByRole("textbox", { name: "Document body" });
    await body.fill("before after");
    for (let i = 0; i < 5; i++) await body.press("ArrowLeft");
    await expect.poll(() => body.evaluate(() => window.getSelection()?.anchorOffset)).toBe(7);
    if (width > 900) await page.getByRole("tab", { name: "Attachments 0", exact: true }).click();
    else {
      await page.getByRole("button", { name: "Settings", exact: true }).click();
      await page.getByRole("button", { name: "Attachments", exact: true }).click();
    }
    await page.locator(".attachments-panel").getByRole("button", { name: "File library", exact: true }).click();
    const panel = page.getByRole("dialog", { name: "File library", exact: true });
    await panel.locator('input[type="file"][multiple]').setInputFiles([
      { name: "one.txt", mimeType: "text/plain", buffer: Buffer.from("one") },
      { name: "two.html", mimeType: "text/html", buffer: Buffer.from("<script>window.INJECTED = true</script>") },
    ]);
    await panel.getByRole("checkbox", { name: "one.txt", exact: true }).check();
    await panel.getByRole("checkbox", { name: "two.html", exact: true }).check();
    await panel.getByRole("button", { name: "Insert selected files" }).click();
    await expect(panel).toHaveCount(0);
    await expect(body).toHaveText("before one.txt two.html after");
    await expect(page.locator(".tiptap .wb-file")).toHaveCount(2);
    await expect(page.getByRole("status").last()).toHaveText("Saved locally");
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(page.locator(".tiptap .wb-file")).toHaveCount(0);
    await expect(body).toHaveText("before after");
    await page.getByRole("button", { name: "Redo", exact: true }).click();
    await expect(page.getByRole("status").last()).toHaveText("Saved locally");
    await page.reload();
    await expect(body).toHaveText("before one.txt two.html after");
    if (width < 900) await page.getByRole("button", { name: "Settings", exact: true }).click();
    const download = page.waitForEvent("download");
    await body.getByRole("link", { name: "two.html", exact: true }).click();
    expect((await download).suggestedFilename()).toBe("two.html");
    expect(await page.evaluate(() => (window as unknown as { INJECTED?: boolean }).INJECTED)).toBeUndefined();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `test-results/file-library-${width}.png`, fullPage: true });
  });
}

test("bold around an attachment saves and survives reload", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const body = page.getByRole("textbox", { name: "Document body" });
  await body.fill("before after");
  for (let i = 0; i < 5; i++) await body.press("ArrowLeft");
  await expect.poll(() => body.evaluate(() => window.getSelection()?.anchorOffset)).toBe(7);
  await page.getByRole("tab", { name: "Attachments 0", exact: true }).click();
  await page.locator(".attachments-panel").getByRole("button", { name: "File library", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "File library", exact: true });
  await panel.locator('input[type="file"][multiple]').setInputFiles({
    name: "one.txt", mimeType: "text/plain", buffer: Buffer.from("one"),
  });
  await panel.getByRole("checkbox", { name: "one.txt", exact: true }).check();
  await panel.getByRole("button", { name: "Insert selected files" }).click();
  await expect(body).toHaveText("before one.txt after");
  await body.press("ControlOrMeta+a");
  await body.press("ControlOrMeta+b");
  await expect(body.locator("strong")).toHaveText(["before", "after"]);
  await expect(page.getByRole("status").last()).toHaveText("Saved locally");
  await page.reload();
  await expect(body.locator(".wb-file")).toHaveText("one.txt");
  await expect(body.locator("strong")).toHaveText(["before", "after"]);
});

test("a paragraph with an attachment never turns into a code block", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const body = page.getByRole("textbox", { name: "Document body" });
  await body.click();
  await page.locator(".writing-block").first().selectOption("codeBlock");
  await page.keyboard.type("code");
  for (let i = 0; i < 3; i++) await page.keyboard.press("Enter");
  await page.keyboard.type("report ");
  await page.getByRole("tab", { name: "Attachments 0", exact: true }).click();
  await page.locator(".attachments-panel").getByRole("button", { name: "File library", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "File library", exact: true });
  await panel.locator('input[type="file"][multiple]').setInputFiles({ name: "one.txt", mimeType: "text/plain", buffer: Buffer.from("one") });
  await panel.getByRole("checkbox", { name: "one.txt", exact: true }).check();
  await panel.getByRole("button", { name: "Insert selected files" }).click();
  const paragraph = body.locator("p").filter({ has: page.locator(".wb-file") });
  await expect(paragraph).toHaveText("report one.txt");

  await expect(page.locator(".writing-block").first().locator('option[value="codeBlock"]')).toBeDisabled();
  await page.keyboard.press("ControlOrMeta+Alt+c");
  await paragraph.click({ position: { x: 1, y: 8 } });
  // 편집기가 새 커서를 읽기 전에 키를 누르면 브라우저가 대신 지운다. 사람보다 빠른 시험에서만 생긴다.
  await expect.poll(() => body.evaluate(element => {
    const { $from } = (element as unknown as { editor: Editor }).editor.state.selection;
    return $from.parent.firstChild?.text === "report " && $from.parentOffset;
  })).toBe(0);
  await page.keyboard.press("Backspace");
  await expect(paragraph).toHaveText("report one.txt");
  await paragraph.click({ button: "right", position: { x: 5, y: 5 } });
  await expect(page.locator(".edit-menu").getByRole("menuitem", { name: "Code Unavailable with an attachment" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("status").last()).toHaveText("Saved locally");

  await page.reload();
  await expect(body.locator("pre")).toHaveText("code");
  const download = page.waitForEvent("download");
  await paragraph.getByRole("link", { name: "one.txt", exact: true }).click();
  expect((await download).suggestedFilename()).toBe("one.txt");
});

test("cancelling file selection preserves text, cursor and saved state", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const body = page.getByRole("textbox", { name: "Document body" });
  await body.fill("left right");
  for (let i = 0; i < 5; i++) await body.press("ArrowLeft");
  await expect.poll(() => body.evaluate(() => window.getSelection()?.anchorOffset)).toBe(5);
  await expect(page.getByRole("status").last()).toHaveText("Saved locally");
  await page.getByRole("tab", { name: "Attachments 0", exact: true }).click();
  await page.locator(".attachments-panel").getByRole("button", { name: "File library", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "File library", exact: true });
  await panel.getByRole("searchbox").fill("nothing");
  await panel.getByRole("button", { name: "Close", exact: true }).click();
  await expect(body).toHaveText("left right");
  await expect(page.getByRole("status").last()).toHaveText("Saved locally");
  await page.keyboard.type("middle ");
  await expect(body).toHaveText("left middle right");
});

test("in a narrow window the options menu still opens the file library", async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 860 });
  await page.goto("/");
  await expect(page.getByRole("textbox", { name: "Add title" })).toBeVisible();
  // 900px보다 좁으면 「내 글」 목록이 접혀 그 안의 파일 보관함 단추가 보이지 않는다.
  await expect(page.locator(".writing-library")).toHaveCount(0);
  for (let round = 0; round < 2; round++) {
    await page.getByRole("button", { name: "Options", exact: true }).click();
    await page.getByRole("dialog", { name: "Options" }).getByRole("button", { name: "File library", exact: true }).click();
    const panel = page.locator(".file-library-panel");
    await expect(panel).toBeVisible();
    await panel.locator("header").getByRole("button", { name: "Close", exact: true }).click();
    await expect(panel).toHaveCount(0);
  }
});

test("a file dropped while the file library is open appears in its list right away", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("textbox", { name: "Add title" })).toBeVisible();
  await page.getByRole("button", { name: "Options", exact: true }).click();
  await page.getByRole("dialog", { name: "Options" }).getByRole("button", { name: "File library", exact: true }).click();
  const panel = page.locator(".file-library-panel");
  await expect(panel).toBeVisible();
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.items.add(new File(["일정"], "dropped-into-library.txt", { type: "text/plain" }));
    const target = document.querySelector<HTMLElement>(".file-library-panel")!;
    target.dispatchEvent(new DragEvent("dragover", { dataTransfer: data, bubbles: true, cancelable: true }));
    target.dispatchEvent(new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true }));
  });
  await expect(panel.getByText("dropped-into-library.txt")).toBeVisible();
});

test("library search matches NFC and NFD and keeps download names", async ({ page }) => {
  await page.goto("/");
  await page.locator(".writing-library").getByRole("button", { name: "File library", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "File library", exact: true });
  const names = ["사진.txt".normalize("NFD"), "café.txt"];
  await panel.locator('input[type="file"][multiple]').setInputFiles(names.map(name => ({
    name, mimeType: "text/plain", buffer: Buffer.from("text"),
  })));
  const files = panel.locator(".file-library-name");
  await expect(files).toHaveCount(2);
  for (const [query, name] of [["사진", names[0]], ["café".normalize("NFD"), names[1]]]) {
    await panel.getByRole("searchbox").fill(query);
    await expect(files).toHaveText([name]);
    const download = page.waitForEvent("download");
    await panel.getByRole("button", { name: "Download file", exact: true }).click();
    expect((await download).suggestedFilename()).toBe(name);
  }
});
