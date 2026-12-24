import type { Media } from "@wonboard/document";

// 방향을 반영해 디코딩한 픽셀만 그린다. 원본의 촬영 정보는 옮기지 않는다.
export async function renderPhoto(source: Blob, mime: Media["mime"],
  dimensions: (bitmap: ImageBitmap) => { width: number; height: number }) {
  const canvas = document.createElement("canvas");
  try {
    const bitmap = await createImageBitmap(source);
    try {
      const { width, height } = dimensions(bitmap);
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("invalidImage");
      context.drawImage(bitmap, 0, 0, width, height);
    } finally { bitmap.close(); }
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob(
      value => value ? resolve(value) : reject(new Error("invalidImage")), mime, 0.9));
  } finally { canvas.width = canvas.height = 0; }
}
