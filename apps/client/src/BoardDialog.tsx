import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ContentNode, Draft, Locale } from "@wonboard/document";
import { translator } from "@wonboard/locales";
import { boardPosts, download, imageNames, type BoardStep } from "./pcSave";
import { copyPhoto, photoBlob, savedPhotoSize, savePhotoSize, savePhotos } from "./boardPhotos";
import { boardSignature, nextBoardIndex, readBoardProgress, saveBoardProgress, type Completion } from "./boardProgress";

const photosKey = "wonboard-board-photos-per-post";

function photoLimit(value: string) {
  const count = Number(value);
  return /^\d+$/.test(value) && count >= 1 && count <= 100 ? count : undefined;
}

function savedPhotoLimit() {
  try { return photoLimit(localStorage.getItem(photosKey) ?? ""); } catch { return undefined; }
}

function copyFormatted(content: ContentNode, text: string, document: Draft["document"]) {
  // 사진과 마찬가지로 클릭 안에서 쓰기를 시작하고 HTML은 준비되는 대로 넘긴다.
  return navigator.clipboard.write([new ClipboardItem({
    "text/html": import("./htmlExport").then(({ boardHtml }) => new Blob([boardHtml(content, document.locale, document.styles)], { type: "text/html" })),
    "text/plain": new Blob([text], { type: "text/plain" }),
  })]);
}

