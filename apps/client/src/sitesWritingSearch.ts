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
  useEffect(() => {
    if (!searching) { setProgress(p => p.loading || p.failed ? { ...p, loading: false, failed: 0 } : p); return; }
    const ids = new Set(list.map(key));
    for (const id of texts.current.keys()) if (!ids.has(id)) texts.current.delete(id);
    const targets = list.filter(draft => draft.document.revision > 0 && draft.document.trashedAt === undefined &&
      !fresh(texts.current.get(key(draft)), draft) && plainText(draft.document.content).length === listedLength);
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
  }, [list, searching]);
  const documents = useMemo(() => searching ? list.map(draft => {
    const full = fresh(texts.current.get(key(draft)), draft);
    return full ? { ...draft, document: { ...draft.document, content: full.content } } : draft;
  }) : list, [list, searching, progress.version]);
  return { documents, loading: progress.loading, failed: progress.failed };
}
