import { expect, it } from "vitest";
import { newDraft, validateDocument } from "@wonboard/document";

it("accepts both limits and keeps fractional sizes on blocks and text", () => {
  const { document } = newDraft();
  document.content.content = [{ type: "paragraph", attrs: { fontSize: 20.5 }, content: [
    { type: "text", text: "글", marks: [{ type: "textStyle", attrs: { fontSize: 12.5 } }] },
  ] }];
  for (const lineHeight of [1, 1.75, 3]) {
    document.styles = { body: { fontSize: 12, lineHeight }, heading3: { fontSize: 96 } };
    validateDocument(document);
  }
});

it("rejects malformed styles and out-of-range values", () => {
  for (const styles of [null, [], { body: false }, { heading2: [] },
    ...[11, 97, 12.5, "24", null, NaN].map(fontSize => ({ heading1: { fontSize } })),
    ...[0.99, 3.01, "2", null, NaN].map(lineHeight => ({ body: { lineHeight } }))]) {
    expect(() => validateDocument({ ...newDraft().document, styles })).toThrow("invalidDocument");
  }
});

it("preserves unknown style fields for a future version", () => {
  for (const styles of [{ heading4: {} }, { heading2: { lineHeight: 2 } }, { body: { color: "#111111" } }]) {
    expect(() => validateDocument({ ...newDraft().document, styles })).toThrow("futureDocument");
  }
});
