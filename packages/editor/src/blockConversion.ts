import { Extension } from "@tiptap/core";
import { setBlockType } from "@tiptap/pm/commands";
import { NodeRange, type Node as DocumentNode, type NodeType } from "@tiptap/pm/model";
import type { Transaction } from "@tiptap/pm/state";
import { liftTarget } from "@tiptap/pm/transform";

/** 고른 문단(과 사진 같은 블록)을 하나씩, `done`이 될 때까지 바깥 목록·인용·글상자에서 꺼낸다. 이웃은 있던 묶음에 남는다.
 * 표 칸이나, 꺼내면 남는 목록 항목이 문단 없이 시작하게 되는 자리에서는 꺼내지 않는다. */
function liftSelected(tr: Transaction, done: (parent: DocumentNode, index: number) => boolean, change?: (at: number) => void) {
  const blocks = new Set<number>(), start = tr.mapping.maps.length;
  for (const { $from, $to } of tr.selection.ranges)
    tr.doc.nodesBetween($from.pos, $to.pos, (node, pos) => {
      if (node.isBlock && (node.isTextblock || node.isAtom)) blocks.add(pos);
      return !node.isTextblock;
    });
  for (const pos of blocks) {
    const place = () => {
      const at = tr.mapping.slice(start).map(pos, 1);
      return { at, $at: tr.doc.resolve(at), $end: tr.doc.resolve(at + tr.doc.nodeAt(at)!.nodeSize) };
    };
    change?.(place().at);
    for (;;) {
      const { $at, $end } = place();
      if (!$at.depth || done($at.parent, $at.index())) break;
      const range = new NodeRange($at, $end, $at.depth), target = liftTarget(range);
      if (target === null) break;
      tr.lift(range, target);
    }
  }
}

/**
 * Tiptap의 기본 명령은 문단을 꺼내면서 바깥 묶음까지 차례로 들어내, 고르지 않은 목록 항목이 인용에서 빠지고
 * 표가 글상자 밖으로 나온다. 제목·코드·목록 단추와 단축키가 모두 거치는 두 명령을 고른 문단만 다루게 바꾼다.
 */
export const BlockConversion = Extension.create({
  name: "wonboardBlockConversion",
  addCommands() {
    return {
      clearNodes: () => ({ tr, dispatch }) => {
        if (dispatch) liftSelected(tr, () => false, at => {
          const $at = tr.doc.resolve(at), type = $at.parent.contentMatchAt($at.index()).defaultType;
          if (type && tr.doc.nodeAt(at)!.isTextblock) tr.setNodeMarkup(at, type);
        });
        return true;
      },
      setNode: (name, attributes = {}) => ({ tr, state, dispatch }) => {
        const type: NodeType | undefined = typeof name === "string" ? state.schema.nodes[name] : name;
        if (!type?.isTextblock) return false;
        const { $anchor, $head } = state.selection;
        const attrs = { ...$anchor.sameParent($head) ? $anchor.parent.attrs : {}, ...attributes };
        if (!dispatch) return setBlockType(type, attrs)(state);
        // 들어갈 수 있는 가장 가까운 자리까지만 꺼낸다. 인용 안의 목록 항목은 인용 안의 제목이 된다.
        liftSelected(tr, (parent, index) => parent.canReplaceWith(index, index + 1, type));
        for (const { $from, $to } of tr.selection.ranges) tr.setBlockType($from.pos, $to.pos, type, attrs);
        return tr.docChanged;
      },
    };
  },
});
