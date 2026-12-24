import { afterEach, expect, it, vi } from "vitest";
import * as documents from "@wonboard/document";
import { prepareImageVariants } from "../../apps/client/src/publishing";
import { copyPhoto, photoDimensions, photoZip, savedPhotoSize, savePhotoSize } from "../../apps/client/src/boardPhotos";
import { boardPosts, imageNames } from "../../apps/client/src/pcSave";

afterEach(() => vi.unstubAllGlobals());

async function photoDraft() {
  const draft = documents.newDraft();
  const bytes = Uint8Array.of(0xff, 0xd8, 0xff, 0xd9);
  draft.document.media.photo = {
    id: "photo", originalName: "garden.jpg", mime: "image/jpeg", width: 3000, height: 1500,
    size: bytes.length, sha256: await documents.sha256(bytes.buffer),
  };
  draft.blobs.photo = new Blob([bytes], { type: "image/jpeg" });
  draft.document.content.content!.push({ type: "media", attrs: { mediaId: "photo", width: 320, align: "left", caption: "", alt: "" } });
  return draft;
}

function mockCanvas() {
  const bitmap = { width: 3000, height: 1500, close: vi.fn() };
  const drawImage = vi.fn();
  const canvas = { width: 0, height: 0, getContext: () => ({ drawImage }),
    toBlob: vi.fn((done: BlobCallback, type: string) => done(new Blob(["photo"], { type }))) };
  vi.stubGlobal("createImageBitmap", vi.fn(async () => bitmap));
  vi.stubGlobal("document", { createElement: () => canvas });
  return { bitmap, canvas, drawImage };
}

it("Sites 공개 사진은 표시 폭의 두 배로 줄이고 JPEG 품질을 유지한다", async () => {
  const { bitmap, canvas, drawImage } = mockCanvas();
  vi.stubGlobal("fetch", async () => Response.json({ hash: "variant" }));
  expect(await prepareImageVariants(await photoDraft())).toEqual({ photo: "variant" });
  expect(drawImage).toHaveBeenCalledWith(bitmap, 0, 0, 640, 320);
  expect(canvas.toBlob).toHaveBeenCalledWith(expect.any(Function), "image/jpeg", 0.9);
  expect(bitmap.close).toHaveBeenCalledOnce();
});

it("긴 변을 기준으로 비율을 지키고 한도 이하인 사진과 원본 크기는 그대로 둔다", () => {
  expect(photoDimensions(3000, 2000, 2048)).toEqual({ width: 2048, height: 1365 });
  expect(photoDimensions(2000, 3000, 1280)).toEqual({ width: 853, height: 1280 });
  expect(photoDimensions(2049, 1, 2048)).toEqual({ width: 2048, height: 1 });
  expect(photoDimensions(1280, 800, 1280)).toEqual({ width: 1280, height: 800 });
  expect(photoDimensions(320, 240, 2048)).toEqual({ width: 320, height: 240 });
  expect(photoDimensions(3000, 1500, "original")).toEqual({ width: 3000, height: 1500 });
});

it("저장한 값이 잘못됐거나 읽기·쓰기가 막히면 원본 크기를 쓴다", () => {
  const blocked = () => { throw new Error("blocked"); };
  vi.stubGlobal("localStorage", { getItem: () => "1280.0", setItem: blocked });
  expect(savedPhotoSize()).toBe("original");
  expect(savePhotoSize("2048")).toBe("original");
  vi.stubGlobal("localStorage", { getItem: blocked });
  expect(savedPhotoSize()).toBe("original");
});

function mockClipboard(write: (items: { data: Record<string, Promise<Blob>> }[]) => Promise<void>) {
  vi.stubGlobal("ClipboardItem", class {
    constructor(readonly data: Record<string, Promise<Blob>>) {}
  });
  vi.stubGlobal("navigator", { clipboard: { write } });
}

it("JPEG 복사는 줄인 픽셀을 PNG로 한 번만 인코딩한다", async () => {
  const { bitmap, canvas, drawImage } = mockCanvas();
  mockClipboard(async ([item]) => { expect((await item.data["image/png"]).type).toBe("image/png"); });
  await copyPhoto(await photoDraft(), "photo", 1280);
  expect(drawImage).toHaveBeenCalledWith(bitmap, 0, 0, 1280, 640);
  expect(canvas.toBlob).toHaveBeenCalledOnce();
});

it("클립보드 쓰기가 먼저 거절돼도 사진 처리가 끝날 때까지 기다린다", async () => {
  const { bitmap } = mockCanvas();
  mockClipboard(async () => { throw new Error("denied"); });
  await expect(copyPhoto(await photoDraft(), "photo", 1280)).rejects.toThrow("denied");
  expect(bitmap.close).toHaveBeenCalledOnce();
});

it("한 장이라도 인코딩에 실패하면 비트맵과 캔버스를 놓고 ZIP 저장을 중단한다", async () => {
  const draft = await photoDraft();
  const { bitmap, canvas } = mockCanvas();
  canvas.toBlob.mockImplementationOnce(done => done(null));
  await expect(photoZip(draft, imageNames(draft.document), boardPosts(draft.document), 2048)).rejects.toThrow("invalidImage");
  expect(bitmap.close).toHaveBeenCalledOnce();
  expect([canvas.width, canvas.height]).toEqual([0, 0]);
});

it("줄인 사진도 원본 해시가 다르면 디코딩 전에 ZIP 저장을 중단한다", async () => {
  const draft = await photoDraft();
  draft.blobs.photo = new Blob(["xxxx"]);
  await expect(photoZip(draft, imageNames(draft.document), boardPosts(draft.document), 1280)).rejects.toThrow("damagedPhoto");
});

it("파일명과 헤더까지 더해 한도를 넘으면 ZIP을 만들지 않는다", async () => {
  const draft = await photoDraft();
  const names = imageNames(draft.document), posts = boardPosts(draft.document);
  const archive = await photoZip(draft, names, posts);
  const zip = vi.spyOn(documents, "zipFiles");
  const limit = documents.limits.archiveBytes;
  try {
    documents.limits.archiveBytes = archive.length - 1;
    await expect(photoZip(draft, names, posts)).rejects.toMatchObject({ code: "archiveLimit" });
    expect(zip).not.toHaveBeenCalled();
  } finally {
    documents.limits.archiveBytes = limit;
    zip.mockRestore();
  }
});

it("일반 ZIP에 담을 수 없는 장수면 빈 파일로 읽히는 ZIP을 만들지 않는다", async () => {
  const draft = await photoDraft();
  const names = imageNames(draft.document), [post] = boardPosts(draft.document);
  const zip = vi.spyOn(documents, "zipFiles").mockResolvedValue(new Uint8Array());
  try {
    await photoZip(draft, names, Array(65_534).fill(post));
    expect(Object.keys(zip.mock.calls[0][0])).toHaveLength(65_534);
    await expect(photoZip(draft, names, Array(65_535).fill(post))).rejects.toMatchObject({ code: "archiveLimit" });
    expect(zip).toHaveBeenCalledOnce();
  } finally { zip.mockRestore(); }
});
