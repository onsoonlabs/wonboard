import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin } from "@tiptap/pm/state";
import { limits } from "@wonboard/document";

const encoder = new TextEncoder();
const bytes = (value: unknown) => encoder.encode(JSON.stringify(value)).byteLength;
/** 바뀌지 않은 노드는 같은 객체로 남으므로, 글자를 칠 때마다 고친 글자 조각과 그 부모만 다시 센다. */
function measure(leaf: (node: ProseMirrorNode) => number) {
  const sizes = new WeakMap<ProseMirrorNode, number>();
  return function size(node: ProseMirrorNode): number {
    let total = sizes.get(node);
    if (total === undefined) {
      if (!node.childCount) total = leaf(node);
      else {
        // node.toJSON()에서 자식만 뺀 것이다. 자식 사이의 쉼표는 하나 적다.
        const shell: Record<string, unknown> = { type: node.type.name, content: [] };
        if (Object.keys(node.attrs).length) shell.attrs = node.attrs;
        if (node.marks.length) shell.marks = node.marks.map(mark => mark.toJSON());
        total = bytes(shell) + node.childCount - 1;
        for (let index = 0; index < node.childCount; index++) total += size(node.child(index));
      }
      sizes.set(node, total);
    }
    return total;
  };
}
/** 저장할 JSON에서 이 노드가 차지하는 바로 그 바이트 수. */
export const jsonBytes = measure(node => bytes(node.toJSON()));
// JSON에서 UTF-16 한 단위는 길어야 6바이트(\u0000)다. 긴 문단을 읽지 않고 실제보다 작지 않게 어림한다.
/** 글자를 읽지 않고 어림한 바이트 수. 실제보다 작지 않다. */
export const roughBytes = measure(node => node.isText
  ? bytes({ type: node.type.name, marks: node.marks.map(mark => mark.toJSON()), text: "" }) + node.text!.length * 6
  : bytes(node.toJSON()));

/** 저장할 수 없을 만큼 커지는 변경을 거절한다. 이미 큰 글을 줄이는 변경은 받는다. document는 본문과 함께 저장할 글이고 그 본문은 보지 않는다. */
export function documentSizeLimit(document: () => { title: string; revision?: number }, onLimit: () => void) {
  return new Plugin({
    filterTransaction(transaction, state) {
      // 흔한 글은 어림으로도 한도의 절반에 못 미친다. 나머지 절반은 제목과 사진 정보에 넉넉하다.
      if (!transaction.docChanged || roughBytes(transaction.doc) < limits.documentBytes / 2) return true;
      const current = document(), next = jsonBytes(transaction.doc);
      // 저장할 때 판 번호가 하나 오른다. 지금 저장 중인 것이 있으면 그 다음 판에 담기니 둘을 더한다. 본문 자리의 0 한 글자를 본문의 크기로 바꾼다.
      const rest = bytes({ ...current, revision: (current.revision ?? 0) + 2, content: 0 }) - 1;
      if (rest + next <= limits.documentBytes || next <= jsonBytes(state.doc)) return true;
      onLimit();
      return false;
    },
  });
}
