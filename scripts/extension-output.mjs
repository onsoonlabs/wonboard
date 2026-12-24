// 확장 빌드의 출력 폴더를 정리하고 브라우저별 ZIP을 만든다.
import { readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { targets } from "../apps/extension/manifests.mjs";

const { zipSync } = createRequire(new URL("../packages/document/package.json", import.meta.url))("fflate");
const zipName = new RegExp(`^wonboard-(${targets.join("|")})-.+\\.zip$`);

// 빌드가 만든 것만 지운다. 같은 폴더의 Xcode 프로젝트(safari-xcode 등)는 개발자가 직접 고친 것일 수 있다.
export function cleanOutput(out) {
  for (const name of [".page", "store", ...targets]) rmSync(join(out, name), { recursive: true, force: true });
  let names = [];
  try { names = readdirSync(out); } catch (error) { if (error.code !== "ENOENT") throw error; }
  for (const name of names) if (zipName.test(name)) rmSync(join(out, name));
}

// manifest.json이 ZIP 최상위에 오고, 경로는 운영체제와 상관없이 "/"로 나눈다. 시각을 고정해 같은 내용이면 같은 ZIP이 된다.
export function zipFolder(dir, file) {
  const entries = {};
  for (const path of readdirSync(dir, { recursive: true }).sort())
    if (statSync(join(dir, path)).isFile()) entries[path.replaceAll("\\", "/")] = readFileSync(join(dir, path));
  writeFileSync(file, zipSync(entries, { level: 9, mtime: new Date(1980, 0, 1) }));
}
