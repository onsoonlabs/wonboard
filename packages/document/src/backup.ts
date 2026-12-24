import { zip, unzip, strToU8, strFromU8, type Zippable } from "fflate";
import { checksum } from "./storedZip";
import {
  DocumentError,
  limits,
  sha256,
  validateDocument,
  validateDocumentEnvelope,
  withoutUnusedMedia,
  inspectImageBytes,
  type Draft,
  type WriterDocument,
} from "./index";

/**
 * 압축 없이 묶는다. 사진은 이미 압축된 형식이라 다시 줄지 않는다.
 * 글처럼 줄어드는 파일만 `[바이트, { level }]`로 넘겨 따로 압축한다.
 */
export const zipFiles = (files: Zippable) =>
  new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) =>
    zip(files, { level: 0 }, (error, result) =>
      error ? reject(error) : resolve(result as Uint8Array<ArrayBuffer>),
    ),
  );

export async function exportBackup(draft: Draft): Promise<Blob> {
  draft = withoutUnusedMedia(draft);
  const files: Record<string, Uint8Array> = {
    "document.json": strToU8(JSON.stringify(draft.document)),
  };
  let total = files["document.json"].byteLength;
  if (total > Math.min(limits.documentBytes, limits.archiveBytes)) throw new DocumentError("archiveLimit");
  for (const media of Object.values(draft.document.media)) {
    const blob = draft.blobs[media.id];
    if (!blob || blob.size !== media.size)
      throw new DocumentError("missingMedia");
    total += blob.size;
    if (total > limits.archiveBytes) throw new DocumentError("archiveLimit");
    const buffer = await blob.arrayBuffer();
    if ((await sha256(buffer)) !== media.sha256)
      throw new DocumentError("corruptBackup");
    files[`media/${media.id}`] = new Uint8Array(buffer);
  }
  for (const file of Object.values(draft.document.files ?? {})) {
    const blob = draft.blobs[file.id];
    if (!blob || blob.size !== file.size) throw new DocumentError("missingMedia");
    total += blob.size;
    if (total > limits.archiveBytes) throw new DocumentError("archiveLimit");
    const bytes = await blob.arrayBuffer();
    if (await sha256(bytes) !== file.sha256) throw new DocumentError("corruptBackup");
    files[`files/${file.id}`] = new Uint8Array(bytes);
  }
  const data = await zipFiles(files);
  if (data.byteLength > limits.archiveBytes)
    throw new DocumentError("archiveLimit");
  return new Blob([data], { type: "application/zip" });
}

// 읽기 전용으로 얼어붙은 초안(미래 스키마·지원하지 않는 노드)은 exportBackup 이 같은
// validateDocument 에서 다시 던지므로 ZIP 을 만들 수 없다. 그러면 사진이 든 초안에는
// 온전한 회수 경로가 없다 — JSON 내보내기는 이진 자료를 통째로 빼기 때문이다.
// 이 경로는 검증하지 않고 저장된 것을 그대로 담는다. 되읽기용이 아니라 회수용이다.
export async function exportRawBackup(draft: Draft): Promise<Blob> {
  const files: Record<string, Uint8Array> = {
    "document.json": strToU8(JSON.stringify(draft.document)),
  };
  let total = files["document.json"].byteLength;
  if (total > limits.archiveBytes) throw new DocumentError("archiveLimit");
  for (const [id, blob] of Object.entries(draft.blobs)) {
    if (!(blob instanceof Blob)) continue;
    total += blob.size;
    if (total > limits.archiveBytes) throw new DocumentError("archiveLimit");
    // Encode UTF-16 code units, not UTF-8: TextEncoder replaces lone
    // surrogates, which can make two distinct recovery keys collide.
    let safeId = "";
    for (let index = 0; index < id.length; index++)
      safeId += id.charCodeAt(index).toString(16).padStart(4, "0");
    files[`media/raw-${safeId || "empty"}`] = new Uint8Array(
      await blob.arrayBuffer(),
    );
  }
  const data = await zipFiles(files);
  if (data.byteLength > limits.archiveBytes)
    throw new DocumentError("archiveLimit");
  return new Blob([data], { type: "application/zip" });
}

