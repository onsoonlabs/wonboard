import type { Draft } from "@wonboard/document";
import type { DraftRepository } from "./draftRepository";
import { findLatestActiveDraft, trashExpired } from "./trash";

export async function listUnexpiredDrafts(
  repository: Pick<DraftRepository, "list" | "remove">,
  clockNow: () => number,
): Promise<Draft[]> {
  const all = await repository.list();
  for (const { document } of all.filter(d => trashExpired(d.document, clockNow()))) {
    try { await repository.remove(document.documentId, document.revision, { deletionIntent: "expired" }); }
    catch { /* Retry at the next resume or open. */ }
  }
  return all.filter(d => !trashExpired(d.document, clockNow()));
}

type Reconciliation =
  | { action: "keep" }
  | { action: "retain"; drafts: Draft[] }
  | { action: "select"; draft: Draft | undefined };

export function reconcileDraft(
  editing: Draft | null,
  state: { unsaved: boolean; conflict: boolean },
  drafts: Draft[],
): Reconciliation {
  if (!editing) return { action: "keep" };
  const { documentId, revision } = editing.document;
  if (state.unsaved || state.conflict)
    return { action: "retain", drafts: [editing, ...drafts.filter(d => d.document.documentId !== documentId)] };
  if (!revision || drafts.some(({ document }) => document.documentId === documentId &&
      document.revision === revision && document.trashedAt === undefined))
    return { action: "keep" };

  const remote = drafts.find(d => d.document.documentId === documentId);
  const draft = remote && remote.document.trashedAt === undefined ? remote : findLatestActiveDraft(drafts);
  return { action: "select", draft };
}
