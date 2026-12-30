import { expect, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { unzipSync } from "../../packages/document/node_modules/fflate/esm/index.mjs";
import { openEditor, test } from "./fixture";

async function openBoard(context: BrowserContext, allowed: string[]) {
  allowed.push("https://board.test/");
  const board = await context.newPage();
  await board.route("https://board.test/", route => route.fulfill({
    contentType: "text/html", body: '<div contenteditable="true"></div>',
  }));
  await board.goto("https://board.test/");
  const field = board.locator("[contenteditable]");
  await field.evaluate(node => node.addEventListener("paste", event => {
    const data = (event as ClipboardEvent).clipboardData!;
    node.setAttribute("data-plain", data.getData("text/plain"));
    node.setAttribute("data-image", data.files[0]?.type ?? "");
  }));
  return async () => {
    await board.bringToFront();
    // 입력으로 지우면 Chrome이 앞서 붙인 소제목 틀을 남긴다.
    await field.evaluate(node => node.replaceChildren());
    await field.press("ControlOrMeta+v");
    return field;
  };
}

test("paste formatting or plain text from a narrow side panel", async ({ extension: { context, id, allowed } }) => {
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
  await expect(dialog.getByRole("combobox", { name: "Photo size" })).toHaveCount(0);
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
  const paste = await openBoard(context, allowed);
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

test("transfer text, a photo and more text to another origin", async ({ extension: { context, id, allowed } }) => {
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

  const paste = await openBoard(context, allowed);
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

async function download(button: Locator) {
  const downloading = button.page().waitForEvent("download");
  await button.click();
  return readFileSync((await (await downloading).path())!);
}

async function dimensions(page: Page, bytes: Uint8Array) {
  return page.evaluate(async data => {
    const image = await createImageBitmap(new Blob([Uint8Array.from(data)]));
    const size = [image.width, image.height];
    image.close();
    return size;
  }, [...bytes]);
}

async function largePhotos(page: Page) {
  const [jpg, png] = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 3000; canvas.height = 1500;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "red"; context.fillRect(0, 0, 1500, 1500);
    context.fillStyle = "blue"; context.fillRect(1500, 0, 1500, 1500);
    return ["image/jpeg", "image/png"].map(type => canvas.toDataURL(type).split(",")[1]);
  });
  const jpeg = Buffer.from(jpg, "base64");
  // EXIF 방향 6: 왼쪽이 위로 오도록 시계 방향으로 90도 돌린다.
  const exif = Buffer.from("ffe1002245786966000049492a0008000000010012010300010000000600000000000000", "hex");
  return [
    { name: "portrait.jpg", mimeType: "image/jpeg", buffer: Buffer.concat([jpeg.subarray(0, 2), exif, jpeg.subarray(2)]) },
    { name: "garden.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") },
  ];
}

test("resize a portrait for download and paste it as PNG", async ({ extension: { context, id, allowed } }) => {
  const page = await openEditor(context, id);
  const [portrait] = await largePhotos(page);
  await page.locator('input[type=file][accept="image/png,image/jpeg"]').setInputFiles(portrait);
  await expect(page.locator(".tiptap img")).toHaveCount(1);
  await page.getByRole("button", { name: "Share", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Transfer to a board" });
  const size = dialog.getByRole("combobox", { name: "Photo size" });
  await expect(size.locator("option:checked")).toHaveText("Original size");
  await size.selectOption({ label: "2048 px long edge" });
  const jpeg = await download(dialog.getByRole("button", { name: "Save photo" }));
  expect(jpeg.readUInt16BE()).toBe(0xffd8);
  expect(jpeg.includes("Exif")).toBe(false);
  expect(await dimensions(page, jpeg)).toEqual([1024, 2048]);

  const paste = await openBoard(context, allowed);
  await page.bringToFront();
  await size.selectOption({ label: "1280 px long edge" });
  await dialog.getByRole("button", { name: "Copy photo" }).click();
  await expect(dialog.getByText("Copied.", { exact: true })).toBeVisible();
  const board = await paste();
  await expect(board).toHaveAttribute("data-image", "image/png");
  const image = board.locator("img");
  await expect(image).toHaveCount(1);
  const [width, height, red] = await image.evaluate(async (node: HTMLImageElement) => {
    await node.decode();
    const context = document.createElement("canvas").getContext("2d")!;
    context.drawImage(node, 0, 0);
    return [node.naturalWidth, node.naturalHeight, context.getImageData(10, 10, 1, 1).data[0]];
  });
  expect([width, height]).toEqual([640, 1280]);
  expect(red).toBeGreaterThan(240);
});

test("resize a split ZIP, keep small photos and preserve the saved writing and backup", async ({ extension: { context, id } }) => {
  const page = await openEditor(context, id);
  await page.getByRole("textbox", { name: "Add title" }).fill("Garden");
  const small = await page.screenshot({ clip: { x: 0, y: 0, width: 160, height: 90 } });
  const photos = [...await largePhotos(page), { name: "small.png", mimeType: "image/png", buffer: small }];
  await page.locator('input[type=file][accept="image/png,image/jpeg"]').setInputFiles(photos);
  const images = page.locator(".tiptap img");
  await expect(images).toHaveCount(3);
  await expect(page.locator(".save-state")).toHaveText("Saved locally");
  const share = page.getByRole("button", { name: "Share", exact: true });
  const dialog = page.getByRole("dialog", { name: "Transfer to a board" });
  const size = dialog.getByRole("combobox", { name: "Photo size" });
  await share.click();
  await size.selectOption({ label: "1280 px long edge" });
  await dialog.getByRole("spinbutton").fill("2");
  const save = dialog.getByRole("button", { name: "Save photo" });
  expect(await download(save.last())).toEqual(small);
  const zip = unzipSync(await download(dialog.getByRole("button", { name: "Download all photos (.zip)" })));
  expect(await dimensions(page, zip["part-1/Garden_001.jpg"])).toEqual([640, 1280]);
  expect([...zip["part-1/Garden_002.png"].slice(0, 4)]).toEqual([137, 80, 78, 71]);
  expect(await dimensions(page, zip["part-1/Garden_002.png"])).toEqual([1280, 640]);
  expect(Buffer.from(zip["part-2/Garden_003.png"])).toEqual(small);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();

  const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
  const originals = photos.map(photo => hash(photo.buffer));
  await page.getByRole("button", { name: "Save to PC", exact: true }).click();
  const backup = unzipSync(await download(page.getByRole("button", { name: "Download backup (.zip)", exact: true })));
  expect(Object.keys(backup).filter(path => path.startsWith("media/")).map(path => hash(backup[path])).sort()).toEqual([...originals].sort());
  await page.reload();
  await expect(images).toHaveCount(3);
  expect(await images.evaluateAll(nodes => Promise.all(nodes.map(async node => {
    const data = await (await fetch((node as HTMLImageElement).src)).arrayBuffer();
    const digest = await crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  })))).toEqual(originals);
  await share.click();
  await expect(size.locator("option:checked")).toHaveText("1280 px long edge");
});

async function trip(page: Page) {
  await page.getByRole("textbox", { name: "Add title" }).fill("Island walk");
  const editor = page.locator(".tiptap");
  await editor.fill("Morning ferry");
  const images = await page.evaluate(() => Array.from({ length: 5 }, (_, i) => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 160 + i, height: 120 });
    const ctx = canvas.getContext("2d")!;
    const gradient = ctx.createLinearGradient(0, 0, 160, 120);
    gradient.addColorStop(0, "#f7f8db"); gradient.addColorStop(1, "#6cc4b0");
    ctx.fillStyle = gradient; ctx.fillRect(0, 0, 160 + i, 120);
    ctx.fillStyle = "#144d47"; ctx.font = "bold 36px sans-serif"; ctx.fillText(String(i + 1), 16, 48);
    return canvas.toDataURL().split(",")[1];
  }));
  for (const [i, image] of images.entries()) {
    await editor.press("Control+End");
    await page.locator('input[type=file][accept="image/png,image/jpeg"]').setInputFiles({
      name: `island-${i}.png`, mimeType: "image/png", buffer: Buffer.from(image, "base64"),
    });
    await expect(editor.locator("img")).toHaveCount(i + 1);
    await page.keyboard.press("Control+End");
    await page.keyboard.press("Enter");
    await page.keyboard.insertText(`Stop ${i + 1}`);
  }
  await expect(page.locator(".save-state")).toHaveText("Saved locally");
}

test("Next copies each of twelve items once, resumes after reload and resets", async ({ extension: { context, id, allowed } }) => {
  const page = await openEditor(context, id, "?view=panel", 320);
  await trip(page);
  const share = page.getByRole("button", { name: "Share", exact: true });
  const dialog = page.locator(".board-dialog"), bar = dialog.locator(".board-progress");
  const next = bar.getByRole("button"), rows = dialog.getByRole("listitem");
  const close = dialog.getByRole("button", { name: "Close" });
  const paste = await openBoard(context, allowed);
  await page.bringToFront();
  await share.click();
  await expect(rows).toHaveCount(12);
  await expect(next).toHaveText("Next: title");
  for (let i = 0; i < 12; i++) {
    if (i === 5) {
      await close.click();
      await share.click();
      await expect(bar).toContainText("5 of 12 copied");
      await close.click();
      await page.reload();
      await share.click();
      await expect(next).toHaveText("Next: text 6");
      await expect(bar).toContainText("5 of 12 copied");
      await expect(rows.nth(i)).toBeInViewport({ ratio: 1 });
      await expect(rows.nth(i - 1).locator(".board-done")).toHaveText("Copied");
    }
    if (i === 0) await next.dblclick();
    else if (i === 1) {
      await next.focus();
      await page.keyboard.down("Enter");
      await expect(bar).toContainText("2 of 12 copied");
      await page.keyboard.down("Enter");
      await page.keyboard.up("Enter");
    } else await next.press("Enter");
    await expect(bar).toContainText(`${i + 1} of 12 copied`);
    if (i < 11) await expect(next).toBeFocused();
    const board = await paste();
    if (i > 0 && i % 2 === 0) {
      await expect.poll(() => board.locator("img").evaluateAll(nodes => (nodes[0] as HTMLImageElement)?.naturalWidth)).toBe(159 + i / 2);
    } else {
      await expect(board).toHaveText(i === 0 ? "Island walk" : i === 1 ? "Morning ferry" : `Stop ${(i - 1) / 2}`);
      if (i > 0) await expect(board.locator("p").filter({ hasText: /Morning ferry|Stop/ })).toHaveCount(1);
    }
    await page.bringToFront();
  }
  await expect(bar).toContainText("All copied.");
  await dialog.getByRole("button", { name: "Start over" }).click();
  await expect(bar).toContainText("0 of 12 copied");
  await close.click();
  await share.click();
  await expect(next).toHaveText("Next: title");
});

for (const locale of ["ko", "en"]) {
  test(`progress and active row fit a narrow panel in ${locale}`, async ({ extension: { context, id } }, info) => {
    const page = await openEditor(context, id, "?view=panel", 320);
    await trip(page);
    await page.locator(".app-bar").getByRole("combobox").selectOption(locale);
    await page.locator(".publish-button").click();
    const dialog = page.locator(".board-dialog"), bar = dialog.locator(".board-progress");
    const next = bar.getByRole("button");
    for (let i = 0; i < 12; i++) {
      await next.press("Enter");
      await expect(dialog.getByRole("listitem").nth(i).getByRole("status")).toHaveText(locale === "ko" ? "복사했어요." : "Copied.");
      if (i !== 4 && i !== 11) continue;
      for (const width of [320, 360, 420]) {
        await page.setViewportSize({ width, height: 860 });
        expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
        expect(await bar.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
        await expect(bar).toBeInViewport({ ratio: 1 });
        if (i === 4) {
          const row = dialog.locator('[aria-current="step"]');
          const rect = (await bar.boundingBox())!;
          expect((await row.boundingBox())!.y).toBeGreaterThanOrEqual(rect.y + rect.height);
          await expect(row).toBeInViewport({ ratio: 1 });
        }
        if (width !== 360) await page.screenshot({ path: info.outputPath(`progress-${locale}-${width}-${i+1}.png`) });
      }
      await page.setViewportSize({ width: 320, height: 860 });
    }
  });
}

test("progress follows successful actions and survives reversible changes", async ({ extension: { context, id } }) => {
  const page = await openEditor(context, id, "?view=panel", 360);
  await trip(page);
  const title = page.getByRole("textbox", { name: "Add title" });
  const share = page.getByRole("button", { name: "Share", exact: true });
  const dialog = page.locator(".board-dialog"), bar = dialog.locator(".board-progress");
  const close = dialog.getByRole("button", { name: "Close" });
  const limit = dialog.getByRole("spinbutton"), next = bar.getByRole("button");
  const rows = dialog.getByRole("listitem");
  await share.click();
  await next.click();
  await rows.nth(1).getByRole("button", { name: "Copy plain text" }).click();
  await rows.nth(3).getByRole("button", { name: "Copy with formatting" }).click();
  await expect(next).toHaveText("Next: photo 5");
  await download(rows.nth(4).getByRole("button", { name: "Save photo" }));
  await expect(bar).toContainText("3 of 12 copied, 1 saved");
  await expect(next).toHaveText("Next: text 6");
  await download(dialog.getByRole("button", { name: "Download all photos (.zip)" }));
  await expect(bar).toContainText("3 of 12 copied, 1 saved");
  await dialog.getByRole("combobox").selectOption("1280");
  await expect(rows.nth(4).locator(".board-done")).toHaveText("Saved");
  await limit.fill("2");
  await expect(next).toHaveText("Next: title");
  await expect(bar).toContainText("0 of 12 copied");
  await limit.clear();
  await expect(next).toHaveText("Next: text 6");
  await close.click();
  await title.fill("Island walk!");
  await share.click();
  await expect(next).toBeEnabled();
  await expect(bar).toContainText("0 of 12 copied");
  await close.click();
  await title.fill("Island walk");
  await share.click();
  await expect(next).toHaveText("Next: text 6");
  await page.evaluate(() => { navigator.clipboard.write = async () => { throw new DOMException("Denied", "NotAllowedError"); }; });
  await next.click();
  await expect(rows.nth(5).getByRole("status")).toContainText("Could not copy.");
  await expect(next).toHaveText("Next: text 6");
  await expect(bar).toContainText("3 of 12 copied, 1 saved");
  await limit.fill("2");
  await rows.nth(4).getByRole("button", { name: "Save photo" }).click();
  await expect(next).toHaveText("Next: part 2, text 1");
});
