import { ChangeEvent, FormEvent, useState } from "react";
import { Btn, Empty, ErrorBox, Modal } from "../../components/ui";
import { q } from "../../lib/api";
import { useAction, useAsync } from "../../lib/hooks";
import { supabase } from "../../lib/supabase";
import { GradeFiveFolderContent, getGradeFiveLessonForFolder } from "../student/GradeFiveCourse";

type Folder = { id: string; parent_id: string | null; name: string; created_at: string };
type TheoryFile = { id: string; folder_id: string; title: string; file_name: string; mime_type: string; size_bytes: number; storage_path: string; created_at: string };
type Student = { id: string; first_name: string; last_name: string; grade: number };
type Access = { student_id: string; folder_id: string };

const MAX_FILE_SIZE = 50 * 1024 * 1024;
const MIME_BY_EXT: Record<string, string> = {
  pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", txt: "text/plain",
  doc: "application/msword", ppt: "application/vnd.ms-powerpoint", xls: "application/vnd.ms-excel",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};
const formatSize = (n: number) => n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} КБ` : `${(n / 1024 / 1024).toFixed(1)} МБ`;
const sorted = (items: Folder[]) => [...items].sort((a, b) => {
  const numberOf = (name: string) => Number(name.match(/^(?:§\s*)?(\d+)/)?.[1] ?? NaN);
  const an = numberOf(a.name), bn = numberOf(b.name);
  return Number.isFinite(an) && Number.isFinite(bn) ? an - bn : a.name.localeCompare(b.name, "ru");
});

export default function AdminTheory() {
  const [current, setCurrent] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"folder" | null>(null);
  const [folderName, setFolderName] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<"newest" | "title" | "size">("newest");
  const act = useAction();
  const s = useAsync(async () => {
    const [folders, files, students, access] = await Promise.all([
      q<Folder[]>(supabase.from("theory_folders").select("id,parent_id,name,created_at").order("name")),
      q<TheoryFile[]>(supabase.from("theory_files").select("id,folder_id,title,file_name,mime_type,size_bytes,storage_path,created_at").order("created_at", { ascending: false })),
      q<Student[]>(supabase.from("students").select("id,first_name,last_name,grade").eq("active", true).order("last_name")),
      q<Access[]>(supabase.from("theory_access").select("student_id,folder_id")),
    ]);
    return { folders, files, students, access };
  }, []);

  async function createFolder(e: FormEvent) {
    e.preventDefault();
    const name = folderName.trim();
    if (!name) return;
    const ok = await act.run(async () => {
      const { error } = await supabase.from("theory_folders").insert({ parent_id: current, name });
      if (error) throw error;
      setFolderName(""); setDialog(null); s.reload();
    });
    if (!ok) return;
  }

  async function uploadFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]; e.target.value = "";
    if (!file || !current) return;
    const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
    const mime = file.type || MIME_BY_EXT[ext] || "";
    if (!MIME_BY_EXT[ext] || (file.type && file.type !== MIME_BY_EXT[ext] && file.type !== "application/octet-stream")) {
      act.setError("Этот формат не поддерживается. Разрешены PDF, изображения, DOC/DOCX, PPT/PPTX, XLS/XLSX и TXT."); return;
    }
    if (file.size < 1 || file.size > MAX_FILE_SIZE) { act.setError("Размер файла должен быть не больше 50 МБ."); return; }
    await act.run(async () => {
      const safeName = file.name.normalize("NFKC").replace(/[^\p{L}\p{N}._-]+/gu, "_").slice(-180);
      const path = `theory/${current}/${crypto.randomUUID()}-${safeName}`;
      const uploaded = await supabase.storage.from("materials").upload(path, file, { contentType: mime, upsert: false });
      if (uploaded.error) throw uploaded.error;
      const title = file.name.replace(/\.[^.]+$/, "").slice(0, 160) || file.name;
      const { data: userData } = await supabase.auth.getUser();
      const { error } = await supabase.from("theory_files").insert({
        folder_id: current, title, file_name: file.name, mime_type: mime, size_bytes: file.size,
        storage_path: path, created_by: userData.user?.id ?? null,
      });
      if (error) {
        await supabase.storage.from("materials").remove([path]);
        throw error;
      }
      s.reload();
    });
  }

  async function changeAccess(studentId: string, folderId: string, grant: boolean) {
    await act.run(async () => {
      if (grant) {
        const { data: userData } = await supabase.auth.getUser();
        const { error } = await supabase.from("theory_access").insert({ student_id: studentId, folder_id: folderId, granted_by: userData.user?.id ?? null });
        if (error) throw error;
      } else {
        const { error } = await supabase.from("theory_access").delete().eq("student_id", studentId).eq("folder_id", folderId);
        if (error) throw error;
      }
      s.reload();
    });
  }

  async function deleteFile(file: TheoryFile) {
    if (!window.confirm(`Удалить материал «${file.title}»?`)) return;
    await act.run(async () => {
      const { error } = await supabase.from("theory_files").delete().eq("id", file.id);
      if (error) throw error;
      s.reload();
      const removed = await supabase.storage.from("materials").remove([file.storage_path]);
      if (removed.error) throw removed.error;
    });
  }

  async function deleteFolder(folder: Folder, hasChildren: boolean, hasFiles: boolean) {
    if (hasChildren || hasFiles) { act.setError("Сначала переместите или удалите вложенные папки и материалы."); return; }
    if (!window.confirm(`Удалить папку «${folder.name}» и выданные на неё разрешения?`)) return;
    await act.run(async () => {
      const { error } = await supabase.from("theory_folders").delete().eq("id", folder.id);
      if (error) throw error;
      if (current === folder.id) setCurrent(folder.parent_id);
      s.reload();
    });
  }

  return <>
    <h1>Теория</h1>
    <p className="muted">Курс 5-го класса организован по главам и параграфам двух частей учебного пособия. Откройте главу или параграф, чтобы выдать доступ конкретному ученику. Разрешение на папку автоматически распространяется на все её вложения.</p>
    <div className="row">
      <Btn primary onClick={() => setDialog("folder")}>{current ? "+ Вложенная папка" : "+ Новая папка"}</Btn>
      <label className="btn" style={{ display: "inline-flex", alignItems: "center", margin: 0, color: "var(--forest)", opacity: current ? 1 : .5 }}>
        Загрузить материал<input type="file" hidden disabled={!current} accept=".pdf,.jpg,.jpeg,.png,.webp,.txt,.doc,.docx,.ppt,.pptx,.xls,.xlsx" onChange={(e) => void uploadFile(e)} />
      </label>
    </div>
    {!current && <p className="muted">Создайте корневую папку. Чтобы загрузить файл или добавить вложенную категорию, сначала откройте папку.</p>}
    <ErrorBox msg={act.error} />
    <div className="row theory-tools">
      <label className="grow">Поиск по всем папкам<input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Название или имя файла" /></label>
      <label>Сортировка<select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}><option value="newest">Сначала новые</option><option value="title">По названию</option><option value="size">По размеру</option></select></label>
    </div>
    <div className="theory-breadcrumb">
      <button onClick={() => setCurrent(null)}>Теория</button>
      {s.data?.folders && (() => {
        const map = new Map(s.data.folders.map((f) => [f.id, f]));
        const chain: Folder[] = []; let node = current ? map.get(current) : undefined;
        while (node) { chain.unshift(node); node = node.parent_id ? map.get(node.parent_id) : undefined; }
        return chain.map((f) => <span key={f.id}> / <button onClick={() => setCurrent(f.id)}>{f.name}</button></span>);
      })()}
    </div>
    {s.loading && !s.data ? <p className="muted">Загрузка…</p> : s.error ? <ErrorBox msg={s.error} /> : s.data && (() => {
      const { folders, files, students, access } = s.data;
      const map = new Map(folders.map((f) => [f.id, f]));
      const children = sorted(folders.filter((f) => f.parent_id === current));
      const needle = search.trim().toLocaleLowerCase("ru");
      const folderPath = (folderId: string) => {
        const chain: Folder[] = []; let node = map.get(folderId);
        while (node) { chain.unshift(node); node = node.parent_id ? map.get(node.parent_id) : undefined; }
        return chain.map((x) => x.name).join(" / ");
      };
      const currentFiles = files.filter((f) => needle
        ? `${f.title} ${f.file_name} ${folderPath(f.folder_id)}`.toLocaleLowerCase("ru").includes(needle)
        : f.folder_id === current)
        .sort((a, b) => sort === "title" ? a.title.localeCompare(b.title, "ru") : sort === "size" ? b.size_bytes - a.size_bytes : b.created_at.localeCompare(a.created_at));
      // Built-in Grade 5 lesson content is rendered in its matching topic folder,
      // so teachers can preview the lesson without uploading a separate file.
      const currentFolderName = !needle && current ? map.get(current)?.name ?? "" : "";
      const embeddedLesson = currentFolderName ? getGradeFiveLessonForFolder(currentFolderName) : undefined;
      const ancestors: Folder[] = []; let p = current ? map.get(current) : undefined;
      while (p) { ancestors.unshift(p); p = p.parent_id ? map.get(p.parent_id) : undefined; }
      const parentGrant = (studentId: string) => [...ancestors].reverse().find((f) => f.id !== current && access.some((a) => a.student_id === studentId && a.folder_id === f.id));
      return <>
        {!needle && children.map((f) => {
          const hasChildren = folders.some((x) => x.parent_id === f.id);
          const hasFiles = files.some((x) => x.folder_id === f.id);
          const isDescendant = (candidateId: string) => {
            let node = map.get(candidateId);
            while (node?.parent_id) { if (node.parent_id === f.id) return true; node = map.get(node.parent_id); }
            return false;
          };
          return <div className="card theory-folder" key={f.id}>
            <button className="theory-folder-open" onClick={() => setCurrent(f.id)}><span>📁</span><b>{f.name}</b><span>›</span></button>
            <div className="row theory-file-actions">
              <Btn onClick={() => { const name = window.prompt("Новое название папки", f.name)?.trim(); if (name && name !== f.name) void act.run(async () => { const { error } = await supabase.from("theory_folders").update({ name }).eq("id", f.id); if (error) throw error; s.reload(); }); }}>Переименовать</Btn>
              <label>Переместить<select aria-label={`Переместить папку ${f.name}`} value={f.parent_id ?? ""} onChange={(e) => { const parent_id = e.target.value || null; void act.run(async () => { const { error } = await supabase.from("theory_folders").update({ parent_id }).eq("id", f.id); if (error) throw error; s.reload(); }); }}>
                <option value="">Корень</option>{folders.filter((x) => x.id !== f.id && !isDescendant(x.id)).map((x) => <option key={x.id} value={x.id}>{folderPath(x.id)}</option>)}
              </select></label>
              <Btn onClick={() => void deleteFolder(f, hasChildren, hasFiles)}>Удалить пустую папку</Btn>
            </div>
          </div>;
        })}
        {currentFiles.map((f) => <div className="card theory-file" key={f.id}>
          <span className="theory-file-icon">{f.mime_type === "application/pdf" ? "📕" : f.mime_type.startsWith("image/") ? "🖼️" : "📄"}</span>
          <div className="theory-file-copy"><b>{f.title}</b><span className="muted">{f.file_name} · {formatSize(f.size_bytes)}{needle ? ` · ${folderPath(f.folder_id)}` : ""}</span></div>
          <div className="row theory-file-actions">
            <Btn onClick={() => { const title = window.prompt("Новое название материала", f.title)?.trim(); if (title && title !== f.title) void act.run(async () => { const { error } = await supabase.from("theory_files").update({ title }).eq("id", f.id); if (error) throw error; s.reload(); }); }}>Переименовать</Btn>
            <select aria-label={`Переместить ${f.title}`} value={f.folder_id} onChange={(e) => { const folder = e.target.value; if (folder && folder !== f.folder_id) void act.run(async () => { const { error } = await supabase.from("theory_files").update({ folder_id: folder }).eq("id", f.id); if (error) throw error; s.reload(); }); }}>
              {folders.map((folder) => <option key={folder.id} value={folder.id}>{folderPath(folder.id)}</option>)}
            </select>
            <Btn onClick={() => void deleteFile(f)}>Удалить</Btn>
          </div>
        </div>)}
        {embeddedLesson && <GradeFiveFolderContent folderName={currentFolderName} />}
        {!currentFiles.length && (needle || !children.length) && !embeddedLesson && <Empty>{needle ? "По вашему запросу ничего не найдено." : current ? "В этой папке пока нет материалов. Можно создать вложенную папку или загрузить файл." : "Пока нет папок. Создайте первую папку в разделе «Теория»."}</Empty>}
        {current && <>
          <h2>Доступ учеников</h2>
          <p className="muted">Разрешение на эту папку открывает все вложенные папки и материалы, включая добавленные позже.</p>
          {students.length === 0 ? <Empty>Нет активных учеников.</Empty> : students.map((student) => {
            const direct = access.some((a) => a.student_id === student.id && a.folder_id === current);
            const inherited = parentGrant(student.id);
            return <div className="card theory-access-row" key={student.id}>
              <div><b>{student.last_name} {student.first_name}</b><span className="muted">{student.grade} класс</span>
                {direct && <span className="tag green">Прямой доступ</span>}
                {!direct && inherited && <span className="tag green">Доступ через «{inherited.name}»</span>}
                {!direct && !inherited && <span className="tag grey">Нет доступа</span>}
              </div>
              {direct ? <Btn onClick={() => void changeAccess(student.id, current, false)} disabled={act.busy}>Отозвать</Btn>
                : inherited ? <span className="muted">Управляется в родительской папке</span>
                  : <Btn primary onClick={() => void changeAccess(student.id, current, true)} disabled={act.busy}>Выдать доступ</Btn>}
            </div>;
          })}
        </>}
      </>;
    })()}
    {dialog === "folder" && <Modal title="Новая папка теории" onClose={() => setDialog(null)}>
      <form onSubmit={(e) => void createFolder(e)}>
        <label>Название папки<input value={folderName} onChange={(e) => setFolderName(e.target.value)} maxLength={100} required autoFocus /></label>
        <Btn primary type="submit" disabled={act.busy || !folderName.trim()}>{act.busy ? "Создаю…" : "Создать папку"}</Btn>
      </form>
    </Modal>}
  </>;
}
