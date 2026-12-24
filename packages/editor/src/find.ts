import { Extension, type Editor } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { closeHistory } from "@tiptap/pm/history";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

export type Match = { from: number; to: number };
type FindState = { query: string; current: number; matches: Match[]; decorations: DecorationSet };
export const findKey = new PluginKey<FindState>("wonboardFind");

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const fold = (text: string) => {
  const lower = text.toLowerCase();
  // 길이가 달라지는 글자(İ)만 그대로 두고 나머지는 대소문자를 무시한다.
  return lower.length === text.length ? lower
    : Array.from(text, char => char.toLowerCase().length === char.length ? char.toLowerCase() : char).join("");
};
// 그리스어 Σ는 단어 끝에서만 ς로 바뀐다. 후보를 넓게 찾고 실제 범위만 다시 fold한다.
const searchValue = (nfc: string) => nfc.toLowerCase().replaceAll("ς", "σ");

// NFC로 합쳐지거나 소문자로 바꾸며 길이가 달라져도, 한 글자의 양 끝만 원문 위치로 돌려놓는다.
function boundaries(text: string, nfc: string, value: string) {
  const offsets: number[] = [];
  const lowerChangesLength = nfc.length !== value.length;
  const sameOffsets = text === nfc && !lowerChangesLength;
  let offset = 0;
  for (const { segment, index } of graphemes.segment(text)) {
    offsets[sameOffsets ? index : offset] = index;
    if (!sameOffsets) {
      const normalized = segment.normalize("NFC");
      offset += lowerChangesLength ? normalized.toLowerCase().length : normalized.length;
    }
  }
  offsets[value.length] = text.length;
  return offsets;
}

export function findMatches(doc: ProseMirrorNode, query: string): Match[] {
  if (!query) return [];
  const nfcQuery = query.normalize("NFC"), needle = searchValue(nfcQuery), expected = fold(nfcQuery);
  const matches: Match[] = [];
  function search(text: string, start: number) {
    const nfc = text.normalize("NFC"), value = searchValue(nfc);
    let index = value.indexOf(needle);
    if (index < 0) return;
    const offsets = boundaries(text, nfc, value);
    // 소문자 변환이 길이를 바꾸거나(İ) 문맥에 따라 달라질 때만 후보와 실제 비교가 다를 수 있다.
    const verify = nfc.length !== value.length || nfcQuery.length !== needle.length || needle.includes("σ");
    while (index >= 0) {
      const from = offsets[index], to = offsets[index + needle.length];
      if (from !== undefined && to !== undefined && (!verify || fold(text.slice(from, to).normalize("NFC")) === expected)) {
        matches.push({ from: start + from, to: start + to });
        index = value.indexOf(needle, index + needle.length);
      } else {
        index = value.indexOf(needle, index + 1);
      }
    }
  }
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    // 서식만 다른 글자는 이어서 찾고, 사진·줄바꿈 같은 노드에서 끊는다.
    let text = "", start = pos + 1;
    node.forEach((child, offset) => {
      if (child.isText) text += child.text;
      else {
        search(text, start);
        text = "";
        start = pos + 1 + offset + child.nodeSize;
      }
    });
    search(text, start);
    return false;
  });
  return matches;
}
function highlight({ from, to }: Match, current: boolean) {
  return Decoration.inline(from, to, { class: current ? "find-match find-current" : "find-match" });
}
function currentIndex(matches: Match[], current: number) {
  return Math.max(0, Math.min(current, matches.length - 1));
}
function build(doc: ProseMirrorNode, query: string, current: number): FindState {
  const matches = findMatches(doc, query);
  const index = currentIndex(matches, current);
  return {
    query, current: index, matches,
    decorations: DecorationSet.create(doc, matches.map((match, i) => highlight(match, i === index))),
  };
}
export const Find = Extension.create({
  name: "wonboardFind",
  addProseMirrorPlugins() {
    return [new Plugin<FindState>({
      key: findKey,
      state: {
        init: (_, state) => build(state.doc, "", 0),
        apply(tr, previous, _old, state) {
          const meta = tr.getMeta(findKey) as Partial<Pick<FindState, "query" | "current">> | undefined;
          if (!meta && !tr.docChanged) return previous;
          const query = meta?.query ?? previous.query;
          const current = meta?.current ?? previous.current;
          if (tr.docChanged || query !== previous.query) return build(state.doc, query, current);

          const index = currentIndex(previous.matches, current);
          if (index === previous.current) return previous;
          const before = previous.matches[previous.current], after = previous.matches[index];
          const decorations = previous.decorations
            .remove([highlight(before, true), highlight(after, false)])
            .add(state.doc, [highlight(before, false), highlight(after, true)]);
          return { ...previous, current: index, decorations };
        },
      },
      props: { decorations: state => findKey.getState(state)?.decorations },
    })];
  },
});

export const findState = (editor: Editor) => findKey.getState(editor.state)!;
export function setQuery(editor: Editor, query: string) {
  editor.view.dispatch(editor.state.tr.setMeta(findKey, { query, current: 0 }));
  reveal(editor);
}
export function step(editor: Editor, direction: 1 | -1) {
  const { matches, current } = findState(editor);
  if (!matches.length) return;
  editor.view.dispatch(editor.state.tr.setMeta(findKey, { current: (current + direction + matches.length) % matches.length }));
  reveal(editor);
}
function reveal(editor: Editor) {
  const { matches, current } = findState(editor);
  const match = matches[current];
  if (match) editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, match.from, match.to)).scrollIntoView());
}
export function replaceCurrent(editor: Editor, replacement: string) {
  const { matches, current } = findState(editor);
  const match = matches[current];
  if (!match) return;
  const tr = closeHistory(editor.state.tr);
  if (replacement) tr.insertText(replacement, match.from, match.to);
  else tr.delete(match.from, match.to);
  editor.view.dispatch(tr);
  // 바꾼 글자가 다시 검색어와 맞아도(foo → FOO) 그 뒤의 항목으로 넘어간다.
  const after = match.from + replacement.length;
  const next = findState(editor).matches.findIndex(item => item.from >= after);
  editor.view.dispatch(editor.state.tr.setMeta(findKey, { current: Math.max(next, 0) }));
  reveal(editor);
}
/** 모두 바꾸기는 한 트랜잭션이라 실행 취소 한 번으로 되돌아간다. */
export function replaceAll(editor: Editor, replacement: string) {
  const { matches } = findState(editor);
  if (!matches.length) return;
  // 바로 앞의 입력과 한 묶음이 되지 않게 새 실행 취소 단위로 시작한다.
  const tr = closeHistory(editor.state.tr);
  for (const match of [...matches].reverse()) {
    if (replacement) tr.insertText(replacement, match.from, match.to);
    else tr.delete(match.from, match.to);
  }
  editor.view.dispatch(tr);
}
