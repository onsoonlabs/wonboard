import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { handleSitesRequest } from "../../apps/server/src/sites/worker";
import { createSitesTestRuntime } from "../helpers/sites-runtime";

// 파일을 남기는 조건은 사용량 화면, 정리 후보 조회, 삭제 직전 선점이 함께 쓴다.
// 세 곳이 같은 답을 내는지 서버 시각을 1ms 단위로 고정해 확인한다.
const start = Date.parse("2030-01-31T00:00:00.123Z"), month = 30 * 86400000, grace = 300000;
let f: ReturnType<typeof createSitesTestRuntime>, now = start;
const sql = (text: string, ...values: (string | number | null)[]) => f.sqlite.prepare(text).run(...values);
const state = (id: string) => f.sqlite.prepare("SELECT state FROM file_objects WHERE id=?").get(id)?.state;
async function call(path: string, method = "GET") {
  const response = await handleSitesRequest(new Request(`https://site.test${path}`, { method,
    headers: { origin: "https://site.test", "oai-authenticated-user-id": "owner-fixture", "content-type": "application/json" },
    body: method === "POST" ? JSON.stringify({ accepted: true, locale: "en" }) : undefined }), f.env);
  expect(response.status).toBe(200);
  return response.json();
}
const cleanup = () => call("/api/files/cleanup", "POST");
async function reasons(id: string) {
  const { objects } = await call("/api/files/usage");
  return objects.find((object: { id: string }) => object.id === id)?.reasons;
}
function object(id: string, key = `files/${id}`, retryAt = 0) {
  sql("INSERT INTO file_objects(id,object_key,state,lease_until,retry_at,size) VALUES (?,?,'ready',0,?,5)", id, key, retryAt);
  f.files.set(key, { bytes: new ArrayBuffer(5), mime: "text/plain" });
}
const libraryFile = (id: string, pinned: number, trashedAt: string | null = null) =>
  sql("INSERT INTO library_files VALUES (?,?,1,'{}',?,'2030-01-01',?,?)", `file-${id}`, id, `${id}.txt`, trashedAt, pinned);
const share = (id: string, expiresAt: number | null, revoked: number) =>
  sql("INSERT INTO file_shares VALUES (?,?,?,1,?,?,'op',?,'2030-01-01')", `share-${id}`, `file-${id}`, `token-${id}`, expiresAt, revoked, `create-${id}`);
function version(id: string, retiredAt: number | null, objectId?: string) {
  sql("INSERT INTO snapshot_versions VALUES (?,'post',1,'',?)", id, retiredAt);
  if (objectId) sql("INSERT INTO snapshot_assets VALUES (?,'photo',?,'image/png')", id, objectId);
}
const currentVersion = (id: string) =>
  sql("INSERT INTO snapshots VALUES ('post','doc','Post','token',?,1,NULL,0,'op','create',0)", id);

beforeEach(async () => {
  now = start;
  f = createSitesTestRuntime();
  f.sqlite.function("strftime", (format, time) => {
    const value = time === "now" ? now : Date.parse(String(time));
    if (!Number.isFinite(value)) return null;
    return format === "%s" ? String(Math.floor(value / 1000)) : new Date(value).toISOString().slice(17, 23);
  });
  await call("/api/sites/setup", "POST");
  // 색인을 끝내 놓는다. 끝나지 않은 색인은 따로 확인한다.
  for (let i = 0; i < 3; i++) await cleanup();
  expect((await call("/api/files/usage")).backfill.complete).toBe(true);
});
afterEach(() => f.close());

