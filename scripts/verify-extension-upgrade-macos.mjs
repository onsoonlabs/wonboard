// 설치된 일반 Chrome에서 확장을 새 빌드로 바꾸고 확장 카드의 새로고침(↻)을 눌러도 글과 사진이
// 남는지 확인한다(#110). Playwright의 Chromium 시험은 새 프로필로 한 빌드만 띄우므로 이 경로를 보지 못한다.
// 두 커밋을 임시 폴더에서 빌드하고, 새 시험용 프로필 하나와 확장 폴더 하나를 끝까지 쓴다.
// 폴더 등록만 파일 선택 창 대신 CDP로 하고, 새로고침은 chrome://extensions의 실제 단추를 누른다.
// 실행: node scripts/verify-extension-upgrade-macos.mjs --candidate <저장 형식을 올린 커밋> [--base origin/main]
// 두 빌드의 저장 형식이 같으면 바로 실패한다. 형식 이전 없이 새로고침만 보려면 --same-format을 붙인다.
// 실패하면 0이 아닌 코드로 끝나고 시험 자료를 남긴다. 평소 쓰는 프로필은 건드리지 않는다.
import { chromium, expect } from "@playwright/test";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { crc32, deflateSync } from "node:zlib";
import { onlyAppended, requireMigration } from "./extension-upgrade-checks.mjs";

const { unzipSync } = createRequire(resolve("packages/document/package.json"))("fflate");
const chromePath = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const { values: args } = parseArgs({ options: {
  base: { type: "string", default: "origin/main" }, candidate: { type: "string", default: "HEAD" },
  "same-format": { type: "boolean", default: false } } });
if (process.platform !== "darwin" || !existsSync(chromePath)) throw new Error("macOS와 설치된 Google Chrome이 필요합니다.");

const run = (command, argv, cwd = ".") => execFileSync(command, argv, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
const work = mkdtempSync(join(tmpdir(), "wonboard-upgrade-"));
const extension = join(work, "extension"), builds = {};
let chrome, passed = false;

/** 색이 다른 합성 PNG. 사진 두 장의 해시가 서로 다르다. */
function png(red, green, blue) {
  const width = 320, height = 160;
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]), size = Buffer.alloc(4), crc = Buffer.alloc(4);
    size.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, Buffer.from([red, green, blue]))]);
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", header),
    chunk("IDAT", deflateSync(Buffer.concat(Array(height).fill(row)))), chunk("IEND", Buffer.alloc(0))]);
}

function checkout(name, ref) {
  const sha = run("git", ["rev-parse", "--verify", `${ref}^{commit}`]), folder = join(work, name);
  run("git", ["worktree", "add", "--detach", folder, sha]);
  builds[name] = { sha, folder };
  const version = /indexedDB\.open\(name, (\d+)\)/.exec(readFileSync(join(folder, "apps/client/src/storage.ts"), "utf8"))?.[1];
  if (!version) throw new Error(`${name}: 저장 형식 버전을 읽지 못했습니다.`);
  builds[name].db = Number(version);
}
function build(name) {
  const { folder } = builds[name];
  run("npx", ["-y", "pnpm@11.19.0", "install", "--frozen-lockfile", "--prefer-offline"], folder);
  run("npx", ["-y", "pnpm@11.19.0", "build:extension"], folder);
  builds[name].output = join(folder, "dist-extension/chrome");
}

