import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Editor } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { closeHistory } from "@tiptap/pm/history";
import type { Locale } from "@wonboard/document";
import { dictionaryKey, readPersonalDictionary, updatePersonalDictionary, validPersonalWord, personalWordKey } from "./spelling";
import { replaceSpelling, spellingSegments } from "./proofreading/document";
import type { Finding } from "./proofreading/engine.mjs";
import oktLicense from "../../../third_party/spelling/open-korean-text/LICENSE?raw";
import morphologyLicense from "../../../third_party/spelling/mecab-ko-dic/COPYING?raw";
import englishLicense from "../../../third_party/spelling/wordnik/LICENSE?raw";
import ownLicense from "../../../LICENSE?raw";
import "./spelling.css";

export function SpellcheckTool({ editor, locale, disabled }: { editor: Editor; locale: Locale; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const label = locale === "ko" ? "맞춤법 검사" : "Check spelling";
  return <><button type="button" disabled={disabled} onMouseDown={e => e.preventDefault()} onClick={() => setOpen(true)}>{label}</button>
    {open && createPortal(<SpellingReview editor={editor} locale={locale} close={() => { setOpen(false); editor.commands.focus(); }} />, document.body)}</>;
}

function SpellingReview({ editor, locale, close }: { editor: Editor; locale: Locale; close(): void }) {
  const ko = locale === "ko";
  const dialog = useRef<HTMLDialogElement>(null);
  const snapshot = useRef<Node>(editor.state.doc);
  const worker = useRef<Worker | null>(null);
  const request = useRef(0);
  const personalRef = useRef<string[]>([]);
  const applying = useRef(false);
  const saveController = useRef<AbortController | null>(null);
  const savingRef = useRef(false);
  const skipped = useRef<{ from: number; to: number; original: string }[]>([]);
  const [results, setResults] = useState<Finding[]>([]);
  const [personal, setPersonal] = useState<string[]>([]);
  const [ignored, setIgnored] = useState<string[]>([]);
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [stale, setStale] = useState(false);
  // 사전 입력 칸에 초점을 둔 채 결과가 바뀌면 단추 설명이 읽히지 않으므로 따로 알린다.
  const [announced, setAnnounced] = useState("");
  const current = results.slice(index).find(item => !ignored.includes(item.original) && !skipped.current.some(skip => skip.from === item.from && skip.to === item.to && skip.original === item.original));
  const skipButton = useRef<HTMLButtonElement>(null);
  const changeButton = useRef<HTMLButtonElement>(null);
  const message = ko ? "검사 또는 사전 저장에 실패했습니다. 닫고 다시 시도하세요." : "Check or dictionary storage failed. Close and retry.";
  const check = (saved = personalRef.current) => {
    request.current++;
    setResults([]); setIndex(0);
    if (!worker.current) { setError(message); setBusy(false); return; }
    if (editor.view.composing) { setStale(true); setBusy(false); return; }
    snapshot.current = editor.state.doc;
    setStale(false); setBusy(true); setIndex(0); setError("");
    worker.current.postMessage({ id: request.current, segments: spellingSegments(snapshot.current), personal: saved });
  };
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    skipped.current = []; setIgnored([]); setResults([]);
    let active: Worker;
    try { active = new Worker(new URL("./proofreading/review.worker.ts", import.meta.url), { type: "module" }); }
    catch { setError(message); setBusy(false); return; }
    worker.current = active;
    const controller = new AbortController();
    saveController.current = controller;
    active.onerror = () => { setError(message); setBusy(false); };
    active.onmessage = ({ data }) => {
      if (data.id !== request.current) return;
      setBusy(false);
      if (data.error) setError(message);
      else setResults(data.results);
    };
    const changed = () => {
      if (!applying.current && !editor.state.doc.eq(snapshot.current)) {
        request.current++; skipped.current = []; setIgnored([]); setStale(true); setBusy(false);
      }
    };
    // 사전은 IndexedDB에서 비동기로 읽는다. 읽는 사이 다시 바뀌면 마지막 읽기만 반영하고,
    // 창이 닫힌 뒤 도착한 결과는 버린다.
    let reads = 0;
    const load = () => {
      const read = ++reads;
      readPersonalDictionary().then(saved => {
        if (controller.signal.aborted || read !== reads) return;
        personalRef.current = saved; setPersonal(saved); check(saved);
      }, () => {
        if (controller.signal.aborted || read !== reads) return;
        request.current++; setResults([]); setError(message); setBusy(false);
      });
    };
    // 같은 탭의 저장은 창 이벤트로, 다른 탭의 저장은 BroadcastChannel로 알려 온다.
    // 바뀐 사전을 읽는 동안 앞선 검사 결과가 도착해도 반영하지 않는다.
    const reload = () => { request.current++; load(); };
    const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(dictionaryKey);
    if (channel) channel.onmessage = reload;
    window.addEventListener(dictionaryKey, reload);
    editor.on("transaction", changed);
    load();
    return () => { controller.abort(); channel?.close(); window.removeEventListener(dictionaryKey, reload); active.terminate(); worker.current = null; editor.off("transaction", changed); };
  }, [editor]);
  useEffect(() => {
    // A late Worker response must not move focus out of a dictionary input
    // while the author is typing or composing a word.
    const ready = !busy && !saving && current, typing = !!document.activeElement?.closest("[data-dictionary]");
    setAnnounced(ready && typing ? describe(current) : "");
    if (ready && !typing) skipButton.current?.focus();
  }, [busy, saving, current]);
  const next = () => { if (current) { skipped.current.push(current); setIndex(results.indexOf(current) + 1); } };
  const replace = (text: string) => {
    if (!current || !editor.isEditable || editor.view.composing || !editor.state.doc.eq(snapshot.current)) { setStale(true); return; }
    try {
      const tr = replaceSpelling(closeHistory(editor.state.tr), current.from, current.to, current.original, text);
      skipped.current = skipped.current.filter(item => item.to <= current.from || item.from >= current.to).map(item => ({ ...item,
        from: tr.mapping.map(item.from, 1), to: tr.mapping.map(item.to, -1) }));
      applying.current = true;
      editor.view.dispatch(tr);
      editor.view.dispatch(closeHistory(editor.state.tr));
      check();
    } catch { setError(message); }
    finally { applying.current = false; }
  };
  const save = async (operation: "add" | "remove", word: string) => {
    if (editor.view.composing) { setStale(true); return; }
    const signal = saveController.current?.signal;
    if (!signal || signal.aborted || savingRef.current) return;
    savingRef.current = true; setSaving(true); request.current++; setBusy(true);
    try { await updatePersonalDictionary(operation, word, signal); }
    catch { if (!signal.aborted) { request.current++; setBusy(false); setError(message); } }
    finally { savingRef.current = false; if (!signal.aborted) setSaving(false); }
  };
  /** 화면을 보지 않고도 Enter와 Shift+Enter가 무엇을 하는지 알 수 있게 하는 설명. */
  const describe = (item: Finding, text = item.suggestions[0] ?? item.original) => {
    const doc = snapshot.current, place = results.indexOf(item) + 1, total = results.length;
    const context = doc.textBetween(Math.max(0, item.from - 35), Math.min(doc.content.size, item.to + 35), " ");
    // 빈칸은 삭제를 추천한 표현에서만 바꿀 수 있다. 실행되지 않는 바꾸기를 된다고 읽지 않는다.
    const change = text !== item.original && !replaceable(item.original, item.suggestions, text)
      ? (ko ? "이 내용으로는 바꿀 수 없습니다." : "Change is not available with this text.")
      : text === item.original
      ? (item.suggestions.length ? (ko ? "바꿀 표현이 원문과 같습니다." : "The replacement matches the original.") : (ko ? "추천 없음." : "No suggestion."))
      : text === "" ? (ko ? "바꾸면 이 표현을 삭제합니다." : "Change deletes this expression.")
      : (ko ? `바꿀 표현: “${text}”.` : `Replace with “${text}”.`);
    return ko ? `${total}개 중 ${place}번째. ${kindLabel(item, ko)}: “${item.original}”. ${change} 문맥: ${context}`
      : `${place} of ${total}. ${kindLabel(item, ko)}: “${item.original}”. ${change} Context: ${context}`;
  };
  // 이 창을 품은 선택 영역 설정 패널은 바깥을 누르면 닫힌다. 창 안 누름이 거기까지 가면 창도 함께 사라진다.
  return <dialog ref={dialog} className="spelling-dialog" aria-label={ko ? "맞춤법 검사" : "Check spelling"} onCancel={close}
    onPointerDown={event => event.stopPropagation()}
    onKeyDown={event => {
      if (event.key !== "Enter") return;
      if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) { event.preventDefault(); return; }
      if (event.ctrlKey || event.metaKey || event.altKey || (event.target as HTMLElement).closest("[data-dictionary], details")) return;
      if (!current || busy || saving || stale || error) return;
      event.preventDefault();
      if (event.repeat) return;
      if (event.shiftKey) changeButton.current?.click();
      else next();
    }}>
    <h2>{ko ? "맞춤법 검사" : "Check spelling"}</h2>
    <p className="spelling-instructions">{ko ? "추천을 선택하거나 직접 입력한 뒤 ‘바꾸기’를 누르세요. 선택한 표현만 본문에 적용합니다." : "Choose a suggestion or enter your own replacement, then press Change. Only that expression will change."}<br />
      <kbd>Enter</kbd> {ko ? "이번만 건너뛰기" : "Skip once"} · <kbd>Shift + Enter</kbd> {ko ? "바꾸고 다음으로" : "Change and continue"}</p>
    <p className="spelling-coverage">{ko ? "한국어 철자·띄어쓰기 / 영어 철자·일부 문법 · 기기 안에서 처리" : "Korean spelling and spacing / English spelling and selected grammar · on this device"}<br />
      {ko ? "개발 중인 검사입니다. 한국어 철자와 영어 문법의 범위가 제한적이며, 문맥 전체를 판단하지 않습니다." : "Experimental checker. Korean spelling and English grammar coverage are limited; full context is not analyzed."}</p>
    {error && <p role="alert">{error}</p>}
    {stale && <p role="alert">{ko ? "본문이 변경되었거나 입력 중입니다. 다시 검사하세요." : "Document changed or input is composing. Check again."}</p>}
    {stale && !error && <button type="button" onClick={() => check()}>{ko ? "다시 검사" : "Check again"}</button>}
    <p className="visually-hidden" aria-live="polite">{announced}</p>
    {error ? null : busy ? <p role="status">{ko ? "검사 중…" : "Checking…"}</p> : current ? <section>
      <p>{kindLabel(current, ko)}: <strong>{current.original}</strong></p>
      {current.type !== "unknown" && <p className="spelling-reason">{ko ? "검토 이유: " : "Review reason: "}{reviewReason(current, ko)}</p>}
      {current.ambiguous && <p>{ko ? "문맥에 따라 원문도 맞을 수 있습니다." : "The original may be correct in context."}</p>}
      {current.analysisLimit !== undefined && <p>{ko ? `공백 없이 ${current.analysisLimit}자를 넘는 구간은 현재 분석 범위를 초과합니다. 오류 판정이 아닙니다.` : `An unbroken span over ${current.analysisLimit} characters exceeds the current analysis limit. This is not an error verdict.`}</p>}
      <p className="spelling-context">{snapshot.current.textBetween(Math.max(0, current.from - 35), current.from, " ")}<mark>{current.original}</mark>{snapshot.current.textBetween(current.to, Math.min(snapshot.current.content.size, current.to + 35), " ")}</p>
      <SpellingReplacement key={`${current.from}:${current.original}`} word={current.original} suggestions={current.suggestions}
        describe={text => describe(current, text)} ko={ko} community={current.reviewKind === "community"} disabled={stale || saving || !!error} replace={replace}
        skipButton={skipButton} changeButton={changeButton} next={next} ignore={() => setIgnored(value => [...value, current.original])} />
      {(current.type === "unknown" || current.type === "spelling") && <DictionaryEntry key={`dictionary:${current.from}:${current.original}`} initial={current.type === "unknown" ? current.base ?? current.original : current.original} ko={ko} disabled={stale || busy || saving || !!error} personal={personal} add={word => save("add", word)} />}
    </section> : stale ? null : <p role="status" className="spelling-complete">{ko ? "철자 검사를 마쳤습니다. 추가 제안이 없더라도 띄어쓰기와 문맥은 직접 확인해 주세요." : "Spelling review complete. Even with no further suggestions, please review spacing and context yourself."}</p>}
    <details><summary>{ko ? "사용자 사전" : "Personal dictionary"} ({personal.length})</summary>
      <p>{ko ? "이 브라우저 또는 앱에 저장됩니다. 다른 기기와 동기화하지 않습니다. 기본 단어와 지원하는 조사 결합을 인식하며 주변 띄어쓰기는 계속 검사합니다. 영어 대소문자는 구별하고 곡선 아포스트로피는 같은 문자로 처리합니다." : "Saved in this browser or app, without device sync. Recognizes base words and supported Korean particles; surrounding spacing is still checked. English entries are case-sensitive; curly and straight apostrophes are equivalent."}</p>
      <DictionaryEntry initial="" ko={ko} disabled={saving || !!error} personal={personal} add={word => save("add", word)} />
      {personal.map(word => <div key={word}>{word} <button type="button" disabled={saving || !!error} aria-label={ko ? `${word} 삭제` : `Remove ${word}`} onClick={() => save("remove", word)}>{ko ? "삭제" : "Remove"}</button></div>)}
    </details>
    <details><summary>{ko ? "사전 출처와 라이선스" : "Dictionary sources and licenses"}</summary>
      <p>Open Korean Text · MeCab Ko Dic (data only) · Wordnik · Wonboard basic forms. Apache-2.0 / MIT; original notices retained.</p>
      <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{oktLicense}{"\n"}{morphologyLicense}{"\n"}{englishLicense}{"\n"}{ownLicense}</pre>
    </details>
    <button type="button" onClick={close}>{ko ? "닫기" : "Close"}</button>
  </dialog>;
}

