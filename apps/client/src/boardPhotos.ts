import { zipFiles, type Draft } from "@wonboard/document";
import { download, photoBytes, saveName } from "./pcSave";

export async function photoBlob(draft: Draft, id: string) {
  return new Blob([await photoBytes(draft, id)], { type: draft.document.media[id].mime });
}

async function png(draft: Draft, id: string) {
  const blob = await photoBlob(draft, id);
  if (blob.type === "image/png") return blob;
  const image = await createImageBitmap(blob);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    canvas.getContext("2d")!.drawImage(image, 0, 0);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(result => result ? resolve(result) : reject(new Error("imageEncoding")), "image/png"));
  } finally { image.close(); }
}

export function copyPhoto(draft: Draft, id: string) {
  // Start the clipboard write inside the click, before decoding the photo.
  return navigator.clipboard.write([new ClipboardItem({ "image/png": png(draft, id) })]);
}

export async function savePhotos(draft: Draft, names: Map<string, string>) {
  const files: Record<string, Uint8Array> = {};
  for (const [id, name] of names) files[name] = new Uint8Array(await photoBytes(draft, id));
  download(new Blob([await zipFiles(files)], { type: "application/zip" }), saveName(draft.document) + "-photos.zip");
}
