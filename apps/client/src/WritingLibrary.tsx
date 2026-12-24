import { Fragment, memo, useDeferredValue, useEffect, useMemo, useState, type ReactNode } from "react";
import { Icon } from "@wonboard/editor";
import type { Draft, Locale } from "@wonboard/document";
import { excerpt, searchDrafts } from "./writingSearch";
import { useFullTexts } from "./sitesWritingSearch";
import { translator } from "@wonboard/locales";
import { trashDaysRemaining, trashExpired } from "./trash";
import type { StorageMode } from "./draftRepository";

// 날짜 포맷터를 만드는 일은 글자 하나를 치는 일보다 훨씬 무겁다. 언어마다 한 번만 만들고,
// 날짜나 언어가 바뀐 행만 다시 쓴다.
const updatedFormats = new Map<Locale, Intl.DateTimeFormat>();
export const UpdatedAt = memo(function UpdatedAt({ value, locale }: { value: string; locale: Locale }) {
  let format = updatedFormats.get(locale);
  if (!format) {
    format = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    updatedFormats.set(locale, format);
  }
  return <time dateTime={value}>{format.format(new Date(value))}</time>;
});
const unexpiredTrash = (list: Draft[], now: number) => list.filter(d => d.document.trashedAt !== undefined && !trashExpired(d.document, now));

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
  onEmptyTrash(shown: Draft[]): void;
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
    // 일반 목록은 시간이 흘러도 휴지통 개수만 바뀔 수 있다. 그때만 다시 그린다.
    const timer = setInterval(() => setNow(previous => {
      const next = clockNow();
      return showTrash || recent || unexpiredTrash(list, previous).length !== unexpiredTrash(list, next).length ? next : previous;
    }), 1000);
    return () => clearInterval(timer);
  }, [clockNow, showTrash, recent, list]);
  const trashed = unexpiredTrash(list, now);
  const deferredQuery = useDeferredValue(query);
  const openId = draft.document.documentId;
  const others = useMemo(() => list.filter(d => d.document.documentId !== openId), [list, openId]);
  const texts = useFullTexts(others, storageMode === "sites" && !showTrash && deferredQuery !== "");
  const results = useMemo(() => showTrash ? [] : searchDrafts([
    draft,
    ...texts.documents,
  ], deferredQuery, locale), [draft, texts.documents, deferredQuery, locale, showTrash]);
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
        <footer><button disabled={busy || !trashed.length} onClick={() => onEmptyTrash(trashed)}>{t("emptyTrash")}</button></footer></>}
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
            <UpdatedAt value={d.document.updatedAt} locale={locale} />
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
        {texts.loading ? <p role="status">{t("writingSearchLoading")}</p>
          : texts.failed ? <p role="status">{t(texts.failed === 1 ? "writingSearchIncomplete" : "writingSearchIncompleteMany", { count: texts.failed })}</p>
          : !documents.length ? <p>{t("noDocuments")}</p> : null}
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