function SpellingReplacement({ word, suggestions, describe, ko, community, disabled, replace, skipButton, changeButton, next, ignore }: {
  word: string; suggestions: string[]; describe(text: string): string; ko: boolean; community: boolean; disabled: boolean; replace(text: string): void;
  skipButton: React.RefObject<HTMLButtonElement | null>; changeButton: React.RefObject<HTMLButtonElement | null>; next(): void; ignore(): void;
}) {
  const [text, setText] = useState(suggestions[0] ?? word);
  const description = useId();
  return <form className="spelling-replacement" onSubmit={event => {
    event.preventDefault();
  }}>
    <div className="spelling-suggestions" role="group" aria-label={ko ? "추천 표현" : "Suggestions"}>
      {suggestions.map(suggestion => <button type="button" key={suggestion} disabled={disabled}
        aria-pressed={text === suggestion} onClick={() => setText(suggestion)}>{suggestion === "" ? (ko ? "이 표현 삭제" : "Delete this expression") : suggestion}</button>)}
      {!suggestions.length && <p>{community
        ? (ko ? "인터넷 약어나 줄임말로 쓰였을 가능성이 있어 검토 대상으로 표시했습니다. 맞춤법 오류로 확정하거나 임의로 풀어 쓰지 않습니다. 의도한 표현이면 건너뛰거나 사용자 사전에 추가하세요." : "This may be an internet abbreviation or shortened expression. It has not been classified as a spelling error, and no expansion is imposed. Skip it or add it to your dictionary if intended.")
        : (ko ? "기본 사전과 활용 규칙으로 확인하지 못한 표현입니다. 신조어·이름이거나 분석 누락일 수 있으며, 오류로 확정한 것은 아닙니다. 신뢰할 수정 후보가 없어 제안하지 않습니다. 그대로 건너뛰거나 사용자 사전에 추가할 수 있습니다." : "The built-in vocabulary and inflection rules did not recognize this expression. It may be a new term, a name, or a coverage gap—not necessarily an error. No reliable replacement was found. Skip it or add it to your dictionary.")}</p>}
    </div>
    <label>{ko ? "바꿀 표현" : "Replace with"}
      <input value={text} maxLength={200} disabled={disabled} onChange={event => setText(event.target.value)} />
    </label>
    <span id={description} hidden>{describe(text)}</span>
    <div className="spelling-actions">
      <button ref={changeButton} aria-describedby={description} type="button" onClick={() => replace(text)} disabled={disabled || !replaceable(word, suggestions, text)} aria-keyshortcuts="Shift+Enter">{ko ? "바꾸기" : "Change"}<kbd aria-hidden="true">Shift + Enter</kbd></button>
      <button ref={skipButton} aria-describedby={description} className="spelling-secondary" type="button" disabled={disabled} onClick={next} aria-keyshortcuts="Enter">{ko ? "이번만 건너뛰기" : "Skip once"}<kbd aria-hidden="true">Enter</kbd></button>
      <button className="spelling-secondary" type="button" disabled={disabled} onClick={ignore} title={ko ? "이번 검사에서 같은 표현이 다시 나와도 모두 건너뜁니다. 사용자 사전에는 추가하지 않습니다." : "Skip every remaining occurrence of this expression in this check. Does not add it to your dictionary."}>{ko ? "같은 표현 모두 건너뛰기" : "Skip all occurrences"}</button>
    </div>
  </form>;
}

