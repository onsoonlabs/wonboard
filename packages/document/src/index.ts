import { isVideo, attachmentNodes } from "./attachments";
import { isFontId, textVariants, variantStyle, type FontId, type DocumentStyles } from "./typography";
export * from "./typography";
export * from "./attachments";
export { exifOrientation } from "./jpeg";
export type Locale = "ko" | "en";
export type Mark = { type: string; attrs?: Record<string, unknown> };
export type ContentNode = {
  type: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: Mark[];
  content?: ContentNode[];
};
export type Media = {
  id: string;
  originalName: string;
  mime: "image/png" | "image/jpeg";
  width: number;
  height: number;
  size: number;
  sha256: string;
};
export type AttachmentFile = {
  id: string;
  originalName: string;
  mime: string;
  size: number;
  sha256: string;
};
export type LibraryFile = AttachmentFile & { filename: string; revision: number; createdAt: string; trashedAt?: string };
export type FileChange = { filename?: string; trashedAt?: string | null };
export type WriterDocument = {
  schemaVersion: 1;
  documentId: string;
  revision: number;
  title: string;
  locale: Locale;
  defaultFont?: FontId;
  styles?: DocumentStyles;
  content: ContentNode;
  media: Record<string, Media>;
  files?: Record<string, AttachmentFile>;
  autoRenameAttachments?: boolean;
  updatedAt: string;
  trashedAt?: string;
};
export type Draft = { document: WriterDocument; blobs: Record<string, Blob> };
export const limits = {
  title: 10000,
  // alt/caption/language/type 는 validateDocument 가 이 값으로 거른다. 입력 필드도
  // 같은 상수를 써야 화면에서 넘긴 값이 저장 단계에서만 거부되는 일이 없다.
  attributeText: 10000,
  imageBytes: 20 * 1024 * 1024,
  fileBytes: 20 * 1024 * 1024,
  files: 100,
  // 사진과 일반 첨부 원본 합계. 보관함 전체 총량 제한은 아니다.
  // document.json과 ZIP 컨테이너를 위해 36 MiB를 남긴다.
  mediaBytes: 220 * 1024 * 1024,
  documentBytes: 32 * 1024 * 1024,
  pixels: 40_000_000,
  images: 100,
  archiveBytes: 256 * 1024 * 1024,
  text: 2_000_000,
  // 닿으면 거절한다. 문서 자신이 깊이 0이고 노드 하나다.
  depth: 40,
  nodes: 100_000,
};
/** 번호 목록의 시작값. 문서 JSON은 null도 받지만 편집기는 받지 않는다. */
export const isListStart = (value: unknown) =>
  Number.isSafeInteger(value) && Number(value) >= 1 && Number(value) <= 100_000;
export const emptyContent = (): ContentNode => ({
  type: "doc",
  content: [{ type: "paragraph" }],
});
export function newDraft(locale: Locale = "ko"): Draft {
  return {
    document: {
      schemaVersion: 1,
      documentId: crypto.randomUUID(),
      revision: 0,
      title: "",
      locale,
      defaultFont: "nanum-serif",
      content: emptyContent(),
      media: {},
      updatedAt: new Date().toISOString(),
    },
    blobs: {},
  };
}
export class DocumentError extends Error {
  constructor(
    public code:
      | "invalidDocument"
      | "futureDocument"
      | "missingMedia"
      | "invalidImage"
      | "imageLimit"
      | "archiveLimit"
      | "corruptBackup",
  ) {
    super(code);
  }
}
const idPattern =
  /^(?!(?:__proto__|constructor|prototype)$)[a-zA-Z0-9_-]{1,80}$/;
// 편집기 클립보드 규칙도 이 판정을 써야 한다 — 붙여넣기에서 받아들이는 id 와
// validateDocument 가 통과시키는 id 가 갈리면 붙여넣은 순간 저장이 막힌다.
export const isMediaId = (value: unknown): value is string =>
  typeof value === "string" && idPattern.test(value);

const jpegStartOfFrame = (marker: number) =>
  (marker >= 0xc0 && marker <= 0xc3) ||
  (marker >= 0xc5 && marker <= 0xc7) ||
  (marker >= 0xc9 && marker <= 0xcb) ||
  (marker >= 0xcd && marker <= 0xcf);

