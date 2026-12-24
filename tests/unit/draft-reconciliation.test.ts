import { expect, it, vi } from "vitest";
import { newDraft } from "@wonboard/document";
import { listUnexpiredDrafts, reconcileDraft } from "../../apps/client/src/draftReconciliation";
import { TRASH_RETENTION_MS } from "../../apps/client/src/trash";

const current = newDraft(), older = newDraft(), newest = newDraft();
current.document.revision = older.document.revision = newest.document.revision = 1;
older.document.updatedAt = "2026-01-01T00:00:00.000Z";
newest.document.updatedAt = "2026-01-02T00:00:00.000Z";
const remote = { ...current, document: { ...current.document, revision: 2, updatedAt: older.document.updatedAt } };
const trashedAt = "2026-01-03T00:00:00.000Z";
const trashed = { ...current, document: { ...current.document, trashedAt } };
const clean = { unsaved: false, conflict: false };

it.each([
  ["unsaved", current, { ...clean, unsaved: true }, [newest, remote], { action: "retain", drafts: [current, newest] }],
  ["conflicted", current, { ...clean, conflict: true }, [older], { action: "retain", drafts: [current, older] }],
  ["updated remotely", current, clean, [newest, remote], { action: "select", draft: remote }],
  ["trashed", current, clean, [trashed, older, newest], { action: "select", draft: newest }],
  ["deleted", current, clean, [older, newest], { action: "select", draft: newest }],
  ["last active draft removed", current, clean, [trashed], { action: "select", draft: undefined }],
  ["unchanged", current, clean, [newest, current], { action: "keep" }],
  ["untouched new draft", newDraft(), clean, [newest], { action: "keep" }],
])("reconciles the current draft on resume when %s", (_, editing, state, drafts, expected) => {
  expect(reconcileDraft(editing, state, drafts)).toStrictEqual(expected);
});

const expiry = Date.parse(trashedAt) + TRASH_RETENTION_MS;
it.each([
  ["hides expired drafts and retries failed removals on the next read", expiry, [older], 1],
  ["keeps trash when the server clock is invalid", Number.NaN, [trashed, older], 0],
])("%s", async (_, now, expected, attempts) => {
  const remove = vi.fn().mockRejectedValueOnce(new Error("storageFailed"));
  const repository = { list: async () => [trashed, older], remove };
  await expect(listUnexpiredDrafts(repository, () => now)).resolves.toEqual(expected);
  expect(remove).toHaveBeenCalledTimes(attempts);
  if (attempts) {
    expect(remove).toHaveBeenCalledWith(trashed.document.documentId, 1, { deletionIntent: "expired" });
    await listUnexpiredDrafts(repository, () => now);
    expect(remove).toHaveBeenCalledTimes(2);
  }
});
