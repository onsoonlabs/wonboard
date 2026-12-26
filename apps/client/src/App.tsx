import { useEffect, useRef, useState, type MouseEvent } from "react";
import { WonboardEditor, Icon, captureAttachmentSelection, insertAttachmentContent, type EditorHandle } from "@wonboard/editor";
import { DocumentPreview } from "@wonboard/renderer";
import {
  exportBackup,
  exportRawBackup,
  importBackup,
  openBackupCollection,
  characterCount,
  attachmentNodes,
  referencedFileIds,
  validateDocument,
  type ContentNode,
  plainText,
  limits,
  DocumentError,
  imageMime,
  type Locale,
  type Draft,
  type WriterDocument,
} from "@wonboard/document";
import { translator, en, type MessageKey } from "@wonboard/locales";
import { useDrafts } from "./useDrafts";
import {
  importImages,
  createMediaNode,
  insertImagesWhenAccepted,
  verifyDecodedImage,
} from "./media";
import { AttachmentsPanel } from "./AttachmentsPanel";
import { UpdatedAt, WritingLibrary } from "./WritingLibrary";
import { excerpt } from "./writingSearch";
import { initialLocale } from "./locale";
import { PublicationPanel } from "./PublicationPanel";
import { type StorageMode } from "./draftRepository";
import { publications } from "./publishing";
import { BoardDialog } from "./BoardDialog";
import { TrashDialog } from "./TrashDialog";
import { clearRecovery, recoveryMode } from "./recoveryCache";
import { openBrowserFileLibrary, validateLibraryInsertion, type LibraryFile, type FileLibrary } from "./fileLibrary";
import { FileLibraryPanel } from "./FileLibraryPanel";
import { openSitesFileLibrary } from "./sitesFileLibrary";
import { openDesktopFileLibrary } from "./desktopFileLibrary";
import { download } from "./pcSave";
import { PcSaveMenu, PrintDocument } from "./PcSaveMenu";
import { useMenuFocus } from "./useMenuFocus";
import { AboutLinks, appVersion } from "./AboutLinks";
import appIcon from "./assets/icons/icon-48.png";

