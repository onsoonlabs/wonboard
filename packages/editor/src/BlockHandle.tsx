import { useEffect, useRef, useState, type DragEvent, type RefObject } from "react";
import type { Editor } from "@tiptap/core";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import type { Node as DocumentNode } from "@tiptap/pm/model";
import type { Locale } from "@wonboard/document";
import { translator, type MessageKey } from "@wonboard/locales";
import { Icon } from "./icons";
import { deleteBlock, duplicateBlock, isBlockType, moveBlock, selectionHasFiles, topLevelBlocks, topLevelIndex, turnInto, turnIntoTypes } from "./blockActions";

/** 문단 왼쪽의 ⋮⋮ 손잡이. 끌어서 옮기고, 누르면 이 블록을 바꾸는 메뉴가 열린다.
 * 키보드로 들어오면 마우스가 마지막으로 지나간 블록이 아니라 커서가 있는 블록을 가리킨다. */
export function BlockHandle({ editor, locale, page }: { editor: Editor; locale: Locale; page: RefObject<HTMLDivElement | null> }) {
  const t = translator(locale);
  const [hover, setHover] = useState<{ index: number; top: number } | null>(null);
  // 메뉴를 연 순간의 대상과 문서. 닫을 때까지 대상을 바꾸지 않고, 문서가 달라지면 메뉴를 닫는다.
  const [opened, setOpened] = useState<{ index: number; doc: DocumentNode } | null>(null);
  const menu = opened && editor.isEditable && opened.doc === editor.state.doc ? opened : null;
  const close = () => setOpened(null);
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
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        // 긴 글에서 모든 블록을 재지 않도록, 포인터 높이의 본문 위치에서 맨 위층 블록을 바로 찾는다.
        const { view } = editor, content = view.dom.getBoundingClientRect();
        const found = view.posAtCoords({ left: content.left + 1, top: Math.min(Math.max(event.clientY, content.top + 1), content.bottom - 1) });
        if (!found) return;
        const index = Math.min(view.state.doc.resolve(found.pos).index(0), view.state.doc.childCount - 1);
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
  const textual = editor.state.doc.child(index).isTextblock || ["bulletList", "orderedList", "blockquote", "textBox"].includes(block.type);
  function dragStart(event: DragEvent) {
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
  /** 메뉴가 보여 주는 서식과 바꿀 문단은 모두 선택 영역에서 온다. 그래서 여는 순간 한 문단으로 맞추고 그 뒤에는 옮기지 않는다. */
  function openMenu(keyboard: boolean) {
    const { state, view } = editor, { selection } = state;
    const index = keyboard ? currentIndex() : hover!.index;
    // 마우스는 가리킨 블록의 첫 글자 자리, 키보드는 커서가 있는 문단. 여러 문단을 골랐으면 시작 문단만 남긴다.
    const at = !keyboard ? Math.min(topLevelBlocks(editor)[index].pos + 1, state.doc.content.size)
      : selection instanceof TextSelection && selection.$from.sameParent(selection.$to) || selection instanceof NodeSelection && selection.node.isAtom ? null
      : selection.from;
    if (at !== null) view.dispatch(state.tr.setSelection(TextSelection.near(state.doc.resolve(at))));
    if (keyboard) show(index);
    setOpened({ index, doc: state.doc });
  }
  return (
    <div className={idle ? "block-handle idle" : "block-handle"} style={{ top: idle ? 0 : hover.top }}
      onBlur={event => { if (menu && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) close(); }}>
      <button ref={button} type="button" draggable aria-label={t("blockHandle")} title={t("blockHandle")} aria-expanded={!!menu}
        onDragStart={dragStart} onDragEnd={() => { editor.view.dragging = null; pointer.current = false; }}
        onPointerDown={() => { pointer.current = true; }} onFocus={() => { if (!pointer.current && !menu) show(currentIndex()); }}
        onClick={event => {
          pointer.current = false;
          if (menu) { close(); editor.view.focus(); return; }
          // Enter·Space로 누르면 커서가 있는 블록이 대상이다.
          openMenu(event.detail === 0);
        }}>
        <Icon name="grip" />
      </button>
      {menu ? (
        <div ref={menuRef} className="edit-menu block-menu" role="menu" aria-label={t("blockHandle")}
          onKeyDown={e => { if (e.key === "Escape") { close(); editor.view.focus(); } }}>
          <button type="button" role="menuitem" disabled={index === 0} onClick={() => act(() => moveBlock(editor, index, -1))}>{t("moveUp")}</button>
          <button type="button" role="menuitem" disabled={index === blocks.length - 1} onClick={() => act(() => moveBlock(editor, index, 1))}>{t("moveDown")}</button>
          <button type="button" role="menuitem" onClick={() => act(() => duplicateBlock(editor, index))}>{t("duplicate")}</button>
          <button type="button" role="menuitem" onClick={() => act(() => deleteBlock(editor, index))}>{t("deleteBlock")}</button>
          {textual ? (
            <div role="group" aria-label={t("turnInto")}>
              <hr />
              <p className="edit-menu-note">{t("turnInto")}</p>
              {turnIntoTypes.map(type => (
                <button key={type} type="button" role="menuitem" aria-pressed={isBlockType(editor, type)} disabled={type === "codeBlock" && selectionHasFiles(editor)}
                  onClick={() => act(() => turnInto(editor, type))}>
                  <Icon name={type.startsWith("heading") ? "heading" : type} />
                  <span>{type.startsWith("heading") ? `${t("heading")} ${type.slice(7)}` : t(type as MessageKey)}{type === "codeBlock" && selectionHasFiles(editor) ? <small>{t("codeBlockHasFiles")}</small> : null}</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
