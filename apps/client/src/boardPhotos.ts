import { DocumentError, limits, zipFiles, type Draft } from "@wonboard/document";
import { download, photoBytes, saveName, type BoardPost } from "./pcSave";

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

export async function photoZip(draft: Draft, names: Map<string, string>, posts: BoardPost[]) {
  const files: Record<string, Uint8Array> = {};
  const photos = new Map<string, Uint8Array>();
  let total = 0;
  for (const [index, post] of posts.entries()) {
    const folder = posts.length > 1 ? `part-${index + 1}/` : "";
    for (const id of new Set(post.photoIds)) {
      // 원본은 한 번만 읽어도 편마다 들어가는 사본은 크기에 모두 더한다.
      let bytes = photos.get(id);
      if (!bytes) {
        bytes = new Uint8Array(await photoBytes(draft, id));
        photos.set(id, bytes);
      }
      total += bytes.byteLength;
      if (total > limits.archiveBytes) throw new DocumentError("archiveLimit");
      files[folder + names.get(id)!] = bytes;
    }
  }
  const data = await zipFiles(files);
  if (data.byteLength > limits.archiveBytes) throw new DocumentError("archiveLimit");
  return data;
}

export async function savePhotos(draft: Draft, names: Map<string, string>, posts: BoardPost[]) {
  const data = await photoZip(draft, names, posts);
  download(new Blob([data], { type: "application/zip" }), saveName(draft.document) + "-photos.zip");
}
