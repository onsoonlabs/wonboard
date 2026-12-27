import { useEffect, useRef, useState, type DragEvent, type RefObject } from "react";
import type { Editor } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import type { Node as DocumentNode } from "@tiptap/pm/model";
import type { Locale } from "@wonboard/document";
import { translator, type MessageKey } from "@wonboard/locales";
import { Icon } from "./icons";
import { collapseSelection, deleteBlock, duplicateBlock, isBlockTypeAt, moveBlock, topLevelBlocks, topLevelIndex, turnInto, turnIntoTypes } from "./blockActions";

/** 맨 위층 블록(`pos`에서 시작)의 첫 문단: 글자가 시작하는 위치와, 맨 위층부터 그 문단까지의 노드.
 * 표나 구분선, 사진으로 시작하면 바꿀 문단이 없어 null이다. 인용 안의 목록처럼 두 겹 안쪽에 있을 때도 null이다.
 * 거기서 바꾸면 고르지 않은 이웃까지 바깥 인용에서 빠져나온다. */
function firstText(top: DocumentNode, pos: number) {
  const path = [top];
  if (["bulletList", "orderedList"].includes(top.type.name)) path.push(top.child(0), top.child(0).child(0));
  else if (["blockquote", "textBox"].includes(top.type.name)) path.push(top.child(0));
  return path.at(-1)!.isTextblock ? { start: pos + path.length, path } : null;
}

/** 문단 왼쪽의 ⋮⋮ 손잡이. 끌어서 옮기고, 누르면 이 블록을 바꾸는 메뉴가 열린다.
 * 키보드로 들어오면 마우스가 마지막으로 지나간 블록이 아니라 커서가 있는 블록을 가리킨다. */