export default function App({
  onLogout,
  storageMode = "local",
  onOpenWide,
  initialDocumentId,
  pdfUnavailable = false,
}: {
  onLogout: () => Promise<boolean>;
  storageMode?: StorageMode;
  /** Extension side panel only: reopen the editor on this document in a full browser tab. */
  onOpenWide?: (documentId: string) => void;
  /** Document to open first instead of the newest one. */
  initialDocumentId?: string;
  /** Direct PDF download cannot run here (an extension without its font sandbox); Save to PC suggests Print. */
  pdfUnavailable?: boolean;
}) {
  const [locale, setLocale] = useState<Locale>(initialLocale);
  const t = translator(locale);
  const writer = useDrafts(locale, storageMode, initialDocumentId);
  const writerState = useRef(writer); writerState.current = writer;
  // 본문 밖(제목·여백·도구 막대)에 놓은 파일도 브라우저가 열지 않고 글에 넣는다. 본문과 첨부 패널은 스스로 받고
  // 기본 동작을 막으므로, 여기서는 아무도 받지 않은 끌어놓기만 지금 커서 위치에 본문과 같은 방식으로 넣는다.
  // Safari 확장 탭에서 파일을 그대로 열려다 Safari가 멈춘 일이 있어(2026-12-02) 기본 동작을 늘 막는다.
  const dropFiles = useRef<(files: File[]) => void>(() => {});
  useEffect(() => {
    const carriesFiles = (event: DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes("Files");
    const over = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    };
    const drop = (event: DragEvent) => {
      if (!carriesFiles(event) || event.defaultPrevented) return;
      event.preventDefault();
      const files = Array.from(event.dataTransfer?.files ?? []);
      if (files.length) dropFiles.current(files);
    };
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, []);
  // 공개 동의는 창을 열 때의 글에만 유효하다. 다른 기기의 변경으로 글이 바뀌면 창과 동의를 함께 버린다.
  const [publication, setPublication] = useState<{ documentId: string; selectionVersion: number } | null>(null);
  const publicationCurrent = publication !== null && publication.selectionVersion === writer.selectionVersion &&
    publication.documentId === writer.draft?.document.documentId;
  useEffect(() => {
    if (!publication || publicationCurrent) return;
    setPublication(null);
    setNotice("shareTargetChanged");
  }, [publication, publicationCurrent]);
  const [editor, setEditor] = useState<EditorHandle | null>(null);
  const [fileLibrary, setFileLibrary] = useState<FileLibrary | null>(null);
  const [trashFilter, setTrashFilter] = useState<"documents" | "files" | null>(null);
  const [filePanel, setFilePanel] = useState<"manage" | "pick" | null>(null);
  const fileTarget = useRef<{ documentId: string; editor: EditorHandle; selection: ReturnType<typeof captureAttachmentSelection> } | null>(null);
  const fileTrigger = useRef<HTMLElement | null>(null);
  // 확장의 사이드 패널·사이드바(약 400px)에서는 설정 패널이 본문을 덮으므로, 글 목록 서랍과 같은
  // 900px 기준으로 좁으면 닫힌 채 시작한다. 다른 판은 지금처럼 열린 채 시작한다.
  const [inspector, setInspector] = useState(
    () => storageMode !== "extension" || window.matchMedia("(min-width: 900px)").matches,
  );
  const [insert, setInsert] = useState(false);
  const [overview, setOverview] = useState(false);
  const [options, setOptions] = useState(false);
  const optionsMenu = useRef<HTMLDivElement>(null), optionsTrigger = useRef<HTMLButtonElement>(null), pcSaveTrigger = useRef<HTMLButtonElement>(null);
  useMenuFocus(options, optionsMenu, optionsTrigger);
  const [board, setBoard] = useState<Draft | null>(null);
  const [pcSave, setPcSave] = useState(false);
  // 인쇄할 글은 누른 순간의 것으로 붙잡아 둔다. 누를 때마다 key가 바뀌어 인쇄용 본문을 새로 그린다.
  const [printing, setPrinting] = useState<{ key: number; draft: Draft; pdf?: boolean } | null>(null);
  const [library, setLibrary] = useState(
    () => window.matchMedia("(min-width: 900px)").matches,
  );
  const [preview, setPreview] = useState(false);
  const previewTrigger = useRef<HTMLButtonElement>(null);
  const previewExit = useRef<HTMLButtonElement>(null);
  const previewDialog = useRef<HTMLDialogElement>(null);
  // 전체화면 보기는 Esc로도 나온다. showModal로 열어 뒤의 편집기에는 닿지 않게 한다. 열면 나오기 단추에, 닫으면 들어온 미리보기 단추에 초점을 둔다.
  useEffect(() => {
    if (!preview) return;
    previewDialog.current?.showModal();
    previewExit.current?.focus();
    const trigger = previewTrigger.current;
    return () => trigger?.focus();
  }, [preview]);
  const [localBusy, setBusy] = useState(false);
  const busy = localBusy || writer.mutating;
  const [trashDialog, setTrashDialog] = useState<{ action: "move" | "remove" | "empty"; value?: Draft; targets?: Draft[]; count: number } | null>(null);
  const [trashUndo, setTrashUndo] = useState<Draft | null>(null);
  const [trashFailures, setTrashFailures] = useState<number | null>(null);
  const [logoutHeld, setLogoutHeld] = useState(false);
  const recoveryNotices = useRef<HTMLDivElement>(null);
  const [handledCopy, setHandledCopy] = useState<{ index: number; failed: HTMLElement | null } | null>(null);
  useEffect(() => {
    if (handledCopy === null || busy) return;
    setHandledCopy(null);
    const { index, failed } = handledCopy, active = document.activeElement;
    // 처리하는 동안 다른 곳을 눌렀으면 그대로 둔다.
    if (active && active !== document.body && active !== failed) return;
    // 실패하면 다시 시도할 수 있게 누른 단추로 돌아간다. 첫 단추로 보내면 버리려다 복구하게 된다.
    if (failed) { failed.focus(); return; }
    const left = recoveryNotices.current?.querySelectorAll(".recovery-notice");
    if (left?.length) left[Math.min(index, left.length - 1)].querySelector<HTMLElement>("button:enabled")?.focus();
    else editor?.commands.focus();
  }, [handledCopy, busy, editor]);
  const importing = useRef(false);
  const [missingImages, setMissingImages] = useState(0);
  const [notice, setNotice] = useState("");
  const [storedFiles, setStoredFiles] = useState<number | null>(null);
  const [libraryChanges, setLibraryChanges] = useState(0);
  const [backupResult, setBackupResult] = useState<{ kind: "backup" | "restore"; count: number; failed: number; skipped: number } | null>(null);
  const [persistent, setPersistent] = useState<boolean | null>(null);
  const [usage, setUsage] = useState("");
  const [urls, setUrls] = useState<Record<string, string>>({});
  const urlCache = useRef(new Map<string, { blob: Blob; url: string }>());
  const restoreInput = useRef<HTMLInputElement>(null);
  const draft = writer.draft;
  useEffect(() => setMissingImages(0), [draft?.document.documentId, writer.selectionVersion]);
  useEffect(() => {
    let active = true, opened: FileLibrary | undefined;
    void (storageMode === "sites" ? Promise.resolve(openSitesFileLibrary()) : storageMode === "desktop" ? Promise.resolve(openDesktopFileLibrary()) : openBrowserFileLibrary()).then(value => {
      opened = value;
      if (active) setFileLibrary(value); else value.close();
    }, () => { if (active) setNotice("storageFailed"); });
    return () => { active = false; opened?.close(); fileTarget.current?.selection.close(); };
  }, [storageMode]);
  function openFiles(picking: boolean) {
    if (!fileLibrary || busy || (picking && (writer.readOnly || writer.recovery.length || !editor?.isEditable))) return;
    // 더보기 메뉴에서 열었으면 그 단추는 메뉴와 함께 사라지므로 더보기 단추로 돌아간다.
    fileTrigger.current = optionsMenu.current?.contains(document.activeElement) ? optionsTrigger.current
      : document.activeElement instanceof HTMLElement ? document.activeElement : null;
    fileTarget.current?.selection.close();
    const snapshot = writer.snapshot();
    fileTarget.current = picking && editor && snapshot
      ? { documentId: snapshot.document.documentId, editor, selection: captureAttachmentSelection(editor) } : null;
    setFilePanel(picking ? "pick" : "manage");
  }
  function closeFiles() {
    const target = fileTarget.current;
    if (target && writer.snapshot()?.document.documentId === target.documentId && !target.editor.isDestroyed) target.selection.restore();
    else { target?.selection.close(); fileTrigger.current?.focus(); }
    fileTarget.current = null;
    setFilePanel(null);
  }
  // 첨부는 본문에 먼저 들어가고 그 정보는 뒤에 더해진다. 넣는 동안은 새 정보까지 더한 글로 저장 한도를 잰다.
  const inserting = useRef<{ document: WriterDocument; limited: boolean } | null>(null);
  function insertWithin(document: WriterDocument, insert: () => boolean) {
    const attempt = inserting.current = { document, limited: false };
    try { if (!insert()) throw new Error(attempt.limited ? "documentLimit" : "imageInsertFailed"); }
    finally { inserting.current = null; }
  }
  async function insertLibraryFiles(ids: string[], filesToInsert: LibraryFile[]) {
    const target = fileTarget.current;
    if (!target || !fileLibrary || writerState.current.readOnly || writerState.current.recovery.length || !target.editor.isEditable) throw new Error("fileInsertChanged");
    const metadata = new Map(filesToInsert.map(file => [file.id, file]));
    const selected = ids.map(id => {
      const file = metadata.get(id);
      if (!file) throw new Error("missingFile");
      return file;
    });
    const before = writer.snapshot();
    if (!before || before.document.documentId !== target.documentId) throw new Error("fileInsertChanged");
    validateLibraryInsertion(before.document, selected);
    const loaded = [];
    for (const [index, id] of ids.entries()) {
      const item = await fileLibrary.load(id);
      selected[index] = item.file;
      validateLibraryInsertion(before.document, selected);
      loaded.push(item);
    }
    const snapshot = writer.snapshot();
    if (!snapshot || snapshot.document.documentId !== target.documentId || target.editor.isDestroyed || !target.editor.isEditable || writerState.current.readOnly || writerState.current.recovery.length) throw new Error("fileInsertChanged");
    const files = { ...snapshot.document.files }, media = { ...snapshot.document.media }, blobs = { ...snapshot.blobs };
    const content: ContentNode[] = [];
    for (const { file, blob } of loaded) {
      if (["image/png", "image/jpeg"].includes(file.mime)) {
        const [image] = await importImages([new File([blob], file.filename, { type: file.mime })], {
          count: Object.keys(media).filter(id => id !== file.id).length,
          bytes: [...Object.values(media), ...Object.values(files)].filter(value => value.id !== file.id).reduce((sum, value) => sum + value.size, 0),
        });
        media[file.id] = { ...image.media, id: file.id };
        content.push(createMediaNode(media[file.id]), { type: "paragraph" });
      } else {
        files[file.id] = { id: file.id, originalName: file.originalName, mime: file.mime, size: file.size, sha256: file.sha256 };
        content.push({ type: "fileRef", attrs: { fileId: file.id, label: file.filename } }, { type: "text", text: " " });
      }
      blobs[file.id] = blob;
    }
    if (writer.snapshot()?.document.documentId !== target.documentId || target.editor.isDestroyed || !target.editor.isEditable || writerState.current.readOnly || writerState.current.recovery.length) throw new Error("fileInsertChanged");
    validateDocument({ ...snapshot.document, files, media });
    if (!target.selection.restore()) throw new Error("fileInsertChanged");
    insertWithin({ ...snapshot.document, files, media }, () => insertAttachmentContent(target.editor, content));
    const nextContent = target.editor.getJSON() as ContentNode;
    const inserted = new Set([...referencedFileIds(nextContent), ...attachmentNodes(nextContent).filter(node => node.type === "media").map(node => String(node.attrs?.mediaId))]);
    if (!ids.every(id => inserted.has(id))) throw new Error("imageInsertFailed");
    writer.update({ files, media, content: nextContent }, blobs);
    fileTarget.current = null; setFilePanel(null);
  }
  useEffect(() => {
    document.documentElement.lang = locale;
    try {
      localStorage.setItem("wonboard-locale", locale);
    } catch {}
  }, [locale]);
  useEffect(() => {
    const blobs = draft?.blobs ?? {};
    let changed = false;
    for (const [id, entry] of urlCache.current) {
      if (blobs[id] !== entry.blob) {
        URL.revokeObjectURL(entry.url);
        urlCache.current.delete(id);
        changed = true;
      }
    }
    for (const [id, blob] of Object.entries(blobs)) {
      if (!urlCache.current.has(id)) {
        urlCache.current.set(id, { blob, url: URL.createObjectURL(blob) });
        changed = true;
      }
    }
    if (changed)
      setUrls(
        Object.fromEntries([...urlCache.current].map(([id, e]) => [id, e.url])),
      );
  }, [draft?.blobs]);
  useEffect(
    () => () => {
      for (const item of urlCache.current.values())
        URL.revokeObjectURL(item.url);
    },
    [],
  );
  const report = (error: unknown) =>
    setNotice(
      error instanceof Error && Object.hasOwn(en, error.message)
        ? error.message
        : "storageFailed",
    );
  async function backup() {
    const snapshot = writer.snapshot();
    if (!snapshot) return;
    setBusy(true);
    try {
      download(
        await exportBackup(snapshot),
        `wonboard-${snapshot.document.documentId}.zip`,
      );
    } catch (e) {
      report(e);
    } finally {
      setBusy(false);
    }
  }
  async function backupAll() {
    setBusy(true);
    setBackupResult(null);
    try {
      const { blob, manifest } = await writer.backupAll();
      download(blob, `wonboard-all-${manifest.createdAt.slice(0, 10)}.zip`);
      setBackupResult({ kind: "backup", count: manifest.documents.length, failed: manifest.skipped.length, skipped: 0 });
    } catch (error) { report(error); }
    finally { setBusy(false); }
  }
  // 읽기 전용은 두 가지 이유로 생긴다. 다른 탭이 먼저 써서 충돌한 사본은 검증을
  // 통과하므로 평소 ZIP 이 그대로 나오고, 다시 가져오기도 된다. 반면 미래 스키마나
  // 지원하지 않는 노드로 얼어붙은 초안은 exportBackup 이 얼어붙게 만든 그 검증에서
  // 다시 던져 파일이 아예 나올 수 없었다 — 사진이 든 초안에 온전한 회수 경로가 없었다.
  // 그래서 먼저 정식 백업을 시도하고, 검증이 막을 때만 검증 없는 원본 묶음으로 넘어간다.
  async function recoveryBackup(snapshot = writer.snapshot()) {
    if (!snapshot) return;
    setBusy(true);
    try {
      download(
        await exportBackup(snapshot),
        `wonboard-${snapshot.document.documentId}.zip`,
      );
    } catch {
      try {
        download(
          await exportRawBackup(snapshot),
          `wonboard-${snapshot.document.documentId}-original.zip`,
        );
      } catch (e) {
        report(e);
      }
    } finally {
      setBusy(false);
    }
  }
  async function restore(file: File) {
    setBusy(true);
    setBackupResult(null);
    try {
      async function restoreOne(blob: Blob, documentId?: string) {
        const restored = await importBackup(blob);
        if (documentId !== undefined) {
          if (restored.document.documentId !== documentId) throw new DocumentError("corruptBackup");
          // Unsupported documents can only be held read-only in the editor;
          // they cannot survive switching to the next entry of a collection.
          validateDocument(restored.document);
        }
        for (const media of Object.values(restored.document.media)) {
          const original = restored.blobs[media.id];
          if (!original) throw new DocumentError("corruptBackup");
          await verifyDecodedImage(original, media);
        }
        return writer.restore(restored, documentId !== undefined);
      }
      const collection = await openBackupCollection(file);
      if (collection) {
        let count = 0, failed = 0;
        for await (const entry of collection.backups()) {
          try { if (await restoreOne(await entry.read(), entry.documentId)) count++; else failed++; }
          catch { failed++; }
        }
        setBackupResult({ kind: "restore", count, failed, skipped: collection.manifest.skipped.length });
      } else if (await restoreOne(file)) setNotice("imported");
    } catch (e) {
      report(e);
    } finally {
      setBusy(false);
    }
  }
  async function images(
    incoming: File[],
    position: number,
    instance: EditorHandle,
    pastedCount?: number,
    command?: { from: number; to: number; text: string },
  ) {
    // 끌어 놓거나 붙여 넣은 것 중 PNG·JPEG 사진만 글에 넣고, 나머지 파일은 파일 보관함에 올린다.
    // 형식 표시(File.type)는 비어 있을 수 있어 파일 앞 바이트로 가린다. 사진 검사는 importImages가 한다.
    const photo = fileLibrary ? await Promise.all(incoming.map(isPhoto)) : null;
    const files = photo ? incoming.filter((_, index) => photo[index]) : incoming;
    const others = photo ? incoming.filter((_, index) => !photo[index]) : [];
    // 보관함에 못 올린 파일이 있으면 사진을 넣은 뒤에도 그 실패를 알린다.
    const library = others.length ? await storeInLibrary(others) : undefined;
    if (!files.length) {
      if (library?.stored && pastedCount !== undefined) setMissingImages(pastedCount);
      return;
    }
    const snapshot = writer.snapshot();
    // 복구본을 어떻게 할지 정하기 전에는 본문을 바꿔도 저장되지 않는다. 편집기와 함께 사진도 막는다.
    const locked = () => writerState.current.readOnly || writerState.current.recovery.length > 0;
    if (!snapshot || busy || importing.current || locked()) return;
    const version = writer.selectionVersion;
    importing.current = true;
    setBusy(true);
    setNotice("busyImages");
    try {
      const retained = Object.keys(snapshot.document.media).length;
      const used = new Set(
        attachmentNodes(snapshot.document.content)
          .filter((node) => node.type === "media")
          .map((node) => node.attrs?.mediaId),
      ).size;
      if (retained + files.length > limits.images && used + files.length <= limits.images)
        throw new Error("imageHistoryLimit");
      const imported = await importImages(
        files,
        {
          count: retained,
          bytes: [...Object.values(snapshot.document.media), ...Object.values(snapshot.document.files ?? {})]
            .reduce((sum, file) => sum + file.size, 0),
        },
      );
      // 사진을 읽는 동안 다른 글로 바뀌었거나 `/사진` 글자가 달라졌으면 넣지 않는다.
      if (locked() || writerState.current.selectionVersion !== version || instance.isDestroyed ||
          (command && instance.state.doc.textBetween(command.from, Math.min(command.to, instance.state.doc.content.size)) !== command.text))
        throw new Error("imageInsertFailed");
      const media = { ...snapshot.document.media };
      const blobs = { ...snapshot.blobs };
      for (const item of imported) {
        media[item.media.id] = item.media;
        blobs[item.media.id] = item.blob;
      }
      insertWithin({ ...snapshot.document, media }, () =>
        insertImagesWhenAccepted(instance, position, imported, () => writer.update({ media }, blobs), command));
      if (pastedCount !== undefined) setMissingImages(Math.max(0, pastedCount - imported.length));
      if (library?.failure) report(library.failure);
      else setNotice("");
    } catch (e) {
      report(e);
    } finally {
      importing.current = false;
      setBusy(false);
    }
  }
  async function isPhoto(file: File) {
    try {
      imageMime(new Uint8Array(await file.slice(0, 8).arrayBuffer()));
      return true;
    } catch {
      return false;
    }
  }
  async function storeInLibrary(files: File[]) {
    if (!fileLibrary || busy || importing.current) return undefined;
    importing.current = true;
    setBusy(true);
    let stored = 0;
    let failure: unknown;
    try {
      for (const file of files) {
        try { await fileLibrary.upload(file); stored++; } catch (e) { failure ??= e; report(e); }
      }
    } finally {
      importing.current = false;
      setBusy(false);
    }
    if (stored) { setStoredFiles(stored); setLibraryChanges((value) => value + 1); }
    return { stored, failure };
  }
  dropFiles.current = (files) => {
    if (editor && !writer.readOnly && !writer.recovery.length) void images(files, editor.state.selection.from, editor);
  };
  async function storageInfo() {
    if (storageMode === "desktop") return;
    try {
      setPersistent(await navigator.storage.persisted());
      const e = await navigator.storage.estimate();
      setUsage(
        `${((e.usage ?? 0) / 1024 / 1024).toFixed(1)} MiB / ${((e.quota ?? 0) / 1024 / 1024).toFixed(0)} MiB`,
      );
    } catch {
      setPersistent(false);
    }
  }
  function switchLocale(value: Locale) {
    setLocale(value);
  }
  const error = writer.hasConflict && writer.error === "storageConflict"
    ? "extensionConflict"
    : writer.error || notice;
  async function logout() {
    // 로그아웃은 이 브라우저의 복구본을 모두 지운다. 아직 정하지 않은 사본이 있으면 시작하지 않는다.
    if (writer.recovery.length) { setLogoutHeld(true); return; }
    setBusy(true);
    try {
      if (writer.readOnly || (await writer.save())) {
        if (!(await onLogout())) setNotice("logoutFailed");
        else if (storageMode === "sites" && !writer.readOnly) await clearRecovery();
      } else setNotice("logoutSaveFailed");
    } finally {
      setBusy(false);
    }
  }
  const canTrash = Boolean(draft && !writer.readOnly && (draft.document.revision > 0 ||
    draft.document.title || plainText(draft.document.content) || Object.keys(draft.document.media).length));
  async function executeTrash(action: "move" | "remove" | "empty", value?: Draft, targets: Draft[] = []) {
    setBusy(true); setTrashFailures(null);
    try {
      if (action === "move" && value) {
        const moved = await writer.moveToTrash(value);
        if (!moved) return;
        setTrashUndo(moved);
      } else if (action === "remove" && value) {
        if (!(await writer.permanentlyRemove(value))) return;
        if (trashUndo?.document.documentId === value.document.documentId) setTrashUndo(null);
      } else if (action === "empty") {
        const failures = await writer.emptyTrash(targets);
        if (failures === null) return;
        setTrashUndo(null);
        if (failures) setTrashFailures(failures);
      }
      setTrashDialog(null);
    } catch (e) { report(e); }
    finally { setBusy(false); }
  }
  async function requestTrash(action: "move" | "remove" | "empty", value?: Draft, targets?: Draft[]) {
    if (busy) return;
    setOptions(false); setBusy(true);
    try {
      const count = storageMode === "sites" && value
        ? (await publications(value.document.documentId)).filter(p => p.published).length : 0;
      if (action === "move" && count === 0) await executeTrash(action, value);
      else setTrashDialog({ action, value, targets, count });
    } catch (e) { report(e); }
    finally { setBusy(false); }
  }
  if (!draft)
    return (
      <main className="startup" role="status">
        {error
          ? t(
              Object.hasOwn(en, error)
                ? (error as MessageKey)
                : "storageFailed",
            )
          : t("loading")}
      </main>
    );
  const content =
    typeof draft.document.title === "string" ? draft.document.title : "";
  const attached = writer.readOnly
    ? []
    : attachmentNodes(draft.document.content);
  const storageNote = storageMode === "desktop" ? "deviceStorageHint" : storageMode === "sites" ? "sitesStorageHint" : storageMode === "extension" ? "extensionLocalOnly" : "localOnly";
  const attachmentCount =
    new Set(
      attached.filter((n) => n.type === "media").map((n) => n.attrs?.mediaId),
    ).size + attached.filter((n) => n.type === "video").length +
    (writer.readOnly ? 0 : referencedFileIds(draft.document.content).length);
  return (
    <div className="app-shell" data-storage-mode={storageMode} data-printing={printing ? "" : undefined}>
      <a className="skip-link" href="#document-canvas">
        {t("skip")}
      </a>
      <div className="app-bar">
        <button
          className="app-mark"
          aria-label={t("documents")}
          onClick={() => setLibrary(true)}
        >
          <img src={appIcon} alt="" width={24} height={24} />
        </button>
        <button onClick={() => setLibrary(true)}>Wonboard</button>
        <span className="beta-mark">{t("beta")}<span className="beta-version"> {appVersion}</span></span>
        <button aria-label={t("newDocument")} disabled={busy} onClick={() => void writer.create()}>
          <Icon name="plus" />
          <span className="new-document-label">{t("newDocument")}</span>
        </button>
        <span className="app-spacer" />
        {/* A read-only draft (a save conflict or an unsupported document) keeps its visible
            copy only in this panel, so it cannot be handed to a new tab. */}
        {onOpenWide && <button disabled={busy || writer.readOnly} onClick={async () => {
          // Save first so the new tab reads the same text the panel shows. If saving
          // fails (for example another tab changed it), stay here with the visible text.
          // saveCurrent also stores edits typed while the save was running.
          if (!(await writer.saveCurrent())) return;
          onOpenWide(draft.document.documentId);
        }}>{t("openWide")}</button>}
        <span className="local-mode">{t(storageMode === "desktop" ? "deviceStorage" : storageMode === "sites" ? "sitesStorage" : "noCloud")}</span>
        <select
          aria-label={t("language")}
          value={locale}
          onChange={(e) => switchLocale(e.target.value as Locale)}
        >
          <option value="ko">한국어</option>
          <option value="en">English</option>
        </select>
        {storageMode !== "desktop" && storageMode !== "extension" && <button disabled={busy} onClick={() => void logout()}>
          {t("logout")}
        </button>}
      </div>
      <header className="topbar">
        <div
          className="document-tools"
          role="toolbar"
          aria-label={t("overview")}
        >
          <button
            className="icon-button"
            aria-label={t("documents")}
            onClick={() => setLibrary(!library)}
          >
            <Icon name="back" />
          </button>
          <button
            className="icon-button primary"
            aria-label={t("insert")}
            aria-pressed={insert}
            disabled={writer.readOnly || busy}
            onClick={() => setInsert(!insert)}
          >
            <Icon name="plus" />
          </button>
          <button
            className="icon-button"
            aria-label={t("undo")}
            disabled={!editor?.can().undo() || busy || writer.readOnly}
            onMouseDown={event => event.preventDefault()}
            onClick={() => editor?.commands.undo()}
          >
            <Icon name="undo" />
          </button>
          <button
            className="icon-button"
            aria-label={t("redo")}
            disabled={!editor?.can().redo() || busy || writer.readOnly}
            onMouseDown={event => event.preventDefault()}
            onClick={() => editor?.commands.redo()}
          >
            <Icon name="redo" />
          </button>
          <button
            className="icon-button"
            aria-label={t("overview")}
            aria-pressed={overview}
            onClick={() => setOverview(!overview)}
          >
            <Icon name="overview" />
          </button>
        </div>
        <button className="document-name" onClick={() => setLibrary(true)}>
          {content || t("untitled")} · {t("post")}
        </button>
        <div className="save-tools">
          <button
            className="save-button"
            disabled={busy || writer.status === "saved" || writer.readOnly}
            onClick={() => void writer.save()}
          >
            {t("save")}
          </button>
          <button
            ref={previewTrigger}
            className="icon-button"
            aria-label={t("preview")}
            disabled={writer.readOnly}
            onClick={() => setPreview(true)}
          >
            <Icon name="preview" />
          </button>
          <button
            className={`icon-button ${inspector ? "selected" : ""}`}
            aria-label={t("settings")}
            aria-pressed={inspector}
            onClick={() => setInspector(!inspector)}
          >
            <Icon name="settings" />
          </button>
          {/* Sites는 공유 링크를 만들고, 확장에서는 게시판으로 옮길 순서를 보여 준다. */}
          <button className="publish-button" disabled={(storageMode === "sites" || storageMode === "extension") && (busy || writer.readOnly || writer.recovery.length > 0)}
            onClick={() => storageMode === "sites" ? setPublication({ documentId: draft.document.documentId, selectionVersion: writer.selectionVersion }) : storageMode === "extension" ? setBoard(writer.snapshot()) : setNotice("shareOnSites")}>
            {t("share")}
          </button>
          <button ref={pcSaveTrigger} className="pc-save-button" aria-expanded={pcSave}
            onClick={() => { setPcSave(!pcSave); setOptions(false); }}>
            {t("pcSave")}
          </button>
          <button
            ref={optionsTrigger}
            className="icon-button"
            aria-label={t("options")}
            aria-expanded={options}
            onClick={() => {
              setOptions(!options);
              setPcSave(false);
              void storageInfo();
            }}
          >
            <Icon name="more" />
          </button>
        </div>
      </header>
      {error ? (
        <div
          className={`notice ${writer.error ? "error" : ""}`}
          role={writer.error ? "alert" : "status"}
        >
          {t(
            Object.hasOwn(en, error) ? (error as MessageKey) : "storageFailed",
          )}
          {!writer.error ? (
            <button aria-label={t("close")} onClick={() => setNotice("")}>
              <Icon name="close" />
            </button>
          ) : null}
        </div>
      ) : null}
      {missingImages > 0 && <div className="notice" role="status">
        {t(missingImages === 1 ? "missingImage" : "missingImages", { count: missingImages, button: t("image") })}
        <button aria-label={t("close")} onClick={() => setMissingImages(0)}><Icon name="close" /></button>
      </div>}
      {backupResult && <div className="notice" role="status">
        {t(backupResult.kind === "backup" ? "backupAllSaved" : "backupAllRestored", { count: backupResult.count })}
        {backupResult.failed > 0 && <> {t(backupResult.kind === "backup" ? "backupAllSkipped" : "backupAllRestoreFailed", { count: backupResult.failed })}</>}
        {backupResult.skipped > 0 && <> {t("backupAllPreviouslySkipped", { count: backupResult.skipped })}</>}
        <button aria-label={t("close")} onClick={() => setBackupResult(null)}><Icon name="close" /></button>
      </div>}
      {logoutHeld && writer.recovery.length > 0 && <div className="notice error" role="alert">{t("logoutRecoveryPending")}
        <button aria-label={t("close")} onClick={() => setLogoutHeld(false)}><Icon name="close" /></button></div>}
      {writer.recovery.length > 0 && <div className="recovery-notices" ref={recoveryNotices}>{writer.recovery.map((copy, index) => {
        // 목록을 읽기 전에는 원래 글에 이어 쓸지 새 글로 만들지 알 수 없다. 백업과 버리기만 열어 둔다.
        const mode = writer.listKnown ? recoveryMode(copy, writer.list.find(d => d.document.documentId === copy.documentId)) : "replace";
        // 제목이 같은 사본이 여럿이면 남긴 시각과 본문 첫머리로 가린다.
        // 새 형식이라 본문을 읽지 못하는 사본은 제목만 보여 준다. 여기서 던지면 정상 글까지 열 수 없다.
        const first = copy.draft.document.schemaVersion === 1 ? excerpt(copy.draft).replace(/\s+/g, " ").trim().slice(0, 40) : "";
        const label = `recovery-${copy.token}`;
        // 사본을 처리하면 그 단추가 사라진다. 다음 사본이나 편집기로 초점을 옮겨 키보드로 이어 가게 한다.
        const handle = (action: () => Promise<boolean>) => async (event: MouseEvent<HTMLButtonElement>) => {
          const button = event.currentTarget;
          let done = false;
          setBusy(true);
          try { done = await action(); } finally { setHandledCopy({ index, failed: done ? null : button }); setBusy(false); }
        };
        return <div className="notice recovery-notice" role="status" key={copy.token}>
          {/* 단추 이름은 사본마다 같으니 어느 사본인지 짧은 설명으로 잇는다. */}
          <span id={label} hidden>{[`${index + 1}/${writer.recovery.length}`, (copy.draft.document.title || t("untitled")).slice(0, 60),
            Number.isFinite(Date.parse(copy.cachedAt)) && new Date(copy.cachedAt).toLocaleString(locale), first].filter(Boolean).join(" · ")}</span>
          <span>{t(mode === "replace" ? "recoveryFound" : "recoveryOld")} {copy.draft.document.title || t("untitled")}
            {Number.isFinite(Date.parse(copy.cachedAt)) && <>{" · "}<UpdatedAt value={copy.cachedAt} locale={locale} /></>}{first && ` · ${first}`}</span>
          <button disabled={busy || !writer.listKnown} aria-describedby={label} onClick={handle(() => writer.recoverCopy(copy))}>{t(mode === "replace" ? "recoverEdits" : "recoverAsNew")}</button>
          <button disabled={busy} aria-describedby={label} onClick={() => void recoveryBackup(copy.draft)}>{t("backup")}</button>
          <button disabled={busy} aria-describedby={label} onClick={handle(() => writer.discardCopy(copy))}>{t("discardEdits")}</button>
        </div>;
      })}</div>}
      {storedFiles !== null && <div className="notice" role="status">
        <span>{t("filesStoredInLibrary", { count: storedFiles })}{" "}
          <button className="notice-action" disabled={busy} onClick={() => { setStoredFiles(null); openFiles(false); }}>{t("openFileLibrary")}</button></span>
        <button aria-label={t("close")} onClick={() => setStoredFiles(null)}><Icon name="close" /></button>
      </div>}
      {trashUndo && <div className="notice" role="status">{t("trashMoved")}
        <button disabled={busy} onClick={async () => { if (await writer.restoreFromTrash(trashUndo)) setTrashUndo(null); }}>{t("trashUndo")}</button>
        <button aria-label={t("close")} onClick={() => setTrashUndo(null)}><Icon name="close" /></button></div>}
      {trashFailures !== null && <div className="notice error" role="alert">{t("trashPartialFailure", { count: trashFailures })}</div>}
      <div className="writing-workspace">
        {library ? (
          <WritingLibrary
            onFiles={fileLibrary ? () => openFiles(false) : undefined}
            trashFilter={trashFilter} onTrashFilter={setTrashFilter}
            fileTrash={fileLibrary ? <FileLibraryPanel library={fileLibrary} locale={locale} picking={false} changes={libraryChanges} embeddedTrash
              onInsert={insertLibraryFiles} onClose={() => setTrashFilter(null)} /> : undefined}
            clockNow={writer.clockNow}
            storageMode={storageMode}
            draft={draft}
            list={writer.list}
            locale={locale}
            busy={busy}
            canTrash={canTrash}
            onDuplicate={!busy && writer.canDuplicate ? async () => {
              setNotice("");
              if (await writer.duplicate(setNotice) && window.matchMedia("(max-width: 899px)").matches)
                setLibrary(false);
            } : undefined}
            onTrash={value => void requestTrash("move", value)}
            onUntrash={async value => { if (await writer.restoreFromTrash(value)) setTrashUndo(null); }}
            onRemove={value => void requestTrash("remove", value)}
            onEmptyTrash={shown => void requestTrash("empty", undefined, shown)}
            onClose={() => setLibrary(false)}
            onCreate={() => void writer.create()}
            onRestore={() => restoreInput.current?.click()}
            onSelect={async (value) => {
              if (
                busy ||
                value.document.documentId ===
                  writer.snapshot()?.document.documentId
              )
                return;
              setBusy(true);
              try {
                if (await writer.activate(value)) {
                  if (window.matchMedia("(max-width: 899px)").matches)
                    setLibrary(false);
                }
              } finally {
                setBusy(false);
              }
            }}
          />
        ) : null}
        {writer.readOnly ? (
          <div className="unsupported">
            <p>{t("readOnly")}</p>
            {writer.hasConflict && (
              <button className="pc-save-button" disabled={busy} onClick={() => void writer.saveConflictCopy()}>
                {t("saveConflictCopy")}
              </button>
            )}
            <button
              onClick={() =>
                download(
                  new Blob([JSON.stringify(draft.document)], {
                    type: "application/json",
                  }),
                  "wonboard-original.json",
                )
              }
            >
              {t("exportOriginal")}
            </button>
            <button onClick={() => void recoveryBackup()}>{t("backup")}</button>
            {writer.hasConflict && <DocumentPreview document={draft.document} mediaUrls={urls} print />}
          </div>
        ) : (
          <WonboardEditor
            key={`${draft.document.documentId}:${writer.selectionVersion}`}
            autoFocusTitle={writer.focusTitle}
            content={draft.document.content}
            savedWith={() => inserting.current?.document ?? draft.document}
            defaultFont={draft.document.defaultFont}
            styles={draft.document.styles}
            onStylesChange={styles => writer.update({ styles })}
            title={content}
            locale={locale}
            documentLocale={draft.document.locale}
            mediaUrls={urls}
            media={draft.document.media}
            files={draft.document.files}
            readOnly={busy || writer.recovery.length > 0}
            inspectorOpen={inspector}
            insertOpen={insert}
            overviewOpen={overview}
            onTitleChange={(title) => writer.update({ title })}
            onChange={writer.content}
            onImages={images}
            onMissingImages={setMissingImages}
            onLimit={() => { if (inserting.current) inserting.current.limited = true; setNotice("documentLimit"); }}
            onReady={setEditor}
            onCloseInspector={() => setInspector(false)}
            onCloseInsert={() => setInsert(false)}
            onComposition={writer.composition}
            desktopEditing={window.wonboardDesktopEditing}
            attachmentCount={attachmentCount}
            postNotes={[t(storageNote), t(storageMode === "sites" ? "shareNoteSites" : storageMode === "extension" ? "shareNoteExtension" : "shareOnSites")]}
            attachments={
              <AttachmentsPanel
                onFiles={fileLibrary && !writer.readOnly && !writer.recovery.length ? () => openFiles(true) : undefined}
                document={draft.document}
                locale={locale}
                urls={urls}
                editor={editor}
                busy={busy || writer.readOnly || writer.recovery.length > 0}
                onImages={images}
                onRename={(autoRenameAttachments) =>
                  writer.update({ autoRenameAttachments })
                }
                onStorage={() => {
                  setPcSave(false);
                  setOptions(true);
                  void storageInfo();
                }}
                storageMode={storageMode}
              />
            }
          />
        )}
      </div>
      <footer className="statusbar">
        <span>
          <b>{t("post")}</b>
          <span className="breadcrumb">›</span>
          {t(
            editor?.isActive("media")
              ? "image"
              : editor?.isActive("heading")
                ? "heading"
                : "paragraph",
          )}
        </span>
        <span className="save-state" role="status">
          {t(
            writer.status === "saved" && storageMode === "desktop" ? "savedToDevice" : writer.status === "saved" && storageMode === "sites" ? "savedToSites" : writer.status === "error"
              ? "unsaved"
              : writer.status === "loading"
                ? "loading"
                : writer.status,
          )}
        </span>
      </footer>
      {options ? (
        <div ref={optionsMenu} className="options-menu" role="dialog" aria-label={t("options")}
          onKeyDown={event => { if (event.key === "Escape") setOptions(false); }}>
          {/* 좁은 창에서는 「내 글」 목록이 접혀 그 안의 파일 보관함 단추가 안 보이므로 여기에도 둔다. */}
          {fileLibrary && <button disabled={busy} onClick={() => { setOptions(false); openFiles(false); }}>{t("fileLibrary")}</button>}
          <button disabled={busy || !canTrash} onClick={() => void requestTrash("move", draft)}>{t("moveToTrash")}</button>
          <button disabled={busy} onClick={() => restoreInput.current?.click()}>
            {t("restore")}
          </button>
          <p>{t("restoreHint")}</p>
          <label>
            {t("documentLanguage")}
            <select
              value={draft.document.locale}
              disabled={busy || writer.recovery.length > 0}
              onChange={(e) =>
                writer.update({ locale: e.target.value as Locale })
              }
            >
              <option value="ko">한국어</option>
              <option value="en">English</option>
            </select>
          </label>
          <hr />
          <h2>{t(storageMode === "desktop" ? "deviceStorage" : storageMode === "sites" ? "sitesStorage" : "storage")}</h2>
          <p>{t(storageNote)}</p>
          {(storageMode === "local" || storageMode === "extension") && <>
          <p>{usage}</p>
          {persistent !== null ? (
            <p>{t(persistent ? "persistent" : "notPersistent")}</p>
          ) : null}
          <button
            onClick={async () => {
              try {
                setPersistent(await navigator.storage.persist());
              } catch {
                setPersistent(false);
              }
            }}
          >
            {t("requestPersistence")}
          </button>
          </>}
          <hr />
          <h2>{t("about")}</h2>
          <AboutLinks locale={locale} />
          <button onClick={() => setOptions(false)}>{t("close")}</button>
        </div>
      ) : null}
      {board && <BoardDialog draft={board} locale={locale} urls={urls} onClose={() => setBoard(null)} />}
      {pcSave ? <PcSaveMenu trigger={pcSaveTrigger} locale={locale} disabled={busy} pdfUnavailable={pdfUnavailable} formatsDisabled={writer.readOnly} snapshot={writer.snapshot}
        onPrint={() => { const snapshot = writer.snapshot(); if (snapshot) setPrinting({ key: Date.now(), draft: snapshot }); }} onBackup={() => void (writer.readOnly ? recoveryBackup() : backup())}
        onDesktopPdf={() => { const snapshot = writer.snapshot(); if (snapshot) setPrinting({ key: Date.now(), draft: snapshot, pdf: true }); }}
        onBackupAll={() => void backupAll()} onNotice={setNotice} onError={report} onClose={() => setPcSave(false)} /> : null}
      {printing ? <PrintDocument key={printing.key} draft={printing.draft} pdf={printing.pdf} onError={report} onDone={() => setPrinting(null)} /> : null}
      {trashDialog && <TrashDialog locale={locale} action={trashDialog.action} count={trashDialog.count} working={busy}
        message={writer.error ? t(Object.hasOwn(en, writer.error) ? writer.error as MessageKey : "storageFailed") : ""}
        onConfirm={() => executeTrash(trashDialog.action, trashDialog.value, trashDialog.targets)} onClose={() => setTrashDialog(null)} />}
      {filePanel && fileLibrary ? <FileLibraryPanel library={fileLibrary} locale={locale} picking={filePanel === "pick"} changes={libraryChanges} onTrash={() => { closeFiles(); setLibrary(true); setTrashFilter("files"); }} onInsert={insertLibraryFiles} onClose={closeFiles}
        canUpdateWriting={!writer.readOnly && writer.recovery.length === 0}
        beforeWritingUpdate={async id => {
          if (writerState.current.recovery.length || writerState.current.readOnly) return false;
          return id === writer.snapshot()?.document.documentId ? writer.save() : true;
        }} /> : null}
      {publication && publicationCurrent && <PublicationPanel locale={locale} documentId={publication.documentId}
        canPublish={() => !writerState.current.readOnly && writerState.current.recovery.length === 0 &&
          writerState.current.selectionVersion === publication.selectionVersion &&
          writer.snapshot()?.document.documentId === publication.documentId}
        save={writer.save} snapshot={writer.snapshot} onBusy={setBusy} onClose={() => setPublication(null)} />}
      {preview ? (
        <dialog
          ref={previewDialog}
          className="preview-overlay"
          aria-label={t("preview")}
          onCancel={(event) => { event.preventDefault(); setPreview(false); }}
          onClose={() => setPreview(false)}
        >
          <header>
            <span>
              {t("characters", {
                count: characterCount(
                  plainText(draft.document.content),
                  draft.document.locale,
                ),
              })}
            </span>
            {/* 들어온 미리보기 단추와 같은 오른쪽 위에 둔다. */}
            <button ref={previewExit} aria-keyshortcuts="Escape" title="Esc" onClick={() => setPreview(false)}>{t("backToEditing")}</button>
          </header>
          <DocumentPreview document={draft.document} mediaUrls={urls}
            videoLinkLabel={storageMode === "extension" ? t("openExtensionVideo") : undefined} />
        </dialog>
      ) : null}
      <input
        ref={restoreInput}
        className="visually-hidden"
        type="file"
        tabIndex={-1}
        aria-hidden="true"
        accept=".zip,application/zip"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void restore(file);
        }}
      />
    </div>
  );
}