function DictionaryEntry({ initial, ko, disabled, personal, add }: { initial: string; ko: boolean; disabled: boolean; personal: string[]; add(word: string): void }) {
  const [word, setWord] = useState(initial);
  const composing = useRef(false);
  const duplicate = personal.some(item => personalWordKey(item) === personalWordKey(word));
  return <div className="spelling-replacement" data-dictionary><label>{ko ? "등록할 기본 단어" : "Base word to add"}<input maxLength={64} value={word} disabled={disabled} onCompositionStart={() => { composing.current = true; }} onCompositionEnd={() => { composing.current = false; }} onChange={e => setWord(e.target.value)} /></label>
    <button type="button" disabled={disabled || duplicate || !validPersonalWord(word)} onClick={() => { if (!composing.current) add(word); }}>{ko ? "사용자 사전에 추가" : "Add to dictionary"}</button>{duplicate && <small role="status">{ko ? "이미 등록된 표현입니다." : "Already in your dictionary."}</small>}</div>;
}

/** 「바꾸기」를 누를 수 있는 내용인가. 단추와 그 설명이 같은 판정을 쓴다. */
function replaceable(word: string, suggestions: string[], text: string) {
  return word.length <= 200 && text !== word && (!!text.trim() || text === "" && suggestions.includes(""));
}