export function BlockHandle({ editor, locale, page }: { editor: Editor; locale: Locale; page: RefObject<HTMLDivElement | null> }) {
  const t = translator(locale);
  const [hover, setHover] = useState<{ index: number; top: number } | null>(null);
  // 메뉴를 연 순간의 대상과 문서. 닫을 때까지 대상을 바꾸지 않고, 문서가 달라지면 메뉴를 닫는다.
  // 메뉴를 여닫는 일은 편집기 상태를 건드리지 않는다. 선택 영역과 켜 둔 서식은 명령을 고를 때만 바뀐다.
  const [opened, setOpened] = useState<{ index: number; doc: DocumentNode } | null>(null);
  const menu = opened && editor.isEditable && opened.doc === editor.state.doc ? opened : null;
  const close = () => setOpened(null);
  /** 명령 없이 닫고 본문으로 돌아간다. 본문은 처음 초점을 받을 때 끝에 빈 문단이 없으면 붙이므로,
   * 아직 들어간 적 없는 글에서는 온 자리인 손잡이로 돌려준다. 메뉴를 살펴보기만 해서 글이 바뀌지 않는다. */
  const cancel = () => {
    close();
    if (editor.state.doc.lastChild?.type.name === "paragraph") editor.view.focus(); else button.current?.focus();
  };
  const menuRef = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const pointer = useRef(false);
  const show = (index: number) => {
    const element = page.current, dom = editor.view.nodeDOM(topLevelBlocks(editor)[index]?.pos ?? -1);
    if (element && dom instanceof HTMLElement) setHover({ index, top: dom.getBoundingClientRect().top - element.getBoundingClientRect().top });
  };
  const currentIndex = () => Math.min(topLevelIndex(editor), editor.state.doc.childCount - 1);
  useEffect(() => {
    const element = page.current;
    if (!element || menu) return;
    let frame = 0;
    const track = (event: MouseEvent) => {
      // 얇은 구분선보다 손잡이가 높다. 손잡이 위에서는 아래 문단으로 옮겨 가지 않는다.
      if (event.target instanceof Node && button.current?.contains(event.target)) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        // 긴 글에서 모든 블록을 재지 않도록, 포인터 높이의 본문 위치에서 맨 위층 블록을 바로 찾는다.
        const { view } = editor, content = view.dom.getBoundingClientRect();
        const found = view.posAtCoords({ left: content.left + 1, top: Math.min(Math.max(event.clientY, content.top + 1), content.bottom - 1) });
        if (!found) return;
        // Firefox에서 구분선 위의 커서 위치(pos)는 다음 문단일 수 있다. 포인터가 닿은 노드를 우선한다.
        const pos = found.inside >= 0 ? found.inside : found.pos;
        const index = Math.min(view.state.doc.resolve(pos).index(0), view.state.doc.childCount - 1);
        show(index);
      });
    };
    element.addEventListener("mousemove", track);
    return () => { cancelAnimationFrame(frame); element.removeEventListener("mousemove", track); };
  }, [editor, page, menu]);
  // 초점이 들어올 때 브라우저가 숨어 있던 맨 위 자리로 스크롤하므로, 블록 옆으로 옮긴 뒤 다시 보이게 한다.
  useEffect(() => {
    if (hover && document.activeElement === button.current) button.current?.scrollIntoView({ block: "nearest" });
  }, [hover]);
  useEffect(() => {
    if (!opened || menu) return;
    setOpened(null);
    // 메뉴 안에 있던 초점이 메뉴와 함께 사라졌으면 본문으로 돌려준다.
    if (document.activeElement === document.body) editor.view.focus();
  }, [editor, opened, menu]);
  useEffect(() => {
    if (!menu) return;
    menuRef.current?.querySelector<HTMLElement>("button:not(:disabled)")?.focus();
    const dismiss = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || !menuRef.current?.parentElement?.contains(event.target)) close();
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [menu]);
  const blocks = topLevelBlocks(editor);
  if (!editor.isEditable) return null;
  // 가리키는 블록이 아직 없어도 Tab으로 올 수 있게 단추는 둔다. 초점을 받으면 커서가 있는 블록 옆에 보인다.
  const idle = !hover || hover.index >= blocks.length;
  const index = menu?.index ?? (idle ? 0 : hover.index);
  const block = blocks[index];
  const target = menu && firstText(menu.doc.child(index), block.pos);
  const hasFiles = target?.path.at(-1)!.children.some(child => child.type.name === "fileRef");
  function dragStart(event: DragEvent) {
    close();
    const { view } = editor;
    const selection = NodeSelection.create(view.state.doc, block.pos);
    view.dispatch(view.state.tr.setSelection(selection));
    const slice = selection.content();
    const { dom, text } = view.serializeForClipboard(slice);
    event.dataTransfer.clearData();
    event.dataTransfer.setData("text/html", dom.innerHTML);
    event.dataTransfer.setData("text/plain", text);
    event.dataTransfer.effectAllowed = "copyMove";
    const node = view.nodeDOM(block.pos);
    if (node instanceof HTMLElement) event.dataTransfer.setDragImage(node, 0, 0);
    // ProseMirror 는 이 값을 보고 놓는 자리로 블록을 옮긴다(복사가 아니라 이동).
    view.dragging = { slice, move: true };
  }
  function act(action: () => unknown) {
    if (menu && menu.doc === editor.state.doc) action();
    close();
    editor.view.focus();
  }
  /** 옮기기·복제·삭제. 고른 범위나 고른 블록이 남으면 다음에 친 글자가 그것을 지우므로 커서 하나로 접는다. */
  const actOnBlock = (action: () => unknown) => act(() => { action(); collapseSelection(editor); });
  function openMenu(index: number) {
    show(index);
    setOpened({ index, doc: editor.state.doc });
  }
  return (
    <div className={idle ? "block-handle idle" : "block-handle"} style={{ top: idle ? 0 : hover.top }}
      onBlur={event => { if (menu && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) close(); }}>
      <button ref={button} type="button" draggable aria-label={t("blockHandle")} title={t("blockHandle")} aria-expanded={!!menu}
        onDragStart={dragStart} onDragEnd={() => { editor.view.dragging = null; pointer.current = false; }}
        onPointerDown={() => { pointer.current = true; }} onFocus={() => { if (!pointer.current && !menu) show(currentIndex()); }}
        onClick={event => {
          pointer.current = false;
          if (menu) { cancel(); return; }
          // Enter·Space로 누르면 커서가 있는 블록이 대상이다.
          openMenu(event.detail === 0 ? currentIndex() : hover!.index);
        }}>
        <Icon name="grip" />
      </button>
      {menu ? (
        <div ref={menuRef} className="edit-menu block-menu" role="menu" aria-label={t("blockHandle")}
          onKeyDown={e => { if (e.key === "Escape") cancel(); }}>
          <button type="button" role="menuitem" disabled={index === 0} onClick={() => actOnBlock(() => moveBlock(editor, index, -1))}>{t("moveUp")}</button>
          <button type="button" role="menuitem" disabled={index === blocks.length - 1} onClick={() => actOnBlock(() => moveBlock(editor, index, 1))}>{t("moveDown")}</button>
          <button type="button" role="menuitem" onClick={() => actOnBlock(() => duplicateBlock(editor, index))}>{t("duplicate")}</button>
          <button type="button" role="menuitem" onClick={() => actOnBlock(() => deleteBlock(editor, index))}>{t("deleteBlock")}</button>
          {target ? (
            <div role="group" aria-label={t("turnInto")}>
              <hr />
              <p className="edit-menu-note">{t("turnInto")}</p>
              {turnIntoTypes.map(type => (
                <button key={type} type="button" role="menuitem" aria-pressed={isBlockTypeAt(target.path, type)} disabled={type === "codeBlock" && hasFiles}
                  onClick={() => act(() => turnInto(editor, type, target))}>
                  <Icon name={type.startsWith("heading") ? "heading" : type} />
                  <span>{type.startsWith("heading") ? `${t("heading")} ${type.slice(7)}` : t(type as MessageKey)}{type === "codeBlock" && hasFiles ? <small>{t("codeBlockHasFiles")}</small> : null}</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
