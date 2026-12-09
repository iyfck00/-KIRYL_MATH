// Полная резервная копия (ZIP): БД + файлы Storage + manifest. Только для admin.
import { cors, fail, HttpError, requireAdmin } from "../_shared/auth.ts";
import { buildBackup, FORMAT_VERSION } from "../_shared/backup.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const { db, userId } = await requireAdmin(req);
    const b = await buildBackup(db);
    const { error: recordError } = await db.from("backup_records").insert({
      kind: "manual", created_by: userId, size_bytes: b.zip.length, sha256: b.sha256,
      format_version: FORMAT_VERSION, counts: b.manifest.tables,
    });
    if (recordError) throw new HttpError(500, "backup_record_failed");
    const { error: auditError } = await db.from("audit_log").insert({
      actor: userId, action: "backup_export", entity: "backup",
    });
    if (auditError) throw new HttpError(500, "backup_audit_failed");
    const name = `kiryl-math-backup-${b.manifest.created_at.slice(0, 19).replace(/[:T]/g, "-")}.zip`;
    return new Response(b.zip, { headers: { ...cors, "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${name}"`, "x-backup-name": name } });
  } catch (e) { return fail(e); }
});
