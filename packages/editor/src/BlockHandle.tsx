import { useEffect, useRef, useState, type DragEvent, type RefObject } from "react";
import type { Editor } from "@tiptap/core";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import type { Locale } from "@wonboard/document";
import { translator, type MessageKey } from "@wonboard/locales";
import { Icon } from "./icons";
import { deleteBlock, duplicateBlock, isBlockType, moveBlock, selectionHasFiles, topLevelBlocks, topLevelIndex, turnInto, turnIntoTypes } from "./blockActions";

/** 문단 왼쪽의 ⋮⋮ 손잡이. 끌어서 옮기고, 누르면 이 블록을 바꾸는 메뉴가 열린다.
 * 키보드로 들어오면 마우스가 마지막으로 지나간 블록이 아니라 커서가 있는 블록을 가리킨다. */
export function BlockHandle({ editor, locale, page }: { editor: Editor; locale: Locale; page: RefObject<HTMLDivElement | null> }) {
  const t = translator(locale);
  const [hover, setHover] = useState<{ index: number; top: number } | null>(null);
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const pointer = useRef(false);
  const show = (index: number) => {
    const element = page.current, dom = editor.view.nodeDOM(topLevelBlocks(editor)[index]?.pos ?? -1);
    if (element && dom instanceof HTMLElement) setHover({ index, top: dom.getBoundingClientRect().top - element.getBoundingClientRect().top });
  };
  const showCurrent = () => show(Math.min(topLevelIndex(editor), editor.state.doc.childCount - 1));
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
    if (!menu) return;
    menuRef.current?.querySelector<HTMLElement>("button:not(:disabled)")?.focus();
    const dismiss = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || !menuRef.current?.parentElement?.contains(event.target)) setMenu(false);
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [menu]);
  const blocks = topLevelBlocks(editor);
  if (!editor.isEditable) return null;
  // 가리키는 블록이 아직 없어도 Tab으로 올 수 있게 단추는 둔다. 초점을 받으면 커서가 있는 블록 옆에 보인다.
  const idle = !hover || hover.index >= blocks.length;
  const index = idle ? 0 : hover.index;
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
    action();
    setMenu(false);
    editor.view.focus();
  }
  // 목록·인용·글상자는 첫 위치가 글자 자리가 아니다. 가장 가까운 글자 자리에 커서를 둔다.
  const selectBlock = () => editor.chain().command(({ tr }) => {
    tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(block.pos + 1, tr.doc.content.size))));
    return true;
  }).run();
  return (
    <div className={idle ? "block-handle idle" : "block-handle"} style={{ top: idle ? 0 : hover.top }}>
      <button ref={button} type="button" draggable aria-label={t("blockHandle")} title={t("blockHandle")} aria-expanded={menu}
        onDragStart={dragStart} onDragEnd={() => { editor.view.dragging = null; pointer.current = false; }}
        onPointerDown={() => { pointer.current = true; }} onFocus={() => { if (!pointer.current) showCurrent(); }}
        onClick={event => {
          pointer.current = false;
          if (menu) { setMenu(false); editor.view.focus(); return; }
          // Enter·Space로 누르면 커서가 있는 블록이 대상이다. 커서는 그대로 둔다.
          if (event.detail === 0) showCurrent(); else selectBlock();
          setMenu(true);
        }}>
        <Icon name="grip" />
      </button>
      {menu ? (
        <div ref={menuRef} className="edit-menu block-menu" role="menu" aria-label={t("blockHandle")}
          onKeyDown={e => { if (e.key === "Escape") { setMenu(false); editor.view.focus(); } }}>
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
                  onClick={() => act(() => { selectBlock(); turnInto(editor, type); })}>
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
