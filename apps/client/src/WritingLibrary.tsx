import { Fragment, useDeferredValue, useEffect, useMemo, useState, type ReactNode } from "react";
import { Icon } from "@wonboard/editor";
import type { Draft, Locale } from "@wonboard/document";
import { excerpt, searchDrafts } from "./writingSearch";
import { translator } from "@wonboard/locales";
import { trashDaysRemaining, trashExpired } from "./trash";
import type { StorageMode } from "./draftRepository";

export function WritingLibrary({
  draft,
  list,
  locale,
  busy,
  onSelect,
  onCreate,
  onDuplicate,
  onClose,
  onRestore,
  onFiles, trashFilter, onTrashFilter, fileTrash,
  onTrash, onUntrash, onRemove, onEmptyTrash, canTrash,
  storageMode = "local",
  clockNow = Date.now,
}: {
  draft: Draft;
  list: Draft[];
  locale: Locale;
  busy: boolean;
  storageMode?: StorageMode;
  clockNow?(): number;
  onSelect(draft: Draft): Promise<void>;
  onCreate(): void;
  onDuplicate?(): void;
  onClose(): void;
  onRestore(): void;
  onFiles?(): void;
  trashFilter: "documents" | "files" | null;
  onTrashFilter(value: "documents" | "files" | null): void;
  fileTrash?: ReactNode;
  onTrash(draft: Draft): void;
  onUntrash(draft: Draft): void;
  onRemove(draft: Draft): void;
  onEmptyTrash(): void;
  canTrash: boolean;
}) {
  const t = translator(locale);
  const [query, setQuery] = useState("");
  const [recent, setRecent] = useState(false);
  const showTrash = trashFilter !== null;
  const setShowTrash = (value: boolean) => onTrashFilter(value ? "documents" : null);
  const [now, setNow] = useState(clockNow);
  useEffect(() => {
    setNow(clockNow());
    const timer = setInterval(() => setNow(clockNow()), 1000);
    return () => clearInterval(timer);
  }, [clockNow]);
  const trashed = list.filter(d => d.document.trashedAt !== undefined && !trashExpired(d.document, now));
  const deferredQuery = useDeferredValue(query);
  const results = useMemo(() => showTrash ? [] : searchDrafts([
    draft,
    ...list.filter(d => d.document.documentId !== draft.document.documentId),
  ], deferredQuery, locale), [draft, list, deferredQuery, locale, showTrash]);
  const documents = recent
    ? results.filter(({ draft }) => Date.now() - Date.parse(draft.document.updatedAt) < 7 * 86400000)
    : results;
  return (
    <aside className="writing-library" aria-label={t("documents")}>
      {showTrash ? <>
        <header><button onClick={() => setShowTrash(false)}>{t("trashBack")}</button><h2>{t("trash")}</h2>
          <button className="icon-button" aria-label={t("closeLibrary")} onClick={onClose}><Icon name="close" /></button></header>
        <p className="trash-policy">{t("trashPolicy")}</p>
        <div className="file-library-tools" aria-label={t("trash")}>
          <button disabled={busy} aria-pressed={trashFilter === "documents"} onClick={() => onTrashFilter("documents")}>{t("myWriting")}</button>
          {fileTrash ? <button disabled={busy} aria-pressed={trashFilter === "files"} onClick={() => onTrashFilter("files")}>{t("filesActive")}</button> : null}
        </div>
        {trashFilter === "files" ? fileTrash : <><nav className="document-list" aria-label={t("trash")}>
          {trashed.map(d => <section className="trash-row" key={d.document.documentId}>
            <strong>{d.document.title || t("untitled")}</strong>
            <span className="document-excerpt">{excerpt(d)}</span>
            <span>{!Number.isFinite(now) ? t("loading") : trashDaysRemaining(d.document, now) <= 1 ? t("trashTomorrow") : t("trashDays", { count: trashDaysRemaining(d.document, now) })}</span>
            <div><button disabled={busy || !Number.isFinite(now)} onClick={() => onUntrash(d)}>{t("restoreFromTrash")}</button>
              <button disabled={busy} onClick={() => onRemove(d)}>{t("permanentlyDelete")}</button></div>
          </section>)}
          {!trashed.length && <p>{t("trashEmpty")}</p>}
        </nav>
        <footer><button disabled={busy || !trashed.length} onClick={onEmptyTrash}>{t("emptyTrash")}</button></footer></>}
      </> : <>
      <header>
        <h2>{t("myWriting")}</h2>
        <button
          className="icon-button"
          aria-label={t("newDocument")}
          disabled={busy}
          onClick={onCreate}
        >
          <Icon name="plus" />
        </button>
        <button
          className="icon-button"
          aria-label={t("closeLibrary")}
          onClick={onClose}
        >
          <Icon name="close" />
        </button>
      </header>
      <div className="writing-filters">
        <button aria-pressed={!recent} onClick={() => setRecent(false)}>
          {t("allDocuments")}
        </button>
        <button aria-pressed={recent} onClick={() => setRecent(true)}>
          {t("recentDocuments")}
        </button>
      </div>
      <input
        className="writing-search"
        type="search"
        aria-label={t("writingSearch")}
        placeholder={t("writingSearch")}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <span className="visually-hidden" aria-live="polite" aria-atomic="true">
        {deferredQuery && t("writingResults", { count: documents.length })}
      </span>
      <nav className="document-list" aria-label={t("myWriting")}>
        {documents.map(({ draft: d, before, match, after }) => (
          <Fragment key={d.document.documentId}><button
            aria-current={
              draft.document.documentId === d.document.documentId
                ? "page"
                : undefined
            }
            disabled={busy}
            onClick={() => void onSelect(d)}
          >
            <time dateTime={d.document.updatedAt}>
              {new Intl.DateTimeFormat(locale, {
                month: "short",
                day: "numeric",
                hour: "numeric",
                minute: "2-digit",
              }).format(new Date(d.document.updatedAt))}
            </time>
            <strong>{d.document.title || t("untitled")}</strong>
            <span className="document-excerpt">
              {match ? <>{before}<mark>{match}</mark>{after}</> : excerpt(d) || t("emptyExcerpt")}
            </span>
          </button>
          {d.document.documentId === draft.document.documentId && <div className="document-row-tools">
            <button className="icon-button" aria-label={t("duplicatePost")} title={t("duplicatePost")} disabled={busy || !onDuplicate} onClick={onDuplicate}>
              <Icon name="duplicate" />
            </button>
            <div className="document-row-actions">
              <button className="icon-button" aria-label={t("moveToTrash")} disabled={busy || !canTrash} onClick={() => onTrash(d)}><Icon name="trash" /></button>
            </div>
          </div>}
          </Fragment>
        ))}
        {!documents.length ? <p>{t("noDocuments")}</p> : null}
      </nav>
      <footer>
        {onFiles ? <button disabled={busy} onClick={onFiles}>{t("fileLibrary")}</button> : null}
        <p>{t(storageMode === "desktop" ? "deviceStorage" : storageMode === "sites" ? "sitesStorage" : "thisBrowser")}</p>
        <button onClick={() => setShowTrash(true)}>{t("trash")} {trashed.length}</button>
        <button disabled={busy} onClick={onRestore}>
          {t("restore")}
        </button>
      </footer>
      </>}
    </aside>
  );
}
