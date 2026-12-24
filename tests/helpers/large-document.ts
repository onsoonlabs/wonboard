import { newDraft, type WriterDocument } from "@wonboard/document";

/** 본문은 짧지만 링크 속성 때문에 document.json이 정확히 bytes 바이트인 글. */
export function documentOfSize(bytes: number, revision: number): WriterDocument {
  const { document } = newDraft("ko");
  document.revision = revision;
  const size = () => new TextEncoder().encode(JSON.stringify(document)).byteLength;
  const paragraph = (title: string) => ({ type: "paragraph", content: [{ type: "text", text: "가",
    marks: [{ type: "link", attrs: { href: "https://example.org/", title } }] }] });
  document.content.content = [];
  const empty = size();
  document.content.content.push(paragraph("가".repeat(3000)));
  const each = size() - empty + 1;
  for (let left = Math.floor((bytes - empty) / each) - 1; left > 0; left--) document.content.content.push(paragraph("가".repeat(3000)));
  while (bytes - size() > 9000) document.content.content.push(paragraph("a".repeat(5000)));
  document.title = "a".repeat(bytes - size());
  return document;
}
