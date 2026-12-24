import { test, expect } from "./fixtures";
import type { Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { strFromU8, strToU8, unzipSync, zipSync } from "../../packages/document/node_modules/fflate/esm/index.mjs";
import { getDocument, OPS } from "pdfjs-dist/legacy/build/pdf.mjs";
import { writingFonts, type ContentNode } from "@wonboard/document";
import { collectionRoundTrip } from "../helpers/backup-collection";

test("all-document backup excludes trash and restores photos and attachments as new documents", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await collectionRoundTrip(page, testInfo, "local");
});

test("all-document backup stays reachable in Korean and English on narrow and desktop screens", async ({ page }, testInfo) => {
  await page.goto("/");
  for (const width of [320, 948]) {
    await page.setViewportSize({ width, height: 815 });
    for (const locale of ["ko", "en"]) {
      await page.locator(".app-bar select").selectOption(locale);
      await page.getByRole("button", { name: locale === "ko" ? "PC 저장" : "Save to PC", exact: true }).click();
      const menu = page.locator(".pc-save-menu");
      const action = menu.getByRole("button", { name: locale === "ko" ? "모든 글 백업 (.zip)" : "Back up all documents (.zip)", exact: true });
      await action.scrollIntoViewIfNeeded();
      const box = (await action.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(box.y).toBeGreaterThanOrEqual(0); expect(box.y + box.height).toBeLessThanOrEqual(815);
      await page.screenshot({ path: testInfo.outputPath(`backup-menu-${width}-${locale}.png`) });
      await menu.getByRole("button", { name: locale === "ko" ? "닫기" : "Close", exact: true }).click();
    }
  }
});

const paragraph = (text: string, marks?: ContentNode["marks"]): ContentNode =>
  ({ type: "paragraph", content: [{ type: "text", text, ...(marks ? { marks } : {}) }] });

/** 백업 ZIP으로 글을 넣는다. 사진은 화면을 서로 다르게 잘라 만든 진짜 PNG다. */
async function restoreDocument(page: Page, path: string, title: string, photos: number, build: (photo: (index: number, caption: string) => ContentNode) => ContentNode[], defaultFont = "nanum-serif") {
  const media: Record<string, unknown> = {}, files: Record<string, Uint8Array> = {};
  await page.goto("/");
  for (let index = 0; index < photos; index++) {
    // 첫 사진은 한 쪽보다 길게 보이는 세로 사진이다(폭 600으로 넣으면 높이가 2100이 된다).
    const id = `photo-${index}`, width = 200 + index, height = index ? 300 : 700;
    const bytes = new Uint8Array(await page.screenshot({ clip: { x: index, y: 0, width, height }, scale: "css" }));
    media[id] = { id, originalName: `바다 ${index}.png`, mime: "image/png", width, height, size: bytes.byteLength,
      sha256: createHash("sha256").update(bytes).digest("hex") };
    files[`media/${id}`] = bytes;
  }
  const content = build((index, caption) => ({ type: "media", attrs: { mediaId: `photo-${index}`, width: index ? 200 + index : 600, align: "left", alt: "", caption } }));
  files["document.json"] = strToU8(JSON.stringify({ schemaVersion: 1, documentId: "pc-save-fixture", revision: 0, title, locale: "ko",
    defaultFont, autoRenameAttachments: false, content: { type: "doc", content }, media, updatedAt: new Date().toISOString() }));
  await writeFile(path, zipSync(files));
  await page.locator('input[accept=".zip,application/zip"]').setInputFiles(path);
  await expect(page.getByText("Backup restored as a new document.")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Add title" })).toHaveValue(title);
  await expect(page.locator(".tiptap .wb-media img")).toHaveCount(photos);
}

test("Save to PC sits beside Share and saves text and Markdown on this computer", async ({ page }, testInfo) => {
  await restoreDocument(page, testInfo.outputPath("fixture.zip"), "제주 여행", 2, photo => [
    paragraph("빨간 글", [{ type: "textStyle", attrs: { color: "#ff0000", fontFamily: "serif", fontSize: 24 } }]),
    photo(0, "바닷가"), photo(1, ""),
  ]);
  // 공유는 Sites판의 일이다. 다른 판에서는 눌리지 않는 단추 대신 안내가 나온다.
  await page.getByRole("button", { name: "Share", exact: true }).click();
  await expect(page.getByText("Sharing works in Wonboard installed on a ChatGPT site.", { exact: false })).toBeVisible();
  await page.getByRole("combobox", { name: "Interface language" }).selectOption("ko");
  await page.getByRole("button", { name: "PC 저장", exact: true }).click();
  const menu = page.getByRole("dialog", { name: "PC 저장", exact: true });
  for (const name of ["PDF로 저장", "인쇄", "텍스트로 저장 (.txt)", "마크다운으로 저장 (.md)", "백업 내려받기 (.zip)"])
    await expect(menu.getByRole("button", { name, exact: true })).toBeVisible();

  // 텍스트: 사진이 있으면 먼저 알리고, 확인해야 저장한다.
  await menu.getByRole("button", { name: "텍스트로 저장 (.txt)", exact: true }).click();
  const warning = page.getByRole("dialog", { name: "텍스트로 저장 (.txt)", exact: true });
  await expect(warning).toContainText("사진 2장의 자리에는 ‘[사진: 파일 이름]’만 남고");
  const text = page.waitForEvent("download");
  await warning.getByRole("button", { name: "사진 없이 저장", exact: true }).click();
  // WebKit은 한글 파일 이름을 자모로 풀어서 알려 준다.
  expect((await text).suggestedFilename().normalize("NFC")).toBe("제주 여행.txt");
  expect(await readFile((await (await text).path())!, "utf8")).toBe("제주 여행\n\n빨간 글\n[사진: 바다 0.png]\n바닷가\n[사진: 바다 1.png]\n");

  // 마크다운: 사진이 있으면 ZIP이고, 글 안의 경로가 ZIP 안의 파일을 가리킨다.
  await page.getByRole("button", { name: "PC 저장", exact: true }).click();
  const markdown = page.waitForEvent("download");
  await menu.getByRole("button", { name: "마크다운으로 저장 (.md)", exact: true }).click();
  expect((await markdown).suggestedFilename().normalize("NFC")).toBe("제주 여행.zip");
  const entries = unzipSync(new Uint8Array(await readFile((await (await markdown).path())!)));
  expect(Object.keys(entries).sort()).toEqual(["images/바다 0.png", "images/바다 1.png", "제주 여행.md"]);
  expect(strFromU8(entries["제주 여행.md"])).toBe("# 제주 여행\n\n빨간 글\n\n![](<images/바다 0.png>)\n\n바닷가\n\n![](<images/바다 1.png>)\n");
  await expect(page.getByText("마크다운 파일과 사진 파일을 ZIP 하나에", { exact: false })).toBeVisible();
});

type Photo = (index: number, caption: string) => ContentNode;
const groups = 14;
const longContent = (photo: Photo, deviceFonts = true): ContentNode[] => [
    paragraph("한글 문장이 그대로 저장됩니다."),
    paragraph("굵게 기울임 밑줄 취소선", [{ type: "bold" }, { type: "italic" }, { type: "underline" }, { type: "strike" },
      { type: "textStyle", attrs: { color: "#ff0000", highlight: "#ffff00", fontSize: 24 } }]),
    paragraph("클릭할 링크", [{ type: "link", attrs: { href: "https://example.com/pdf" } }]),
    { type: "orderedList", attrs: { start: 3, type: "A" }, content: [{ type: "listItem", content: [paragraph("겹친 목록 바깥"),
      { type: "orderedList", attrs: { start: 2, type: "i" }, content: [{ type: "listItem", content: [paragraph("겹친 목록 안쪽")] }] }] }] },
    { type: "blockquote", content: [paragraph("인용문 내용")] },
    { type: "video", attrs: { provider: "youtube", videoId: "dQw4w9WgXcQ", privacyHash: "", startSeconds: 0, autoplay: false } },
    ...writingFonts.filter(font => deviceFonts || !["system", "dotum"].includes(font.id)).map(font => paragraph(`${font.id} 글꼴 한글 English 123`, [{ type: "textStyle", attrs: { fontFamily: font.id } }])),
    // 채움 글의 길이를 조금씩 달리해, 막지 않으면 여러 블록이 쪽 경계에 걸리게 한다.
    ...Array.from({ length: groups }, (_, group) => [
      ...Array.from({ length: 1 + (group % 4) }, (_, line) => paragraph(`채움 ${group}-${line}`)),
      photo(group, `CAP${group}`),
      { type: "table", content: Array.from({ length: 6 }, (_, row) => ({ type: "tableRow", content: [0, 1].map(column => ({
        type: row ? "tableCell" : "tableHeader", attrs: { colspan: 1, rowspan: 1, colwidth: null, align: null },
        content: [paragraph(`TBL${group}R${row}C${column}`)] })) })) },
      { type: "textBox", attrs: { backgroundColor: "#e8f3ff", borderColor: "#88aadd", borderWidth: 2, padding: 20 },
        content: Array.from({ length: 5 }, (_, line) => paragraph(`BOX${group}L${line}`)) },
    ]).flat(),
];

test("Print stops when a photo cannot decode and works on retry", async ({ page }, testInfo) => {
  await restoreDocument(page, testInfo.outputPath("decode.zip"), "인쇄할 글", 1, photo => [photo(0, "바다")]);
  await page.evaluate(() => {
    const decode = HTMLImageElement.prototype.decode;
    HTMLImageElement.prototype.decode = function () {
      if (!this.closest(".print-root")) return decode.call(this);
      HTMLImageElement.prototype.decode = decode;
      return Promise.reject(new DOMException("Decode failed", "EncodingError"));
    };
    const data = document.documentElement.dataset;
    data.prints = "0";
    window.print = () => { data.prints = String(Number(data.prints) + 1); };
  });
  const print = async () => {
    await page.getByRole("button", { name: "Save to PC", exact: true }).click();
    await page.getByRole("button", { name: "Print", exact: true }).click();
  };
  await print();
  await expect(page.getByText("A stored photo no longer matches its original", { exact: false })).toBeVisible();
  await expect(page.locator(".print-root")).toHaveCount(0);
  await expect(page.locator("html")).toHaveAttribute("data-prints", "0");
  await print();
  await expect(page.locator("html")).toHaveAttribute("data-prints", "1");
});

test("Print prints only the writing, with its fonts and photos, and keeps blocks whole", async ({ page, browserName }, testInfo) => {
  test.skip(browserName !== "chromium", "PDF 출력은 Chromium만 만든다.");
  test.setTimeout(120_000);
  await page.addInitScript(() => { window.print = () => { document.documentElement.dataset.printed = "yes"; }; });
  const photos = groups;
  await restoreDocument(page, testInfo.outputPath("fixture.zip"), "인쇄할 글", photos, longContent);
  await page.getByRole("button", { name: "Save to PC", exact: true }).click();
  await page.getByRole("button", { name: "Print", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-printed", "yes");
  await expect(page).toHaveTitle("인쇄할 글");

  // 인쇄할 때는 본문만 남는다.
  await page.emulateMedia({ media: "print" });
  for (const chrome of [".app-bar", ".topbar", ".writing-library", ".wb-editing-area", ".statusbar"])
    await expect(page.locator(chrome)).toBeHidden();
  await expect(page.locator(".print-root .document-title")).toBeVisible();
  await expect(page.locator(".print-root img")).toHaveCount(photos);

  // Chromium은 PDF를 다 만들면 afterprint를 알린다. 그때 인쇄용 본문이 치워지므로 PDF는 한 번만 만든다.
  const pdf = await getDocument({ data: new Uint8Array(await page.pdf({ preferCSSPageSize: true })), useSystemFonts: false }).promise;
  const fonts = new Set<string>(), pageOf = new Map<string, number>();
  let images = 0;
  expect(pdf.numPages).toBeGreaterThan(5);
  for (let number = 1; number <= pdf.numPages; number++) {
    const sheet = await pdf.getPage(number), operators = await sheet.getOperatorList();
    let painted = 0, captions = 0;
    operators.fnArray.forEach((fn, index) => {
      if (fn === OPS.paintImageXObject) painted++;
      if (fn === OPS.setFont) fonts.add(String(sheet.commonObjs.get(operators.argsArray[index][0]).name));
    });
    const words = (await sheet.getTextContent()).items.map(item => "str" in item ? item.str : "").join(" ");
    for (const [marker] of words.matchAll(/(?:TBL|BOX|CAP)\d+/g)) {
      // 한 표·한 글상자의 글은 모두 같은 쪽에 있어야 한다.
      expect(pageOf.get(marker) ?? number, marker).toBe(number);
      if (!pageOf.has(marker) && marker.startsWith("CAP")) captions++;
      pageOf.set(marker, number);
    }
    // 사진은 쪽마다 제 설명과 같은 수만큼 한 번씩만 그려진다(둘로 갈라지면 두 쪽에 그려진다).
    expect(painted, `page ${number}`).toBe(captions);
    images += painted;
  }
  expect(images).toBe(photos);
  expect(pageOf.size).toBe(groups * 3);
  // 글꼴 조각이 PDF에 들어가면 이름 앞에 "ABCDEF+" 표시가 붙는다. 기기 글꼴(기본 고딕·돋움)도 예외가 아니다.
  const embedded = [...fonts].map(name => /^[A-Z]{6}\+(.+)$/.exec(name)?.[1] ?? `not embedded: ${name}`);
  expect(embedded.filter(name => name.startsWith("not embedded"))).toEqual([]);
  // 편집기가 싣는 글꼴은 제 이름으로 들어 있다. 기기 글꼴은 기기마다 달라 이름을 묻지 않는다.
  for (const family of [/^Pretendard/, /^NotoSerifKR/, /^GowunDodum/, /^NanumGothicCoding/, /^NotoSansKR/, /^NanumMyeongjo/, /^GowunBatang/, /^Manrope/, /^NanumGothic(?!Coding)/])
    expect(embedded.some(name => family.test(name)), String(family)).toBe(true);

  await page.emulateMedia({ media: null });
  await expect(page.locator(".print-root")).toHaveCount(0);
  await expect(page).not.toHaveTitle("인쇄할 글");
});

// Browser plugin not available: 저장소의 Playwright로 세 브라우저의 실제 다운로드를 확인한다.
test("PDF downloads selectable Korean text and embedded fonts without printing", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => { window.print = () => { document.documentElement.dataset.printed = "yes"; }; });
  await restoreDocument(page, testInfo.outputPath("pdf-fixture.zip"), "한글 PDF 저장", groups, photo => longContent(photo, false));
  await page.getByRole("button", { name: "Save to PC", exact: true }).click();
  const downloading = page.waitForEvent("download", { timeout: 20_000 });
  await page.getByRole("button", { name: "Save as PDF", exact: true }).click();
  const file = await downloading;
  expect(file.suggestedFilename().normalize("NFC")).toBe("한글 PDF 저장.pdf");
  await expect(page.locator("html")).not.toHaveAttribute("data-printed", "yes");
  await expect(page.locator(".pdf-root")).toHaveCount(0);
  const path = (await file.path())!;
  await testInfo.attach("downloaded-pdf", { path, contentType: "application/pdf" });
  const pdf = await getDocument({ data: new Uint8Array(await readFile(path)), useSystemFonts: false }).promise;
  expect(pdf.numPages).toBeGreaterThan(5);
  let text = "", imageCount = 0;
  const fonts = new Set<string>(), pageOf = new Map<string, number>();
  for (let number = 1; number <= pdf.numPages; number++) {
    const sheet = await pdf.getPage(number), operators = await sheet.getOperatorList();
    for (let index = 0; index < operators.fnArray.length; index++) {
      const fn = operators.fnArray[index];
      if (fn === OPS.paintImageXObject) imageCount++;
      if (fn === OPS.setFont) {
        const font = sheet.commonObjs.get(operators.argsArray[index][0]);
        expect(font.missingFile, font.name).toBe(false);
        fonts.add(font.name);
      }
    }
    const words = (await sheet.getTextContent()).items.map(item => "str" in item ? item.str : "").join("");
    text += words;
    let captions = 0;
    for (const [marker] of words.matchAll(/(?:TBL|BOX|CAP)\d+/g)) {
      expect(pageOf.get(marker) ?? number, marker).toBe(number);
      if (!pageOf.has(marker) && marker.startsWith("CAP")) captions++;
      pageOf.set(marker, number);
    }
    expect(operators.fnArray.filter(fn => fn === OPS.paintImageXObject).length, `page ${number}`).toBe(captions);
  }
  expect(text).toContain("한글 문장이 그대로 저장됩니다.");
  expect(text).toContain("TBL13R5C1");
  expect(text).toContain("BOX13L4");
  expect(text).toContain("C. 겹친 목록 바깥");
  expect(text).toContain("ii. 겹친 목록 안쪽");
  expect(imageCount).toBe(groups);
  expect([...fonts].some(name => name.startsWith("NanumMyeongjo"))).toBe(true);
  const annotations = await (await pdf.getPage(1)).getAnnotations();
  expect(annotations.some(annotation => annotation.url === "https://example.com/pdf")).toBe(true);
});

test("web PDF explains device fonts without substituting or opening Print", async ({ page }, testInfo) => {
  await page.addInitScript(() => { window.print = () => { document.documentElement.dataset.printed = "yes"; }; });
  await restoreDocument(page, testInfo.outputPath("device-font.zip"), "기기 글꼴", 0, () => [
    paragraph("기본 고딕 본문", [{ type: "textStyle", attrs: { fontFamily: "system" } }]),
  ]);
  let downloads = 0;
  page.on("download", () => downloads++);
  await page.getByRole("button", { name: "Save to PC", exact: true }).click();
  await page.getByRole("button", { name: "Save as PDF", exact: true }).click();
  await expect(page.getByText("This writing uses a device font.", { exact: false })).toBeVisible();
  await expect(page.locator("html")).not.toHaveAttribute("data-printed", "yes");
  expect(downloads).toBe(0);
});

test("PDF opens and keeps link addresses that contain unpaired parentheses", async ({ page }, testInfo) => {
  const links = ["https://example.org/tag?id=1)", "https://example.org/open(", "https://example.org/wiki/Seoul_(city)", "https://example.org/제주?q=a%5Cb"];
  await restoreDocument(page, testInfo.outputPath("links.zip"), "링크", 0, () =>
    links.map((href, i) => paragraph(`링크 ${i}`, [{ type: "link", attrs: { href } }])));
  await page.getByRole("button", { name: "Save to PC", exact: true }).click();
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save as PDF", exact: true }).click();
  const pdf = await getDocument({ data: new Uint8Array(await readFile((await (await downloading).path())!)), useSystemFonts: false }).promise;
  const annotations = await (await pdf.getPage(1)).getAnnotations();
  // 한 링크도 글자 조각마다 주석이 하나씩 생긴다.
  expect([...new Set(annotations.map(annotation => annotation.url))]).toEqual(links.map(href => new URL(href).href));
});

test("PDF keeps a tall variable-font title and vector backgrounds", async ({ page }, testInfo) => {
  const title = "긴 제목도 본문과 같은 글꼴로 저장하고 한글이 깨지지 않아야 합니다";
  await restoreDocument(page, testInfo.outputPath("tall-title.zip"), title, 0, () => [
    { ...paragraph("그러데이션 배경과 겹친 글자"), attrs: { gradient: "blue", padding: 16, borderWidth: 2 } },
    paragraph("여러 줄 형광펜도 글자 뒤에만 칠해집니다. ".repeat(10), [{ type: "textStyle", attrs: { highlight: "#ffff00" } }]),
  ], "serif");
  await page.getByRole("button", { name: "Save to PC", exact: true }).click();
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save as PDF", exact: true }).click();
  const pdf = await getDocument({ data: new Uint8Array(await readFile((await (await downloading).path())!)), useSystemFonts: false }).promise;
  const sheet = await pdf.getPage(1), words = (await sheet.getTextContent()).items.map(item => "str" in item ? item.str : "").join("");
  expect(words.replace(/\s/g, "")).toContain(title.replace(/\s/g, ""));
  expect(words).toContain("그러데이션 배경과 겹친 글자");
  expect((await sheet.getOperatorList()).fnArray).toContain(OPS.shadingFill);
});

test("PDF saves glyphs outside the included fonts as one image per run and slants italics to the right", async ({ page }, testInfo) => {
  await restoreDocument(page, testInfo.outputPath("emoji.zip"), "이모지와 기울임", 0, () => [
    paragraph("앞의 글 😀 뒤의 글"),
    paragraph("SLANT", [{ type: "italic" }]),
    // 이어 쓰는 아랍 문자 다섯 자는 낱자 다섯 개가 아니라 그림 하나다.
    paragraph("مرحبا"),
  ]);
  await page.getByRole("button", { name: "Save to PC", exact: true }).click();
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save as PDF", exact: true }).click();
  const pdf = await getDocument({ data: new Uint8Array(await readFile((await (await downloading).path())!)), useSystemFonts: false }).promise;
  const sheet = await pdf.getPage(1), items = (await sheet.getTextContent()).items.flatMap(item => "str" in item ? [item] : []);
  const words = items.map(item => item.str).join("");
  expect(words).toContain("앞의 글");
  expect(words).toContain("뒤의 글");
  expect((await sheet.getOperatorList()).fnArray.filter(fn => fn === OPS.paintImageXObject).length).toBe(2);
  // 글자 행렬 [a b c d]: 오른쪽으로 눕힌 글자는 c만 양수이고 b는 0이다.
  const slanted = items.filter(item => /^[SLANT]+$/.test(item.str));
  expect(slanted.length).toBeGreaterThan(0);
  for (const item of slanted) {
    expect(item.transform[1]).toBeCloseTo(0, 5);
    expect(item.transform[2]).toBeGreaterThan(0);
  }
});

// 사진만 디코딩한 픽셀을 비교한다. PDF 본문을 화면 캡처로 저장하는 구현은 아니다.
test("PDF JPEG photos preserve all EXIF rotations and reflections", async ({ page }, testInfo) => {
  await page.goto("/");
  const jpeg = Buffer.from(await page.evaluate(() => {
    const canvas = document.createElement("canvas"); canvas.width = 80; canvas.height = 120;
    const context = canvas.getContext("2d")!;
    for (const [index, color] of ["#ff0000", "#00ff00", "#0000ff", "#ffff00"].entries()) {
      context.fillStyle = color; context.fillRect(index % 2 * 40, Math.floor(index / 2) * 60, 40, 60);
    }
    return canvas.toDataURL("image/jpeg", 1).split(",")[1];
  }), "base64");
  const media: Record<string, unknown> = {}, files: Record<string, Uint8Array> = {}, content: ContentNode[] = [];
  for (let orientation = 1; orientation <= 8; orientation++) {
    // APP1 + little-endian TIFF IFD에 Orientation 한 항목을 넣는다.
    const exif = Buffer.from("ffe1002245786966000049492a0008000000010012010300010000000100000000000000", "hex");
    exif.writeUInt16LE(orientation, 28);
    const bytes = Buffer.concat([jpeg.subarray(0, 2), exif, jpeg.subarray(2)]), id = `orientation-${orientation}`;
    media[id] = { id, originalName: `${id}.jpg`, mime: "image/jpeg", width: orientation >= 5 ? 120 : 80,
      height: orientation >= 5 ? 80 : 120, size: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
    files[`media/${id}`] = bytes;
    content.push({ type: "media", attrs: { mediaId: id, width: 120, align: "left", alt: "", caption: id } });
  }
  files["document.json"] = strToU8(JSON.stringify({ schemaVersion: 1, documentId: "exif-fixture", revision: 0, title: "사진 방향",
    locale: "ko", defaultFont: "nanum-serif", autoRenameAttachments: false, content: { type: "doc", content }, media, updatedAt: new Date().toISOString() }));
  const path = testInfo.outputPath("exif.zip"); await writeFile(path, zipSync(files));
  await page.locator('input[accept=".zip,application/zip"]').setInputFiles(path);
  await expect(page.getByText("Backup restored as a new document.")).toBeVisible();
  await expect(page.locator(".tiptap .wb-media img")).toHaveCount(8);
  const expected = await page.locator(".tiptap .wb-media img").evaluateAll(async nodes => Promise.all(nodes.map(async node => {
    const image = node as HTMLImageElement; await image.decode();
    const canvas = document.createElement("canvas"); canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d")!; context.drawImage(image, 0, 0);
    return { width: canvas.width, height: canvas.height, corners: [[10, 10], [canvas.width - 10, 10], [10, canvas.height - 10], [canvas.width - 10, canvas.height - 10]]
      .map(([x, y]) => Array.from(context.getImageData(x, y, 1, 1).data).slice(0, 3)) };
  })));
  await page.getByRole("button", { name: "Save to PC", exact: true }).click();
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save as PDF", exact: true }).click();
  const pdf = await getDocument({ data: new Uint8Array(await readFile((await (await downloading).path())!)), useSystemFonts: false }).promise;
  let index = 0;
  for (let number = 1; number <= pdf.numPages; number++) {
    const sheet = await pdf.getPage(number), operators = await sheet.getOperatorList();
    for (let op = 0; op < operators.fnArray.length; op++) {
      if (operators.fnArray[op] !== OPS.paintImageXObject) continue;
      const image = await new Promise<{ width: number; height: number; data: Uint8Array; kind: number }>(resolve => sheet.objs.get(operators.argsArray[op][0], resolve));
      const reference = expected[index++];
      expect([image.width, image.height]).toEqual([reference.width, reference.height]);
      const channels = image.kind === 3 ? 4 : 3;
      const corners = [[10, 10], [image.width - 10, 10], [10, image.height - 10], [image.width - 10, image.height - 10]]
        .map(([x, y]) => Array.from(image.data.slice((y * image.width + x) * channels, (y * image.width + x) * channels + 3)));
      expect(corners, `EXIF ${index}`).toEqual(reference.corners);
    }
  }
  expect(index).toBe(8);
});

test("Save as Word downloads a .docx with the same body text and photos as the document", async ({ page }, testInfo) => {
  const photos = 3;
  const cell = (text: string, header = false): ContentNode => ({ type: header ? "tableHeader" : "tableCell",
    attrs: { colspan: 1, rowspan: 1, colwidth: null, align: null }, content: [paragraph(text)] });
  await restoreDocument(page, testInfo.outputPath("fixture.zip"), "워드 & <저장>", photos, photo => [
    paragraph("빨간 글 English 123", [{ type: "textStyle", attrs: { color: "#ff0000", fontFamily: "serif", fontSize: 24 } }]),
    { type: "paragraph", content: [{ type: "text", text: "굵게", marks: [{ type: "bold" }] }, { type: "text", text: " 그리고 " },
      { type: "text", text: "링크", marks: [{ type: "link", attrs: { href: "https://example.com/a?b=1&c=2" } }] }] },
    photo(0, "바닷가"),
    { type: "bulletList", content: ["첫째 항목", "둘째 항목"].map(text => ({ type: "listItem", content: [paragraph(text)] })) },
    { type: "orderedList", attrs: { start: 3 }, content: ["셋", "넷"].map(text => ({ type: "listItem", content: [paragraph(text)] })) },
    photo(1, ""),
    { type: "table", content: [{ type: "tableRow", content: [cell("머리 1", true), cell("머리 2", true)] },
      { type: "tableRow", content: [cell("칸 1"), cell("칸 2 & <꺾쇠>")] }] },
    { type: "textBox", attrs: { backgroundColor: "#e8f3ff", borderColor: "#88aadd", borderWidth: 2, padding: 20 },
      content: [paragraph("글상자 안의 글")] },
    photo(2, "마지막 사진"),
  ]);
  // 편집 화면에 보이는 문단 글자를 순서대로 모은다. 워드 파일의 문단과 하나씩 맞춰 본다.
  const expected = ["워드 & <저장>", ...await page.locator(".tiptap").evaluate(root =>
    [...root.querySelectorAll("p, figcaption")].map(node => node.textContent ?? "").filter(Boolean))];
  await page.getByRole("button", { name: "Save to PC", exact: true }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("dialog", { name: "Save to PC", exact: true }).getByRole("button", { name: "Save as Word (.docx)", exact: true }).click();
  // WebKit은 한글 파일 이름을 자모로 풀어서 알려 준다.
  expect((await download).suggestedFilename().normalize("NFC")).toBe("워드 & 저장.docx");
  const entries = unzipSync(new Uint8Array(await readFile((await (await download).path())!)));
  const xml = strFromU8(entries["word/document.xml"]);
  const unescape = (text: string) => text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
  const paragraphs = [...xml.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)].map(([source]) =>
    [...source.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>|<w:tab\/>|<w:br\/>/g)]
      .map(([token, text]) => token === "<w:tab/>" ? "\t" : token === "<w:br/>" ? "\n" : unescape(text)).join(""))
    .filter(Boolean);
  expect(paragraphs).toEqual(expected);
  // 사진: 문서의 사진 수만큼 그림이 있고, 들어간 파일은 원본과 같은 바이트다.
  expect(xml.match(/<w:drawing>/g)?.length).toBe(photos);
  const media = Object.keys(entries).filter(name => name.startsWith("word/media/")).sort();
  expect(media).toEqual(Array.from({ length: photos }, (_, index) => `word/media/image${index + 1}.png`));
  const backup = unzipSync(new Uint8Array(await readFile(testInfo.outputPath("fixture.zip"))));
  for (let index = 0; index < photos; index++)
    expect(Buffer.from(entries[`word/media/image${index + 1}.png`]).equals(Buffer.from(backup[`media/photo-${index}`])), `photo ${index}`).toBe(true);
});
