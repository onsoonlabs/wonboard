import { isMediaId } from "@wonboard/document";

type PastedImage = { mediaId: string } | { width?: string; height?: string };

function small(value = "") {
  const match = /^(\d+(?:\.\d+)?|\.\d+)(?:px)?$/iu.exec(value.trim());
  return match !== null && Number(match[1]) <= 32;
}

export function countMissingImages(images: Iterable<PastedImage>, media: Readonly<Record<string, unknown>>) {
  let count = 0;
  for (const image of images) {
    if ("mediaId" in image) {
      if (isMediaId(image.mediaId) && Object.hasOwn(media, image.mediaId)) continue;
    } else if (small(image.width) && small(image.height)) continue;
    count++;
  }
  return count;
}

export function* pastedImages(html: string): Generator<PastedImage> {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const figure = "figure[data-wonboard-media]";
  for (const element of doc.querySelectorAll<HTMLElement>(`img, ${figure}`)) {
    // 사진 표식 안의 img와 첨부·영상의 미리보기는 별도 사진이 아니다.
    if (element.parentElement?.closest(`${figure}, span[data-wonboard-file], div[data-wonboard-video]`)) continue;
    const mediaId = element.getAttribute("data-wonboard-media");
    if (mediaId !== null && element.matches(figure)) yield { mediaId };
    else yield {
      width: element.style.width || element.getAttribute("width") || "",
      height: element.style.height || element.getAttribute("height") || "",
    };
  }
}
