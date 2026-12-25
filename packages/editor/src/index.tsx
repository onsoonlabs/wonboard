import { useEffect, useRef, useState, type ReactNode, type CSSProperties } from "react";
import { Extension, type Editor as EditorType } from "@tiptap/core";
import { Plugin, TextSelection, type Transaction } from "@tiptap/pm/state";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { WritingHistory } from "./history";
import Placeholder from "@tiptap/extension-placeholder";
import {
  blockStyle,
  isComposingKey,
  safeLink,
  limits,
  fontFamily,
  type FontId,
  isListStart,
  markAttrsFitDocument,
  nodeAttrsFitDocument,
  type ContentNode,
  type Locale,
  type Media,
  type WriterDocument,
} from "@wonboard/document";
import { translator } from "@wonboard/locales";
import { MediaContext, MediaNode } from "./MediaNode";
import { FileNode } from "./FileNode";
export { captureAttachmentSelection, insertAttachmentContent } from "./attachmentSelection";
import { PostStyles } from "./PostStyles";
import { Inspector } from "./Inspector";
import { Icon } from "./icons";
import { VideoNode } from "./VideoNode";
import { TextStyle } from "./TextStyle";
import { WritingToolbar } from "./WritingToolbar";
import { TextBox, tableExtensions } from "./blocks";
import { canInsertBlock, insertBlock, insertTypes, matchesInsertType, moveBlock, topLevelIndex, type InsertType } from "./blockActions";
import { SelectionMenu } from "./SelectionMenu";
import { EditMenu, type DesktopEditing, type EditMenuTarget } from "./EditMenu";
import { BlockHandle } from "./BlockHandle";
import { Outline } from "./Outline";
import { documentSizeLimit } from "./documentSize";
import { Find } from "./find";
import { FindBar } from "./FindBar";
import { countMissingImages, pastedImages } from "./pastedImages";
import { looksLikeMarkdown, markdownToHtml } from "./markdown";
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
import "@fontsource-variable/noto-serif-kr";
import "@fontsource/gowun-dodum";
import "@fontsource/nanum-gothic-coding/400.css";
import "@fontsource/nanum-gothic-coding/700.css";
import "@fontsource-variable/noto-sans-kr";
import "@fontsource/nanum-myeongjo/400.css";
import "@fontsource/nanum-myeongjo/700.css";
import "@fontsource/gowun-batang/400.css";
import "@fontsource/gowun-batang/700.css";
import "@fontsource-variable/manrope";
import "@fontsource/nanum-gothic/400.css";
import "@fontsource/nanum-gothic/700.css";

export type EditorHandle = EditorType;
export type { DesktopEditing };
export { Icon };
export interface WonboardEditorProps {
  content: ContentNode;
  /** 본문과 함께 저장할 글. 저장 한도를 셀 때 제목과 사진 정보를 본다. */
  savedWith?(): WriterDocument;
  defaultFont?: FontId;
  styles?: WriterDocument["styles"];
  onStylesChange?(styles?: WriterDocument["styles"]): void;
  title: string;
  autoFocusTitle?: boolean;
  locale: Locale;
  documentLocale: Locale;
  mediaUrls: Record<string, string>;
  media: Readonly<Record<string, Media>>;
  files?: Readonly<Record<string, unknown>>;
  readOnly?: boolean;
  inspectorOpen?: boolean;
  insertOpen?: boolean;
  overviewOpen?: boolean;
  attachments?: ReactNode;
  attachmentCount?: number;
  /** 글 설정에 보일 저장 위치와 공유 안내. 편집기는 글이 어디에 저장되는지 모르므로 호스트가 알려 줄 때만 보인다. */
  postNotes?: readonly string[];
  desktopEditing?: DesktopEditing;
  onTitleChange(title: string): void;
  onChange(content: ContentNode): void;
  /** command는 사진을 넣을 때 함께 지울 `/사진` 글자다. 사진을 넣지 못하면 그대로 남긴다. */
  onImages(files: File[], position: number, editor: EditorType, pastedCount?: number, command?: { from: number; to: number; text: string }): Promise<void>;
  onMissingImages?(count: number): void;
  /** 저장할 수 없을 만큼 커지는 변경을 거절했다. */
  onLimit?(): void;
  onReady?(editor: EditorType): void;
  onCloseInspector?(): void;
  onCloseInsert?(): void;
  onComposition?(active: boolean): void;
}
const dashed = (key: string) =>
  key.replace(/[A-Z]/gu, (c) => `-${c.toLowerCase()}`);
