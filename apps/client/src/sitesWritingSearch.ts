import { useEffect, useMemo, useRef, useState } from "react";
import { plainText, type ContentNode, type Draft, type WriterDocument } from "@wonboard/document";
import { sitesRequest } from "./draftRepository";

/** 서버 목록이 주는 본문 앞부분의 길이. 이만큼 꽉 차 있으면 뒤가 더 있을 수 있다. */
const listedLength = 300;
const requests = 4;
/** content가 없으면 다른 기기에서 휴지통에 넣은 글이다. */
type Full = { revision: number; content?: ContentNode };
const key = ({ document }: Draft) => document.documentId;
const fresh = (full: Full | undefined, { document }: Draft) => full?.revision === document.revision ? full : undefined;

/** 검색하는 동안만 긴 글의 본문을 끝까지 읽어 목록에 채운다. 사진과 첨부는 읽지 않는다. */
export function useFullTexts(list: Draft[], searching: boolean) {
  const texts = useRef(new Map<string, Full>());
  const [progress, setProgress] = useState({ loading: false, failed: 0, version: 0 });
  const long = useMemo(() => searching ? list.filter(({ document }) => document.revision > 0 && document.trashedAt === undefined &&
    plainText(document.content).length === listedLength) : [], [list, searching]);
  // 열린 글이 저장될 때마다 목록이 새로 온다. 읽을 글이 그대로면 하던 읽기를 끊지 않는다.
  const wanted = long.map(draft => `${key(draft)}:${draft.document.revision}`).join();
  useEffect(() => {
    // 검색을 끝내면 긴 본문을 놓아준다. 검색어를 고치는 동안은 읽은 본문을 다시 쓴다.
    if (!searching) { texts.current.clear(); setProgress(p => p.loading || p.failed ? { ...p, loading: false, failed: 0 } : p); return; }
    const ids = new Set(long.map(key));
    for (const id of texts.current.keys()) if (!ids.has(id)) texts.current.delete(id);
    const targets = long.filter(draft => !fresh(texts.current.get(key(draft)), draft));
    let next = 0, failed = 0, stopped = false;
    const reading = new Set<AbortController>();
    setProgress(p => ({ loading: targets.length > 0, failed: 0, version: p.version + 1 }));
    async function read() {
      while (!stopped && next < targets.length) {
        const { document } = targets[next++], request = new AbortController();
        const timer = setTimeout(() => request.abort(), 60_000);
        reading.add(request);
        try {
          const stored: WriterDocument = await (await sitesRequest(`/api/documents/${document.documentId}`, { signal: request.signal })).json();
          if (stopped) return;
          // 다른 기기에서 고친 본문을 이 목록의 옛 제목에 붙이지 않는다. 새 목록이 오면 다시 읽는다.
          if (stored.trashedAt !== undefined) { texts.current.set(document.documentId, { revision: document.revision }); continue; }
          if (stored.revision !== document.revision) { failed++; continue; }
          const text = plainText(stored.content);
          texts.current.set(document.documentId, { revision: document.revision,
            content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] } });
        } catch {
          if (stopped) return;
          failed++;
        } finally { clearTimeout(timer); reading.delete(request); }
      }
    }
    if (targets.length) void Promise.all(Array.from({ length: requests }, read)).then(() => {
      if (!stopped) setProgress(p => ({ loading: false, failed, version: p.version + 1 }));
    });
    return () => { stopped = true; for (const request of reading) request.abort(); };
  }, [wanted, searching]);
  const documents = useMemo(() => searching ? list.flatMap(draft => {
    const full = fresh(texts.current.get(key(draft)), draft);
    if (!full) return draft;
    return full.content ? { ...draft, document: { ...draft.document, content: full.content } } : [];
  }) : list, [list, searching, progress.version]);
  return { documents, loading: progress.loading, failed: progress.failed };
}
