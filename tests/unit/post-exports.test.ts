import { expect, it } from "vitest";
import { newDraft, type ContentNode } from "@wonboard/document";
import { exportHtml } from "../../apps/client/src/htmlExport";
import { toWordParts } from "../../apps/client/src/wordSave";

const paragraph = (text: string, attrs = {}): ContentNode => ({
  type: "paragraph", attrs, content: [{ type: "text", text }],
});

it("keeps legacy output when no post typography was set", () => {
  const { document } = newDraft();
  document.content.content = [paragraph("plain")];
  const html = exportHtml(document, {});
  const word = toWordParts(document).files;
  expect(html).toContain('<p style="min-height:1.4em;margin:0 0 1.35em;text-align:left">plain</p>');
  expect(word["word/document.xml"]).toContain('<w:p><w:r><w:t xml:space="preserve">plain</w:t></w:r></w:p>');
  document.styles = {};
  expect(exportHtml(document, {})).toBe(html);
  expect(toWordParts(document).files).toEqual(word);
});

it("resolves text, variants and blocks before post sizes, independently of spacing", () => {
  const { document } = newDraft();
  document.styles = { body: { fontSize: 24, lineHeight: 2 } };
  document.content.content = [
    { type: "paragraph", attrs: { fontSize: 20, variant: "display" }, content: [
      { type: "text", text: "block" },
      { type: "text", text: "variant", marks: [{ type: "textStyle", attrs: { variant: "annotation" } }] },
      { type: "text", text: "direct", marks: [{ type: "textStyle", attrs: { fontSize: 16, variant: "display" } }] },
    ] },
    paragraph("display", { variant: "display" }), paragraph("subtitle", { variant: "subtitle" }),
  ];
  const html = exportHtml(document, {});
  expect(html.match(/font-size:\d+px/g)).toEqual(["font-size:20px", "font-size:14px", "font-size:16px", "font-size:36px", "font-size:24px"]);
  expect(html.match(/line-height:2/g)).toHaveLength(3);
  const xml = toWordParts(document).files["word/document.xml"];
  const runs = xml.replace(/<w:pPr>.*?<\/w:pPr>/g, "");
  expect([...runs.matchAll(/<w:sz w:val="(\d+)"/g)].map(match => Number(match[1]))).toEqual([30, 21, 24, 54, 36]);
  expect(xml.match(/w:line="480"/g)).toHaveLength(3);
});

it("styles nested paragraphs and headings without leaking into tables or code", () => {
  const { document } = newDraft();
  document.styles = { body: { fontSize: 26, lineHeight: 2 }, heading2: { fontSize: 38 } };
  document.content.content = [{ type: "blockquote", content: [
    paragraph("quote"),
    { type: "bulletList", content: [{ type: "listItem", content: [paragraph("item")] }] },
    { type: "textBox", content: [
      paragraph("box"),
      { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "heading" }] },
      { type: "table", content: [{ type: "tableRow", content: [
        { type: "tableHeader", content: [paragraph("header")] }, { type: "tableCell", content: [paragraph("cell")] },
      ] }] },
      { type: "codeBlock", content: [{ type: "text", text: "code" }] },
    ] },
  ] }];
  const html = exportHtml(document, {});
  expect(html.match(/font-size:26px/g)).toHaveLength(3);
  expect(html.match(/line-height:2/g)).toHaveLength(3);
  expect(html).toContain("font-size:38px");
  const xml = toWordParts(document).files["word/document.xml"];
  expect(xml.match(/<w:r><w:rPr><w:sz w:val="39"/g)).toHaveLength(3);
  expect(xml.match(/w:line="480"/g)).toHaveLength(3);
  expect(xml).toContain('<w:sz w:val="57"');
});