const hexColor = /^#[\da-f]{6}$/iu;
const oneOf = (values: readonly string[]) => (raw: string) =>
  values.includes(raw) ? raw : null;
const inRange = (min: number, max: number) => (raw: string) => {
  const value = Number(raw);
  return Number.isFinite(value) && value >= min && value <= max ? value : null;
};
// 붙여넣기로 되살릴 때 통과시킬 값은 validateDocument 가 통과시키는 값과 같아야 한다.
// 넓으면 붙여넣은 순간 저장이 막히고, 좁으면 사용자가 방금 준 서식이 조용히 사라진다.
const blockAttributes: Record<string, (raw: string) => unknown> = {
  textAlign: oneOf(["left", "center", "right"]),
  variant: oneOf(["default", "display", "subtitle", "annotation"]),
  fontSize: inRange(12, 96),
  textColor: (raw) => (hexColor.test(raw) ? raw : null),
  backgroundColor: (raw) => (hexColor.test(raw) ? raw : null),
  gradient: oneOf(["none", "light", "blue"]),
  padding: inRange(0, 80),
  borderWidth: inRange(0, 8),
};
export const Formatting = Extension.create({
  name: "wonboardFormatting",
  addGlobalAttributes() {
    return [
      {
        types: ["paragraph", "heading"],
        attributes: Object.fromEntries(
          Object.entries(blockAttributes).map(([key, coerce]) => [
            key,
            {
              default: null,
              // 서식은 인라인 style 로만 직렬화돼서, 문단을 복사해 붙이면 클립보드
              // 파서가 되읽을 것이 없어 정렬·글자 크기·색·그러데이션·여백·테두리가
              // 조용히 기본값으로 돌아갔다. 값마다 되읽을 수 있는 표식을 함께 단다.
              parseHTML: (element: HTMLElement) => {
                const raw = element.getAttribute(`data-wb-${dashed(key)}`);
                return raw === null ? null : coerce(raw);
              },
              renderHTML: (attrs: Record<string, unknown>) => {
                const value = attrs[key];
                const marker =
                  value === null || value === undefined
                    ? {}
                    : { [`data-wb-${dashed(key)}`]: String(value) };
                if (key !== "textAlign") return marker;
                return {
                  ...marker,
                  // 정렬을 고르지 않은 문단은 부모(표 칸의 정렬 등)를 따르게 left 를 적지 않는다.
                  style: Object.entries(blockStyle(attrs))
                    .filter(([k, v]) => v !== undefined && (k !== "textAlign" || attrs.textAlign !== null))
                    .map(([k, v]) => `${dashed(k)}:${v}`)
                    .join(";"),
                };
              },
            },
          ]),
        ),
      },
    ];
  },
});
// 본문이 `limits.text` 를 넘은 채로 편집기에 남으면 이후 자동 저장과 ZIP 백업이 모두
// validateDocument 에서 실패한다 — 사용자는 무엇을 지워야 하는지 모른 채 저장할 수 없는
// 초안을 안게 된다. 넘기는 변경 자체를 편집기에서 막아 문서와 초안이 갈리지 않게 한다.
// 이미 넘어선 문서(예: 백업 복원)에서도 줄이는 방향은 계속 허용한다.
type MeasurableDoc = { content: { size: number }; textContent: string };
// content.size 는 텍스트 길이의 상한이라, 상한이 한도 안이면 본문을 훑지 않는다.
// 2,000,000자 문서에서 타이핑마다 전체를 세지 않게 하는 값싼 관문이다.
const textOf = (doc: MeasurableDoc) =>
  doc.content.size <= limits.text ? 0 : doc.textContent.length;
export const allowsTextChange = (next: MeasurableDoc, previous: MeasurableDoc) =>
  textOf(next) <= limits.text || textOf(next) <= textOf(previous);
