// Проверка и восстановление из копии. ?mode=verify — только проверка; ?mode=restore + заголовок x-confirm: RESTORE — восстановление.
import { cors, fail, HttpError, json, requireAdmin } from "../_shared/auth.ts";
import { buildBackup, FORMAT_VERSION, replaceStorage, verifyBackup } from "../_shared/backup.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const { db, userId } = await requireAdmin(req);
    const contentLength = Number(req.headers.get("content-length") ?? 0);
    if (contentLength > 50 * 1024 * 1024) throw new HttpError(413, "archive_too_large");
    const mode = new URL(req.url).searchParams.get("mode");
    if (mode !== "verify" && mode !== "restore") throw new HttpError(400, "bad_mode");
    const v = await verifyBackup(new Uint8Array(await req.arrayBuffer()));   // повреждённый архив отсекается здесь, данные не затрагиваются
    if (mode === "verify") return json({ ok: true, summary: v.summary });

    if (req.headers.get("x-confirm") !== "RESTORE") throw new HttpError(400, "confirmation_required");
    const snap = await buildBackup(db);                                       // снимок текущего состояния перед перезаписью
    const snapPath = `snapshots/${new Date().toISOString().replace(/[:.]/g, "-")}.zip`;
    const up = await db.storage.from("backups").upload(snapPath, snap.zip, { contentType: "application/zip" });
    if (up.error) throw new HttpError(500, "snapshot_failed");                // нет снимка — нет восстановления
    const { error: recordError } = await db.from("backup_records").insert({ kind: "snapshot", created_by: userId, size_bytes: snap.zip.length, sha256: snap.sha256, format_version: FORMAT_VERSION, counts: snap.manifest.tables, storage_path: snapPath });
    if (recordError) throw new HttpError(500, "snapshot_record_failed");

    const { data, error } = await db.rpc("restore_from_dump", { p_dump: v.dump });
    if (error) throw new HttpError(500, "restore_failed");
    try {
      await replaceStorage(db, v.storage);
    } catch {
      // Компенсирующий откат БД и файлов из только что созданного снимка.
      const dbRollback = await db.rpc("restore_from_dump", { p_dump: snap.dump });
      let storageRollbackFailed = false;
      try { await replaceStorage(db, snap.storageFiles); } catch { storageRollbackFailed = true; }
      if (dbRollback.error || storageRollbackFailed) throw new HttpError(500, "restore_failed_rollback_incomplete");
      throw new HttpError(500, "storage_restore_failed_rolled_back");
    }
    return json({ ok: true, restored: data, files: v.storage.length, snapshot: snapPath });
  } catch (e) { return fail(e); }
});
