import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type { ContentNode, Draft, Locale } from "@wonboard/document";
import { translator } from "@wonboard/locales";
import { boardPosts, download, imageNames, type BoardStep } from "./pcSave";
import { copyPhoto, photoBlob, savedPhotoSize, savePhotoSize, savePhotos } from "./boardPhotos";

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
  useEffect(() => {
    const node = dialog.current!, trigger = document.activeElement as HTMLElement | null;
    node.showModal();
    return () => { node.close(); if (trigger?.isConnected) trigger.focus(); };
  }, []);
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
    setBusy(true);
    setResult(undefined);
    try {
      await action();
      setResult({ step, message: t(copy ? "copied" : "boardDownloaded") });
    } catch {
      setResult({ step, message: t(copy ? "boardCopyError" : "boardSaveError") });
    } finally { setBusy(false); }
  }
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
    {posts.map(({ steps, photoIds }, part) => <Fragment key={part}>
      {posts.length > 1 && <h3>{t(photoIds.length === 1 ? "boardPartSingle" : "boardPart",
        { number: part + 1, count: photoIds.length })}</h3>}
      <ol>
        {steps.map((step, index) => <li key={index} aria-label={step.type === "title" ? t("boardTitle")
          : t(step.type === "photo" ? "boardPhotoStep" : "boardTextStep", { number: index + 1 })}>
          {step.type !== "photo" ? <>
            {step.type === "title" && <strong>{t("boardTitle")}</strong>}
            <p className="board-excerpt">{step.text}</p>
            <div className="export-actions">
              {step.type === "text" && <button disabled={busy} onClick={() => void run(step, () =>
                copyFormatted(step.content, step.text, draft.document), true)}>{t("boardCopyFormatted")}</button>}
              <button disabled={busy} onClick={() => void run(step, () => navigator.clipboard.writeText(step.text), true)}>{t("boardCopyText")}</button>
            </div>
          </> : <>
            <img src={urls[step.id]} alt={names.get(step.id)} />
            <div className="export-actions">
              <button disabled={busy} onClick={() => void run(step, () => copyPhoto(draft, step.id, size), true)}>{t("boardCopyPhoto")}</button>
              <button disabled={busy} onClick={() => void run(step, async () =>
                download(await photoBlob(draft, step.id, size), names.get(step.id)!))}>{t("boardSavePhoto")}</button>
            </div>
          </>}
          {result?.step === step && <span role="status">{result.message}</span>}
        </li>)}
      </ol>
    </Fragment>)}
    {names.size > 0 && <button disabled={busy} onClick={() => void run("all", () => savePhotos(draft, names, posts, size))}>{t("boardSaveAll")}</button>}
    {result?.step === "all" && <span role="status">{result.message}</span>}
  </dialog>;
}
