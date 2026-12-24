import { useEffect, useMemo, useRef, useState } from "react";
import type { ContentNode, Draft, Locale } from "@wonboard/document";
import { translator } from "@wonboard/locales";
import { boardSteps, download, imageNames } from "./pcSave";
import { copyPhoto, photoBlob, savePhotos } from "./boardPhotos";

function copyFormatted(content: ContentNode, text: string, locale: Locale) {
  // 사진과 마찬가지로 클릭 안에서 쓰기를 시작하고 HTML은 준비되는 대로 넘긴다.
  return navigator.clipboard.write([new ClipboardItem({
    "text/html": import("./htmlExport").then(({ boardHtml }) => new Blob([boardHtml(content, locale)], { type: "text/html" })),
    "text/plain": new Blob([text], { type: "text/plain" }),
  })]);
}

export function BoardDialog({ draft, locale, urls, onClose }: {
  draft: Draft; locale: Locale; urls: Record<string, string>; onClose(): void;
}) {
  const t = translator(locale), dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ index: number; message: string }>();
  const steps = useMemo(() => boardSteps(draft.document), [draft.document]);
  const names = useMemo(() => imageNames(draft.document), [draft.document]);
  useEffect(() => {
    const node = dialog.current!, trigger = document.activeElement as HTMLElement | null;
    node.showModal();
    return () => { node.close(); if (trigger?.isConnected) trigger.focus(); };
  }, []);
  async function run(index: number, action: () => Promise<void>, copy = false) {
    setBusy(true);
    setResult(undefined);
    try {
      await action();
      setResult({ index, message: t(copy ? "copied" : "boardDownloaded") });
    } catch {
      setResult({ index, message: t(copy ? "boardCopyError" : "boardSaveError") });
    } finally { setBusy(false); }
  }
  return <dialog ref={dialog} className="publication-dialog board-dialog" aria-labelledby="board-title"
    onCancel={event => { event.preventDefault(); onClose(); }}>
    <header><h2 id="board-title">{t("boardTransfer")}</h2><button onClick={onClose}>{t("close")}</button></header>
    <p role="status">{t("shareInExtension")}</p>
    <p>{t("boardFormattingNotice")}</p>
    {!steps.length && <p>{t("boardEmpty")}</p>}
    <ol>
      {steps.map((step, index) => <li key={index} aria-label={step.type === "title" ? t("boardTitle")
        : t(step.type === "photo" ? "boardPhotoStep" : "boardTextStep", { number: index + 1 })}>
        {step.type !== "photo" ? <>
          {step.type === "title" && <strong>{t("boardTitle")}</strong>}
          <p className="board-excerpt">{step.text}</p>
          <div className="export-actions">
            {step.type === "text" && <button disabled={busy} onClick={() => void run(index, () =>
              copyFormatted(step.content, step.text, draft.document.locale), true)}>{t("boardCopyFormatted")}</button>}
            <button disabled={busy} onClick={() => void run(index, () => navigator.clipboard.writeText(step.text), true)}>{t("boardCopyText")}</button>
          </div>
        </> : <>
          <img src={urls[step.id]} alt={names.get(step.id)} />
          <div className="export-actions">
            <button disabled={busy} onClick={() => void run(index, () => copyPhoto(draft, step.id), true)}>{t("boardCopyPhoto")}</button>
            <button disabled={busy} onClick={() => void run(index, async () =>
              download(await photoBlob(draft, step.id), names.get(step.id)!))}>{t("boardSavePhoto")}</button>
          </div>
        </>}
        {result?.index === index && <span role="status">{result.message}</span>}
      </li>)}
    </ol>
    {names.size > 0 && <button disabled={busy} onClick={() => void run(-1, () => savePhotos(draft, names))}>{t("boardSaveAll")}</button>}
    {result?.index === -1 && <span role="status">{result.message}</span>}
  </dialog>;
}