function verifyChecksums(bytes: Uint8Array, names: Set<string>, files: Record<string, Uint8Array>) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // Match fflate's backwards EOCD search, including archives with a comment.
  let end = bytes.length - 22;
  while (view.getUint32(end, true) !== 0x06054b50) {
    if (!end || bytes.length - end > 65558) throw new DocumentError("corruptBackup");
    end--;
  }
  let offset = view.getUint32(end + 16, true);
  if (end >= 20 && view.getUint32(end - 20, true) === 0x07064b50) {
    const zip64 = view.getUint32(end - 12, true);
    if (zip64 + 4 <= end && view.getUint32(zip64, true) === 0x06064b50) {
      if (zip64 + 56 > end - 20) throw new DocumentError("corruptBackup");
      offset = view.getUint32(zip64 + 48, true);
      end = zip64;
    }
  }
  // unzip calls filter in central directory order, even for asynchronous inflates.
  for (const name of names) {
    if (offset + 46 > end || view.getUint32(offset, true) !== 0x02014b50)
      throw new DocumentError("corruptBackup");
    const crc = view.getUint32(offset + 16, true);
    offset += 46 + view.getUint16(offset + 28, true) +
      view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true);
    if (offset > end || !files[name] || checksum(files[name]) !== crc)
      throw new DocumentError("corruptBackup");
  }
}

export async function importBackup(blob: Blob): Promise<Draft> {
  if (blob.size > limits.archiveBytes || blob.size < 22)
    throw new DocumentError("archiveLimit");
  let total = 0;
  let invalid = false;
  const names = new Set<string>();
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const files = await new Promise<Record<string, Uint8Array<ArrayBuffer>>>(
    (resolve, reject) =>
      unzip(
        bytes,
        {
          filter: (file) => {
            total += file.originalSize;
            if (
              names.has(file.name) ||
              !/^(document\.json|(?:media|files)\/[a-zA-Z0-9_-]{1,80})$/.test(
                file.name,
              ) ||
              !Number.isSafeInteger(file.originalSize) ||
              file.originalSize > (file.name === "document.json" ? limits.documentBytes : limits.imageBytes) ||
              total > limits.archiveBytes ||
              names.size >= limits.images + limits.files + 1
            )
              invalid = true;
            names.add(file.name);
            return !invalid;
          },
        },
        (error, result) =>
          error
            ? reject(new DocumentError("corruptBackup"))
            : resolve(result as Record<string, Uint8Array<ArrayBuffer>>),
      ),
  );
  if (invalid) throw new DocumentError("archiveLimit");
  if (!files["document.json"]) throw new DocumentError("corruptBackup");
  if (files["document.json"].byteLength > limits.documentBytes) throw new DocumentError("archiveLimit");
  verifyChecksums(bytes, names, files);
  let document: WriterDocument;
  try {
    document = JSON.parse(strFromU8(files["document.json"]));
  } catch {
    throw new DocumentError("corruptBackup");
  }
  try {
    validateDocument(document);
  } catch (error) {
    if (!(error instanceof DocumentError) || error.code !== "futureDocument")
      throw error;
    // Keep a newer/unsupported document inspectable through the existing
    // read-only recovery UI, while still validating every field used to locate
    // and verify its binary originals.
    validateDocumentEnvelope(document);
  }
  if (names.size !== Object.keys(document.media).length + Object.keys(document.files ?? {}).length + 1)
    throw new DocumentError("corruptBackup");
  const blobs: Record<string, Blob> = {};
  for (const media of Object.values(document.media)) {
    const data = files[`media/${media.id}`];
    if (
      !data ||
      data.byteLength !== media.size ||
      inspectImageBytes(data) !== media.mime ||
      (await sha256(data.buffer)) !== media.sha256
    )
      throw new DocumentError("corruptBackup");
    blobs[media.id] = new Blob([data], { type: media.mime });
  }
  for (const file of Object.values(document.files ?? {})) {
    const data = files[`files/${file.id}`];
    if (!data || data.byteLength !== file.size || await sha256(data.buffer) !== file.sha256)
      throw new DocumentError("corruptBackup");
    blobs[file.id] = new Blob([data], { type: file.mime });
  }
  return { document, blobs };
}
