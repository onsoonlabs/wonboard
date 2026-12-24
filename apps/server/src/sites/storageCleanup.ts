import { backfillStoragePage, backfillStatus } from "./storageBackfill";
import { HttpError } from "./http";
import type { SitesEnv } from "./types";

export const nowSql = "(CAST(strftime('%s','now') AS INTEGER)*1000 + CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
export const trashRetention = 30 * 86400000;
/** 교체된 글 버전은 이미 열어 둔 화면이 사진을 마저 받을 동안 남긴다. */
export const replacedVersionGrace = 300000;

/** file_objects 한 줄을 붙잡는 참조 전부. 사용량 화면의 이유와 삭제 판단이 이 목록 하나를 함께 쓴다. */
const references = {
  library: [`library_files f WHERE f.object_id=file_objects.id AND f.pinned=1
    AND (f.trashed_at IS NULL OR strftime('%s',f.trashed_at) IS NULL OR
      (CAST(strftime('%s',f.trashed_at) AS INTEGER)*1000 + CAST(substr(strftime('%f',f.trashed_at),4,3) AS INTEGER)) + ${trashRetention} > ${nowSql})`],
  documents: ["library_files f JOIN document_file_refs r ON r.file_id=f.id WHERE f.object_id=file_objects.id"],
  distribution: [
    "library_files f JOIN file_shares s ON s.file_id=f.id WHERE f.object_id=file_objects.id",
    "publications p WHERE p.blob_key=file_objects.object_key",
  ],
  snapshots: [`snapshot_assets a JOIN snapshot_versions v ON v.id=a.version_id
    WHERE a.object_id=file_objects.id AND (v.retired_at IS NULL OR v.retired_at+${replacedVersionGrace}>${nowSql})`],
};
type Reason = keyof typeof references;
const reasonCounts = Object.entries(references)
  .map(([reason, sources]) => `${sources.map(source => `(SELECT count(*) FROM ${source})`).join(" + ")} AS ${reason}`).join(",\n  ");
const legacyIndexed = `(file_objects.object_key NOT LIKE 'publications/%' OR
  (EXISTS (SELECT 1 FROM storage_backfill WHERE phase='complete') AND NOT EXISTS (SELECT 1 FROM storage_backfill_failures)))`;
const unreferenced = [legacyIndexed, ...Object.values(references).flat().map(source => `NOT EXISTS (SELECT 1 FROM ${source})`)].join("\n  AND ");
const replacedVersions = `SELECT v.id FROM snapshot_versions v
  WHERE v.retired_at+${replacedVersionGrace}<=${nowSql} AND NOT EXISTS (SELECT 1 FROM snapshots s WHERE s.current_version=v.id)
  ORDER BY v.retired_at,v.id LIMIT 20`;

export async function storageUsage(env: SitesEnv) {
  const { results } = await env.DB.prepare(`SELECT id,size,state,attempts,
    (SELECT group_concat(filename,' · ') FROM library_files f WHERE f.object_id=file_objects.id) AS filename,
    CASE WHEN ${unreferenced} THEN 1 ELSE 0 END AS collectable,
    CASE WHEN lease_until>${nowSql} THEN 1 ELSE 0 END AS reserved,
    CASE WHEN object_key LIKE 'publications/%' AND size=0 THEN 1 ELSE 0 END AS unknown_size,
    CASE WHEN NOT (${legacyIndexed}) THEN 1 ELSE 0 END AS legacy_pending,
    ${reasonCounts}
    FROM file_objects WHERE state!='deleted'`).all<{ id: string; size: number; state: string; attempts: number;
      filename: string | null; collectable: number; reserved: number; unknown_size: number; legacy_pending: number } & Record<Reason, number>>();
  let trackedBytes=0, pendingBytes=0, failedBytes=0, reservedBytes=0, unknownObjects=0;
  const objects = results.map(object => {
    if (object.unknown_size) unknownObjects++;
    if (object.state === "uploading") reservedBytes += object.size; else trackedBytes += object.size;
    if (object.collectable && !object.reserved) { pendingBytes += object.size; if (object.state === "deleting") failedBytes += object.size; }
    const reasons: string[] = (Object.keys(references) as Reason[]).filter(reason => object[reason] > 0);
    if (object.reserved) reasons.push("upload");
    if (object.legacy_pending) reasons.push("backfill");
    return { id: object.id, filename: object.filename, bytes: object.size, reasons };
  });
  return { trackedBytes, pendingBytes, failedBytes, reservedBytes, unknownObjects, objects, backfill: await backfillStatus(env), accountQuota: null };
}

export async function cleanStorage(env: SitesEnv) {
  await backfillStoragePage(env);
  // Keep current versions even when private; prune only retired versions after grace.
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM snapshot_assets WHERE version_id IN (${replacedVersions})`),
    env.DB.prepare(`DELETE FROM snapshot_versions WHERE id IN (${replacedVersions})`),
  ]);
  if (!env.MEDIA.delete) throw new HttpError(503, "cleanupUnavailable");
  const { results } = await env.DB.prepare(`SELECT id,object_key,state,size FROM file_objects WHERE retry_at <= ${nowSql} AND lease_until <= ${nowSql} AND ${unreferenced} ORDER BY retry_at,id LIMIT 20`)
    .all<{ id: string; object_key: string; state: string; size: number }>();
  let deleted = 0, failed = 0, reclaimedBytes = 0;
  for (const object of results) {
    // Claim and reference absence are one SQL decision. Document triggers and
    // share creation can only attach to ready objects, never a claimed one.
    const claim = await env.DB.prepare(`UPDATE file_objects SET state='deleting',attempts=attempts+1,retry_at=${nowSql}+60000
      WHERE id=? AND lease_until <= ${nowSql} AND retry_at <= ${nowSql}
      AND ${unreferenced}`)
      .bind(object.id).run();
    if (!claim.meta.changes) continue;
    try {
      const existing = await env.MEDIA.get(object.object_key);
      const physicalBytes = existing?.size ?? 0;
      if (existing) await existing.body.cancel();
      await env.MEDIA.delete(object.object_key);
      reclaimedBytes += physicalBytes; // Confirmed physical deletion, even if the ledger commit needs retry.
      const completed = await env.DB.batch([
        env.DB.prepare("DELETE FROM photo_variants WHERE object_id=? AND EXISTS (SELECT 1 FROM file_objects WHERE id=? AND state='deleting')").bind(object.id, object.id),
        env.DB.prepare(`UPDATE file_objects SET state='deleted',retry_at=${nowSql}+60000 WHERE id=? AND state='deleting'`).bind(object.id),
      ]);
      if (completed[1].meta.changes) deleted++;
    } catch { failed++; }
  }
  // Keep tombstones: an upload already in flight may finish after lease expiry.
  // Later owner visits repeat idempotent deletion, never attach those bytes.
  return { deleted, failed, reclaimedBytes, backgroundService: false };
}
