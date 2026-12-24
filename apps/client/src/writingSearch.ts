import {
  matchesQuery, plainText, prepareTextSearch, type ContentNode, type Draft, type Locale,
} from "@wonboard/document";
import { newestDraftFirst } from "./storage";

type Find = ReturnType<typeof prepareTextSearch>;
// 검색어를 둔 채 글을 쓰면 목록 전체를 다시 훑는다. 바뀌지 않은 본문은 마지막 결과를 그대로 쓴다.
type Body = { text: string; locale?: Locale; find?: Find; query?: string; hit?: ReturnType<Find> };
const bodies = new WeakMap<ContentNode, Body>();

function bodyOf({ document }: Draft): Body {
  const { content } = document;
  if (!content || typeof content !== "object") return { text: "" };
  const cached = bodies.get(content);
  if (cached) return cached;
  let text = "";
  try {
    const value = plainText(content);
    if (typeof value === "string") text = value;
  } catch {
    // 본문을 읽지 못해도 제목으로 선택해 백업할 수 있다.
  }
  const body = { text };
  bodies.set(content, body);
  return body;
}

export function excerpt(draft: Draft) {
  return bodyOf(draft).text.slice(0, 160);
}

type Row = { draft: Draft; before?: string; match?: string; after?: string };

export function searchDrafts(list: Draft[], query: string, locale: Locale): Row[] {
  const titles: Row[] = [], bodiesOnly: Row[] = [];
  const active = list.filter(d => d.document.trashedAt === undefined).sort(newestDraftFirst);
  if (!query) return active.map(draft => ({ draft }));
  for (const draft of active) {
    const title = matchesQuery(draft.document.title, query, locale);
    const body = bodyOf(draft);
    // 모르는 형식의 본문은 뜻을 알 수 없으니 제목으로만 찾는다.
    const known = draft.document.schemaVersion === 1;
    if (known && (!body.find || body.locale !== locale)) {
      body.find = prepareTextSearch(body.text, locale);
      body.locale = locale;
      body.query = undefined;
    }
    if (known && body.query !== query) {
      body.hit = body.find!(query);
      body.query = query;
    }
    const hit = known ? body.hit : undefined;
    if (!title && !hit) continue;
    const row: Row = { draft };
    if (hit) {
      let start = Math.max(0, hit.from - 20);
      // 이모지 한가운데서 자르지 않는다.
      if (start && /[\uDC00-\uDFFF]/.test(body.text[start])) start++;
      row.before = (start ? "…" : "") + body.text.slice(start, hit.from);
      row.match = body.text.slice(hit.from, hit.to);
      row.after = body.text.slice(hit.to, start + 160);
    }
    (title ? titles : bodiesOnly).push(row);
  }
  return titles.concat(bodiesOnly);
}
