// Local Sites data check only. Does not verify the actual ChatGPT editing conversation or deployment approval.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { build, runnerImport } from "vite";

const root = join(import.meta.dirname, "..");
// 지원하는 Node 22.13~22.17은 .ts를 바로 읽지 못해 Vite로 읽는다.
const { module: { createSitesTestRuntime, createSyntheticPng, syntheticPng } } =
  await runnerImport(join(root, "tests/helpers/sites-runtime.ts"), { root, configFile: false, envFile: false, logLevel: "error" });
const initial = "0000_sites-initial.sql";
const hash = bytes => createHash("sha256").update(bytes).digest("hex");

async function release(ref, dir) {
  const sha = execFileSync("git", ["rev-parse", "--verify", "--end-of-options", ref + "^{commit}"],
    { cwd: root, encoding: "utf8" }).trim();
  mkdirSync(dir);
  const archive = dir + ".tar";
  execFileSync("git", ["archive", "--output", archive, sha, "apps/server", "packages", "drizzle", "tsconfig.json"], { cwd: root });
  execFileSync("tar", ["-xf", archive, "-C", dir]);

  // Resolve workspace code from this commit, and third-party packages from the current installation.
  symlinkSync(join(root, "packages/document/node_modules"), join(dir, "packages/document/node_modules"), "dir");
  const entry = join(dir, "entry.ts");
  writeFileSync(entry, 'export { default } from "./apps/server/src/sites/worker";\nexport { newDraft } from "@wonboard/document";\n');
  await build({
    root: dir, configFile: false, envFile: false, logLevel: "error", publicDir: false,
    resolve: { alias: {
      "@wonboard/document": join(dir, "packages/document/src/index.ts"),
      "@wonboard/renderer": join(dir, "packages/renderer/src/index.tsx"),
      "react-dom/server": "react-dom/server.edge",
    } },
    ssr: { noExternal: true },
    build: { ssr: entry, rolldownOptions: { output: { entryFileNames: "worker.mjs" } } },
  });
  const worker = await import(pathToFileURL(join(dir, "dist/worker.mjs")));
  const files = readdirSync(join(dir, "drizzle")).filter(name => name.endsWith(".sql")).sort();
  const sql = new Map(files.map(name => [name, readFileSync(join(dir, "drizzle", name), "utf8")]));
  return { sha, worker, sql };
}

function client(worker, env) {
  const origin = "https://site.test";
  async function call(path, method = "GET", body, anonymous = false) {
    const headers = new Headers();
    if (!anonymous) headers.set("oai-authenticated-user-id", "owner-fixture");
    if (body !== undefined) {
      headers.set("Origin", origin);
      headers.set("Content-Type", Buffer.isBuffer(body) ? "image/png" : "application/json");
      if (!Buffer.isBuffer(body)) body = JSON.stringify(body);
    }
    const response = await worker.default.fetch(new Request(new URL(path, origin), { method, headers, body }), env);
    assert.equal(response.status, 200, `${method} ${path} returned ${response.status}`);
    return response;
  }
  return {
    json: async (...args) => (await call(...args)).json(),
    bytes: async (path, anonymous) => Buffer.from(await (await call(path, "GET", undefined, anonymous)).arrayBuffer()),
  };
}

async function verify(previous, next, runtime) {
  const { DB, MEDIA } = runtime.env;
  const before = client(previous.worker, { DB, MEDIA });
  assert.equal((await before.json("/api/sites/claim", "POST", { locale: "ko" })).owner, true);
  assert.equal((await before.json("/api/sites/setup", "POST", { accepted: true, locale: "ko" })).accepted, true);
  const original = "/api/media/photo";
  await before.json(original, "PUT", syntheticPng);
  const { document } = previous.worker.newDraft();
  document.title = "한글 공략";
  document.media.photo = { id: "photo", originalName: "capture.png", mime: "image/png",
    width: 1, height: 1, size: syntheticPng.length, sha256: hash(syntheticPng) };
  document.content.content = [
    { type: "paragraph", content: [{ type: "text", text: "이전 버전에서 쓴 글" }] },
    { type: "media", attrs: { mediaId: "photo", width: 320 } },
  ];
  const path = `/api/documents/${document.documentId}`;
  const saved = await before.json(path, "PUT", document);
  const photo = createSyntheticPng(190);
  const variant = await before.json(path + "/media/photo/variant", "PUT", photo);
  const { urls } = await before.json(path + "/publish", "POST", { revision: saved.revision, variants: { photo: variant.hash } });
  assert.deepEqual(await before.bytes(urls.photo, true), photo);

  for (const [name, sql] of previous.sql) {
    assert.equal(next.sql.get(name), sql, `Previously applied SQL changed or missing: ${name}`);
  }
  const pending = [...next.sql.keys()].filter(name => !previous.sql.has(name));
  assert(!pending.includes(initial), "Cannot reapply initial SQL");
  console.log("추가 적용 SQL", pending.join(", ") || "없음");
  for (const name of pending) runtime.sqlite.exec(next.sql.get(name));

  const after = client(next.worker, { DB, MEDIA });
  const session = await after.json("/api/sites/session");
  assert.equal(session.owner, true);
  assert.equal(session.setupRequired, false);
  const { documents } = await after.json("/api/documents");
  assert.deepEqual(documents.map(d => [d.documentId, d.title]), [[document.documentId, document.title]]);
  const loaded = await after.json(path);
  assert.deepEqual(loaded, saved);
  assert.deepEqual(loaded.content, document.content);
  assert.equal(hash(await after.bytes(original)), document.media.photo.sha256);
  assert.deepEqual(await after.bytes(urls.photo, true), photo);
  loaded.content.content[0].content[0].text = "새 버전에서 고친 글";
  const edited = await after.json(path, "PUT", loaded);
  assert.equal(edited.revision, loaded.revision + 1);
  assert.deepEqual(edited.content, loaded.content);
  assert.deepEqual(await after.json(path), edited);
  console.log("통과 — 소유자·동의, 글 목록·본문, 원본 SHA-256, 기존 공개 주소의 사진 바이트, 수정·저장·재조회");
}

const [from = "v0.1.0-beta.2", to = "v0.2.0-beta.1"] = process.argv.slice(2);
const temp = mkdtempSync(join(root, ".sites-upgrade-"));
try {
  const previous = await release(from, join(temp, "before"));
  const next = await release(to, join(temp, "after"));
  console.log(previous.sha, "→", next.sha);
  assert.equal([...previous.sql.keys()][0], initial);
  console.log("이전 적용 SQL", [...previous.sql.keys()].join(", "));
  const runtime = createSitesTestRuntime([...previous.sql.values()].join("\n"));
  try { await verify(previous, next, runtime); }
  finally { runtime.close(); }
} finally {
  rmSync(temp, { recursive: true, force: true });
}
