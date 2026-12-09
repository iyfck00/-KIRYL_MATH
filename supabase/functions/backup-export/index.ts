// Полная резервная копия (ZIP): БД + файлы Storage + manifest. Только для admin.
// Архив сохраняется в приватный bucket backups; клиент получает временную signed URL.
import { cors, fail, HttpError, requireAdmin } from "../_shared/auth.ts";
import { buildBackup, FORMAT_VERSION } from "../_shared/backup.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const { db, userId } = await requireAdmin(req);
    const b = await buildBackup(db);
    const name = `kiryl-math-backup-${b.manifest.created_at.slice(0, 19).replace(/[:T]/g, "-")}.zip`;
    const path = `exports/${crypto.randomUUID()}-${name}`;

    const uploaded = await db.storage.from("backups").upload(path, b.zip, {
      contentType: "application/zip",
      upsert: false,
    });
    if (uploaded.error) {
      console.error("backup archive upload failed", uploaded.error);
      throw new HttpError(500, "backup_upload_failed");
    }

    const { error: recordError } = await db.from("backup_records").insert({
      kind: "manual", created_by: userId, size_bytes: b.zip.length,
      sha256: b.sha256, format_version: FORMAT_VERSION,
      counts: b.manifest.tables, storage_path: path,
    });
    if (recordError) {
      console.error("backup_records insert failed", {
        code: recordError.code, message: recordError.message,
        details: recordError.details, hint: recordError.hint,
      });
      await db.storage.from("backups").remove([path]);
      throw new HttpError(500, "backup_record_failed");
    }

    const { error: auditError } = await db.from("audit_log").insert({
      actor: userId, action: "backup_export", entity: "backup",
    });
    if (auditError) {
      console.error("audit_log insert failed", {
        code: auditError.code, message: auditError.message,
        details: auditError.details, hint: auditError.hint,
      });
      throw new HttpError(500, "backup_audit_failed");
    }

    const { data: signed, error: signedError } = await db.storage
      .from("backups").createSignedUrl(path, 600, { download: name });
    if (signedError || !signed?.signedUrl) {
      console.error("backup signed URL failed", signedError);
      throw new HttpError(500, "backup_link_failed");
    }

    return new Response(JSON.stringify({
      downloadUrl: signed.signedUrl, name, expiresIn: 600,
    }), {
      headers: { ...cors, "Content-Type": "application/json" },
    });
  } catch (e) {
    return fail(e);
  }
});
