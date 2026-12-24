import { describe, expect, it } from "vitest";
import { limits, newDraft, sha256, type ContentNode, type Draft } from "@wonboard/document";
import { unzipSync, strFromU8 } from "../../packages/document/node_modules/fflate";
import { Marked } from "../../packages/editor/node_modules/marked";
import { boardPosts, boardSteps, imageNames, markdownFile, textFile, toMarkdown, toPlainText } from "../../apps/client/src/pcSave";
import { photoZip } from "../../apps/client/src/boardPhotos";
import { boardHtml } from "../../apps/client/src/htmlExport";
import { wordFile } from "../../apps/client/src/wordSave";

const text = (value: string, ...marks: { type: string; attrs?: Record<string, unknown> }[]): ContentNode =>
  ({ type: "text", text: value, ...(marks.length ? { marks } : {}) });
const paragraph = (...content: ContentNode[]): ContentNode => ({ type: "paragraph", content });
const photo = (name: string) => `[사진: ${name}]`;
const reader = new Marked({ gfm: true });

async function draftWith(content: ContentNode[], photos: string[] = []): Promise<Draft> {
  const draft = newDraft();
  draft.document.title = "제주 여행";
  draft.document.autoRenameAttachments = false;
  for (const [index, originalName] of photos.entries()) {
    const id = `photo-${index}`, bytes = new Uint8Array([index + 1, 2, 3]);
    draft.document.media[id] = { id, originalName, mime: "image/png", width: 4, height: 4, size: bytes.byteLength, sha256: await sha256(bytes.buffer) };
    draft.blobs[id] = new Blob([bytes], { type: "image/png" });
    content.push({ type: "media", attrs: { mediaId: id, width: 320, align: "left", alt: "", caption: index ? "" : "바닷가" } });
  }
  draft.document.content = { type: "doc", content };
  return draft;
}

describe("PC 저장: 텍스트", () => {
  it("사진 자리에 '[사진: 파일 이름]'만 남기고 글은 그대로 둔다", async () => {
    const file = textFile(await draftWith([
      paragraph(text("첫 줄", { type: "bold" }), { type: "hardBreak" }, text("둘째 줄")),
      { type: "orderedList", attrs: { start: 3, type: "a" }, content: [{ type: "listItem", content: [paragraph(text("셋째"))] }] },
    ], ["바다.png"]), photo);
    expect(file.name).toBe("제주 여행.txt");
    expect(file.photos).toBe(1);
    expect(await file.blob.text()).toBe("제주 여행\n\n첫 줄\n둘째 줄\nc. 셋째\n[사진: 바다.png]\n바닷가\n");
  });
});