function kindLabel(finding: Finding, ko: boolean) {
  if (finding.reviewKind === "community") return ko ? "인터넷 표현 검토" : "Community expression review";
  if (finding.type === "unknown") return ko ? "사전에 없는 표현" : "Unrecognized expression";
  if (finding.type === "spacing") return ko ? "띄어쓰기 제안" : "Spacing suggestion";
  if (finding.type === "grammar") return ko ? "문법 제안" : "Grammar suggestion";
  return ko ? "철자 제안" : "Spelling suggestion";
}

function reviewReason(finding: Finding, ko: boolean) {
  if (!ko) return finding.reason === "Prototype lexical candidate; rule source not yet verified"
    ? "The spelling or inflection differs from a supported form. Confirm the suggested replacement." : finding.reason;
  if (finding.type === "grammar") return "영어 문법의 제한된 패턴에서 찾은 후보입니다. 문맥에 맞는지 확인하세요.";
  if (finding.reason.startsWith("Calendar month")) return "월 뒤의 ‘말·초’는 앞말과 띄어 씁니다. 숫자와 월은 붙여 둡니다.";
  if (finding.reason.startsWith("Calendar year")) return "연도 뒤의 ‘말·초’는 앞말과 띄어 씁니다. 숫자와 년은 붙여 둡니다.";
  if (finding.reason.startsWith("Calendar date")) return "날짜 뒤의 ‘달·날’은 앞말과 띄어 씁니다. 표현은 그대로 둡니다.";
  if (finding.reason.startsWith("Separate country")) return "국가명·금리·인상 또는 인하의 경계를 나누는 제안입니다. 끝의 조사는 유지합니다.";
  if (finding.reason.startsWith("Context review: when a transaction")) return "거래가 성립하지 않는다는 뜻이면 부정 부사 ‘안’을 띄어 씁니다. 의도한 뜻을 확인하세요.";
  if (finding.reason.startsWith("Lexical similarity") || finding.reason.startsWith("Noun spelling candidate")) return "사전에 있는 비슷한 표기에서 찾은 후보입니다. 이름이나 의도한 표현일 수 있으니 확인하세요.";
  if (finding.type === "spacing") return "단어·조사·어미의 경계를 분석해 찾은 띄어쓰기 후보입니다. 문맥에 맞는지 확인하세요.";
  return "지원하는 표기·활용 규칙에서 찾은 수정 후보입니다. 의도한 단어와 문맥에 맞는지 확인하세요.";
}