describe("Sites storage cleanup", () => {
  const trashedAt = (age: number) => new Date(start - age).toISOString();
  const cases: [string, string[], () => void][] = [
    ["nothing refers to it", [], () => {}],
    ["in the library", ["library"], () => libraryFile("a", 1)],
    ["removed from the library", [], () => libraryFile("a", 0)],
    ["in the trash for 1ms less than 30 days", ["library"], () => libraryFile("a", 1, trashedAt(month - 1))],
    ["in the trash for exactly 30 days", [], () => libraryFile("a", 1, trashedAt(month))],
    ["in the trash since an unreadable time", ["library"], () => libraryFile("a", 1, "someday")],
    ["used by a document after leaving the library", ["documents"], () => { libraryFile("a", 0); sql("INSERT INTO document_file_refs VALUES ('doc','file-a')"); }],
    ["shared by a live link", ["distribution"], () => { libraryFile("a", 0); share("a", null, 0); }],
    ["shared by an expired link", ["distribution"], () => { libraryFile("a", 0); share("a", start - 1, 0); }],
    ["shared by a revoked link", ["distribution"], () => { libraryFile("a", 0); share("a", null, 1); }],
    ["a distributed photo taken offline", ["distribution"], () => sql("INSERT INTO publications VALUES ('p','doc','photo','files/a','image/png','p.png',0)")],
    ["in the current version of a shared post", ["snapshots"], () => version("v", null, "a")],
    ["in a version replaced 1ms less than 5 minutes ago", ["snapshots"], () => version("v", start - grace + 1, "a")],
    ["in a version replaced exactly 5 minutes ago", [], () => version("v", start - grace, "a")],
    ["held by several references", ["library", "documents", "distribution", "snapshots"], () => {
      libraryFile("a", 1); share("a", null, 0); version("v", null, "a"); sql("INSERT INTO document_file_refs VALUES ('doc','file-a')");
    }],
    ["reserved by an upload", ["upload"], () => sql("UPDATE file_objects SET lease_until=? WHERE id='a'", start + 1)],
    ["reserved until exactly now", [], () => sql("UPDATE file_objects SET lease_until=? WHERE id='a'", start)],
  ];
  for (const [name, expected, arrange] of cases) it(`shows the same reasons that decide whether a file stays: ${name}`, async () => {
    object("a"); arrange();
    expect(await reasons("a")).toEqual(expected);
    expect((await call("/api/files/usage")).pendingBytes).toBe(expected.length ? 0 : 5);
    expect(await cleanup()).toMatchObject({ deleted: expected.length ? 0 : 1, failed: 0, reclaimedBytes: expected.length ? 0 : 5 });
    expect(f.files.has("files/a")).toBe(expected.length > 0);
    expect(state("a")).toBe(expected.length ? "ready" : "deleted");
  });

  it("collects a file as soon as its last deadline passes", async () => {
    object("a"); libraryFile("a", 1, trashedAt(month - 1));
    expect((await cleanup()).deleted).toBe(0);
    now++;
    expect((await cleanup()).deleted).toBe(1);
  });

  for (const [name, attach] of [
    ["a document", () => sql("INSERT INTO document_file_refs VALUES ('doc','file-b')")],
    ["a share", () => share("b", null, 0)],
    ["a shared post", () => version("v", null, "b")],
    ["an upload reservation", () => sql("UPDATE file_objects SET lease_until=? WHERE id='b'", start + 1)],
  ] as const) it(`keeps a file that ${name} takes after it was listed for cleanup`, async () => {
    for (const id of ["a", "b"]) { object(id); libraryFile(id, 0); }
    const remove = f.env.MEDIA.delete!;
    const removed: string[] = [];
    // a를 지우는 사이 b에 새 참조가 생긴다. b는 이미 같은 후보 목록에 있다.
    f.env.MEDIA.delete = async key => { removed.push(key); if (key === "files/a") attach(); await remove(key); };
    expect(await cleanup()).toMatchObject({ deleted: 1, failed: 0 });
    expect(removed).toEqual(["files/a"]);
    expect(state("b")).toBe("ready");
    expect(f.files.has("files/b")).toBe(true);
  });

  it("retries a failed deletion after one minute and reports it as failed until then", async () => {
    object("a");
    const remove = f.env.MEDIA.delete!;
    f.env.MEDIA.delete = async () => { throw new Error("offline"); };
    expect(await cleanup()).toEqual({ deleted: 0, failed: 1, reclaimedBytes: 0, backgroundService: false });
    expect(state("a")).toBe("deleting");
    expect(await call("/api/files/usage")).toMatchObject({ pendingBytes: 5, failedBytes: 5 });
    f.env.MEDIA.delete = remove;
    now += 59999;
    expect(await cleanup()).toMatchObject({ deleted: 0, failed: 0 });
    now++;
    expect(await cleanup()).toMatchObject({ deleted: 1, reclaimedBytes: 5 });
    expect(f.sqlite.prepare("SELECT attempts FROM file_objects WHERE id='a'").get()).toEqual({ attempts: 2 });
  });

  it("handles twenty files at a time, the longest waiting first", async () => {
    for (let i = 0; i < 21; i++) object(`o${String(i).padStart(2, "0")}`, undefined, 21 - i);
    expect(await cleanup()).toMatchObject({ deleted: 20 });
    expect(state("o00")).toBe("ready");
    expect(await cleanup()).toMatchObject({ deleted: 1 });
  });

  it("drops only replaced post versions after five minutes, twenty at a time", async () => {
    const versions = () => f.sqlite.prepare("SELECT id FROM snapshot_versions ORDER BY id").all().map(row => row.id);
    const assets = () => f.sqlite.prepare("SELECT version_id FROM snapshot_assets ORDER BY version_id").all().map(row => row.version_id);
    object("a"); libraryFile("a", 1);
    for (let i = 0; i < 21; i++) version(`old${String(i).padStart(2, "0")}`, start - grace - i, "a");
    version("recent", start - grace + 1, "a");
    // 되돌린 버전처럼 교체 시각이 남아 있어도 지금 보이는 버전은 지우지 않는다.
    version("shown", start - grace - 100, "a"); currentVersion("shown");
    await cleanup();
    expect(versions()).toEqual(["old00", "recent", "shown"]);
    expect(assets()).toEqual(["old00", "recent", "shown"]);
    await cleanup();
    expect(versions()).toEqual(["recent", "shown"]);
    now++;
    await cleanup();
    expect(versions()).toEqual(["shown"]);
    expect(assets()).toEqual(["shown"]);
  });

  it("leaves old distributed photos alone until every document is indexed", async () => {
    object("legacy", "publications/old"); object("a");
    sql("UPDATE storage_backfill SET phase='documents',cursor=''");
    expect(await reasons("legacy")).toEqual(["backfill"]);
    // 첫 정리는 글 색인만 끝낸다. 새 파일은 색인과 상관없이 정리한다.
    expect(await cleanup()).toMatchObject({ deleted: 1 });
    expect(state("legacy")).toBe("ready");
    sql("INSERT INTO storage_backfill_failures VALUES ('doc','unreadableDocument')");
    for (let i = 0; i < 3; i++) await cleanup();
    expect(await reasons("legacy")).toEqual(["backfill"]);
    expect(state("legacy")).toBe("ready");
    sql("DELETE FROM storage_backfill_failures");
    expect(await reasons("legacy")).toEqual([]);
    expect(await cleanup()).toMatchObject({ deleted: 1 });
  });
});
