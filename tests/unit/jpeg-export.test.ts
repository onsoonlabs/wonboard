import { expect, it } from "vitest";
import { publicJpeg } from "../../apps/client/src/jpegExport";
import { unzipSync } from "../../packages/document/node_modules/fflate";
import { markdownFile } from "../../apps/client/src/pcSave";
import { wordFile } from "../../apps/client/src/wordSave";
import { readImage } from "../../apps/server/src/sites/http";
import { photoBlob } from "../../apps/client/src/boardPhotos";
import { exifOrientation, newDraft, sha256, exportBackup } from "@wonboard/document";

// A GPS latitude of 999 degrees is deliberately outside the real range.
function taggedPhoto(orientation = 6) {
  const app = new Uint8Array(90), view = new DataView(app.buffer);
  app.set([0xff, 0xe1, 0, 88, 69, 120, 105, 102, 0, 0, 77, 77, 0, 42, 0, 0, 0, 8, 0, 2]);
  app.set([1, 18, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0], 20);
  app.set([0x88, 0x25, 0, 4, 0, 0, 0, 1, 0, 0, 0, 38], 32);
  app.set([0, 1, 0, 2, 0, 5, 0, 0, 0, 3, 0, 0, 0, 56], 48);
  view.setUint32(66, 999);
  for (const offset of [70, 78, 86]) view.setUint32(offset, 1);
  const scan = [0xff, 0xda, 0, 2, 4, 0xff, 0, 5, 0xff, 0xd9];
  return { photo: Uint8Array.of(0xff, 0xd8, ...app, ...scan), scan };
}

it("keeps only the orientation and the original compressed scan", () => {
  const { photo, scan } = taggedPhoto();
  const output = publicJpeg(photo.buffer);
  expect(exifOrientation(new DataView(output), 4, 34)).toBe(6);
  expect(new DataView(output).getUint16(20, true)).toBe(1);
  expect([...new Uint8Array(output).slice(38)]).toEqual(scan);
  expect(photo.byteLength).toBe(102);
});

function upload(photo: Uint8Array<ArrayBuffer>) {
  return readImage(new Request("https://example.test", {
    method: "PUT", headers: { "Content-Type": "image/jpeg" }, body: photo,
  }));
}

it.each([
  ["orientation 0", 31, 0],
  ["orientation 9", 31, 9],
  ["bad TIFF magic", 15, 0],
  ["bad byte order", 12, 0],
  ["IFD outside APP1", 19, 200],
] as const)("drops unreadable EXIF including GPS for %s", async (_, offset, value) => {
  const { photo, scan } = taggedPhoto();
  photo[offset] = value;
  await expect(upload(photo)).rejects.toMatchObject({ status: 400, message: "invalidImage" });
  expect(new Uint8Array(publicJpeg(photo.buffer))).toEqual(Uint8Array.of(0xff, 0xd8, ...scan));
});

it("keeps a readable rotation without GPS when the IFD entry count is too large", async () => {
  const { photo } = taggedPhoto();
  const clean = publicJpeg(photo.buffer);
  photo[21] = 9;
  await expect(upload(photo)).rejects.toMatchObject({ status: 400, message: "invalidImage" });
  expect(publicJpeg(photo.buffer)).toEqual(clean);
});

it.each([[0, 0], [0xff, 0], [0xff, 0xd0]])("handles padding or standalone bytes after the frame header (%i, %i) and removes GPS", (a, b) => {
  const { photo } = taggedPhoto();
  const frame = [0xff, 0xc0, 0, 11, 8, 0, 2, 0, 3, 1, 1, 0x11, 0];
  const padded = Uint8Array.of(0xff, 0xd8, ...frame, a, b, ...photo.subarray(2));
  const clean = new Uint8Array(publicJpeg(photo.buffer));
  const output = new Uint8Array(publicJpeg(padded.buffer));
  const kept = a === 0xff ? [a, b] : [];
  expect(output).toEqual(Uint8Array.of(0xff, 0xd8, ...frame, ...kept, ...clean.subarray(2)));
});

it.each([6, 0])("removes GPS from board, Markdown and Word photos and leaves the backup intact (orientation %i)", async (orientation) => {
  const { photo } = taggedPhoto(orientation);
  const draft = newDraft();
  draft.document.media.photo = {
    id: "photo", originalName: "portrait.jpg", mime: "image/jpeg", width: 2, height: 3,
    size: photo.length, sha256: await sha256(photo.buffer),
  };
  draft.blobs.photo = new Blob([photo], { type: "image/jpeg" });
  draft.document.content.content!.push({ type: "media", attrs: { mediaId: "photo", width: 320, align: "left", caption: "", alt: "" } });
  const clean = publicJpeg(photo.buffer);
  expect(await (await photoBlob(draft, "photo")).arrayBuffer()).toEqual(clean);
  for (const save of [markdownFile, wordFile]) {
    const archive = unzipSync(new Uint8Array(await (await save(draft)).blob.arrayBuffer()));
    const jpeg = Object.entries(archive).find(([name]) => /\.jpe?g$/i.test(name))?.[1];
    expect(jpeg).toEqual(new Uint8Array(clean));
  }
  const backup = unzipSync(new Uint8Array(await (await exportBackup(draft)).arrayBuffer()));
  expect(backup["media/photo"]).toEqual(photo);
});