/** 저장 계약에 맞는 문서인지 본다. 입력마다 도는 검사라 문서를 한 번만 훑고, 어긋난 노드를 만나면 멈춘다. */
const fitsDocument = (root: ProseMirrorNode) => {
  let count = 0;
  const visit = (node: ProseMirrorNode, depth: number): boolean => {
    if (depth >= limits.depth || ++count >= limits.nodes) return false;
    if (depth > 0) {
      const type = node.type.name;
      if (type === "orderedList" && !isListStart(node.attrs.start)) return false;
      if (!nodeAttrsFitDocument(type, node.attrs)) return false;
      if (!node.marks.every(mark => markAttrsFitDocument(mark.type.name, mark.attrs))) return false;
    }
    for (let index = 0; index < node.childCount; index++)
      if (!visit(node.child(index), depth + 1)) return false;
    return true;
  };
  return visit(root, 0);
};
// 코드 블록은 글자만 담는다. 문단을 코드 블록으로 바꾸거나 앞의 코드 블록에 합치면 ProseMirror가
// 첨부 노드만 하나씩 조용히 지운 뒤 나머지를 옮긴다. 그런 변경은 통째로 거부해 첨부를 지킨다.
// 첨부를 골라 지우는 변경은 코드 블록으로 끝나지 않거나 더 넓은 범위를 한 번에 지우므로 걸리지 않는다.
const dropsFileIntoCodeBlock = (transaction: Transaction) => {
  // 실행 취소는 첨부를 넣기 전의 상태로 정당하게 돌아갈 수 있다.
  if (transaction.getMeta("history$")) return false;
  return transaction.mapping.maps.some((map, index) => {
    let drops = false;
    map.forEach((from, to) => {
      if (drops || to - from !== 1 || transaction.docs[index].nodeAt(from)?.type.name !== "fileRef") return;
      const position = transaction.mapping.slice(index + 1).map(from);
      drops = transaction.doc.resolve(position).parent.type.name === "codeBlock";
    });
    return drops;
  });
};
// 첨부에 붙은 서식이 있는지. 바뀌지 않은 노드의 답을 다시 써서 입력마다 문서를 비교하지 않는다.
const markedFiles = new WeakMap<ProseMirrorNode, boolean>();
const hasMarkedFile = (node: ProseMirrorNode): boolean => {
  if (node.isLeaf) return node.type.name === "fileRef" && node.marks.length > 0;
  let found = markedFiles.get(node);
  if (found === undefined) {
    found = false;
    for (let index = 0; !found && index < node.childCount; index++) found = hasMarkedFile(node.child(index));
    markedFiles.set(node, found);
  }
  return found;
};
export const DocumentLimits = Extension.create({
  name: "wonboardTextLimit",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        filterTransaction: (transaction, state) =>
          !transaction.docChanged ||
          (allowsTextChange(transaction.doc, state.doc) &&
            fitsDocument(transaction.doc) &&
            !dropsFileIntoCodeBlock(transaction)),
      }),
      new Plugin({
        appendTransaction(transactions, previous, state) {
          if (!transactions.some(tr => tr.docChanged) || !hasMarkedFile(state.doc)) return null;
          // 마크만 바뀌면 위치 매핑은 비어 있다. 문서를 비교해 달라진 구간만 살핀다.
          const from = previous.doc.content.findDiffStart(state.doc.content);
          if (from === null) return null;
          const to = previous.doc.content.findDiffEnd(state.doc.content)!.b;
          if (to <= from) return null;
          let cleanup: Transaction | null = null;
          state.doc.nodesBetween(from, to, (node, pos) => {
            if (node.type.name !== "fileRef" || !node.marks.length) return;
            cleanup ??= state.tr;
            cleanup.removeMark(pos, pos + node.nodeSize);
          });
          return cleanup;
        },
      }),
    ];
  },
});
/** `/` 바로 뒤부터 커서까지의 글자. 조합 중인 한글도 문서에 들어 있으므로 문서에서 읽는다. */
function slashQuery(doc: ProseMirrorNode, slashFrom: number, cursor: number) {
  if (cursor <= slashFrom || cursor > doc.content.size) return null;
  const $slash = doc.resolve(slashFrom), $cursor = doc.resolve(cursor);
  if ($slash.start() !== $cursor.start()) return null;
  const text = doc.textBetween(slashFrom, cursor);
  return text.startsWith("/") && !/\s/u.test(text) ? text.slice(1) : null;
}
function wordAt(doc: ProseMirrorNode, pos: number) {
  const $pos = doc.resolve(pos);
  if (!$pos.parent.isTextblock) return undefined;
  const text = $pos.parent.textBetween(0, $pos.parent.content.size, undefined, "\ufffc");
  const letter = /[\p{L}\p{N}'’]/u;
  let start = $pos.parentOffset, end = $pos.parentOffset;
  while (start > 0 && letter.test(text[start - 1])) start--;
  while (end < text.length && letter.test(text[end])) end++;
  return start === end ? undefined : { text: text.slice(start, end), from: $pos.start() + start, to: $pos.start() + end };
}

/** 제목 칸을 내용 높이에 맞춘다. 재는 동안 본문이 짧아져 스크롤이 밀리지 않도록 자리를 되돌린다. */
function fitTitle(el: HTMLTextAreaElement) {
  const canvas = el.closest(".wb-canvas"), top = canvas?.scrollTop ?? 0;
  el.style.height = "0px";
  el.style.height = `${el.scrollHeight}px`;
  if (canvas && canvas.scrollTop !== top) canvas.scrollTop = top;
}

export function WonboardEditor(props: WonboardEditorProps) {
  const latest = useRef(props);
  // 파일이 함께 오면 HTML은 붙이지 않는다. 그때는 이 글에 있던 사진의 표식도 빠진 것으로 센다.
  const pastedCount = useRef({ html: 0, withFiles: 0 });
  latest.current = props;
  const t = translator(props.locale);
  const [tick, setTick] = useState(0);
  const [slash, setSlash] = useState<number | null>(null);
  const [slashIndex, setSlashIndex] = useState(0);
  const [menuTarget, setMenuTarget] = useState<EditMenuTarget | null>(null);
  const [findOpen, setFindOpen] = useState(false);
  const [plusOpen, setPlusOpen] = useState(false);
  const page = useRef<HTMLDivElement>(null);
  // handleKeyDown 은 편집기를 만들 때 한 번 묶이므로 최신 `/` 메뉴 상태를 ref 로 읽는다.
  const slashMenu = useRef<{ items: InsertType[]; index: number; choose(type: InsertType): void } | null>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [link, setLink] = useState("");
  const [linkError, setLinkError] = useState(false);
  const [composing, setComposing] = useState(false);
  const [toolPanel, setToolPanel] = useState<"block" | "attachments" | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!toolPanel) return;
    const panel = panelRef.current;
    const toolbar = panel?.closest(".wb-editing-area")?.querySelector<HTMLElement>(".wb-canvas > .writing-toolbar");
    panel?.focus();
    const resize = new ResizeObserver(() => {
      if (panel && toolbar) {
        panel.style.top = `${toolbar.offsetHeight + 8}px`;
        panel.style.maxHeight = `calc(100% - ${toolbar.offsetHeight + 20}px)`;
      }
    });
    if (toolbar) resize.observe(toolbar);
    const dismiss = (event: PointerEvent) => {
      // 로그인이 풀려 편집기가 잠긴 동안의 누름은 로그인 화면에 한 것이다. 설정과 거기서 연 창을 남겨 둔다.
      if (panel?.closest("[inert]")) return;
      if (event.target instanceof Node && !panel?.contains(event.target) && !toolbar?.contains(event.target)) setToolPanel(null);
    };
    document.addEventListener("pointerdown", dismiss);
    return () => { resize.disconnect(); document.removeEventListener("pointerdown", dismiss); };
  }, [toolPanel]);
  useEffect(() => {
    // 편집 영역 안이나, 아무것도 선택되지 않은 화면에서 Ctrl/⌘+F 를 누르면 본문 찾기를 연다.
    const open = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.key.toLowerCase() !== "f") return;
      const area = page.current?.closest(".wb-editing-area");
      const focused = document.activeElement;
      if (!area || (focused && focused !== document.body && !area.contains(focused))) return;
      event.preventDefault();
      setFindOpen(true);
      area.querySelector<HTMLInputElement>(".find-bar input")?.focus();
    };
    document.addEventListener("keydown", open);
    return () => document.removeEventListener("keydown", open);
  }, []);
  const fileInput = useRef<HTMLInputElement>(null);
  // `/사진`으로 파일 창을 열었을 때 친 글자. 파일을 고른 뒤에만 지워, 취소하면 그대로 남는다.
  const pendingSlash = useRef<{ from: number; to: number; text: string } | null>(null);
  const title = useRef<HTMLTextAreaElement>(null);
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        undoRedo: false,
        heading: { levels: [1, 2, 3] },
        link: {
          openOnClick: false,
          autolink: false,
          isAllowedUri: (url) => safeLink(url),
        },
      }),
      WritingHistory,
      MediaNode.configure({
        // 붙여넣기가 되살릴 수 있는 사진은 이 초안이 원본을 들고 있는 것뿐이다.
        ownsMedia: (mediaId: string) =>
          Object.hasOwn(latest.current.media, mediaId),
      }),
      VideoNode,
      FileNode.configure({ ownsFile: (id: string) => Object.hasOwn(latest.current.files ?? {}, id) }),
      Formatting,
      TextStyle,
      TextBox,
      ...tableExtensions,
      Find,
      DocumentLimits,
      Extension.create({
        name: "wonboardDocumentSize",
        addProseMirrorPlugins: () => [documentSizeLimit(
          () => latest.current.savedWith?.() ?? { title: latest.current.title, media: latest.current.media, files: latest.current.files }, () => latest.current.onLimit?.())],
      }),
      Placeholder.configure({
        placeholder: () => translator(latest.current.locale)("placeholder"),
      }),
    ],
    content: props.content,
    editable: !props.readOnly,
    immediatelyRender: false,
    shouldRerenderOnTransaction: false,
    onCreate: ({ editor }) => {
      latest.current.onReady?.(editor);
    },
    onUpdate: ({ editor }) => {
      latest.current.onChange(editor.getJSON() as ContentNode);
    },
    onTransaction: ({ transaction }) => {
      // 한도 검사를 통과한 붙여넣기만 여기까지 온다. 사진만 있으면 본문은 그대로일 수 있다.
      if (transaction.getMeta("paste")) latest.current.onMissingImages?.(pastedCount.current.html);
      setTick((n) => n + 1);
    },
    editorProps: {
      attributes: {
        role: "textbox",
        "aria-label": t("body"),
        "aria-multiline": "true",
        spellcheck: "true",
        lang: props.documentLocale,
      },
      handleKeyDown: (view, event) => {
        if (isComposingKey(event)) return false;
        const menu = slashMenu.current;
        if (menu && ["ArrowDown", "ArrowUp", "Enter"].includes(event.key)) {
          if (event.key === "Enter") {
            if (!menu.items.length) return false;
            menu.choose(menu.items[menu.index]);
          } else
            setSlashIndex((menu.index + (event.key === "ArrowDown" ? 1 : menu.items.length - 1)) % Math.max(menu.items.length, 1));
          return true;
        }
        if (event.altKey && event.shiftKey && (event.key === "ArrowUp" || event.key === "ArrowDown") && editor) {
          moveBlock(editor, topLevelIndex(editor), event.key === "ArrowUp" ? -1 : 1);
          return true;
        }
        if (event.key === "Escape") {
          setSlash(null);
          setLinkOpen(false);
        }
        return false;
      },
      handleTextInput: (view, from, to, text) => {
        // `/` 는 본문에 그대로 입력하고, 그 뒤에 치는 글자로 메뉴를 거른다. keydown 에서
        // 열면 `/` 가 들어가기 전 화면이 한 번 그려져 메뉴가 곧바로 닫힌다.
        const { $from } = view.state.selection;
        if (text === "/" && from === to && $from.parent.isTextblock && $from.parent.textContent === "") {
          setSlash(from);
          setSlashIndex(0);
        }
        return false;
      },
      handleDOMEvents: {
        beforeinput: (_view, event) => {
          // 브라우저·Electron 편집 메뉴의 실행 취소도 키보드와 같은 명령을 쓴다.
          if (event.inputType !== "historyUndo" && event.inputType !== "historyRedo") return false;
          event.preventDefault();
          if (event.inputType === "historyUndo") editor?.commands.undo();
          else editor?.commands.redo();
          return true;
        },
        compositionstart: () => {
          setComposing(true);
          latest.current.onComposition?.(true);
          return false;
        },
        compositionend: () => {
          setComposing(false);
          latest.current.onComposition?.(false);
          return false;
        },
        contextmenu: (view, event) => {
          // Shift+우클릭은 브라우저(데스크톱은 운영체제) 기본 메뉴를 그대로 연다.
          if (event.shiftKey || latest.current.readOnly) return false;
          event.preventDefault();
          const pos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
          const { from, to } = view.state.selection;
          if (pos !== undefined && (pos < from || pos > to))
            view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(pos))));
          const desktop = latest.current.desktopEditing;
          const word = desktop && pos !== undefined ? wordAt(view.state.doc, pos) : undefined;
          setMenuTarget({ x: event.clientX, y: event.clientY, word: word && desktop?.isMisspelled(word.text) ? word : undefined });
          return true;
        },
      },
      // 단축키와 오른쪽 클릭 메뉴가 모두 지나는 자리에서 센다. 코드 블록과 서식 없이
      // 붙이기는 글자 쪽을 지난다.
      transformPastedHTML: (html) => {
        const images = [...pastedImages(html)];
        pastedCount.current = { html: countMissingImages(images, latest.current.media), withFiles: countMissingImages(images, {}) };
        return html;
      },
      transformPastedText: (text) => {
        pastedCount.current = { html: 0, withFiles: 0 };
        return text;
      },
      handlePaste: (view, event) => {
        const current = latest.current;
        if (current.readOnly) return true;
        const files = Array.from(event.clipboardData?.files ?? []);
        if (!files.length) {
          // 서식 있는 HTML은 그대로 붙이고, 마크다운으로 쓴 글자만 서식으로 바꾼다.
          const text = event.clipboardData?.getData("text/plain") ?? "";
          if (event.clipboardData?.types.includes("text/html") || view.state.selection.$from.parent.type.spec.code || !looksLikeMarkdown(text))
            return false;
          return view.pasteHTML(markdownToHtml(text));
        }
        void current.onImages(files, view.state.selection.from, editor!,
          event.clipboardData?.types.includes("text/html") ? pastedCount.current.withFiles : 0);
        return true;
      },
      handleDrop: (view, event) => {
        const files = Array.from(event.dataTransfer?.files ?? []);
        if (!files.length) return false;
        if (latest.current.readOnly) return true;
        const position =
          view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos ??
          view.state.selection.from;
        void latest.current.onImages(files, position, editor!);
        return true;
      },
    },
  });
  // 사진을 읽는 동안처럼 잠깐 잠그면 브라우저가 커서를 거둔다. 그사이 다른 곳을 고르지 않았으면 풀릴 때 돌려준다.
  const focusedWhenLocked = useRef(false);
  useEffect(() => {
    if (!editor || editor.isEditable !== Boolean(props.readOnly)) return;
    if (props.readOnly) focusedWhenLocked.current = editor.view.hasFocus();
    editor.setEditable(!props.readOnly, false);
    if (!props.readOnly && focusedWhenLocked.current && document.activeElement === document.body) editor.view.focus();
  }, [editor, props.readOnly]);
  useEffect(() => props.desktopEditing?.onHistory?.(action => {
    if (!editor || editor.isDestroyed || !editor.view.hasFocus()) return false;
    if (editor.isEditable) editor.commands[action]();
    return true;
  }), [editor, props.desktopEditing]);
  useEffect(() => {
    if (editor)
      editor.setOptions({
        editorProps: {
          attributes: {
            role: "textbox",
            "aria-label": t("body"),
            "aria-multiline": "true",
            spellcheck: "true",
            lang: props.documentLocale,
          },
        },
      });
  }, [editor, props.locale, props.documentLocale]);
  useEffect(() => {
    const el = title.current;
    if (el) fitTitle(el);
  }, [editor, props.title, props.defaultFont]);
  // 제목은 그대로여도 폭이 바뀌거나 글꼴이 늦게 도착하면 줄 수가 달라진다.
  useEffect(() => {
    const el = title.current;
    if (!el) return;
    let width = el.clientWidth, frame = 0;
    const refit = () => fitTitle(el);
    const observer = new ResizeObserver(() => {
      // 높이만 바뀐 것은 우리가 맞춘 결과다. 다시 재면 끝나지 않는다.
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      // 알림을 받은 자리에서 높이를 바꾸면 브라우저가 창 오류를 낸다. 다음 프레임에 맞춘다.
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(refit);
    });
    observer.observe(el);
    document.fonts.addEventListener("loadingdone", refit);
    return () => { cancelAnimationFrame(frame); observer.disconnect(); document.fonts.removeEventListener("loadingdone", refit); };
  }, [editor]);
  const slashText =
    editor && slash !== null
      ? slashQuery(editor.state.doc, slash, editor.state.selection.from)
      : null;
  // `/` 를 지웠거나 커서가 그 줄을 떠나면 메뉴를 닫는다.
  useEffect(() => {
    if (slash !== null && slashText === null) setSlash(null);
  }, [slash, slashText]);
  const postStyles = props.onStylesChange && <PostStyles styles={props.styles} locale={props.locale} onChange={props.onStylesChange} />;
  if (!editor) return <div className="editor-loading">{t("loading")}</div>;
  const slashRange =
    slash !== null && slashText !== null
      ? { from: slash, to: editor.state.selection.from }
      : undefined;
  const isInsert = props.insertOpen || plusOpen || slash !== null;
  // 그 자리에 넣을 수 없는 블록(표 칸 안의 제목·목록 등)은 메뉴에 보이지 않는다.
  const insertItems = isInsert
    ? insertTypes.filter((type) => matchesInsertType(type, slashText ?? "") && canInsertBlock(editor, type, slashRange))
    : [];
  function insert(type: InsertType) {
    if (!editor) return;
    setSlash(null);
    setPlusOpen(false);
    props.onCloseInsert?.();
    if (type === "image") {
      pendingSlash.current = slashRange
        ? { ...slashRange, text: editor.state.doc.textBetween(slashRange.from, slashRange.to) }
        : null;
      fileInput.current?.click();
      return;
    }
    // `/글상자` 처럼 친 글자를 지우고, 비어 있는 그 문단을 고른 블록으로 바꾼다.
    insertBlock(editor, type, slashRange);
  }
  const activeInsert = Math.min(slashIndex, Math.max(insertItems.length - 1, 0));
  slashMenu.current = slash !== null ? { items: insertItems, index: activeInsert, choose: insert } : null;
  function openLink() {
    setToolPanel(null);
    setLink(String(editor!.getAttributes("link").href ?? ""));
    setLinkError(false);
    setLinkOpen(true);
  }
  return (
    <MediaContext.Provider
      value={{ urls: props.mediaUrls, locale: props.locale }}
    >
      <div className="wb-editing-area" data-tick={tick} onKeyDown={e => {
        if (e.altKey && e.key === "F10") {
          e.preventDefault();
          e.currentTarget.querySelector<HTMLElement>(".wb-canvas > .writing-toolbar select")?.focus();
        }
        if (e.key === "Escape" && toolPanel) { setToolPanel(null); editor.commands.focus(); }
      }}>
        {props.overviewOpen ? <Outline editor={editor} locale={props.locale} /> : null}
        <main className="wb-canvas" id="document-canvas">
          <WritingToolbar editor={editor} defaultFont={props.defaultFont} locale={props.locale} composing={composing} onLink={openLink} actions={
            <div className="writing-actions">
              <button type="button" disabled={!editor.isEditable || composing} aria-label={t("image")} title={t("image")}
                onMouseDown={e => e.preventDefault()} onClick={() => fileInput.current?.click()}><Icon name="image" /></button>
              {props.attachments ? <button type="button" aria-label={t("attachments")} title={t("attachments")}
                aria-expanded={toolPanel === "attachments"} onMouseDown={e => e.preventDefault()}
                onClick={() => setToolPanel(toolPanel === "attachments" ? null : "attachments")}><Icon name="attachments" /><span>{props.attachmentCount ?? 0}</span></button> : null}
              <button type="button" aria-label={t("selectionSettings")} title={t("selectionSettings")}
                aria-expanded={toolPanel === "block"} onMouseDown={e => e.preventDefault()}
                onClick={() => setToolPanel(toolPanel === "block" ? null : "block")}><Icon name="sliders" /></button>
            </div>
          } />
          {findOpen ? <FindBar editor={editor} locale={props.locale} onClose={() => setFindOpen(false)} /> : null}
          <div ref={page} className="document-page" style={{ fontFamily: fontFamily(props.defaultFont) }}>
            <BlockHandle editor={editor} locale={props.locale} page={page} />
            <textarea
              ref={title}
              autoFocus={props.autoFocusTitle}
              className="document-title"
              rows={1}
              maxLength={limits.title}
              aria-label={t("addTitle")}
              placeholder={t("addTitle")}
              defaultValue={props.title}
              readOnly={props.readOnly}
              lang={props.documentLocale}
              spellCheck
              onChange={(e) => props.onTitleChange(e.target.value)}
              onCompositionStart={() => props.onComposition?.(true)}
              onCompositionEnd={() => props.onComposition?.(false)}
            />
            <EditorContent editor={editor} style={{
              "--wb-body-size": props.styles?.body?.fontSize && `${props.styles.body.fontSize}px`,
              "--wb-body-spacing": props.styles?.body?.lineHeight,
              "--wb-h1": props.styles?.heading1?.fontSize && `${props.styles.heading1.fontSize}px`,
              "--wb-h2": props.styles?.heading2?.fontSize && `${props.styles.heading2.fontSize}px`,
              "--wb-h3": props.styles?.heading3?.fontSize && `${props.styles.heading3.fontSize}px`,
            } as CSSProperties} />
            <SelectionMenu editor={editor} locale={props.locale} composing={composing} onLink={openLink} />
            {editor.isEmpty && editor.isEditable ? (
              <button
                className="inline-insert"
                aria-label={t("insert")}
                onClick={() => setPlusOpen(!plusOpen)}
              >
                <Icon name="plus" />
              </button>
            ) : null}
          </div>
        </main>
        {props.inspectorOpen ? (
          <Inspector postStyles={postStyles}
            editor={editor}
            defaultFont={props.defaultFont}
            locale={props.locale}
            attachments={props.attachments}
            attachmentCount={props.attachmentCount}
            composing={composing}
            onLink={openLink}
            postNotes={props.postNotes}
            onClose={() => props.onCloseInspector?.()}
          />
        ) : null}
        {toolPanel ? (
          <div ref={panelRef} tabIndex={-1} className="writing-panel" role="dialog" aria-label={t(toolPanel === "attachments" ? "attachments" : "selectionSettings")}
            onKeyDown={e => { if (e.key === "Escape") { e.stopPropagation(); setToolPanel(null); editor.commands.focus(); } }}>
            <Inspector postStyles={postStyles} key={toolPanel} editor={editor} defaultFont={props.defaultFont} locale={props.locale} initialTab={toolPanel}
              composing={composing} attachments={props.attachments} attachmentCount={props.attachmentCount}
              onLink={openLink} postNotes={props.postNotes}
              onClose={() => { setToolPanel(null); editor.commands.focus(); }} />
          </div>
        ) : null}
        {isInsert && editor.isEditable ? (
          <div className="inserter" role="dialog" aria-label={t("insert")}>
            <div className="popover-title">
              {t("insert")}
              <button
                className="icon-button"
                aria-label={t("close")}
                onClick={() => {
                  setSlash(null);
                  setPlusOpen(false);
                  props.onCloseInsert?.();
                }}
              >
                <Icon name="close" />
              </button>
            </div>
            {slashText ? <p className="insert-query">/{slashText}</p> : null}
            <div className="insert-grid" role="listbox" aria-label={t("insert")}>
              {insertItems.map((type, index) => (
                <button
                  key={type}
                  role="option"
                  aria-selected={slash !== null && index === activeInsert}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => insert(type)}
                >
                  <Icon name={type} />
                  {t(type)}
                </button>
              ))}
            </div>
            {insertItems.length ? null : <p>{t("slashNoResults")}</p>}
          </div>
        ) : null}
        {menuTarget ? (
          <EditMenu
            editor={editor}
            locale={props.locale}
            target={menuTarget}
            desktop={props.desktopEditing}
            onClose={() => setMenuTarget(null)}
          />
        ) : null}
        {linkOpen ? (
          <div className="link-popover" role="dialog" aria-label={t("link")}>
            <label>
              {t("linkUrl")}
              <input
                value={link}
                onChange={(e) => setLink(e.target.value)}
                type="url"
                autoFocus
              />
            </label>
            {linkError ? <p role="alert">{t("invalidLink")}</p> : null}
            <button
              onClick={() => {
                if (!safeLink(link)) {
                  setLinkError(true);
                  return;
                }
                editor
                  .chain()
                  .focus()
                  .extendMarkRange("link")
                  .setLink({ href: link })
                  .run();
                setLinkOpen(false);
                setLinkError(false);
              }}
            >
              {t("apply")}
            </button>
            <button
              onClick={() => {
                editor.chain().focus().unsetLink().run();
                setLinkOpen(false);
              }}
            >
              {t("removeLink")}
            </button>
            <button onClick={() => setLinkOpen(false)}>{t("close")}</button>
          </div>
        ) : null}
        <input
          className="visually-hidden"
          ref={fileInput}
          type="file"
          accept="image/png,image/jpeg"
          multiple
          aria-label={t("insertImage")}
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = "";
            const typed = pendingSlash.current;
            pendingSlash.current = null;
            if (!files.length) return;
            // 친 `/사진`이 그 자리에 그대로 있을 때만 사진으로 바꾼다.
            const command = typed && editor.state.doc.textBetween(typed.from, Math.min(typed.to, editor.state.doc.content.size)) === typed.text
              ? typed : undefined;
            if (command) editor.view.focus();
            void props.onImages(files, command?.from ?? editor.state.selection.from, editor, undefined, command);
          }}
        />
      </div>
    </MediaContext.Provider>
  );
}
