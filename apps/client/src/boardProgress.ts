import { sha256, type WriterDocument } from "@wonboard/document";
import type { BoardPost, BoardStep } from "./pcSave";

const key = "wonboard-board-progress";
export type Completion = { index: number; action: "copy" | "save" };
type RecordEntry = { id: string; signature: string; done: Completion[] };

export async function boardSignature(posts: BoardPost[], document: WriterDocument) {
  // 속성 순서는 저장 후 달라질 수 있다. 배열 순서와 편 경계는 복사 순서의 일부다.
  const parts = posts.map(post => post.steps.map(step => step.type === "photo"
    ? { ...step, hash: document.media[step.id].sha256 } : step));
  const json = JSON.stringify([parts, document.styles, document.locale], (_, value) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map(name => [name, value[name]])) : value);
  return (await sha256(new TextEncoder().encode(json).buffer)).slice(0, 32);
}

export function nextBoardIndex(total: number, done: Completion[]) {
  const finished = new Set(done.map(item => item.index));
  const start = (done.at(-1)?.index ?? -1) + 1;
  for (let offset = 0; offset < total; offset++) {
    const index = (start + offset) % total;
    if (!finished.has(index)) return index;
  }
}

function entries(): RecordEntry[] {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(value) ? value.filter(item => typeof item?.id === "string" &&
      typeof item.signature === "string" && Array.isArray(item.done)) : [];
  } catch { return []; }
}

export function readBoardProgress(id: string, signature: string, steps: BoardStep[]): Completion[] {
  const done = entries().find(item => item.id === id && item.signature === signature)?.done ?? [];
  const seen = new Set<number>();
  for (const item of done) {
    if (!Number.isInteger(item?.index) || !steps[item.index] || seen.has(item.index) ||
      !(item.action === "copy" || (item.action === "save" && steps[item.index].type === "photo"))) return [];
    seen.add(item.index);
  }
  return done;
}

export function saveBoardProgress(id: string, signature: string, done: Completion[]) {
  const recent = entries().filter(item => item.id !== id);
  if (done.length) recent.unshift({ id, signature, done });
  try { localStorage.setItem(key, JSON.stringify(recent.slice(0, 20))); } catch { /* 이번 창에서는 계속한다. */ }
}
