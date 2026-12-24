// Builds the browser extension into dist-extension/{chrome,whale,safari} and a ZIP for
// each. The editor page is built once; each folder adds its own manifest.json.
import { build } from "vite";
import { cpSync, linkSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { extensionManifest, targets } from "../apps/extension/manifests.mjs";
import { cleanOutput, zipFolder } from "./extension-output.mjs";

const out = "dist-extension";
const { version } = JSON.parse(readFileSync("package.json", "utf8"));
cleanOutput(out);
await build({ configFile: "vite.extension.config.ts", mode: "extension", logLevel: "warn" });
// 글꼴 샌드박스 페이지(출처가 "null")는 모듈 스크립트를 싣지 못하므로 일반 스크립트(IIFE)로 따로 만든다.
await build({ configFile: false, logLevel: "warn", build: { outDir: `${out}/.page`, emptyOutDir: false,
  lib: { entry: "apps/extension/src/fontSandbox.ts", formats: ["iife"], name: "wonboardFontSandbox", fileName: () => "font-sandbox.js" } } });
cpSync("apps/extension/static/font-sandbox.html", `${out}/.page/font-sandbox.html`);

// Fail the build instead of shipping a page that the extension CSP would block.
for (const file of readdirSync(`${out}/.page`, { recursive: true })) {
  if (!/\.(html|js)$/.test(file)) continue;
  const text = readFileSync(`${out}/.page/${file}`, "utf8");
  if (file.endsWith(".html") && /<script(?![^>]*\ssrc="\/)[^>]*>/.test(text)) throw new Error(`Inline or remote script in ${file}`);
  if (/\b(?:import|importScripts)\(\s*["'`]https?:/.test(text)) throw new Error(`Remote script import in ${file}`);
}

for (const target of targets) {
  const dir = `${out}/${target}`;
  cpSync(`${out}/.page`, dir, { recursive: true });
  cpSync("apps/extension/static/_locales", `${dir}/_locales`, { recursive: true });
  mkdirSync(`${dir}/icons`, { recursive: true });
  for (const size of [16, 32, 48, 128]) cpSync(`apps/client/src/assets/icons/icon-${size}.png`, `${dir}/icons/icon-${size}.png`);
  const manifest = extensionManifest(target, version);
  if (manifest.background) cpSync("apps/extension/static/background.js", `${dir}/background.js`);
  if (!manifest.sandbox) for (const file of ["font-sandbox.html", "font-sandbox.js"]) rmSync(`${dir}/${file}`);
  writeFileSync(`${dir}/manifest.json`, `${JSON.stringify(manifest, null, 2)}\n`);
  const zip = `wonboard-${target}-${version}.zip`;
  zipFolder(dir, `${out}/${zip}`);
  console.log(`${dir}  ${out}/${zip}  ${(statSync(`${out}/${zip}`).size / 1024 / 1024).toFixed(2)} MiB`);
}
rmSync(`${out}/.page`, { recursive: true, force: true });

// 스토어 제출 꾸러미(docs/install/store-submission.md). 설명문과 스크린샷은 apps/extension/store에서,
// 아이콘은 정본 아이콘을 줄인 앱 아이콘에서 가져오고, 각 스토어 폴더에 그 스토어의 ZIP을 둔다(하드 링크).
const store = `${out}/store`;
cpSync("apps/extension/store", store, { recursive: true });
mkdirSync(`${store}/icons`, { recursive: true });
for (const size of [128, 1024]) cpSync(`apps/client/src/assets/icons/icon-${size}.png`, `${store}/icons/icon-${size}.png`);
for (const target of targets) linkSync(`${out}/wonboard-${target}-${version}.zip`, `${store}/${target}/wonboard-${target}-${version}.zip`);
console.log(`${store}  스토어 제출 꾸러미`);