async function openEditor(context, id) {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${id}/index.html`);
  await page.locator(".app-bar select").selectOption("en");
  await expect(page.getByRole("textbox", { name: "Add title" })).toBeVisible({ timeout: 20000 });
  return page;
}
const saved = page => expect(page.locator(".save-state")).toHaveText("Saved locally", { timeout: 10000 });
const databaseVersion = page => page.evaluate(async () => (await indexedDB.databases()).find(db => db.name === "wonboard-writer-v1")?.version);

/** 사진이 모두 뜬 뒤 본문을 위에서부터 적는다. 글은 문장으로, 사진은 원본의 해시로. */
async function writing(page, photos) {
  await expect(page.getByRole("textbox", { name: "Add title" })).toHaveValue("이전 시험");
  const images = page.locator(".tiptap .wb-media img");
  await expect(images).toHaveCount(photos);
  await expect.poll(() => images.evaluateAll(items => items.every(image => image.complete && image.naturalWidth === 320))).toBe(true);
  return page.locator(".tiptap").evaluate(async editor => {
    const items = [];
    for (const block of editor.children) {
      const image = block.querySelector(".wb-media img, img");
      if (image) {
        const digest = await crypto.subtle.digest("SHA-256", await (await fetch(image.src)).arrayBuffer());
        items.push([...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join(""));
      } else if (block.textContent.trim()) items.push(block.textContent.trim());
    }
    return items;
  });
}

try {
  checkout("base", args.base);
  checkout("candidate", args.candidate);
  requireMigration(builds.base.db, builds.candidate.db, args["same-format"]);
  build("base");
  build("candidate");
  const { base, candidate } = builds;
  run("ditto", [base.output, extension]);

  chrome = spawn(chromePath, [`--user-data-dir=${join(work, "profile")}`, "--remote-debugging-port=0",
    "--enable-unsafe-extension-debugging", "--no-first-run", "--no-default-browser-check", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  const endpoint = await new Promise((done, fail) => {
    let output = "";
    chrome.stderr.on("data", data => { output += data; const found = /ws:\/\/\S+/.exec(output); if (found) done(found[0]); });
    chrome.once("exit", () => fail(new Error("Chrome이 바로 종료됐습니다.")));
    setTimeout(() => fail(new Error("Chrome에 연결하지 못했습니다.")), 30000).unref();
  });
  const browser = await chromium.connectOverCDP(endpoint), context = browser.contexts()[0];
  const { id } = await (await browser.newBrowserCDPSession()).send("Extensions.loadUnpacked", { path: extension });

  // 1. 이전 빌드에서 글과 사진 두 장을 쓰고 백업을 받는다.
  const photos = [png(200, 60, 40), png(40, 90, 200)], hashes = photos.map(sha256);
  let page = await openEditor(context, id);
  await page.getByRole("textbox", { name: "Add title" }).fill("이전 시험");
  await page.getByRole("textbox", { name: "Document body", exact: true }).fill("첫 문장");
  for (const [index, buffer] of photos.entries()) {
    await page.locator('input[type=file][accept="image/png,image/jpeg"]').setInputFiles({ name: `${index}.png`, mimeType: "image/png", buffer });
    await expect(page.locator(".tiptap .wb-media img")).toHaveCount(index + 1);
  }
  await saved(page);
  await page.close();
  page = await openEditor(context, id);
  const before = await writing(page, 2);
  expect(before[0]).toBe("첫 문장");
  expect(before.slice(1).sort()).toEqual([...hashes].sort());
  expect(await databaseVersion(page)).toBe(base.db);
  await page.getByRole("button", { name: "Save to PC", exact: true }).click();
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download backup (.zip)", exact: true }).click();
  const entries = unzipSync(new Uint8Array(readFileSync(await (await downloading).path())));
  expect(entries["document.json"]).toBeTruthy();
  expect(Object.keys(entries).filter(name => name.startsWith("media/")).map(name => sha256(entries[name])).sort()).toEqual([...hashes].sort());
  await page.close();

  // 2. 같은 폴더를 새 빌드로 바꾸고 기존 카드의 새로고침을 누른다.
  run("ditto", [candidate.output, extension]);
  const manager = await context.newPage();
  await manager.goto("chrome://extensions/");
  const developer = manager.locator("#devMode");
  if (await developer.getAttribute("aria-pressed") !== "true") await developer.click();
  const card = manager.locator(`extensions-item[id="${id}"]`);
  await card.locator("#dev-reload-button").click();
  await expect(manager.locator("cr-toast[open]")).toBeVisible();
  await expect(manager.locator("extensions-item")).toHaveCount(1);
  await expect(card).toHaveCount(1);

  // 3. ZIP을 가져오지 않고 열어 그대로인지 보고, 고쳐서 다시 연다.
  page = await openEditor(context, id);
  expect(await writing(page, 2)).toEqual(before);
  expect(await databaseVersion(page)).toBe(candidate.db);
  await page.locator(".tiptap").press("ControlOrMeta+ArrowDown");
  await page.keyboard.type("둘째 문장");
  await saved(page);
  await page.close();
  page = await openEditor(context, id);
  const after = await writing(page, 2);
  if (!onlyAppended(before, after, "둘째 문장")) throw new Error(`본문 순서가 달라졌습니다: ${JSON.stringify({ before, after })}`);
  expect(chrome.exitCode).toBeNull();
  passed = true;
  console.log(JSON.stringify({ 결과: "통과", macOS: run("sw_vers", ["-productVersion"]), Chrome: browser.version(), base: base.sha,
    candidate: candidate.sha, 확장ID유지: id, IndexedDB: `${base.db} → ${candidate.db}`, 본문순서: after, 브라우저재시작: false }, null, 2));
  await browser.close();
} finally {
  if (chrome && chrome.exitCode === null) { chrome.kill(); await new Promise(done => chrome.once("exit", done)); }
  for (const { folder } of Object.values(builds)) run("git", ["worktree", "remove", "--force", folder]);
  if (passed) rmSync(work, { recursive: true, force: true });
  else console.error(`실패했습니다. 시험 자료: ${work}`);
}
