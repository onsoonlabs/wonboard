import { useEffect, useRef, useState, type DragEvent, type RefObject } from "react";
import type { Editor } from "@tiptap/core";
import { NodeSelection, TextSelection, type Selection } from "@tiptap/pm/state";
import type { Mark, Node as DocumentNode } from "@tiptap/pm/model";
import type { Locale } from "@wonboard/document";
import { translator, type MessageKey } from "@wonboard/locales";
import { Icon } from "./icons";
import { deleteBlock, duplicateBlock, isBlockType, moveBlock, selectionHasFiles, topLevelBlocks, topLevelIndex, turnInto, turnIntoTypes } from "./blockActions";

type OpenMenu = { index: number; doc: DocumentNode; selection: Selection; before: Selection; marks: readonly Mark[] | null };

/** 맨 위층 블록의 첫 문단에서 글자가 시작하는 위치. 표나 구분선, 사진으로 시작하면 바꿀 문단이 없어 null이다.
 * 인용 안의 목록처럼 두 겹 안쪽에 있을 때도 null이다. 거기서 바꾸면 고르지 않은 이웃까지 바깥 인용에서 빠져나온다. */
function firstTextStart(editor: Editor, index: number) {
  const top = editor.state.doc.child(index), list = ["bulletList", "orderedList"].includes(top.type.name);
  const first = list ? top.firstChild?.firstChild : ["blockquote", "textBox"].includes(top.type.name) ? top.firstChild : top;
  return first?.isTextblock ? topLevelBlocks(editor)[index].pos + 1 + (list ? 2 : first === top ? 0 : 1) : null;
}

/** 문단 왼쪽의 ⋮⋮ 손잡이. 끌어서 옮기고, 누르면 이 블록을 바꾸는 메뉴가 열린다.
 * 키보드로 들어오면 마우스가 마지막으로 지나간 블록이 아니라 커서가 있는 블록을 가리킨다. */
export function BlockHandle({ editor, locale, page }: { editor: Editor; locale: Locale; page: RefObject<HTMLDivElement | null> }) {
  const t = translator(locale);
  const [hover, setHover] = useState<{ index: number; top: number } | null>(null);
  // 메뉴를 연 순간의 대상, 문서, 선택 영역. 닫을 때까지 대상을 바꾸지 않고, 문서나 선택 영역이 달라지면 메뉴를 닫는다.
  const [opened, setOpened] = useState<OpenMenu | null>(null);
  const isCurrent = (menu: OpenMenu) => editor.isEditable && menu.doc === editor.state.doc && menu.selection.eq(editor.state.selection);
  const menu = opened && isCurrent(opened) ? opened : null;
  const close = () => setOpened(null);
  const restore = (menu: OpenMenu) => { if (isCurrent(menu)) editor.view.dispatch(editor.state.tr.setSelection(menu.before).setStoredMarks(menu.marks)); };
  /** 명령 없이 닫을 때는 열기 전의 선택 영역과 켜 둔 글자 서식으로 돌아간다. */
  const cancel = () => { if (menu) restore(menu); close(); };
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
      if (!(event.target instanceof Node) || !menuRef.current?.parentElement?.contains(event.target)) cancel();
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
  const textual = firstTextStart(editor, index) !== null;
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
    if (menu && isCurrent(menu)) action();
    close();
    editor.view.focus();
  }
  /** 옮기기·복제·삭제는 블록 전체에 하는 일이다. 커서가 그 블록 안에 있었으면 제자리에 둔다. */
  function actOnBlock(action: () => unknown) {
    act(() => { if (menu!.before.$from.index(0) === index) restore(menu!); action(); });
  }
  /** 메뉴가 보여 주는 서식과 바꿀 문단은 모두 선택 영역에서 온다. 마우스로 열든 키보드로 열든 맨 위층 블록의 첫 문단에 커서를 둔다. */
  function openMenu(index: number) {
    const { state, view } = editor, at = firstTextStart(editor, index);
    if (at !== null) view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, at)));
    show(index);
    setOpened({ index, doc: state.doc, selection: view.state.selection, before: state.selection, marks: state.storedMarks });
  }
  return (
    <div className={idle ? "block-handle idle" : "block-handle"} style={{ top: idle ? 0 : hover.top }}
      onBlur={event => { if (menu && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) cancel(); }}>
      <button ref={button} type="button" draggable aria-label={t("blockHandle")} title={t("blockHandle")} aria-expanded={!!menu}
        onDragStart={dragStart} onDragEnd={() => { editor.view.dragging = null; pointer.current = false; }}
        onPointerDown={() => { pointer.current = true; }} onFocus={() => { if (!pointer.current && !menu) show(currentIndex()); }}
        onClick={event => {
          pointer.current = false;
          if (menu) { cancel(); editor.view.focus(); return; }
          // Enter·Space로 누르면 커서가 있는 블록이 대상이다.
          openMenu(event.detail === 0 ? currentIndex() : hover!.index);
        }}>
        <Icon name="grip" />
      </button>
      {menu ? (
        <div ref={menuRef} className="edit-menu block-menu" role="menu" aria-label={t("blockHandle")}
          onKeyDown={e => { if (e.key === "Escape") { cancel(); editor.view.focus(); } }}>
          <button type="button" role="menuitem" disabled={index === 0} onClick={() => actOnBlock(() => moveBlock(editor, index, -1))}>{t("moveUp")}</button>
          <button type="button" role="menuitem" disabled={index === blocks.length - 1} onClick={() => actOnBlock(() => moveBlock(editor, index, 1))}>{t("moveDown")}</button>
          <button type="button" role="menuitem" onClick={() => actOnBlock(() => duplicateBlock(editor, index))}>{t("duplicate")}</button>
          <button type="button" role="menuitem" onClick={() => actOnBlock(() => deleteBlock(editor, index))}>{t("deleteBlock")}</button>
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
