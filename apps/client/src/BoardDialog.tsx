import { useEffect, useMemo, useRef, useState } from "react";
import type { Draft, Locale } from "@wonboard/document";
import { translator } from "@wonboard/locales";
import { boardSteps, download, imageNames } from "./pcSave";
import { copyPhoto, photoBlob, savePhotos } from "./boardPhotos";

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
    {!steps.length && <p>{t("boardEmpty")}</p>}
    <ol>
      {steps.map((step, index) => <li key={index}>
        {typeof step === "string" ? <>
          <p className="board-excerpt">{step}</p>
          <button disabled={busy} onClick={() => void run(index, () => navigator.clipboard.writeText(step), true)}>{t("boardCopyText")}</button>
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
