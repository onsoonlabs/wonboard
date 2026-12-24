import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { cleanOutput, zipFolder } from "../../scripts/extension-output.mjs";

const { unzipSync, strFromU8 } = createRequire(resolve("packages/document/package.json"))("fflate");
const put = (root, path, text = path) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};
const temporary = t => {
  const root = mkdtempSync(join(tmpdir(), "wonboard-output-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
};

test("rebuilding removes only what the build made", t => {
  const root = temporary(t);
  const built = [".page/index.html", "chrome/old.js", "whale/old.js", "safari/old.js", "store/chrome/old.zip", "wonboard-chrome-0.1.0.zip", "wonboard-safari-0.2.0-beta.1.zip"];
  const kept = ["safari-xcode/Wonboard/Wonboard.xcodeproj/project.pbxproj", "safari-app/Build/a", "safari-app-signed/Build/b", "wonboard-notes.zip", "memo.txt"];
  for (const path of [...built, ...kept]) put(root, path);
  cleanOutput(root);
  for (const path of built) assert.equal(existsSync(join(root, path)), false, path);
  for (const path of kept) assert.equal(readFileSync(join(root, path), "utf8"), path);
});

test("the first build has nothing to clean", t => {
  assert.doesNotThrow(() => cleanOutput(join(temporary(t), "missing")));
});

test("the ZIP keeps the manifest at the top and is the same for the same files", t => {
  const root = temporary(t);
  put(root, "chrome/manifest.json", "{}");
  put(root, "chrome/_locales/ko/messages.json", "한글");
  zipFolder(join(root, "chrome"), join(root, "a.zip"));
  zipFolder(join(root, "chrome"), join(root, "b.zip"));
  const files = unzipSync(readFileSync(join(root, "a.zip")));
  assert.deepEqual(Object.keys(files).sort(), ["_locales/ko/messages.json", "manifest.json"]);
  assert.equal(strFromU8(files["_locales/ko/messages.json"]), "한글");
  assert.deepEqual(readFileSync(join(root, "a.zip")), readFileSync(join(root, "b.zip")));
});
