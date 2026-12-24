import "fake-indexeddb/auto";
import { expect, it, vi } from "vitest";
import { limits, newDraft, referencedFileIds, sha256, validateDocument, type Draft } from "@wonboard/document";
import { openDraftRepository } from "../../apps/client/src/draftRepository";
import { duplicateDraft } from "../../apps/client/src/duplicateDraft";
import { handleSitesRequest } from "../../apps/server/src/sites/worker";
import { createSitesTestRuntime, syntheticPng } from "../helpers/sites-runtime";

async function post() {
  const draft = newDraft();
  const photo = new Blob([new Uint8Array(syntheticPng)], { type: "image/png" });
  const file = new Blob(["notes"], { type: "text/plain" });
  draft.blobs = { photo, file };
  draft.document.media.photo = { id: "photo", originalName: "photo.png", mime: "image/png",
    width: 1, height: 1, size: photo.size, sha256: await sha256(await photo.arrayBuffer()) };
  draft.document.files = { file: { id: "file", originalName: "notes.txt", mime: file.type,
    size: file.size, sha256: await sha256(await file.arrayBuffer()) } };
  draft.document.content.content = [
    { type: "media", attrs: { mediaId: "photo" } },
    { type: "paragraph", content: [{ type: "fileRef", attrs: { fileId: "file", label: "notes.txt" } }] },
  ];
  return draft;
}

async function checkBytes(copy: Draft) {
  validateDocument(copy.document);
  const [fileId] = referencedFileIds(copy.document.content);
  expect(fileId).not.toBe("file");
  expect(await copy.blobs[fileId].text()).toBe("notes");
  expect(await copy.blobs.photo.arrayBuffer()).toEqual(new Uint8Array(syntheticPng).buffer);
}

it.each(["local", "extension"] as const)("reopens both originals after permanent source deletion in %s", async mode => {
  const repo = await openDraftRepository(mode, () => {});
  try {
    const source = await repo.save(await post(), 0);
    const copy = await repo.save(duplicateDraft(source, "en"), 0);
    await repo.remove(source.document.documentId, source.document.revision);
    await checkBytes(await repo.load(copy));
  } finally { repo.close(); }
});

it("keeps private Sites bytes after withdrawing and deleting the source without copying its links", async () => {
  const runtime = createSitesTestRuntime();
  vi.stubGlobal("fetch", (path: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    headers.set("origin", "https://site.test");
    headers.set("oai-authenticated-user-id", "owner-fixture");
    return handleSitesRequest(new Request(new URL(path, "https://site.test"), { ...init, headers }), runtime.env);
  });
  const repo = await openDraftRepository("sites", () => {});
  async function request(path: string, method = "GET", body?: unknown, status = 200) {
    const response = await fetch(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    expect(response.status).toBe(status);
    return response.json();
  }
  try {
    await request("/api/sites/setup", "POST", { accepted: true, locale: "en" });
    const source = await repo.save(await post(), 0);
    const path = "/api/documents/" + source.document.documentId;
    const variant = await fetch(path + "/media/photo/variant", {
      method: "PUT", headers: { "Content-Type": "image/png" }, body: source.blobs.photo,
    });
    await request(path + "/publish", "POST", { revision: 1, variants: { photo: (await variant.json()).hash } });
    const share = await request("/api/files/file/share", "POST", { revision: 1, operationId: "create" }, 201);
    const copy = await repo.save(duplicateDraft(source, "en"), 0);
    expect(await request("/api/documents/" + copy.document.documentId + "/publications")).toEqual([]);
    await request(path + "/publications", "DELETE");
    await request("/api/file-shares/" + share.id, "DELETE", { revision: share.revision, operationId: "delete" });
    expect(await request("/api/file-shares")).toEqual([]);
    await checkBytes(await repo.load(copy));
    await repo.remove(source.document.documentId, 1, { deletionIntent: "manual" });
    await request("/api/files/file", "PATCH", { revision: 1, trashedAt: "requested" });
    await request("/api/files/file", "DELETE", { revision: 2 });
    await request("/api/files/cleanup", "POST", {});
    await checkBytes(await repo.load(copy));
  } finally { repo.close(); vi.unstubAllGlobals(); runtime.close(); }
});

it("copies only referenced assets and writing settings into a new active draft", async () => {
  const source = await post();
  const { document, blobs } = source;
  document.media.undo = { ...document.media.photo, id: "undo" };
  document.files!.unused = { ...document.files!.file, id: "unused" };
  blobs.undo = blobs.photo;
  blobs.unused = blobs.file;
  Object.assign(document, { title: "원문", revision: 7, trashedAt: document.updatedAt,
    autoRenameAttachments: false, publications: ["old"], shareUrl: "old", conflict: true });
  const copy = duplicateDraft(source, "ko");
  expect(copy.document.documentId).not.toBe(document.documentId);
  expect(copy.document).toMatchObject({ title: "원문 사본", revision: 0, autoRenameAttachments: false });
  for (const key of ["trashedAt", "publications", "shareUrl", "conflict"]) expect(copy.document).not.toHaveProperty(key);
  await checkBytes(copy);
  const [id] = referencedFileIds(copy.document.content);
  expect(Object.keys(copy.document.files!)).toEqual([id]);
  expect(Object.keys(copy.document.media)).toEqual(["photo"]);
  expect(Object.keys(copy.blobs).sort()).toEqual([id, "photo"].sort());
  expect(referencedFileIds(document.content)).toEqual(["file"]);
  expect(document.title).toBe("원문");
});

it("fits the localized suffix without splitting emoji or naming an untitled post", () => {
  const source = newDraft();
  expect(duplicateDraft(source, "en").document.title).toBe("");
  const prefix = "a".repeat(limits.title - 6);
  source.document.title = prefix + "👩‍💻!";
  expect(duplicateDraft(source, "en").document.title).toBe(prefix + " copy");
  expect(duplicateDraft(source, "ko").document.title).toBe(prefix + " 사본");
  source.document.title = prefix + "a😀안녕";
  expect(duplicateDraft(source, "ko").document.title).toBe(prefix + "a😀 사본");
});