export function BoardDialog({ draft, locale, urls, onClose }: {
  draft: Draft; locale: Locale; urls: Record<string, string>; onClose(): void;
}) {
  const t = translator(locale), dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ step: BoardStep | "all"; message: string }>();
  const [limit, setLimit] = useState(savedPhotoLimit);
  const [size, setSize] = useState(savedPhotoSize);
  const [invalid, setInvalid] = useState(false);
  const posts = useMemo(() => boardPosts(draft.document, limit), [draft.document, limit]);
  const names = useMemo(() => imageNames(draft.document), [draft.document]);
  const rows = useMemo(() => posts.flatMap(({ steps }, part) => steps.map((step, index) =>
    ({ step, part, number: index + 1 }))), [posts]);
  const [progress, setProgress] = useState<{ rows: typeof rows; signature: string; done: Completion[] }>();
  const current = progress?.rows === rows ? progress : undefined;
  const done = current?.done ?? [];
  const completed = new Map(done.map(item => [rows[item.index].step, item.action]));
  const saved = done.filter(item => item.action === "save").length;
  const next = nextBoardIndex(rows.length, done);
  const target = next === undefined ? undefined : rows[next];
  const bar = useRef<HTMLDivElement>(null);
  const upcoming = useRef<HTMLLIElement>(null);
  const id = draft.document.documentId;
  useEffect(() => {
    let cancelled = false;
    void boardSignature(posts, draft.document).then(signature => {
      if (!cancelled) setProgress({ rows, signature, done: readBoardProgress(id, signature, rows.map(row => row.step)) });
    });
    return () => { cancelled = true; };
  }, [posts, rows, draft.document, id]);

  useLayoutEffect(() => {
    const node = dialog.current!, trigger = document.activeElement as HTMLElement | null;
    node.showModal();
    return () => { node.close(); if (trigger?.isConnected) trigger.focus(); };
  }, []);
  useLayoutEffect(() => {
    const box = dialog.current, row = upcoming.current;
    if (!current?.done.length || !box || !row || !bar.current) return;
    const bounds = box.getBoundingClientRect(), rect = row.getBoundingClientRect();
    const top = bounds.top + bar.current.offsetHeight + 10;
    if (rect.top < top || rect.bottom > bounds.bottom - 10) {
      box.scrollTop += rect.top - top - Math.max(0, (bounds.bottom - top - rect.height) / 2);
    }
  }, [current]);

  function record(done: Completion[]) {
    if (!current) return;
    saveBoardProgress(id, current.signature, done);
    setProgress({ ...current, done });
  }

  function changeLimit(input: HTMLInputElement) {
    const count = photoLimit(input.value);
    const error = input.validity.badInput || (input.value !== "" && count === undefined);
    setInvalid(error);
    setLimit(count);
    setResult(undefined);
    if (error) return;
    try {
      if (count === undefined) localStorage.removeItem(photosKey);
      else localStorage.setItem(photosKey, String(count));
    } catch {}
  }
  async function run(step: BoardStep | "all", action: () => Promise<void>, copy = false) {
    if (busy || !current) return;
    setBusy(true);
    setResult(undefined);
    try {
      await action();
      if (step !== "all") {
        const index = rows.findIndex(row => row.step === step);
        record([...done.filter(item => item.index !== index), { index, action: copy ? "copy" : "save" }]);
      }
      setResult({ step, message: t(copy ? "copied" : step === "all" ? "boardDownloaded" : "boardSaved") });
    } catch {
      setResult({ step, message: t(copy ? "boardCopyError" : "boardSaveError") });
    } finally { setBusy(false); }
  }
  function copyStep(step: BoardStep, plain = false) {
    void run(step, () => {
      if (step.type === "photo") return copyPhoto(draft, step.id, size);
      if (step.type === "text" && !plain) return copyFormatted(step.content, step.text, draft.document);
      return navigator.clipboard.writeText(step.text);
    }, true);
  }
  function label(step: BoardStep, number: number) {
    return step.type === "title" ? t("boardTitle") :
      t(step.type === "photo" ? "boardPhotoStep" : "boardTextStep", { number });
  }
  const disabled = busy || !current;
  return <dialog ref={dialog} className="publication-dialog board-dialog" aria-labelledby="board-title"
    onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    <header><h2 id="board-title">{t("boardTransfer")}</h2><button disabled={busy} onClick={onClose}>{t("close")}</button></header>
    <p role="status">{t("shareInExtension")}</p>
    <p>{t("boardFormattingNotice")}</p>
    {names.size > 0 && <label className="board-limit">
      {t("boardPhotoSize")}
      <select value={size} disabled={busy} onChange={event => {
        setSize(savePhotoSize(event.currentTarget.value));
        setResult(undefined);
      }}>
        <option value="original">{t("boardOriginalSize")}</option>
        <option value="2048">{t("boardLongEdge", { pixels: 2048 })}</option>
        <option value="1280">{t("boardLongEdge", { pixels: 1280 })}</option>
      </select>
    </label>}
    {(posts.length > 1 || posts[0].photoIds.length >= 2) && <label className="board-limit">
      {t("boardPhotosPerPost")}
      <input type="number" min={1} max={100} step={1} inputMode="numeric" disabled={busy}
        defaultValue={limit ?? ""} onInput={event => changeLimit(event.currentTarget)}
        aria-invalid={invalid} aria-describedby={invalid ? "board-limit-error" : undefined} />
    </label>}
    {invalid && <p id="board-limit-error" role="alert">{t("boardLimitError")}</p>}
    {!posts[0].steps.length && <p>{t("boardEmpty")}</p>}
    {rows.length > 1 && <div className="board-progress" ref={bar}>
      <span aria-live="polite">{t(saved ? "boardProgressSaved" : "boardProgress",
        { copied: done.length - saved, saved, total: rows.length })}</span>
      {target ? <button className="publish-button" aria-disabled={disabled}
        onKeyDown={event => {
          if (event.repeat && (event.key === "Enter" || event.key === " ")) event.preventDefault();
        }}
        onClick={event => {
          if (event.detail <= 1 && !disabled) copyStep(target.step);
        }}>{t(posts.length > 1 && target.step.type !== "title" ? "boardNextPart" : "boardNext", {
          step: label(target.step, target.number).toLowerCase(), part: target.part + 1,
        })}</button> : <strong role="status">{t(saved ? "boardCompleteSaved" : "boardComplete")}</strong>}
    </div>}
    {posts.map(({ steps, photoIds }, part) => <Fragment key={part}>
      {posts.length > 1 && <h3>{t(photoIds.length === 1 ? "boardPartSingle" : "boardPart",
        { number: part + 1, count: photoIds.length })}</h3>}
      <ol>
        {steps.map((step, index) => {
          const active = rows.length > 1 && step === target?.step;
          const finished = completed.get(step);
          return <li key={index} aria-label={label(step, index + 1)} ref={active ? upcoming : undefined}
            aria-current={active ? "step" : undefined}>
              {step.type !== "photo" ? <>
                {step.type === "title" && <strong>{t("boardTitle")}</strong>}
                <p className="board-excerpt">{step.text}</p>
                <div className="export-actions">
                  {step.type === "text" && <button disabled={disabled} onClick={() => copyStep(step)}>{t("boardCopyFormatted")}</button>}
                  <button disabled={disabled} onClick={() => copyStep(step, true)}>{t("boardCopyText")}</button>
                </div>
              </> : <>
                <img src={urls[step.id]} alt={names.get(step.id)} />
                <div className="export-actions">
                  <button disabled={disabled} onClick={() => copyStep(step)}>{t("boardCopyPhoto")}</button>
                  <button disabled={disabled} onClick={() => void run(step, async () =>
                    download(await photoBlob(draft, step.id, size), names.get(step.id)!))}>{t("boardSavePhoto")}</button>
                </div>
              </>}
              {result?.step === step ? <span role="status">{result.message}</span> :
                finished && <span className="board-done">{t(finished === "save" ? "boardSaved" : "boardCopied")}</span>}
            </li>;
        })}
      </ol>
    </Fragment>)}
    {done.length > 0 && <button className="board-reset" disabled={busy} onClick={() => {
      setResult(undefined);
      record([]);
      dialog.current!.scrollTop = 0;
    }}>{t("boardReset")}</button>}
    {names.size > 0 && <button disabled={disabled} onClick={() => void run("all", () => savePhotos(draft, names, posts, size))}>{t("boardSaveAll")}</button>}
    {result?.step === "all" && <span role="status">{result.message}</span>}
  </dialog>;
}
