import { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { strFromU8, strToU8, unzipSync, zipSync } from "https://esm.sh/fflate@0.8.2";
import { HttpError } from "./auth.ts";

export const FORMAT = "kiryl-math-backup";
export const FORMAT_VERSION = 2;
const LEGACY_TABLES = ["app_settings","students","student_private","schedule_series","lessons","lesson_finance","lesson_exceptions","library_folders","tests","test_versions","test_keys","test_assignments","test_attempts","test_answers","notification_preferences","notification_jobs","audit_log"];
export const TABLES = [...LEGACY_TABLES, "theory_folders", "theory_files", "theory_access"];
const BUCKET = "materials"; // файлы Storage, входящие в копию (бакет backups в копию не входит)
const MAX_ARCHIVE_BYTES = 50 * 1024 * 1024;
const MAX_STORAGE_BYTES = 100 * 1024 * 1024;
const MIME_BY_EXT: Record<string, string> = {
  pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", txt: "text/plain",
  doc: "application/msword", ppt: "application/vnd.ms-powerpoint", xls: "application/vnd.ms-excel",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

export async function sha256(data: Uint8Array): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

async function listFiles(db: SupabaseClient, prefix = ""): Promise<string[]> {
  const out: string[] = [];
  const pageSize = 1000;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await db.storage.from(BUCKET).list(prefix, { limit: pageSize, offset });
    if (error) throw new HttpError(500, "storage_list_failed");
    const page = data ?? [];
    for (const it of page) {
      const path = prefix ? `${prefix}/${it.name}` : it.name;
      if (it.id === null) out.push(...await listFiles(db, path)); else out.push(path);
    }
    if (page.length < pageSize) break;
  }
  return out;
}

/** Полная копия: все таблицы + файлы Storage + manifest с контрольными суммами. Секреты в копию не попадают. */
export async function buildBackup(db: SupabaseClient) {
  const { data: dump, error } = await db.rpc("backup_dump");
  if (error || !dump) throw new HttpError(500, "dump_failed");
  const files: Record<string, Uint8Array> = {};
  const storageFiles: { path: string; bytes: Uint8Array }[] = [];
  const tables: Record<string, { rows: number; sha256: string }> = {};
  for (const t of TABLES) {
    const bytes = strToU8(JSON.stringify(dump[t] ?? []));
    files[`db/${t}.json`] = bytes;
    tables[t] = { rows: (dump[t] ?? []).length, sha256: await sha256(bytes) };
  }
  const storage: { path: string; size: number; sha256: string }[] = [];
  for (const path of await listFiles(db)) {
    const { data, error: e } = await db.storage.from(BUCKET).download(path);
    if (e || !data) throw new HttpError(500, "storage_download_failed");
    const bytes = new Uint8Array(await data.arrayBuffer());
    files[`storage/${BUCKET}/${path}`] = bytes;
    storageFiles.push({ path, bytes });
    storage.push({ path, size: bytes.length, sha256: await sha256(bytes) });
  }
  const manifest = { format: FORMAT, format_version: FORMAT_VERSION, created_at: new Date().toISOString(), tables, storage };
  files["manifest.json"] = strToU8(JSON.stringify(manifest, null, 1));
  const zip = zipSync(files, { level: 6 });
  // Экспорт не должен создавать архив, который endpoint восстановления заведомо отклонит.
  if (zip.length > MAX_ARCHIVE_BYTES) throw new HttpError(413, "backup_archive_too_large");
  return { zip, manifest, dump, storageFiles, sha256: await sha256(zip) };
}

/** Проверка целостности и совместимости. Бросает HttpError(400, причина) при любой проблеме — до изменения данных. */
function validStoragePath(path: unknown): path is string {
  if (typeof path !== "string" || !path || path.startsWith("/") || path.includes("\\") || path.includes("\0")) return false;
  const parts = path.split("/");
  return parts.every((part) => part.length > 0 && part !== "." && part !== "..");
}

/** Проверка целостности и совместимости. Бросает HttpError(400, причина) до изменения данных. */
export async function verifyBackup(bytes: Uint8Array) {
  // Ограничиваем размер входящего ZIP до его распаковки.
  if (bytes.length > MAX_ARCHIVE_BYTES) throw new HttpError(413, "archive_too_large");

  let files: Record<string, Uint8Array>;
  try { files = unzipSync(bytes); } catch { throw new HttpError(400, "corrupt_archive"); }
  if (!files["manifest.json"]) throw new HttpError(400, "no_manifest");

  let m: unknown;
  try { m = JSON.parse(strFromU8(files["manifest.json"])); } catch { throw new HttpError(400, "bad_manifest"); }
  if (!m || typeof m !== "object" || Array.isArray(m)) throw new HttpError(400, "bad_manifest");
  const manifest = m as {
    format?: unknown; format_version?: unknown; created_at?: unknown;
    tables?: Record<string, { rows?: unknown; sha256?: unknown }>;
    storage?: { path?: unknown; size?: unknown; sha256?: unknown }[];
  };
  if (manifest.format !== FORMAT) throw new HttpError(400, "wrong_format");
  if (manifest.format_version !== 1 && manifest.format_version !== FORMAT_VERSION) throw new HttpError(400, "unsupported_version");
  const expectedTables = manifest.format_version === 1 ? LEGACY_TABLES : TABLES;
  if (typeof manifest.created_at !== "string" || !Number.isFinite(Date.parse(manifest.created_at))) {
    throw new HttpError(400, "bad_manifest");
  }
  if (!manifest.tables || typeof manifest.tables !== "object" || Array.isArray(manifest.tables)
      || Object.keys(manifest.tables).length !== expectedTables.length) throw new HttpError(400, "bad_manifest");
  if (!Array.isArray(manifest.storage)) throw new HttpError(400, "bad_manifest");

  const dump: Record<string, unknown[]> = {};
  const expectedFiles = new Set(["manifest.json"]);
  for (const t of expectedTables) {
    const meta = manifest.tables[t], f = files[`db/${t}.json`];
    if (!meta || !f) throw new HttpError(400, `missing_table:${t}`);
    if (!Number.isSafeInteger(meta.rows) || Number(meta.rows) < 0 || typeof meta.sha256 !== "string") {
      throw new HttpError(400, `bad_table:${t}`);
    }
    const filename = `db/${t}.json`;
    expectedFiles.add(filename);
    if (await sha256(f) !== meta.sha256) throw new HttpError(400, `checksum_mismatch:${t}`);
    let rows: unknown;
    try { rows = JSON.parse(strFromU8(f)); } catch { throw new HttpError(400, `bad_table:${t}`); }
    if (!Array.isArray(rows) || rows.length !== meta.rows) throw new HttpError(400, `bad_table:${t}`);
    dump[t] = rows;
  }
  // ZIP v1 predates the theory library; restore it with empty theory tables.
  for (const t of TABLES) if (!(t in dump)) dump[t] = [];

  const storage: { path: string; bytes: Uint8Array }[] = [];
  const seenPaths = new Set<string>();
  let totalStorageBytes = 0;
  for (const s of manifest.storage) {
    if (!s || !validStoragePath(s.path) || seenPaths.has(s.path)
        || !Number.isSafeInteger(s.size) || Number(s.size) < 0 || typeof s.sha256 !== "string") {
      throw new HttpError(400, "bad_manifest");
    }
    seenPaths.add(s.path);
    const filename = `storage/${BUCKET}/${s.path}`;
    expectedFiles.add(filename);
    const f = files[filename];
    if (!f || f.length !== s.size || await sha256(f) !== s.sha256) {
      throw new HttpError(400, `bad_file:${s.path}`);
    }
    totalStorageBytes += f.length;
    if (totalStorageBytes > MAX_STORAGE_BYTES) throw new HttpError(413, "backup_contents_too_large");
    storage.push({ path: s.path, bytes: f });
  }

  if (Object.keys(files).some((name) => !expectedFiles.has(name))) throw new HttpError(400, "unexpected_archive_file");
  const counts = Object.fromEntries(TABLES.map((t) => [t, (manifest.tables![t]?.rows ?? 0) as number]));
  return {
    manifest,
    dump,
    storage,
    summary: { created_at: manifest.created_at, format_version: manifest.format_version, tables: counts, files: storage.length },
  };
}

/** Полностью заменяет содержимое бакета материалами из проверенного снимка. */
export async function replaceStorage(db: SupabaseClient, files: { path: string; bytes: Uint8Array }[]) {
  const current = await listFiles(db);
  for (let i = 0; i < current.length; i += 100) {
    const { error } = await db.storage.from(BUCKET).remove(current.slice(i, i + 100));
    if (error) throw new HttpError(500, "storage_remove_failed");
  }
  for (const f of files) {
    const ext = f.path.split(".").pop()?.toLowerCase() ?? "";
    const contentType = MIME_BY_EXT[ext] ?? "application/octet-stream";
    const { error } = await db.storage.from(BUCKET).upload(f.path, f.bytes, { upsert: true, contentType });
    if (error) throw new HttpError(500, "storage_upload_failed");
  }
}