function inspectJpegDimensions(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 2;
  while (offset < view.byteLength) {
    if (view.getUint8(offset++) !== 0xff)
      throw new DocumentError("invalidImage");
    while (offset < view.byteLength && view.getUint8(offset) === 0xff) offset++;
    if (offset >= view.byteLength) throw new DocumentError("invalidImage");
    const marker = view.getUint8(offset++);
    if (marker === 0xd9 || marker === 0xda)
      throw new DocumentError("invalidImage");
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > view.byteLength) throw new DocumentError("invalidImage");
    const size = view.getUint16(offset);
    if (size < 2 || size > view.byteLength - offset)
      throw new DocumentError("invalidImage");
    if (jpegStartOfFrame(marker)) {
      if (size < 7) throw new DocumentError("invalidImage");
      const height = view.getUint16(offset + 3);
      const width = view.getUint16(offset + 5);
      if (width === 0 || height === 0 || width * height > limits.pixels)
        throw new DocumentError("imageLimit");
      return;
    }
    offset += size;
  }
  throw new DocumentError("invalidImage");
}

// Dimensions and animation metadata are inspected before a browser decoder can
// allocate a bitmap. The decoder still verifies that the complete image is usable.
export function inspectImageBytes(
  bytes: Uint8Array,
): "image/png" | "image/jpeg" {
  const mime = imageMime(bytes);
  if (mime === "image/jpeg") {
    inspectJpegDimensions(bytes);
    return mime;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 8;
  while (offset + 12 <= view.byteLength) {
    const size = view.getUint32(offset);
    if (size > view.byteLength - offset - 12)
      throw new DocumentError("invalidImage");
    const type = String.fromCharCode(
      ...new Uint8Array(view.buffer, view.byteOffset + offset + 4, 4),
    );
    if (type === "acTL") throw new DocumentError("invalidImage");
    if (type === "IHDR") {
      if (size !== 13) throw new DocumentError("invalidImage");
      const width = view.getUint32(offset + 8);
      const height = view.getUint32(offset + 12);
      if (width === 0 || height === 0 || width * height > limits.pixels)
        throw new DocumentError("imageLimit");
    }
    offset += size + 12;
  }
  return mime;
}
const hexColor = /^#[\da-f]{6}$/i;
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
function requireThat(condition: unknown): asserts condition {
  if (!condition) throw new DocumentError("invalidDocument");
}
export function safeLink(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    value.length > 4096 ||
    /[\u0000-\u0020]/.test(value)
  )
    return false;
  try {
    return ["https:", "http:", "mailto:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}
const currentMarks = new Set([
  "bold",
  "italic",
  "underline",
  "strike",
  "code",
  "link",
  "textStyle",
]);
const linkAttrs = new Set(["href", "target", "rel", "class", "title"]);
export function markAttrsFitDocument(type: unknown, attrs: unknown): boolean {
  if (typeof type !== "string" || !currentMarks.has(type)) return false;
  if (type === "textStyle") {
    if (!isObject(attrs)) return false;
    return Object.entries(attrs).every(([key, value]) => {
      if (!["fontFamily", "fontSize", "color", "highlight", "variant"].includes(key)) return false;
      if (value === null) return true;
      if (key === "fontFamily") return isFontId(value);
      if (key === "variant") return (textVariants as readonly unknown[]).includes(value);
      if (key === "fontSize") return typeof value === "number" && Number.isFinite(value) && value >= 12 && value <= 96;
      return typeof value === "string" && hexColor.test(value);
    });
  }
  if (type !== "link")
    return attrs === undefined || (isObject(attrs) && !Object.keys(attrs).length);
  if (!isObject(attrs) || !safeLink(attrs.href)) return false;
  return Object.entries(attrs).every(
    ([key, value]) =>
      linkAttrs.has(key) &&
      (key === "href" ||
        value === null ||
        (typeof value === "string" && value.length <= limits.attributeText)),
  );
}
const blockNodes = new Set([
  "paragraph",
  "heading",
  "blockquote",
  "bulletList",
  "orderedList",
  "codeBlock",
  "horizontalRule",
  "media",
  "video",
  "textBox",
  "table",
]);
// 여러 블록을 담는 노드. 비어 있으면 편집기가 만들 수 없는 모양이라 거부한다.
const containerNodes = [
  "doc",
  "blockquote",
  "bulletList",
  "orderedList",
  "listItem",
  "textBox",
  "table",
  "tableRow",
  "tableCell",
  "tableHeader",
];
const inlineNodes = new Set(["text", "hardBreak", "fileRef"]);
const allowedAttrs: Record<string, string[]> = {
  paragraph: [
    "textAlign",
    "variant",
    "fontSize",
    "textColor",
    "backgroundColor",
    "gradient",
    "padding",
    "borderWidth",
  ],
  heading: [
    "level",
    "textAlign",
    "variant",
    "fontSize",
    "textColor",
    "backgroundColor",
    "gradient",
    "padding",
    "borderWidth",
  ],
  orderedList: ["start", "type"],
  codeBlock: ["language"],
  media: ["mediaId", "width", "align", "alt", "caption"],
  video: ["provider", "videoId", "privacyHash", "startSeconds", "autoplay"],
  fileRef: ["fileId", "label"],
  textBox: ["backgroundColor", "borderColor", "borderWidth", "padding"],
  // 셀 병합과 열 너비 조절은 지원하지 않는다. 표 확장이 늘 싣는 속성은 기본값만 받는다.
  tableCell: ["colspan", "rowspan", "colwidth", "align"],
  tableHeader: ["colspan", "rowspan", "colwidth", "align"],
};
export function nodeAttrsFitDocument(type: unknown, attrs: unknown): boolean {
  if (typeof type !== "string") return false;
  if (attrs === undefined) return type !== "media" && type !== "video" && type !== "fileRef";
  if (!isObject(attrs)) return false;
  for (const [key, v] of Object.entries(attrs)) {
    if (!(allowedAttrs[type] ?? []).includes(key)) return false;
    // 칸 너비는 병합 없이 늘 1이다. null도 받지 않는다(편집기가 폭 0인 칸으로 읽는다).
    if ((key === "colspan" || key === "rowspan") && v !== 1) return false;
    if (v === null) continue;
    if (
      (key === "textAlign" || key === "align") &&
      !["left", "center", "right"].includes(String(v))
    )
      return false;
    if (
      key === "variant" &&
      !["default", "display", "subtitle", "annotation"].includes(String(v))
    )
      return false;
    if (key === "fontSize" && !(typeof v === "number" && v >= 12 && v <= 96))
      return false;
    if (
      (key === "textColor" || key === "backgroundColor" || key === "borderColor") &&
      !(typeof v === "string" && hexColor.test(v))
    )
      return false;
    if (key === "gradient" && !["none", "light", "blue"].includes(String(v)))
      return false;
    if (key === "padding" && !(typeof v === "number" && v >= 0 && v <= 80))
      return false;
    if (
      key === "borderWidth" &&
      !(typeof v === "number" && v >= 0 && v <= 8)
    )
      return false;
    if (key === "colwidth") return false;
    if (
      key === "level" &&
      !([1, 2, 3].includes(Number(v)) && typeof v === "number")
    )
      return false;
    if (
      key === "width" &&
      !(
        typeof v === "number" &&
        Number.isFinite(v) &&
        v >= 40 &&
        v <= 8000
      )
    )
      return false;
    if (key === "mediaId" && !isMediaId(v)) return false;
    if (key === "fileId" && !isMediaId(v)) return false;
    if (key === "label" && !(typeof v === "string" && v.length <= 1024)) return false;
    if (
      ["alt", "caption", "language", "type"].includes(key) &&
      !(typeof v === "string" && v.length <= limits.attributeText)
    )
      return false;
    if (key === "start" && !isListStart(v)) return false;
  }
  if (type === "media" && !isMediaId(attrs.mediaId)) return false;
  if (type === "fileRef" && (!isMediaId(attrs.fileId) || typeof attrs.label !== "string" || !attrs.label.length)) return false;
  if (type === "video" && !isVideo(attrs)) return false;
  return true;
}
export function validateDocumentEnvelope(
  value: unknown,
): asserts value is WriterDocument {
  requireThat(isObject(value));
  requireThat(
    Number.isSafeInteger(value.schemaVersion) && Number(value.schemaVersion) >= 1,
  );
  requireThat(
    typeof value.documentId === "string" && idPattern.test(value.documentId),
  );
  requireThat(
    Number.isSafeInteger(value.revision) && Number(value.revision) >= 0,
  );
  requireThat(
    typeof value.title === "string" && value.title.length <= limits.title,
  );
  requireThat(value.locale === "ko" || value.locale === "en");
  requireThat(value.defaultFont === undefined || isFontId(value.defaultFont));
  requireThat(
    value.autoRenameAttachments === undefined ||
      typeof value.autoRenameAttachments === "boolean",
  );
  requireThat(
    typeof value.updatedAt === "string" &&
      Number.isFinite(Date.parse(value.updatedAt)),
  );
  requireThat(value.trashedAt === undefined ||
    (typeof value.trashedAt === "string" && Number.isFinite(Date.parse(value.trashedAt))));
  requireThat(value.files === undefined || isObject(value.files));
  const files = Object.entries(value.files ?? {});
  let attachmentBytes = 0;
  requireThat(files.length <= limits.files);
  for (const [id, file] of files) {
    requireThat(isObject(file) && file.id === id && isMediaId(id));
    requireThat(typeof file.originalName === "string" && file.originalName.length > 0 && file.originalName.length <= 1024);
    requireThat(typeof file.mime === "string" && /^[\w.+-]+\/[\w.+-]+$/.test(file.mime) && file.mime.length <= 128);
    requireThat(Number.isSafeInteger(file.size) && Number(file.size) >= 0 && Number(file.size) <= limits.fileBytes);
    attachmentBytes += Number(file.size);
    requireThat(typeof file.sha256 === "string" && /^[a-f0-9]{64}$/.test(file.sha256));
    requireThat(!Object.hasOwn(value.media ?? {}, id));
  }
  requireThat(isObject(value.content));
  requireThat(
    isObject(value.media) && Object.keys(value.media).length <= limits.images,
  );
  for (const [key, m] of Object.entries(value.media)) {
    requireThat(isObject(m) && key === m.id && idPattern.test(key));
    requireThat(
      typeof m.originalName === "string" && m.originalName.length <= 1024,
    );
    requireThat(m.mime === "image/png" || m.mime === "image/jpeg");
    requireThat(
      Number.isSafeInteger(m.width) &&
        Number.isSafeInteger(m.height) &&
        Number(m.width) > 0 &&
        Number(m.height) > 0 &&
        Number(m.width) * Number(m.height) <= limits.pixels,
    );
    requireThat(
      Number.isSafeInteger(m.size) &&
        Number(m.size) > 0 &&
      Number(m.size) <= limits.imageBytes,
    );
    attachmentBytes += Number(m.size);
    requireThat(
      typeof m.sha256 === "string" && /^[a-f0-9]{64}$/.test(m.sha256),
    );
  }
  if (attachmentBytes > limits.mediaBytes)
    throw new DocumentError("archiveLimit");
}
function validateStyles(styles: unknown) {
  requireThat(isObject(styles));
  for (const [name, fields] of Object.entries(styles)) {
    if (!["body", "heading1", "heading2", "heading3"].includes(name))
      throw new DocumentError("futureDocument");
    requireThat(isObject(fields));
    for (const [key, value] of Object.entries(fields)) {
      if (key === "fontSize")
        requireThat(typeof value === "number" && Number.isInteger(value) && value >= 12 && value <= 96);
      else if (name === "body" && key === "lineHeight")
        requireThat(typeof value === "number" && value >= 1 && value <= 3);
      else throw new DocumentError("futureDocument");
    }
  }
}

export function validateDocument(
  value: unknown,
): asserts value is WriterDocument {
  requireThat(isObject(value));
  if (value.schemaVersion !== 1) throw new DocumentError("futureDocument");
  validateDocumentEnvelope(value);
  if (value.styles !== undefined) validateStyles(value.styles);
  let nodeCount = 0;
  let textLength = 0;
  const walk = (n: unknown, parent: string, depth: number) => {
    requireThat(
      isObject(n) &&
        typeof n.type === "string" &&
        depth < limits.depth &&
        ++nodeCount < limits.nodes,
    );
    for (const key of Object.keys(n))
      if (!["type", "text", "attrs", "marks", "content"].includes(key))
        throw new DocumentError("futureDocument");
    const type = n.type;
    const allowed =
      parent === ""
        ? type === "doc"
        : ["doc", "blockquote", "listItem", "textBox"].includes(parent)
          ? blockNodes.has(type)
          : parent === "bulletList" || parent === "orderedList"
            ? type === "listItem"
            : parent === "table"
              ? type === "tableRow"
              : parent === "tableRow"
                ? type === "tableCell" || type === "tableHeader"
                : parent === "tableCell" || parent === "tableHeader"
                  ? type === "paragraph"
            : parent === "codeBlock"
              ? type === "text"
              : (parent === "paragraph" || parent === "heading") &&
                inlineNodes.has(type);
    if (!allowed) throw new DocumentError("futureDocument");
    if (type === "text") {
      requireThat(typeof n.text === "string" && n.text.length > 0);
      textLength += n.text.length;
    } else requireThat(n.text === undefined);
    requireThat(textLength <= limits.text);
    if (n.attrs !== undefined) {
      requireThat(isObject(n.attrs));
      for (const key of Object.keys(n.attrs)) {
        if (!(allowedAttrs[type] ?? []).includes(key))
          throw new DocumentError("futureDocument");
      }
    }
    requireThat(nodeAttrsFitDocument(type, n.attrs));
    if (type === "media") {
      requireThat(isObject(n.attrs) && typeof n.attrs.mediaId === "string");
      if (!Object.hasOwn(value.media as object, n.attrs.mediaId))
        throw new DocumentError("missingMedia");
    }
    if (type === "fileRef") {
      requireThat(isObject(n.attrs) && typeof n.attrs.fileId === "string");
      if (!Object.hasOwn(value.files ?? {}, n.attrs.fileId)) throw new DocumentError("missingMedia");
      requireThat(n.content === undefined && n.marks === undefined);
    }
    if (type === "video") requireThat(isVideo(n.attrs));
    if (n.marks !== undefined) {
      requireThat(
        Array.isArray(n.marks) && inlineNodes.has(type) && n.marks.length <= 7,
      );
      for (const mark of n.marks) {
        requireThat(isObject(mark));
        for (const key of Object.keys(mark))
          if (!["type", "attrs"].includes(key))
            throw new DocumentError("futureDocument");
        if (!markAttrsFitDocument(mark.type, mark.attrs))
          throw new DocumentError("futureDocument");
      }
    }
    if (n.content !== undefined) {
      requireThat(Array.isArray(n.content));
      for (const child of n.content) walk(child, type, depth + 1);
    }
    if (containerNodes.includes(type))
      requireThat(Array.isArray(n.content) && n.content.length > 0);
    if (type === "listItem")
      requireThat((n.content as ContentNode[])[0].type === "paragraph");
  };
  walk(value.content, "", 0);
  serializeDocument(value);
}
/** 저장할 document.json. 다시 읽을 수 없을 만큼 크면 던지므로, 판 번호와 시각까지 정한 최종 문서로 부른다. */
export function serializeDocument(value: unknown): string {
  const json = JSON.stringify(value);
  if (new TextEncoder().encode(json).byteLength > limits.documentBytes)
    throw new DocumentError("archiveLimit");
  return json;
}
export function plainText(node: ContentNode): string {
  if (node.type === "text") return node.text ?? "";
  if (node.type === "hardBreak") return "\n";
  if (node.type === "media") return String(node.attrs?.caption ?? "");
  if (node.type === "fileRef") return String(node.attrs?.label ?? "");
  return (node.content ?? [])
    .map(plainText)
    .join(
      node.type === "tableRow"
        ? "\t"
        : containerNodes.includes(node.type)
          ? "\n"
          : "",
    );
}
export const characterCount = (text: string, locale: Locale) => {
  let count = 0;
  for (const _segment of new Intl.Segmenter(locale, {
    granularity: "grapheme",
  }).segment(text))
    count++;
  return count;
};
const searchText = (text: string, locale: Locale) =>
  text.normalize("NFC").toLocaleLowerCase(locale);

export function matchesQuery(
  text: string,
  query: string,
  locale: Locale,
): boolean {
  return searchText(text, locale).includes(searchText(query, locale));
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
// 그리스어 σ는 단어 끝에서만 ς로 쓰니 같은 글자로 본다.
const matchText = (nfc: string) => nfc.toLowerCase().replaceAll("ς", "σ");
// 소문자로 바꾸면 길이가 달라지는 글자(İ)는 그대로 두고 나머지는 대소문자를 무시한다.
const foldCase = (text: string) => Array.from(text, char =>
  char.toLowerCase().length === char.length ? matchText(char) : char).join("");

// ASCII 글자와 완성된 한글은 서로 붙어 한 글자가 되지 않는다. 그 사이는 언제나 글자 경계다.
const plainChar = (text: string, index: number) => {
  const code = text.charCodeAt(index);
  return (code >= 0x20 && code < 0x7f) || (code >= 0xac00 && code <= 0xd7a3);
};

/**
 * 본문에서 대소문자와 풀어 쓴 한글을 가리지 않고 찾는다. 글 목록과 편집기의 찾기가 함께 쓴다.
 * 일치 범위는 원문 위치이고, 이모지나 결합 문자의 일부만 맞으면 일치로 보지 않는다.
 */
export function prepareTextSearch(text: string) {
  const nfc = text.normalize("NFC"), value = matchText(nfc);
  // 원문과 검색용 문자열의 위치를 글자 경계에서만 잇는다. 긴 글은 나눠 두고 후보가 나온 구간만 센다.
  type Block = { start: number; end: number; from: number; to: number; offsets?: number[] };
  let blocks: Block[] | undefined;
  function split() {
    const segments = graphemes.segment(text), result: Block[] = [];
    for (let from = 0, start = 0; from < text.length;) {
      const last = segments.containing(Math.min(from + 1023, text.length - 1))!;
      const to = last.index + last.segment.length;
      const end = start + matchText(text.slice(from, to).normalize("NFC")).length;
      result.push({ start, end, from, to });
      from = to;
      start = end;
    }
    return result;
  }
  const sameOffsets = text === nfc && nfc.length === value.length;
  function original(position: number) {
    if (position === value.length) return text.length;
    if (sameOffsets && (!position || (plainChar(text, position - 1) && plainChar(text, position)))) return position;
    blocks ??= split();
    let low = 0, high = blocks.length - 1;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (position < blocks[middle].end) high = middle; else low = middle + 1;
    }
    const block = blocks[low];
    if (!block.offsets) {
      block.offsets = [];
      let offset = 0;
      for (const { segment, index } of graphemes.segment(text.slice(block.from, block.to))) {
        block.offsets[offset] = block.from + index;
        offset += matchText(segment.normalize("NFC")).length;
      }
    }
    return block.offsets[position - block.start] as number | undefined;
  }
  return (query: string, limit = Infinity) => {
    const nfcQuery = query.normalize("NFC"), needle = matchText(nfcQuery);
    const matches: { from: number; to: number }[] = [];
    if (!needle) return matches;
    // 소문자 변환이 길이를 바꿀 때만(İ) 후보와 실제 비교가 다를 수 있다.
    const expected = nfc.length !== value.length || nfcQuery.length !== needle.length ? foldCase(nfcQuery) : undefined;
    let index = value.indexOf(needle);
    while (index >= 0 && matches.length < limit) {
      const from = original(index), to = original(index + needle.length);
      const found = from !== undefined && to !== undefined &&
        (expected === undefined || foldCase(text.slice(from, to).normalize("NFC")) === expected);
      if (found) matches.push({ from, to });
      index = value.indexOf(needle, index + (found ? needle.length : 1));
    }
    return matches;
  };
}
export const isComposingKey = (e: {
  isComposing?: boolean;
  keyCode?: number;
}) => e.isComposing === true || e.keyCode === 229;
export function blockStyle(
  attrs: Record<string, unknown> = {},
): Record<string, string | number | undefined> {
  const variant = variantStyle(attrs.variant);
  return {
    textAlign: String(attrs.textAlign ?? "left"),
    fontSize: attrs.fontSize ? `${attrs.fontSize}px` : variant.fontSize,
    fontWeight: variant.fontWeight,
    fontStyle: variant.fontStyle,
    color: attrs.textColor ? String(attrs.textColor) : undefined,
    backgroundColor: attrs.backgroundColor
      ? String(attrs.backgroundColor)
      : undefined,
    backgroundImage:
      attrs.gradient === "light"
        ? "linear-gradient(135deg,#ffffff,#e5e7eb)"
        : attrs.gradient === "blue"
          ? "linear-gradient(135deg,#eff6ff,#bfdbfe)"
          : undefined,
    padding: attrs.padding ? `${attrs.padding}px` : undefined,
    border: attrs.borderWidth
      ? `${attrs.borderWidth}px solid currentColor`
      : undefined,
  };
}
/** 글상자의 기본값. 게시판에 붙여넣어도 남도록 인라인 스타일로만 표현한다. */
export const textBoxDefaults = {
  backgroundColor: "#fff4d6",
  borderColor: "#e8c46a",
  borderWidth: 1,
  padding: 16,
} as const;
export const textBoxColors = [
  "#fff4d6",
  "#e8f3ff",
  "#e9f7ec",
  "#fde8e8",
  "#f1ebfb",
  "#f2f3f5",
] as const;
export function textBoxStyle(
  attrs: Record<string, unknown> = {},
): Record<string, string | undefined> {
  const hex = (value: unknown) =>
    typeof value === "string" && hexColor.test(value) ? value : undefined;
  const width = typeof attrs.borderWidth === "number" ? attrs.borderWidth : textBoxDefaults.borderWidth;
  const padding = typeof attrs.padding === "number" ? attrs.padding : textBoxDefaults.padding;
  return {
    backgroundColor: hex(attrs.backgroundColor) ?? textBoxDefaults.backgroundColor,
    border: width
      ? `${width}px solid ${hex(attrs.borderColor) ?? textBoxDefaults.borderColor}`
      : undefined,
    borderRadius: "8px",
    padding: `${padding}px`,
  };
}
export async function sha256(bytes: ArrayBuffer): Promise<string> {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
}
export function imageMime(bytes: Uint8Array): Media["mime"] {
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((n, i) => bytes[i] === n))
    return "image/png";
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255)
    return "image/jpeg";
  throw new DocumentError("invalidImage");
}
/** Snapshot without session-only undo media. Never mutate the live draft. */
export function referencedFileIds(node: ContentNode): string[] {
  const ids = new Set<string>();
  function visit(value: ContentNode) {
    if (value.type === "fileRef" && typeof value.attrs?.fileId === "string") ids.add(value.attrs.fileId);
    value.content?.forEach(visit);
  }
  visit(node);
  return [...ids];
}
export function withoutUnusedMedia(draft: Draft): Draft {
  validateDocument(draft.document);
  const used = new Set(
    attachmentNodes(draft.document.content)
      .filter((node) => node.type === "media")
      .map((node) => String(node.attrs?.mediaId)),
  );
  const files = new Set(referencedFileIds(draft.document.content));
  return {
    document: {
      ...draft.document,
      media: Object.fromEntries(
        Object.entries(draft.document.media).filter(([id]) => used.has(id)),
      ),
      ...(draft.document.files === undefined ? {} : { files: Object.fromEntries(
        Object.entries(draft.document.files).filter(([id]) => files.has(id)),
      ) }),
    },
    blobs: Object.fromEntries(
      Object.entries(draft.blobs).filter(([id]) => used.has(id) || files.has(id)),
    ),
  };
}
export { exportBackup, exportRawBackup, importBackup, zipFiles } from "./backup";
export { exportBackupCollection, openBackupCollection, type BackupManifest } from "./backupCollection";
export { exportLibraryBackup, restoreLibraryBackup, type LibraryBackupFailure, type LibraryBackupManifest } from "./libraryBackup";
