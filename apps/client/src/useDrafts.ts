import { useCallback, useEffect, useRef, useState } from "react";
import {
  newDraft,
  exportBackupCollection,
  withoutUnusedMedia,
  type Draft,
  type Locale,
  type ContentNode,
} from "@wonboard/document";
import { cacheRecovery, listRecovery, discardRecovery, recoveryMode, type RecoveryCopy } from "./recoveryCache";
import { trashExpired, latestActiveDraft, recoveredDraft, newIds, type NewIds } from "./trash";
import { duplicateDraft } from "./duplicateDraft";
import { StorageConflict, newestDraftFirst } from "./storage";
import { openDraftRepository, type DraftRepository, type StorageMode } from "./draftRepository";
import { listUnexpiredDrafts, reconcileDraft } from "./draftReconciliation";

export const hasUnsavedWork = (
  change: number,
  savedChange: number,
  conflictCount: number,
) => change !== savedChange || conflictCount > 0;

export const selectionAccess = (
  disconnected: boolean,
  validationError: string,
) =>
  disconnected
    ? { readOnly: true, error: "storageVersionChanged" }
    : validationError
      ? { readOnly: true, error: validationError }
      : { readOnly: false, error: "" };

/**
 * 새 글을 저장한다. 앞선 시도가 저장됐는데 응답만 오지 않았으면 그 글을 쓴다.
 * 같은 ID의 글이 다른 내용이면 덮어쓰지 않고 새 ID로 저장한다.
 */
