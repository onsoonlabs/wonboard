import { DocumentError, limits, zipFiles, type Draft } from "@wonboard/document";
import { download, photoBytes, saveName, type BoardPost } from "./pcSave";
import { renderPhoto } from "./renderPhoto";

type PhotoSize = "original" | 2048 | 1280;
const sizeKey = "wonboard-board-photo-size";

function photoSize(value: string | null): PhotoSize {
  return value === "2048" ? 2048 : value === "1280" ? 1280 : "original";
}

export function savedPhotoSize(): PhotoSize {
  try { return photoSize(localStorage.getItem(sizeKey)); } catch { return "original"; }
}

export function savePhotoSize(value: string): PhotoSize {
  const size = photoSize(value);
  try { localStorage.setItem(sizeKey, String(size)); } catch { return "original"; }
  return size;
}

export function photoDimensions(width: number, height: number, size: PhotoSize) {
  const edge = Math.max(width, height);
  if (size === "original" || edge <= size) return { width, height };
  return { width: Math.max(1, Math.round(width * size / edge)), height: Math.max(1, Math.round(height * size / edge)) };
}

async function boardPhoto(draft: Draft, id: string, size: PhotoSize, mime = draft.document.media[id].mime) {
  const bytes = await photoBytes(draft, id);
  const media = draft.document.media[id];
  if (mime === media.mime && (size === "original" || Math.max(media.width, media.height) <= size)) return bytes;
  // 복사할 때는 줄인 픽셀을 바로 PNG로 만든다.
  return renderPhoto(new Blob([bytes], { type: media.mime }), mime, bitmap => photoDimensions(bitmap.width, bitmap.height, size));
}

export async function photoBlob(draft: Draft, id: string, size: PhotoSize = "original", mime = draft.document.media[id].mime) {
  const photo = await boardPhoto(draft, id, size, mime);
  return photo instanceof Blob ? photo : new Blob([photo], { type: mime });
}

export async function copyPhoto(draft: Draft, id: string, size: PhotoSize) {
  // 클릭 안에서 쓰기를 시작한다. 권한이 먼저 거절돼도 변환이 끝나야 다음 작업을 받는다.
  const png = photoBlob(draft, id, size, "image/png");
  try { await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]); }
  finally { await png; }
}

export async function photoZip(draft: Draft, names: Map<string, string>, posts: BoardPost[], size: PhotoSize = "original") {
  const files: Record<string, Uint8Array> = {};
  const photos = new Map<string, Uint8Array>();
  // 압축 없이 묶는 ZIP은 끝 레코드 22바이트에 파일마다 두 헤더(30, 46바이트)와 이름 두 벌이 더해진다.
  let total = 22, count = 0;
  const encoder = new TextEncoder();
  for (const [index, post] of posts.entries()) {
    const folder = posts.length > 1 ? `part-${index + 1}/` : "";
    for (const id of new Set(post.photoIds)) {
      // 원본은 한 번만 읽어도 편마다 들어가는 사본은 크기에 모두 더한다.
      let bytes = photos.get(id);
      if (!bytes) {
        const photo = await boardPhoto(draft, id, size);
        bytes = new Uint8Array(photo instanceof Blob ? await photo.arrayBuffer() : photo);
        photos.set(id, bytes);
      }
      const path = folder + names.get(id)!;
      total += bytes.byteLength + 30 + 46 + 2 * encoder.encode(path).byteLength;
      // 일반 ZIP은 파일 수를 두 바이트로 적는다. 0xffff부터는 다른 형식이 필요해, 넘기면 빈 파일로 읽힌다.
      if (total > limits.archiveBytes || ++count >= 0xffff) throw new DocumentError("archiveLimit");
      files[path] = bytes;
    }
  }
  const data = await zipFiles(files);
  if (data.byteLength > limits.archiveBytes) throw new DocumentError("archiveLimit");
  return data;
}

export async function savePhotos(draft: Draft, names: Map<string, string>, posts: BoardPost[], size: PhotoSize) {
  const data = await photoZip(draft, names, posts, size);
  download(new Blob([data], { type: "application/zip" }), saveName(draft.document) + "-photos.zip");
}