describe("게시판용으로 옮기기", () => {
  const image = (caption = ""): ContentNode => ({ type: "media", attrs: { mediaId: "photo-0", caption } });
  const item = (...content: ContentNode[]): ContentNode => ({ type: "listItem", content });
  async function parts(...content: ContentNode[]) {
    const { document } = await draftWith([], ["바다.png"]);
    document.title = "  ";
    document.content.content = content;
    return boardSteps(document).map(step => step.type === "text"
      ? { text: step.text, html: boardHtml(step.content, document.locale) } : step);
  }
  it("제목만 있어도 따로 복사하고 공백뿐인 제목은 건너뛴다", async () => {
    const { document } = await draftWith([paragraph()]);
    expect(boardSteps(document)).toEqual([{ type: "title", text: "제주 여행" }]);
    expect(await parts(paragraph())).toEqual([]);
  });
  it.each([0, 1, 20, 21, 40])("사진 %i장을 스무 장씩 나눠도 제목과 글, 사진이 순서대로 한 번씩 나온다", async count => {
    const { document } = await draftWith([], Array.from({ length: count }, (_, i) => `${i}.png`));
    document.content.content = document.content.content!.flatMap((node, i) => [paragraph(text(`소개 ${i}`)), node]);
    document.content.content.push(paragraph(text("끝")));
    const original = structuredClone(document);
    const posts = boardPosts(document, 20);
    expect(posts.map(post => post.photoIds.length)).toEqual(count > 20 ? [20, count - 20] : [count]);
    expect(posts[0].steps[0]).toEqual({ type: "title", text: document.title });
    if (count > 20) expect(posts[1].steps[0]).toMatchObject({ text: "소개 20" });
    expect(posts.flatMap(post => post.steps)).toEqual(boardSteps(document));
    expect(posts.flatMap(post => post.steps.flatMap(step => step.type === "photo" ? [step.id] : step.text.split("\n"))))
      .toEqual([document.title, ...Array.from({ length: count }, (_, i) =>
        [`소개 ${i}`, `photo-${i}`, ...(i === 0 ? ["바닷가"] : [])]).flat(), "끝"]);
    expect(posts.at(-1)!.steps.at(-1)).toMatchObject({ text: count === 1 ? "바닷가\n끝" : "끝" });
    expect(document).toEqual(original);
  });
  it("목록 속 앞 사진 설명은 앞 편에, 다음 사진 소개는 서식과 함께 다음 편에 남긴다", async () => {
    const { document } = await draftWith([], ["바다.png"]);
    document.content.content = [{ type: "orderedList", attrs: { start: 3 }, content: [
      item(paragraph(text("처음")), image("바닷가"), paragraph(text("다음", { type: "bold" })), image("파도")),
      item(paragraph(text("끝"))),
    ] }];
    const posts = boardPosts(document, 1);
    expect(posts.map(post => post.steps.map(step => step.type === "photo" ? step.id : step.text))).toEqual([
      ["제주 여행", "3. 처음", "photo-0", "   바닷가"], ["   다음", "photo-0", "   파도\n4. 끝"],
    ]);
    const html = posts.map(post => post.steps.map(step => step.type === "text" ? boardHtml(step.content, document.locale) : "").join(""));
    expect(html[0]).toContain("바닷가");
    expect(html[0]).not.toContain("다음");
    expect(html[1]).toContain("<strong>다음</strong>");
    expect(html[1]).not.toContain("바닷가");
  });
  it("연속으로 같은 사진이 나와도 장수에 넣고 ZIP에는 편마다 한 번만 담는다", async () => {
    const draft = await draftWith([], ["바다.png"]);
    draft.document.content.content = [image(), image(), image()];
    const names = imageNames(draft.document);
    const posts = boardPosts(draft.document, 2);
    expect(posts.map(post => post.photoIds)).toEqual([["photo-0", "photo-0"], ["photo-0"]]);
    const archive = await photoZip(draft, names, posts);
    expect(Object.keys(unzipSync(archive))).toEqual(["part-1/바다.png", "part-2/바다.png"]);
    expect(Object.keys(unzipSync(await photoZip(draft, names, boardPosts(draft.document, 3))))).toEqual(["바다.png"]);
    const original = limits.archiveBytes;
    try {
      for (const limit of [draft.blobs["photo-0"].size, archive.byteLength - 1]) {
        limits.archiveBytes = limit;
        await expect(photoZip(draft, names, posts)).rejects.toMatchObject({ code: "archiveLimit" });
      }
    } finally { limits.archiveBytes = original; }
  });
  it("글상자와 인용을 사진 양쪽에 남기고 연속 사진 뒤에 설명을 붙인다", async () => {
    const steps = await parts({ type: "textBox", attrs: { backgroundColor: "#fff4d6" }, content: [
      { type: "blockquote", content: [
        { type: "heading", attrs: { level: 2 }, content: [text("앞", { type: "bold" })] },
        image(), image("바닷가"), paragraph(text("뒤", { type: "textStyle", attrs: { color: "#ff0000", fontSize: 24 } })),
      ] },
    ] });
    expect(steps).toMatchObject([
      { text: "앞", html: expect.stringMatching(/#fff4d6.*<blockquote.*<h2.*<strong>앞<\/strong>/) },
      { type: "photo", id: "photo-0" }, { type: "photo", id: "photo-0" },
      { text: "바닷가\n뒤", html: expect.stringMatching(/#fff4d6.*<blockquote.*바닷가.*font-size:24px;color:#ff0000.*뒤/) },
    ]);
  });
  it("사진에서 끝난 항목 다음은 원래 번호와 종류로 시작한다", async () => {
    for (const [type, marker] of [["1", "4"], ["a", "d"], ["I", "IV"]]) {
      const steps = await parts({ type: "orderedList", attrs: { type, start: 3 }, content: [
        item(paragraph(text("앞")), image()), item(paragraph(text("뒤"))),
      ] });
      expect(steps[2]).toMatchObject({ text: marker + ". 뒤", html: expect.stringContaining(`<ol start="4" type="${type}"`) });
    }
  });
  it("사진만 든 목록 항목의 빈 문단을 따로 복사하지 않는다", async () => {
    const steps = await parts({ type: "bulletList", content: [
      item(paragraph(text("앞")), image()), item(paragraph(), image(), paragraph(text("뒤"))),
    ] });
    expect(steps).toMatchObject([{ text: "- 앞" }, { type: "photo" }, { type: "photo" },
      { text: "  뒤", html: expect.stringMatching(/<ul.*<li style="list-style-type:none".*뒤/) }]);
  });
  it("중첩 목록의 한 항목이 나뉘면 뒷부분에 번호를 더 붙이지 않는다", async () => {
    const steps = await parts({ type: "orderedList", attrs: { type: "A", start: 2 }, content: [
      item(paragraph(text("바깥")), { type: "orderedList", attrs: { type: "i", start: 4 }, content: [
        item(paragraph(text("안")), image(), paragraph(text("이어서"))), item(paragraph(text("다음"))),
      ] }), item(paragraph(text("끝"))),
    ] });
    expect(steps[0]).toMatchObject({ text: "B. 바깥\n   iv. 안" });
    expect(steps[2]).toMatchObject({
      text: "       이어서\n   v. 다음\nC. 끝",
      html: expect.stringMatching(/<ol start="2" type="A".*<li style="list-style-type:none".*<ol start="4" type="i".*<li style="list-style-type:none".*이어서.*<li>.*다음.*<li>.*끝/),
    });
  });
  it("서식이 갈린 링크의 주소는 한 번만 덧붙이고 텍스트와 마크다운 저장은 그대로 둔다", async () => {
    const href = "https://example.com/", link = { type: "link", attrs: { href } };
    const { document } = await draftWith([paragraph(text("링크", link))]);
    expect(boardSteps(document)).toMatchObject([{ type: "title", text: "제주 여행" }, { type: "text", text: `링크 (${href})` }]);
    expect(toPlainText(document, photo)).toBe("제주 여행\n\n링크\n");
    expect(toMarkdown(document)).toBe(`# 제주 여행\n\n[링크](${href})\n`);
    const steps = await parts(paragraph(text("링", link), text("크", link, { type: "bold" }), text(" "), text(href, link)));
    expect(steps[0]).toMatchObject({ text: `링크 (${href}) ${href}`, html: expect.stringContaining(`<a href="${href}"`) });
  });
  it("표 안의 첨부는 이름만, 영상은 원래 주소의 링크만 남긴다", async () => {
    const steps = await parts(image(), { type: "table", content: [{ type: "tableRow", content: [
      { type: "tableCell", content: [paragraph({ type: "fileRef", attrs: { fileId: "private-id", label: "a.zip" } })] },
      { type: "tableCell", content: [paragraph(text("글", { type: "link", attrs: { href: "blob:local" } }),
        text("자", { type: "link", attrs: { href: "chrome-extension://id/path" } }))] },
    ] }] }, { type: "video", attrs: { provider: "vimeo", videoId: "123", startSeconds: 5, privacyHash: "", autoplay: true } });
    expect(steps[1]).toMatchObject({ text: "a.zip\t글자\nhttps://vimeo.com/123#t=5s",
      html: expect.stringMatching(/<table.*a\.zip.*<a href="https:\/\/vimeo.com\/123#t=5s"/) });
    expect(steps[1]).toMatchObject({ html: expect.not.stringMatching(/data-private-file|private-id|photo-0|blob:|chrome-extension:|iframe|<img|font-family|19\.3642px/) });
  });
});

describe("PC 저장: 마크다운", () => {
  it("백틱 묶음이 많은 인라인 코드를 백틱 두 개로 감싼다", async () => {
    const value = "`x".repeat(160_000);
    const draft = await draftWith([paragraph(text(value, { type: "code" }))]);
    expect(await (await markdownFile(draft)).blob.text()).toBe("# 제주 여행\n\n`` " + value + " ``\n");
  });

  it("백틱 묶음이 많은 코드 블록을 백틱 세 개로 감싼다", async () => {
    const value = "`x".repeat(160_000);
    const draft = await draftWith([{ type: "codeBlock", content: [text(value)] }]);
    expect(await (await markdownFile(draft)).blob.text()).toBe("# 제주 여행\n\n```\n" + value + "\n```\n");
  });

  it("코드 블록의 모든 지원 줄바꿈을 같은 규칙으로 나누고 끝에 빈 줄을 더하지 않는다", async () => {
    for (const ending of ["\n", "\r", "\r\n", "\u2028", "\u2029"]) {
      const draft = await draftWith([{ type: "codeBlock", attrs: { language: "txt" }, content: [text(`a${ending}b${ending}`)] }]);
      const output = await (await markdownFile(draft)).blob.text();
      expect(output).toBe("# 제주 여행\n\n```txt\na\nb\n```\n");
      expect(reader.parse(output)).toContain('<pre><code class="language-txt">a\nb\n</code></pre>');
    }
  });
  it("링크 주소의 DEL을 퍼센트 인코딩해 링크로 남긴다", async () => {
    const link = { type: "link", attrs: { href: "https://example.com/a\u007fb", title: "주소" } };
    const draft = await draftWith([
      paragraph(text("링크", link)),
      { type: "table", content: [{ type: "tableRow", content: [{ type: "tableCell", content: [paragraph(text("칸 링크", link))] }] }] },
    ]);
    const output = await (await markdownFile(draft)).blob.text();
    expect(output).not.toContain("\u007f");
    expect(output).toContain('[링크](https://example.com/a%7Fb "주소")');
    expect(output).toContain('[칸 링크](https://example.com/a%7Fb "주소")');
    expect(reader.parse(output)).toContain('<a href="https://example.com/a%7Fb" title="주소">링크</a>');
  });
  it("이모지 앞뒤의 강조 경계는 Unicode 코드 포인트로 판단한다", async () => {
    for (const [mark, delimiter, tag] of [["bold", "**", "strong"], ["italic", "*", "em"], ["strike", "~~", "del"]]) {
      for (const [left, core, right, wrapped] of [
        ["", "😀", "text", `${delimiter}😀${delimiter}<!-- -->`],
        ["text", "😀", "", `<!-- -->${delimiter}😀${delimiter}`],
        ["😀", "문자", "😀", `${delimiter}문자${delimiter}`],
        ["😀", "!", "😀", `<!-- -->${delimiter}!${delimiter}<!-- -->`],
      ]) {
        const draft = await draftWith([paragraph(
          ...(left ? [text(left)] : []), text(core, { type: mark }), ...(right ? [text(right)] : []),
        )]);
        const output = await (await markdownFile(draft)).blob.text();
        expect(output).toContain(left + wrapped + right);
        expect(reader.parse(output)).toContain(`<${tag}>${core}</${tag}>`);
      }
    }
  });
  it("색·밑줄이 다른 이웃 코드 글자를 합치고 줄바꿈과 링크 경계는 남긴다", async () => {
    const code = { type: "code" }, link = { type: "link", attrs: { href: "https://example.com/" } };
    const red = { type: "textStyle", attrs: { color: "#ff0000" } };
    const blue = { type: "textStyle", attrs: { color: "#0000ff" } };
    const draft = await draftWith([
      paragraph(text("a", code, red), text("b", code, blue, { type: "underline" })),
      paragraph(text("a` ", code, red), text(" b", code, blue), { type: "hardBreak" }, text("c", code)),
      paragraph(text("a", code, red, link), text("b", code, blue)),
      { type: "table", content: [{ type: "tableRow", content: [{ type: "tableCell", content: [paragraph(text("a|", code, red), text("b", code, blue))] }] }] },
    ]);
    const output = await (await markdownFile(draft)).blob.text();
    expect(output).toContain("\n\n`ab`\n\n");
    expect(output).toContain("\n\n``a`  b``\\\n`c`\n\n");
    expect(output).toContain("[`a`](https://example.com/)`b`");
    expect(output).toContain("| `a\\|b` |");
    expect(reader.parse(output)).toContain("<p><code>ab</code></p>");
    expect(reader.parse(output)).toContain("<code>a`  b</code><br><code>c</code>");
  });
  // #46: 저장한 마크다운을 Marked로 다시 읽으면 어긋나던 모양들.
  it("링크 글자 안에서 Marked가 코드로 읽지 못하는 코드 글자는 링크를 지키고 글자만 남긴다", async () => {
    const code = { type: "code" }, link = { type: "link", attrs: { href: "https://example.com/" } };
    for (const [value, plain] of [["a`b", "a\\`b"], ["x\\[y]", "x\\\\\\[y\\]"], ["]", "\\]"], ["a b", "a&nbsp;b"]] as const) {
      const output = toMarkdown((await draftWith([paragraph(text("앞 "), text(value, code, link), text(" 뒤"))])).document);
      const html = reader.parse(output) as string;
      if (value === "]") {
        // 백틱도 \[ \]도 없으면 코드로 남는다.
        expect(output).toContain("[`]`](https://example.com/)");
        expect(html).toContain('<a href="https://example.com/"><code>]</code></a>');
        continue;
      }
      if (value === "a b") { expect(html).toContain('<a href="https://example.com/"><code>a b</code></a>'); continue; }
      expect(output).toContain(`[${plain}](https://example.com/)`);
      expect(html).toContain(`<a href="https://example.com/">${value.replace(/</g, "&lt;")}</a>`);
    }
  });
  it("강조가 있는 문단에서 백틱이 든 코드 글자는 글자만 남겨 강조를 지킨다", async () => {
    const draft = await draftWith([
      paragraph(text("a", { type: "bold" }), text(" "), text("``* x", { type: "code" }), text(" "), text("b", { type: "italic" })),
      paragraph(text("``* x", { type: "code" }), text(" 강조 없는 문단")),
    ]);
    const html = reader.parse(toMarkdown(draft.document)) as string;
    expect(html).toContain("<p><strong>a</strong> ``*&nbsp;x <em>b</em></p>");
    expect(html).toContain("<p><code>``* x</code> 강조 없는 문단</p>");
  });
  it("역슬래시로 끝나거나 공백·탭만 양끝에 있는 코드 글자를 그대로 읽게 띄운다", async () => {
    const draft = await draftWith([
      paragraph(text("앞", { type: "strike" }), text("a*\\", { type: "code" }), text("뒤", { type: "strike" })),
      paragraph(text(" \t ", { type: "code" })),
    ]);
    const output = toMarkdown(draft.document);
    expect(output).toContain("` a*\\ `");
    const html = reader.parse(output) as string;
    expect(html).toContain("<del>앞</del><code>a*\\</code><del>뒤</del>");
    expect(html).toContain("<code> \t </code>");
  });
  it("줄바꿈뿐인 문단을 HTML 블록이 아닌 문단으로 쓴다", async () => {
    const draft = await draftWith([paragraph({ type: "hardBreak" }), paragraph(text("다음"))]);
    const output = toMarkdown(draft.document);
    expect(output).toBe("# 제주 여행\n\n<p><br></p>\n\n다음\n");
    expect(reader.parse(output)).toContain("<p><br></p><p>다음</p>");
  });
  it("사진이 없으면 .md 하나다", async () => {
    const file = await markdownFile(await draftWith([paragraph(text("본문"))]));
    expect(file.name).toBe("제주 여행.md");
    expect(await file.blob.text()).toBe("# 제주 여행\n\n본문\n");
  });
  it("사진이 있으면 ZIP이고, 글 안의 그림 경로마다 그 이름의 사진 파일이 들어 있다", async () => {
    // 이름이 겹치거나 공백·괄호가 있어도 경로와 파일이 글자 그대로 맞아야 한다.
    const draft = await draftWith([paragraph(text("본문"))], ["바다.png", "바다.png", "해 질 녘 (1).png", `${"😀".repeat(200)}.png`, "COM¹.png", "바다.png.", "그림.txt"]);
    const file = await markdownFile(draft);
    expect(file.name).toBe("제주 여행.zip");
    const entries = unzipSync(new Uint8Array(await file.blob.arrayBuffer()));
    const markdown = strFromU8(entries["제주 여행.md"]);
    const paths = [...markdown.matchAll(/!\[[^\]]*\]\((?:<([^>]+)>|([^)\s]+))\)/g)].map(match => match[1] ?? match[2]);
    // 풀 수 없을 만큼 긴 이름은 확장자를 남기고 줄이고, Windows가 받지 않는 이름은 피하고, 확장자는 사진 형식을 따른다.
    expect(paths).toEqual(["images/바다.png", "images/바다-2.png", "images/해 질 녘 (1).png", `images/${"😀".repeat(49)}.png`, "images/_COM¹.png", "images/바다-3.png", "images/그림.txt.png"]);
    expect(Object.keys(entries).sort()).toEqual(["제주 여행.md", ...paths].sort());
    paths.forEach((path, index) => expect([...entries[path]]).toEqual([index + 1, 2, 3]));
  });
  it("보관 중에 바뀐 사진은 성한 파일처럼 담지 않는다", async () => {
    const draft = await draftWith([], ["바다.png"]);
    draft.blobs["photo-0"] = new Blob([new Uint8Array([9, 9, 9])], { type: "image/png" });
    await expect(markdownFile(draft)).rejects.toThrow("damagedPhoto");
  });
  it("공백과 줄바꿈은 어느 블록에서도 같은 규칙으로 남는다", async () => {
    const spaced = [text("  가  나 ", { type: "bold" }), { type: "hardBreak" }, { type: "hardBreak" }];
    const draft = await draftWith([
      { type: "heading", attrs: { level: 3 }, content: spaced },
      paragraph(...spaced),
      { type: "table", content: [{ type: "tableRow", content: [
        { type: "tableHeader", content: [paragraph(...spaced), { type: "paragraph" }, paragraph(text("다"))] },
        // 머리 칸과 보통 칸이 섞인 첫 행은 머리 행으로 올리지 않는다.
        { type: "tableCell", content: [paragraph(text("라"))] },
      ] }] },
    ], ["바다.png"]);
    (draft.document.content.content!.at(-1)!.attrs as Record<string, unknown>).caption = " 가  나 \n다";
    const kept = "&nbsp;&nbsp;**가 &nbsp;나**&nbsp;";
    expect(toMarkdown(draft.document)).toBe([
      "# 제주 여행", "",
      `### ${kept}<br><br>`, "",
      `${kept}<br><br>`, "",
      "|  |  |", "| --- | --- |", `| ${kept}<br><br><br><br>다 | 라 |`, "",
      "![](images/바다.png)", "",
      "&nbsp;가 &nbsp;나&nbsp;\\", "다", "",
    ].join("\n"));
  });
  it("코드·링크·강조의 경계와 속성에서도 글자가 그대로 남는다", async () => {
    const link = { type: "link", attrs: { href: "https://example.com/a(b)", title: " 풍선\n말 " } };
    const draft = await draftWith([
      // 코드 글자 안의 줄바꿈은 코드 표시를 나눠 남긴다.
      paragraph(text("첫 줄\n둘째 줄", { type: "code" })),
      // 링크는 가장자리 공백까지 걸린 글 그대로를 덮는다. 줄 가장자리의 공백은 기호 안에서도 &nbsp;다.
      paragraph(text(" 걸린 글 ", link), text("뒤")),
      // 강조 가장자리가 문장부호이고 옆이 글자이면 빈 주석을 두어 기호가 글자로 보이지 않게 한다.
      paragraph(text("원보드(Wonboard)", { type: "bold" }), text("는")),
      // 혼자 있는 CR도 줄바꿈이고, 변환이 안에서 표시로 쓰는 제어 글자가 글에 있어도 지워지지 않는다.
      paragraph(text("가\r나\u0000\u0001\u0002\u0003다")),
    ], ["바다.png"]);
    Object.assign(draft.document.content.content!.at(-1)!.attrs!, { alt: " 바다  사진\n둘째 줄 ", caption: "" });
    expect(toMarkdown(draft.document)).toBe([
      "# 제주 여행", "",
      "`첫 줄`\\", "`둘째 줄`", "",
      "[&nbsp;걸린 글 ](https://example.com/a\\(b\\) \" 풍선&#10;말 \")뒤", "",
      "**원보드(Wonboard)**<!-- -->는", "",
      "가\\", "나\u0000\u0001\u0002\u0003다", "",
      "![ 바다  사진&#10;둘째 줄 ](images/바다.png)", "",
    ].join("\n"));
  });
  it("표현할 수 없는 서식은 글 내용을 잃지 않고 일반 글로 남는다", async () => {
    const { document } = await draftWith([
      { type: "heading", attrs: { level: 2 }, content: [text(" 첫  줄"), { type: "hardBreak" }, text("둘째 줄")] },
      { type: "paragraph", attrs: { textAlign: "center", textColor: "#ff0000", backgroundColor: "#ffeeee" }, content: [
        text("빨간 글", { type: "textStyle", attrs: { color: "#ff0000", fontFamily: "serif", fontSize: 24 } }),
        text(" 밑줄", { type: "underline" }), text(" 굵게 ", { type: "bold" }), text("*별표*와 [괄호]"), text(" 값 ", { type: "code" }),
      ] },
      { type: "textBox", attrs: { backgroundColor: "#fff4d6" }, content: [paragraph(text("  들여 쓴 글상자 안의 글"))] },
      { type: "table", content: [
        { type: "tableRow", content: [{ type: "tableHeader", content: [paragraph(text("이름"))] }, { type: "tableHeader", attrs: { colspan: 1, rowspan: 1, align: "right" }, content: [paragraph(text("값"))] }] },
        { type: "tableRow", content: [{ type: "tableCell", content: [paragraph(text(" a|b"))] }, { type: "tableCell", content: [paragraph(text("1", { type: "link", attrs: { href: "https://example.com/?a|b&copy;", title: "풍선 \"말\"" } }))] }] },
      ] },
      // 느낌표 뒤의 링크가 그림으로 읽히지 않고, 줄바꿈으로 끝나는 코드에 빈 줄이 붙지 않는다.
      paragraph(text("보라!"), text("링크", { type: "link", attrs: { href: "https://example.com/" } })),
      { type: "codeBlock", content: [text("a\n")] },
      // 머리 행을 끈 표의 첫 행은 머리 행으로 바뀌지 않는다.
      { type: "table", content: [{ type: "tableRow", content: [{ type: "tableCell", content: [paragraph(text("첫 행"))] }] }] },
    ]);
    expect(toMarkdown(document)).toBe([
      "# 제주 여행", "",
      "## &nbsp;첫 &nbsp;줄<br>둘째 줄", "",
      "빨간 글 밑줄 **굵게** \\*별표\\*와 \\[괄호\\]`  값  `", "",
      "&nbsp;&nbsp;들여 쓴 글상자 안의 글", "",
      "| 이름 | 값 |", "| --- | --: |", "| &nbsp;a\\|b | [1](https://example.com/?a%7Cb&amp;copy; \"풍선 \\\"말\\\"\") |", "",
      "보라\\![링크](https://example.com/)", "",
      "```", "a", "```", "",
      "|  |", "| --- |", "| 첫 행 |", "",
    ].join("\n"));
  });
});

describe("PC 저장: 워드", () => {
  const parts = async (draft: Draft) => {
    const file = await wordFile(draft), entries = unzipSync(new Uint8Array(await file.blob.arrayBuffer()));
    return { file, entries, body: strFromU8(entries["word/document.xml"]), relations: strFromU8(entries["word/_rels/document.xml.rels"]) };
  };
  it("제목·문단·소제목·목록·인용·표·링크·사진이 문서와 같은 순서로 들어 있다", async () => {
    const { file, entries, body, relations } = await parts(await draftWith([
      paragraph(text("첫 문단")),
      { type: "heading", attrs: { level: 2 }, content: [text("소제목")] },
      { type: "orderedList", attrs: { start: 3, type: "a" }, content: [{ type: "listItem", content: [paragraph(text("목록 항목"))] }] },
      { type: "blockquote", content: [paragraph(text("인용한 글"))] },
      { type: "table", content: [{ type: "tableRow", content: [
        { type: "tableHeader", content: [paragraph(text("머리 칸"))] }, { type: "tableCell", content: [paragraph(text("보통 칸"))] }] }] },
      paragraph(text("걸린 글", { type: "link", attrs: { href: "https://example.com/?a=1&b=2" } })),
    ], ["바다.png"]));
    expect(file.name).toBe("제주 여행.docx");
    expect(file.photos).toBe(1);
    // 워드가 읽는 순서대로: 글자는 <w:t>에, 구조는 그 문단·표의 요소에 있다.
    const order = [
      '<w:pStyle w:val="Title"/></w:pPr><w:r><w:t xml:space="preserve">제주 여행</w:t>',
      '<w:p><w:r><w:t xml:space="preserve">첫 문단</w:t>',
      '<w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t xml:space="preserve">소제목</w:t>',
      '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>', "목록 항목",
      '<w:pBdr><w:left ', "인용한 글",
      "<w:tbl>", "<w:tc>", "머리 칸", "</w:tc><w:tc>", "보통 칸", "</w:tc></w:tr></w:tbl>",
      '<w:hyperlink r:id="rId4" w:history="1">', "걸린 글", "</w:hyperlink>",
      '<w:drawing>', '<a:blip r:embed="rId3"/>', "</w:drawing>", "바닷가",
    ];
    let from = 0;
    for (const piece of order) {
      const at = body.indexOf(piece, from);
      expect(at, piece).toBeGreaterThanOrEqual(0);
      from = at + piece.length;
    }
    // 번호 목록은 문서의 번호 모양(a, b, c)과 시작 번호를 갖고, 링크와 사진은 관계 파일을 거쳐 주소와 원본을 가리킨다.
    expect(strFromU8(entries["word/numbering.xml"])).toContain('<w:num w:numId="1"><w:abstractNumId w:val="2"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="3"/>');
    expect(relations).toContain('Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.com/?a=1&amp;b=2" TargetMode="External"');
    expect(relations).toContain('Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"');
    expect([...entries["word/media/image1.png"]]).toEqual([1, 2, 3]);
    // 워드는 목차 파일이 맨 앞에 있어야 읽는다.
    expect(Object.keys(entries)[0]).toBe("[Content_Types].xml");
  });
  it("굵게·기울임·밑줄·취소선·글자색·글자 크기·글꼴 이름이 남는다", async () => {
    const { body } = await parts(await draftWith([paragraph(
      text("굵게", { type: "bold" }), text("기울임", { type: "italic" }), text("밑줄", { type: "underline" }), text("취소선", { type: "strike" }),
      text("꾸민 글", { type: "textStyle", attrs: { color: "#ff0000", fontSize: 24, fontFamily: "nanum-gothic" } }),
    )]));
    const font = "나눔고딕";
    expect(body).toContain([
      '<w:r><w:rPr><w:b/><w:bCs/></w:rPr><w:t xml:space="preserve">굵게</w:t></w:r>',
      '<w:r><w:rPr><w:i/><w:iCs/></w:rPr><w:t xml:space="preserve">기울임</w:t></w:r>',
      '<w:r><w:rPr><w:u w:val="single"/></w:rPr><w:t xml:space="preserve">밑줄</w:t></w:r>',
      '<w:r><w:rPr><w:strike/></w:rPr><w:t xml:space="preserve">취소선</w:t></w:r>',
      // 글자 크기는 반 포인트 단위다. 24px = 18pt = 36.
      `<w:r><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:eastAsia="${font}" w:cs="${font}"/><w:color w:val="FF0000"/><w:sz w:val="36"/><w:szCs w:val="36"/></w:rPr><w:t xml:space="preserve">꾸민 글</w:t></w:r>`,
    ].join(""));
  });
  it("공백·줄바꿈·특수 문자는 글자 그대로 남고, XML에 쓸 수 없는 글자만 빠진다", async () => {
    const draft = await draftWith([paragraph(text("  가  나 \t<다> & \"라\"\r\n마\u2028바\u0000\u0001\u000b\uffff사"), { type: "hardBreak" }, text(" "))]);
    draft.document.title = "";
    const { body } = await parts(draft);
    expect(body).toContain('<w:body><w:p><w:r><w:t xml:space="preserve">  가  나 </w:t><w:tab/><w:t xml:space="preserve">&lt;다&gt; &amp; "라"</w:t><w:br/>'
      + '<w:t xml:space="preserve">마</w:t><w:br/><w:t xml:space="preserve">바사</w:t></w:r><w:r><w:br/></w:r><w:r><w:t xml:space="preserve"> </w:t></w:r></w:p>');
  });
});