async function saveNew(repository: DraftRepository, ids: NewIds, make: () => Draft): Promise<Draft> {
  const draft = make();
  try { return await repository.save(draft, 0); }
  catch (error) {
    if (!(error instanceof StorageConflict)) throw error;
    // 잠깐 읽지 못한 것이면 ID를 그대로 두어 다음 시도가 같은 글을 다시 확인하게 한다. 그사이 지운 글만 새로 저장한다.
    const stored = await repository.load({ ...draft, document: { ...draft.document, revision: 1 } }).catch(failure => {
      if (failure instanceof Error && ["notFound", "trashExpired"].includes(failure.message)) return null;
      throw failure;
    });
    const written = ({ document }: Draft) => JSON.stringify([document.title, document.locale, document.defaultFont, document.styles,
      document.autoRenameAttachments, document.content, document.media, document.files ?? {}, document.trashedAt]);
    if (stored && written(stored) === written(draft)) return stored;
    ids.documentId = crypto.randomUUID();
    return repository.save(make(), 0);
  }
}
/** initialDocumentId: open this document first instead of the newest one (the extension's wide tab). */
export function useDrafts(locale: Locale, storageMode: StorageMode = "local", initialDocumentId?: string) {
  const localeRef = useRef(locale);
  localeRef.current = locale;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [selection, setSelection] = useState({ version: 0, focusTitle: false });
  const [list, setList] = useState<Draft[]>([]);
  const listRef = useRef<Draft[]>([]);
  const listVersion = useRef(0);
  function publishList(value: Draft[] | ((items: Draft[]) => Draft[])) {
    listVersion.current++;
    const items = typeof value === "function" ? value(listRef.current) : value;
    // The editor and conflicts own originals. Library rows retain metadata only,
    // including after a collection restores and saves many documents in turn.
    listRef.current = items.map(({ document }) => ({ document, blobs: {} }));
    setList(listRef.current);
  }
  const operating = useRef(false);
  const [mutating, setMutating] = useState(false);
  const [recovery, setRecovery] = useState<RecoveryCopy[]>([]);
  const [status, setStatus] = useState<
    "loading" | "saved" | "saving" | "unsaved" | "error"
  >("loading");
  const [error, setError] = useState("");
  const [clockError, setClockError] = useState("");
  const [readOnly, setReadOnly] = useState(false);
  // 처음 읽기가 실패한 상태는 저장 오류와 따로 둔다. 새 글이 저장돼도 기존 글을 읽지 못한 안내는 남아야 한다.
  const [loadFailed, setLoadFailed] = useState(false);
  const [listKnown, setListKnown] = useState(false);
  const retryLoad = useRef<(() => void) | null>(null);
  const db = useRef<DraftRepository | null>(null);
  const clockNow = useCallback(() => db.current?.now?.() ?? Date.now(), []);
  const current = useRef<Draft | null>(null);
  const change = useRef(0);
  const savedChange = useRef(-1);
  const dirty = () => change.current !== savedChange.current;
  /** 즉시 읽는 최신 초안과 화면에 그리는 초안은 언제나 함께 바꾼다. */
  function show(value: Draft) {
    current.current = value;
    setDraft(value);
  }
  function restrict(value: boolean) {
    frozen.current = value;
    setReadOnly(value);
  }
  const composing = useRef(false);
  const [isComposing, setIsComposing] = useState(false);
  function setComposition(active: boolean) {
    composing.current = active;
    setIsComposing(active);
  }
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const deadline = useRef<ReturnType<typeof setTimeout> | null>(null);
  function cancelSchedule() {
    if (timer.current) clearTimeout(timer.current);
    if (deadline.current) clearTimeout(deadline.current);
    timer.current = deadline.current = null;
  }
  const running = useRef<Promise<boolean> | null>(null);
  const recoveryWrite = useRef<{ draft: Draft; token: Promise<string> } | null>(null);
  const recoveryTokens = useRef(new WeakMap<Draft, string>());
  const recoveryFailed = useRef(false);
  const frozen = useRef(false);
  const disconnected = useRef(false);
  const conflicts = useRef(new Map<string, Draft>());

  // Other tabs may have deleted an original while its local copy still needs saving.
  function withConflictCopies(items: Draft[]) {
    if (storageMode !== "extension" || !conflicts.current.size) return items;
    return [...conflicts.current.values(), ...items.filter(item => !conflicts.current.has(item.document.documentId))];
  }

  function select(value: Draft, clean = false, focusTitle = false) {
    setSelection(previous => ({ version: previous.version + 1, focusTitle }));
    cancelSchedule();
    value = conflicts.current.get(value.document.documentId) ?? value;
    setComposition(false);
    change.current = 0;
    savedChange.current = clean || value.document.revision > 0 ? 0 : -1;
    let validationError = "";
    try {
      value = withoutUnusedMedia(value);
      if (conflicts.current.has(value.document.documentId))
        throw new StorageConflict();
    } catch (e) {
      validationError = e instanceof Error ? e.message : "invalidDocument";
    }
    // A versionchange can close the database while the initial getAll is still
    // finishing. That stale continuation may select a draft, but it must never
    // make the editor writable again without a live connection.
    const access = selectionAccess(disconnected.current, validationError);
    restrict(access.readOnly);
    setError(access.error);
    show(value);
    setStatus(
      access.readOnly
        ? "error"
        : value.document.revision > 0 ? "saved" : "unsaved",
    );
  }
  useEffect(() => {
    let active = true;
    let connection: DraftRepository | null = null;
    let initialized = false, refreshing = false, refreshNeeded = false, trashedReads = 0;
    let resumeTimer: ReturnType<typeof setTimeout> | undefined;
    // 처음 읽기가 실패해 대신 연 빈 글. 손대지 않았으면 다시 읽을 때 처음 고를 글로 바꾼다.
    let placeholder: Draft | null = null;
    // A requested document that was never saved (an untouched new draft) opens as a new
    // draft, not as some other document.
    const firstDraft = (drafts: Draft[]) => initialDocumentId === undefined ? latestActiveDraft(drafts, localeRef.current)
      : drafts.find(d => d.document.documentId === initialDocumentId && d.document.trashedAt === undefined) ?? newDraft(locale);
    const markLoadFailed = (failed: boolean) => {
      retryLoad.current = failed ? () => { refreshNeeded = true; scheduleRefresh(); } : null;
      setLoadFailed(failed);
    };
    const scheduleRefresh = () => { clearTimeout(resumeTimer); resumeTimer = setTimeout(() => void refreshAfterResume(), 100); };
    async function refreshAfterResume() {
      if (!active || !initialized || !connection || refreshing) return;
      if (operating.current || running.current || composing.current) { scheduleRefresh(); return; }
      refreshing = true; refreshNeeded = false;
      let version = listVersion.current;
      try {
        let refreshed = await listUnexpiredDrafts(connection, clockNow);
        if (!active) return;
        if (version !== listVersion.current || operating.current || running.current) { refreshNeeded = true; return; }
        const editing = current.current;
        const first = placeholder && editing === placeholder && !dirty() ? firstDraft([...refreshed].sort(newestDraftFirst)) : null;
        // 첫 글을 읽지 못해도 다른 글은 열 수 있게 목록부터 보인다.
        if (retryLoad.current) { publishList(withConflictCopies([...refreshed]).sort(newestDraftFirst)); setListKnown(true); version = listVersion.current; }
        const decision = first ? first.document.revision > 0 ? { action: "select" as const, draft: first } : { action: "keep" as const } : reconcileDraft(editing, {
          unsaved: dirty(),
          conflict: !!editing && conflicts.current.has(editing.document.documentId),
        }, refreshed);
        if (decision.action === "retain") refreshed = decision.drafts;
        else if (decision.action === "select") {
          const candidate = decision.draft ?? newDraft(localeRef.current);
          const sequence = change.current;
          const loaded = candidate.document.revision > 0 ? await connection.load(candidate) : candidate;
          if (!active) return;
          // A selection, edit, save or IME composition can begin during the read.
          // Never let that stale continuation overwrite local work.
          if (version !== listVersion.current || current.current !== editing || sequence !== change.current ||
              dirty() || operating.current || running.current || composing.current) {
            refreshNeeded = true; return;
          }
          // 목록을 읽은 뒤 다른 화면이 버린 글이다. 열지 않고 목록부터 다시 고른다.
          if (loaded.document.trashedAt !== undefined) {
            if (++trashedReads >= 3) throw new StorageConflict();
            refreshNeeded = true; return;
          }
          select(loaded, true);
        }
        publishList(withConflictCopies(refreshed).sort(newestDraftFirst));
        setClockError(""); trashedReads = 0; placeholder = null; markLoadFailed(false);
      } catch {
        connection.invalidateClock?.(); trashedReads = 0;
        if (active && !retryLoad.current) setClockError("storageFailed");
      } finally {
        refreshing = false;
        if (active && refreshNeeded) scheduleRefresh();
      }
    }
    const onResume = () => {
      connection?.invalidateClock?.();
      if (document.visibilityState === "hidden") return;
      refreshNeeded = true; scheduleRefresh();
    };
    if (storageMode === "sites" || storageMode === "extension") {
      window.addEventListener("focus", onResume); window.addEventListener("pageshow", onResume);
      window.addEventListener("online", onResume); document.addEventListener("visibilitychange", onResume);
    }
    openDraftRepository(
      storageMode,
      () => {
        if (active) setError("storageBlocked");
      },
      () => {
        if (!active) return;
        db.current = null;
        disconnected.current = true;
        restrict(true);
        setStatus("error");
        setError("storageVersionChanged");
      },
      () => { refreshNeeded = true; scheduleRefresh(); },
    )
      .then(async (value) => {
        connection = value;
        if (!active) {
          value.close();
          return;
        }
        db.current = value;
        async function openFirst() {
          const drafts = await listUnexpiredDrafts(value, clockNow);
          drafts.sort(newestDraftFirst);
          // A broken newest draft must not hide the healthy library entries.
          if (active) { publishList(drafts); setListKnown(true); }
          const candidate = firstDraft(drafts);
          return candidate.document.revision > 0 ? await value.load(candidate) : candidate;
        }
        // 이 브라우저에 남은 복구본은 서버를 읽지 못해도 보인다.
        if (storageMode === "sites") {
          const copies = await listRecovery().catch(() => []);
          if (!active) return;
          setRecovery(copies);
        }
        // 목록을 읽은 뒤 다른 화면이 버린 글이면 목록부터 다시 고른다.
        let first = await openFirst();
        for (let retry = 0; active && first.document.trashedAt !== undefined; retry++) {
          if (retry === 2) throw new StorageConflict();
          first = await openFirst();
        }
        if (!active) return;
        select(first, first.document.revision === 0);
        initialized = true;
        if (refreshNeeded) scheduleRefresh();
      })
      .catch((e) => {
        console.warn(
          "Wonboard save failed",
          e instanceof Error
            ? `${e.name}: ${e.message}`
            : "Unknown storage error",
        );
        if (active) {
          setError(e instanceof Error ? e.message : "storageFailed");
          setStatus("error");
          select(newDraft(locale), true);
          if (!db.current) { setError("storageFailed"); return; }
          placeholder = current.current;
          initialized = true;
          markLoadFailed(true);
          if (refreshNeeded) scheduleRefresh();
        }
      });
    return () => {
      active = false;
      clearTimeout(resumeTimer);
      window.removeEventListener("focus", onResume); window.removeEventListener("pageshow", onResume);
      window.removeEventListener("online", onResume); document.removeEventListener("visibilitychange", onResume);
      retryLoad.current = null;
      connection?.close();
      cancelSchedule();
    };
  }, []);

  // 서버 저장이 늦거나 실패해도 최신 편집분이 브라우저에 남도록 복구본은 저장과 따로 쓴다.
  // 같은 초안이라도 쓰는 중일 때만 합친다. 끝난 쓰기는 사본이 아직 남아 있다는 증거가 아니어서 다시 쓴다.
  // 마지막에 쓴 토큰을 초안에 묶어 두고, 저장이 끝나면 그 복구본만 지운다.
  const keepRecovery = useCallback((value: Draft) => {
    if (recoveryWrite.current?.draft !== value) {
      const write = { draft: value, token: cacheRecovery(value) };
      recoveryWrite.current = write;
      const settle = (failed: boolean) => {
        if (recoveryWrite.current !== write) return;
        recoveryWrite.current = null;
        recoveryFailed.current = failed;
      };
      // 다시 쓰기가 실패하면 먼저 쓴 사본이 그대로 있으므로 그 토큰을 남겨 둔다.
      write.token.then(token => { recoveryTokens.current.set(value, token); settle(false); }, () => settle(true));
    }
    return recoveryWrite.current!.token;
  }, []);
  async function forgetRecovery(value: Draft) {
    if (recoveryWrite.current?.draft === value) await recoveryWrite.current.token.catch(() => {});
    const token = recoveryTokens.current.get(value);
    if (token) await discardRecovery(value.document.documentId, token);
  }
  const save = useCallback(async (checkpoint = false): Promise<boolean> => {
    if (running.current) {
      const ok = await running.current;
      if (!ok) return false;
      return save(checkpoint);
    }
    // A local checkpoint only writes the current JSON. It never replaces the
    // editor or ends an IME session. Switching documents still requires a commit.
    if (frozen.current || (composing.current && !checkpoint) || !current.current || !db.current)
      return false;
    if (!dirty()) return true;
    cancelSchedule();
    const snapshot = current.current;
    const sequence = change.current;
    setStatus("saving");
    const task = (async () => {
      if (storageMode === "sites") {
        await keepRecovery(snapshot).catch(() => {});
      }
      return db.current!.save(snapshot, snapshot.document.revision);
    })()
      .then((result) => {
        savedChange.current = sequence;
        const latest = current.current!;
        show({ ...latest, document: { ...latest.document, revision: result.document.revision } });
        publishList((items) => [
          result,
          ...items.filter(
            (d) => d.document.documentId !== result.document.documentId,
          ),
        ]);
        if (change.current === sequence) void forgetRecovery(snapshot).catch(() => {});
        setStatus(change.current === sequence ? "saved" : "unsaved");
        setError("");
        retryLoad.current?.();
        return true;
      })
      .catch((e) => {
        if (e instanceof StorageConflict) {
          const unsaved = current.current!;
          conflicts.current.set(unsaved.document.documentId, unsaved);
          publishList((items) => [
            unsaved,
            ...items.filter(
              (d) => d.document.documentId !== unsaved.document.documentId,
            ),
          ]);
          // The editor unmounts on conflict and may never emit compositionend.
          setComposition(false);
          restrict(true);
          setError("storageConflict");
        } else {
          console.warn(
            "Wonboard save failed",
            e instanceof Error ? `${e.name}: ${e.message}` : String(e),
          );
          setError(
            e instanceof Error && e.message === "missingMedia"
              ? "missingMedia"
              : e instanceof Error && e.message.endsWith("archiveLimit") ? "documentLimit"
              : recoveryFailed.current ? "recoverySaveFailed" : "storageFailed",
          );
        }
        setStatus("error");
        return false;
      })
      .finally(() => {
        running.current = null;
      });
    running.current = task;
    return task;
  }, []);
  /** Saves until edits made while saving are stored too (before the document is replaced or handed to another view). */
  const saveCurrent = () => saveUntilCurrent(save, () => !dirty());
  const keepUnsaved = () => {
    if (current.current && dirty())
      void keepRecovery(current.current).catch(() => {
        // 저장이 끝난 뒤에야 복구본 쓰기가 실패하면 화면의 저장 오류를 더 정확한 안내로 바꾼다.
        setError(previous => previous === "storageFailed" ? "recoverySaveFailed" : previous);
      });
  };
  const schedule = () => {
    if (timer.current) clearTimeout(timer.current);
    if (storageMode !== "sites" && !deadline.current) {
      deadline.current = setTimeout(() => {
        deadline.current = null;
        void save(true);
      }, 3000);
    }
    if (!composing.current) timer.current = setTimeout(() => {
      if (storageMode === "sites") keepUnsaved();
      void save();
    }, 350);
  };
  function update(patch: Partial<Draft["document"]>, blobs?: Draft["blobs"]) {
    if (!current.current || frozen.current || operating.current || recovery.length > 0) return;
    change.current++;
    show({
      document: { ...current.current.document, ...patch, updatedAt: new Date().toISOString() },
      blobs: blobs ?? current.current.blobs,
    });
    if (!running.current) setStatus("unsaved");
    schedule();
  }
  useEffect(() => {
    const before = (e: BeforeUnloadEvent) => {
      if (hasUnsavedWork(
        change.current,
        savedChange.current,
        conflicts.current.size,
      )) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    const persist = () => {
      if (!current.current || !dirty()) return;
      if (storageMode === "sites") keepUnsaved();
      else void save(true);
    };
    const hidden = () => { if (document.visibilityState === "hidden") persist(); };
    window.addEventListener("beforeunload", before);
    window.addEventListener("pagehide", persist);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("beforeunload", before);
      window.removeEventListener("pagehide", persist);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, []);
  async function activate(value: Draft) {
    if (disconnected.current || operating.current || value.document.trashedAt !== undefined) return false;
    if (!frozen.current && !(await saveCurrent())) return false;
    try {
      // A frozen local copy is retained for backup, never replaced by a remote load.
      const conflict = conflicts.current.get(value.document.documentId);
      const loaded = conflict ?? (db.current ? await db.current.load(value) : value);
      if (loaded.document.trashedAt !== undefined) throw new StorageConflict();
      select(loaded);
      retryLoad.current?.();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "storageFailed");
      return false;
    }
  }
  async function create() {
    if (await activate(newDraft(locale))) await save();
  }
  async function restore(value: Draft, rollbackOnFailure = false) {
    value = recoveredDraft(value);
    // A batch must not retry an unsavable imported entry before every later
    // entry. Save the user's edits first, then retain that clean selection.
    if (rollbackOnFailure && !frozen.current &&
        !(await saveCurrent())) return false;
    const previous = current.current;
    if (!(await activate(value))) return false;
    // A newer but structurally recoverable backup is intentionally selected in
    // memory as read-only. Saving it would discard the unsupported information.
    if (frozen.current) return true;
    const saved = await save();
    if (!saved && rollbackOnFailure && previous) select(previous, true);
    return saved;
  }
  // 되살리지 못한 복구본은 다시 저장을 시도하지 않게 저장된 상태로 열리지만 저장소에는 없다.
  const unsavedRecovery = (value: Draft) => frozen.current &&
    (value.document.revision === 0 || recovery.some(copy => copy.documentId === value.document.documentId));
  async function backupAll() {
    const repository = db.current;
    if (!repository || disconnected.current) throw new Error("storageFailed");
    // 저장하지 못한 내용만 저장소보다 우선한다. 저장이 끝난 글은 열려 있어도 저장소에서 다시 읽어야
    // 다른 기기의 수정과 휴지통 이동이 백업에 반영된다. 손대지 않은 첫 빈 글도 담지 않는다.
    const selected = current.current;
    const overrides = new Map(conflicts.current);
    if (selected && (dirty() || unsavedRecovery(selected)))
      overrides.set(selected.document.documentId, selected);
    return exportBackupCollection({
      async list() {
        const stored = await repository.list();
        return [...stored.filter(item => !overrides.has(item.document.documentId)), ...overrides.values()];
      },
      unreadable: listed => repository.unreadable?.(listed) ?? Promise.resolve([]),
      load: item => overrides.has(item.document.documentId) ? Promise.resolve(item) : repository.load(item),
    });
  }
  // 새 글로 되살리다 실패한 복구본의 ID. 다시 눌러도 첨부와 사본이 늘지 않는다. 복구본이 사라지면 함께 지운다.
  const recovering = useRef(new Map<string, NewIds>());
  async function recoverCopy(copy: RecoveryCopy) {
    // A conflict belongs to the cached copy, so leave the current editor unfrozen.
    const recoveryError = (e: unknown) => setError(e instanceof Error ? e.message : "storageFailed");
    const saved = await withMutation(async () => {
      const repository = db.current!;
      const server = (await repository.list()).find(d => d.document.documentId === copy.documentId);
      const asNew = recoveryMode(copy, server) === "new";
      if (asNew && !recovering.current.has(copy.token)) recovering.current.set(copy.token, newIds());
      const ids = recovering.current.get(copy.token)!;
      const candidate = asNew ? recoveredDraft(copy.draft, ids) : copy.draft;
      // The original is already cached. Selecting a dirty draft before the PUT would
      // cache it again and make the next activation retry a failed recovery.
      let snapshot: Draft;
      try { snapshot = withoutUnusedMedia(candidate); }
      catch (e) { select(candidate, true); throw e; }
      const result = asNew ? await saveNew(repository, ids, () => withoutUnusedMedia(recoveredDraft(copy.draft, ids)))
        : await repository.save(snapshot, snapshot.document.revision);
      publishList(items => [result, ...items.filter(d => d.document.documentId !== result.document.documentId)]);
      select(result, true);
      return result;
    }, e => {
      if (e instanceof Error && e.message === "missingFile") recovering.current.delete(copy.token);
      recoveryError(e);
    });
    return saved ? discardCopy(copy) : false;
  }
  async function discardCopy(copy: RecoveryCopy) {
    try {
      await discardRecovery(copy.documentId, copy.token);
      recovering.current.delete(copy.token);
      setRecovery(items => items.filter(item => item.token !== copy.token));
      return true;
    } catch { setError("storageFailed"); return false; }
  }
  function mutationError(e: unknown) {
    setError(e instanceof Error ? e.message : "storageFailed");
    if (e instanceof StorageConflict && current.current) {
      conflicts.current.set(current.current.document.documentId, current.current);
      restrict(true); setStatus("error");
    }
  }
  async function withMutation<T>(
    action: () => Promise<T>,
    onError: (e: unknown) => void | Promise<void> = mutationError,
  ): Promise<T | null> {
    const repository = db.current;
    if (operating.current || disconnected.current || !repository || composing.current) return null;
    operating.current = true; setMutating(true);
    cancelSchedule();
    try {
      if (!frozen.current && !(await saveCurrent())) return null;
      if (db.current !== repository) return null;
      const result = await action();
      if (db.current === repository) setError("");
      return result;
    } catch (e) {
      if (db.current === repository) await onError(e);
      return null;
    } finally { operating.current = false; setMutating(false); }
  }
  const canDuplicate = !readOnly && !recovery.length && !mutating && !isComposing && status !== "saving";
  // 복제가 실패할 때마다 첨부와 사본이 새로 쌓이지 않게, 같은 원본은 처음 정한 ID를 다시 쓴다.
  const duplicating = useRef({ sourceId: "", ids: newIds() });
  async function duplicate(onFailed: (message: string) => void) {
    if (!canDuplicate || !current.current || !db.current || frozen.current || running.current ||
        operating.current || composing.current) return null;
    // 처음 연 빈 초안도 복제할 때는 원본부터 목록에 남긴다.
    if (current.current.document.revision === 0 && !dirty()) update({});
    return withMutation(async () => {
      const repository = db.current!, source = current.current!;
      if (duplicating.current.sourceId !== source.document.documentId)
        duplicating.current = { sourceId: source.document.documentId, ids: newIds() };
      const { ids } = duplicating.current;
      const saved = await saveNew(repository, ids, () => duplicateDraft(source, locale, ids));
      duplicating.current.sourceId = "";
      if (db.current !== repository) return null;
      publishList(items => [saved, ...items.filter(d => d.document.documentId !== saved.document.documentId)]);
      select(saved, true, true);
      return saved;
    }, e => {
      // 원본은 이미 저장됐다. 새 글의 실패로 원본을 저장 오류나 읽기 전용으로 바꾸지 않는다.
      if (e instanceof Error && e.message === "missingFile") duplicating.current.sourceId = "";
      setError("");
      onFailed(e instanceof Error && e.message === "missingMedia" ? "missingMedia" : "duplicateFailed");
    });
  }
  async function saveConflictCopy() {
    const copy = current.current;
    if (!copy || !conflicts.current.has(copy.document.documentId)) return;
    return withMutation(async () => {
      const repository = db.current!;
      const originals = await repository.list();
      const saved = await repository.save(recoveredDraft(copy), 0);
      conflicts.current.delete(copy.document.documentId);
      publishList([saved, ...withConflictCopies(originals).sort(newestDraftFirst)]);
      select(saved, true);
      return saved;
    });
  }
  async function refreshTrashList() {
    const repository = db.current;
    if (!repository) return;
    // Keep the original error if the list cannot be read.
    const all = await repository.list().catch(() => null);
    if (!all || db.current !== repository) return;
    let items = all.filter(d => !trashExpired(d.document, clockNow()));
    const editing = current.current;
    if (editing && (editing.document.revision === 0 || dirty() || conflicts.current.has(editing.document.documentId)))
      items = [editing, ...items.filter(d => d.document.documentId !== editing.document.documentId)];
    publishList(withConflictCopies(items).sort(newestDraftFirst));
  }
  function withTrashMutation<T>(value: Draft, action: () => Promise<T>) {
    if (value.document.documentId === current.current?.document.documentId) return withMutation(action);
    return withMutation(action, async e => {
      if (!(e instanceof StorageConflict)) return mutationError(e);
      setError("trashConflict");
      await refreshTrashList();
    });
  }
  async function loadForMutation(value: Draft) {
    const selected = current.current?.document.documentId === value.document.documentId;
    const expected = selected ? current.current! : value;
    const loaded = await db.current!.load(expected);
    if (loaded.document.revision !== expected.document.revision) throw new StorageConflict();
    return loaded;
  }
  async function moveToTrash(value: Draft) {
    if (frozen.current) return null;
    return withTrashMutation(value, async () => {
      const loaded = await loadForMutation(value);
      if (loaded.document.trashedAt !== undefined) throw new StorageConflict();
      const replacingCurrent = current.current?.document.documentId === loaded.document.documentId;
      const candidate = latestActiveDraft(listRef.current.filter(d => d.document.documentId !== loaded.document.documentId), locale);
      const successor = replacingCurrent && candidate.document.revision > 0 ? await db.current!.load(candidate) : candidate;
      const now = new Date().toISOString();
      const saved = await db.current!.save({ ...loaded,
        document: { ...loaded.document, trashedAt: now, updatedAt: now } }, loaded.document.revision);
      publishList(items => [saved, ...items.filter(d => d.document.documentId !== saved.document.documentId)]);
      if (replacingCurrent) {
        const next = successor.document.trashedAt === undefined ? successor : newDraft(locale);
        select(next, next.document.revision === 0);
      }
      return saved;
    });
  }
  async function restoreFromTrash(value: Draft) {
    return withTrashMutation(value, async () => {
      const loaded = await loadForMutation(value);
      if (!Number.isFinite(clockNow())) throw new Error("storageFailed");
      if (loaded.document.trashedAt === undefined || trashExpired(loaded.document, clockNow())) throw new Error("trashExpired");
      const { trashedAt: _trashedAt, ...document } = loaded.document;
      const saved = await db.current!.save({ ...loaded, document: { ...document,
        updatedAt: new Date().toISOString() } }, document.revision);
      publishList(items => [saved, ...items.filter(d => d.document.documentId !== document.documentId)]);
      return saved;
    });
  }
  async function permanentlyRemove(value: Draft, withdrawPublications = false) {
    return withTrashMutation(value, async () => {
      if (value.document.trashedAt === undefined) throw new Error("invalidDocument");
      await db.current!.remove(value.document.documentId, value.document.revision, { withdrawPublications, deletionIntent: "manual" });
      publishList(items => items.filter(d => d.document.documentId !== value.document.documentId));
      return true;
    });
  }
  /** 확인창을 열 때 보인 글만 지운다. 그 뒤에 들어오거나 되살리거나 고친 글은 번호나 revision이 달라 남는다. */
  async function emptyTrash(targets: Draft[]) {
    return withMutation(async () => {
      let failures = 0;
      for (const value of targets) {
        try {
          await db.current!.remove(value.document.documentId, value.document.revision, { deletionIntent: "manual" });
          publishList(items => items.filter(d => d.document.documentId !== value.document.documentId));
        } catch { failures++; }
      }
      if (failures) await refreshTrashList();
      return failures;
    });
  }
  return {
    clockNow,
    draft,
    list,
    mutating,
    recovery, recoverCopy, discardCopy, selectionVersion: selection.version, focusTitle: selection.focusTitle,
    canDuplicate, duplicate,
    moveToTrash,
    restoreFromTrash,
    permanentlyRemove,
    emptyTrash,
    status,
    listKnown,
    error: error || (loadFailed ? storageMode === "sites" ? "sitesReadFailed" : "storageFailed" : clockError),
    readOnly,
    hasConflict: !!draft && storageMode === "extension" && conflicts.current.has(draft.document.documentId),
    saveConflictCopy,
    save,
    saveCurrent,
    update,
    create,
    activate,
    restore,
    backupAll,
    content: (content: ContentNode) => update({ content }),
    composition: (active: boolean) => {
      setComposition(active);
      if (!active && dirty()) schedule();
    },
    snapshot: () => current.current,
  };
}

export async function saveUntilCurrent(
  save: () => Promise<boolean>,
  isCurrent: () => boolean,
): Promise<boolean> {
  do {
    if (!(await save())) return false;
  } while (!isCurrent());
  return true;
}
