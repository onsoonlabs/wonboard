import { limits, withoutUnusedMedia, type Draft, type Locale } from "@wonboard/document";
import { translator } from "@wonboard/locales";
import { recoveredDraft, type NewIds } from "./trash";

function copyTitle(title: string, locale: Locale) {
  if (!title) return "";
  const suffix = translator(locale)("duplicateTitle", { title: "" });
  const end = limits.title - suffix.length;
  if (title.length <= end) return title + suffix;
  const segments = new Intl.Segmenter(locale, { granularity: "grapheme" }).segment(title);
  return title.slice(0, segments.containing(end)!.index) + suffix;
}

export function duplicateDraft(source: Draft, locale: Locale, ids?: NewIds): Draft {
  const { document, blobs } = recoveredDraft(withoutUnusedMedia(source), ids);
  const { schemaVersion, documentId, revision, updatedAt, defaultFont, styles, autoRenameAttachments, content, media, files } = document;
  return { document: {
    schemaVersion, documentId, revision, updatedAt, locale: document.locale,
    title: copyTitle(document.title, locale), defaultFont, styles, autoRenameAttachments, content, media, files,
  }, blobs };
}
