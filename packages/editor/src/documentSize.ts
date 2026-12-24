import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin } from "@tiptap/pm/state";
import { limits } from "@wonboard/document";

const encoder = new TextEncoder();
const bytes = (value: unknown) => encoder.encode(JSON.stringify(value)).byteLength;
// 바뀌지 않은 노드는 같은 객체로 남으므로, 글자를 칠 때마다 고친 문단만 다시 잰다.
const sizes = new WeakMap<ProseMirrorNode, number>();
/** 저장할 JSON에서 이 노드가 차지하는 바이트. 묶음 노드마다 몇 바이트 넉넉하게 센다. */
export function jsonBytes(node: ProseMirrorNode): number {
  let size = sizes.get(node);
  if (size === undefined) {
    if (node.isTextblock || node.isLeaf) size = bytes(node.toJSON());
    else {
      size = bytes({ type: node.type.name, attrs: node.attrs, content: [] }) + node.childCount;
      for (let index = 0; index < node.childCount; index++) size += jsonBytes(node.child(index));
    }
    sizes.set(node, size);
  }
  return size;
}

// 제목(최대 10,000자)과 날짜, 판 번호, 막 넣은 사진 한두 장의 정보가 들어갈 자리다.
const reserve = 128 * 1024;
/** 저장할 수 없을 만큼 커지는 변경을 거절한다. 이미 큰 글을 줄이는 변경은 받는다. metadata는 본문과 함께 저장하는 사진·첨부 정보다. */
export function documentSizeLimit(metadata: () => unknown, onLimit: () => void) {
  return new Plugin({
    filterTransaction(transaction, state) {
      if (!transaction.docChanged) return true;
      const next = jsonBytes(transaction.doc);
      // 흔한 글은 한도의 절반에도 못 미친다. 그때는 사진 정보를 재지 않는다.
      if (next < limits.documentBytes / 2 || next + bytes(metadata()) + reserve <= limits.documentBytes ||
          next <= jsonBytes(state.doc)) return true;
      onLimit();
      return false;
    },
  });
}
