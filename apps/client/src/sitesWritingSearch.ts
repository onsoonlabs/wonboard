import { useEffect, useMemo, useRef, useState } from "react";
import { plainText, type ContentNode, type Draft, type WriterDocument } from "@wonboard/document";
import { sitesRequest } from "./draftRepository";

/** 서버 목록이 주는 본문 앞부분의 길이. 이만큼 꽉 차 있으면 뒤가 더 있을 수 있다. */
const listedLength = 300;
const requests = 4;
type Full = { revision: number; content: ContentNode };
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
    if (!searching) { setProgress(p => p.loading || p.failed ? { ...p, loading: false, failed: 0 } : p); return; }
    const ids = new Set(long.map(key));
    for (const id of texts.current.keys()) if (!ids.has(id)) texts.current.delete(id);
    const targets = long.filter(draft => !fresh(texts.current.get(key(draft)), draft));
    let next = 0, failed = 0, stopped = false;
    setProgress(p => ({ loading: targets.length > 0, failed: 0, version: p.version + 1 }));
    async function read() {
      while (!stopped && next < targets.length) {
        const { document } = targets[next++];
        try {
          const stored: WriterDocument = await (await sitesRequest(`/api/documents/${document.documentId}`)).json();
          if (stopped) return;
          const text = plainText(stored.content);
          texts.current.set(document.documentId, { revision: document.revision,
            content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] } });
        } catch {
          if (stopped) return;
          failed++;
        }
      }
    }
    if (targets.length) void Promise.all(Array.from({ length: requests }, read)).then(() => {
      if (!stopped) setProgress(p => ({ loading: false, failed, version: p.version + 1 }));
    });
    return () => { stopped = true; };
  }, [wanted, searching]);
  const documents = useMemo(() => searching ? list.map(draft => {
    const full = fresh(texts.current.get(key(draft)), draft);
    return full ? { ...draft, document: { ...draft.document, content: full.content } } : draft;
  }) : list, [list, searching, progress.version]);
  return { documents, loading: progress.loading, failed: progress.failed };
}
