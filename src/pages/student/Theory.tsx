import { useState } from "react";
import { Btn, Empty, ErrorBox } from "../../components/ui";
import { q } from "../../lib/api";
import { useAction, useAsync } from "../../lib/hooks";
import { supabase } from "../../lib/supabase";
import GradeFiveCourse, { GradeFiveFolderContent, getGradeFiveLessonForFolder } from "./GradeFiveCourse";

type Folder = { id: string; parent_id: string | null; name: string };
type TheoryFile = { id: string; folder_id: string; title: string; file_name: string; mime_type: string; size_bytes: number; storage_path: string; created_at: string };
const formatSize = (n: number) => n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} КБ` : `${(n / 1024 / 1024).toFixed(1)} МБ`;

export default function StudentTheory() {
  const [current, setCurrent] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const act = useAction();
  const s = useAsync(async () => {
    const [folders, files] = await Promise.all([
      q<Folder[]>(supabase.from("theory_folders").select("id,parent_id,name").order("name")),
      q<TheoryFile[]>(supabase.from("theory_files").select("id,folder_id,title,file_name,mime_type,size_bytes,storage_path,created_at").order("created_at", { ascending: false })),
    ]);
    return { folders, files };
  }, []);

  async function openFile(file: TheoryFile) {
    await act.run(async () => {
      const { data, error } = await supabase.storage.from("materials").createSignedUrl(file.storage_path, 60);
      if (error || !data?.signedUrl) throw error ?? new Error("Не удалось открыть материал");
      const webApp = (window as unknown as { Telegram?: { WebApp?: { openLink?: (url: string) => void } } }).Telegram?.WebApp;
      if (webApp?.openLink) webApp.openLink(data.signedUrl);
      else window.location.href = data.signedUrl;
    });
  }

  return <>
    <h1>Теория</h1>
    <GradeFiveCourse />
    <p className="muted">Здесь находятся учебные материалы, к которым преподаватель открыл тебе доступ.</p>
    {s.loading && !s.data ? <p className="muted">Загрузка…</p> : s.error ? <ErrorBox msg={s.error} /> : s.data && (() => {
      const { folders, files } = s.data;
      const map = new Map(folders.map((f) => [f.id, f]));
      const chain: Folder[] = []; let node = current ? map.get(current) : undefined;
      while (node) { chain.unshift(node); node = node.parent_id ? map.get(node.parent_id) : undefined; }
      const children = folders.filter((f) => f.parent_id === current).sort((a, b) => a.name.localeCompare(b.name, "ru"));
      const currentFiles = files.filter((f) => f.folder_id === current);
      const currentFolderName = current ? map.get(current)?.name ?? "" : "";
      const embeddedLesson = current ? getGradeFiveLessonForFolder(currentFolderName) : undefined;
      const normalizedSearch = search.trim().toLocaleLowerCase("ru");
      const searchResults = normalizedSearch ? files.filter((f) => `${f.title} ${f.file_name}`.toLocaleLowerCase("ru").includes(normalizedSearch)) : [];
      const folderPath = (folderId: string) => { const parts: string[] = []; let f = map.get(folderId); while (f) { parts.unshift(f.name); f = f.parent_id ? map.get(f.parent_id) : undefined; } return parts.join(" / "); };
      return <>
        <label className="theory-search">Поиск по доступным материалам<input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Название или имя файла" /></label>
        {normalizedSearch ? <div className="theory-search-results">{searchResults.map((file) => <div className="card theory-file" key={file.id}>
          <span className="theory-file-icon">{file.mime_type === "application/pdf" ? "📕" : file.mime_type.startsWith("image/") ? "🖼️" : "📄"}</span>
          <div className="theory-file-copy"><b>{file.title}</b><span className="muted">{folderPath(file.folder_id)} · {file.file_name}</span></div>
          <Btn primary onClick={() => void openFile(file)} disabled={act.busy}>Открыть</Btn>
        </div>)}{!searchResults.length && <Empty>По запросу ничего не найдено.</Empty>}</div> : <><div className="theory-breadcrumb">
          <button onClick={() => setCurrent(null)}>Теория</button>
          {chain.map((f) => <span key={f.id}> / <button onClick={() => setCurrent(f.id)}>{f.name}</button></span>)}
        </div>
        {children.map((folder) => <button className="card theory-folder theory-folder-open" key={folder.id} onClick={() => setCurrent(folder.id)}>
          <span>📁</span><b>{folder.name}</b><span>›</span>
        </button>)}
        {embeddedLesson && <GradeFiveFolderContent folderName={currentFolderName}/>}
        {currentFiles.map((file) => <div className="card theory-file" key={file.id}>
          <span className="theory-file-icon">{file.mime_type === "application/pdf" ? "📕" : file.mime_type.startsWith("image/") ? "🖼️" : "📄"}</span>
          <div className="theory-file-copy"><b>{file.title}</b><span className="muted">{file.file_name} · {formatSize(file.size_bytes)}</span></div>
          <Btn primary onClick={() => void openFile(file)} disabled={act.busy}>Открыть</Btn>
        </div>)}
        {!children.length && !currentFiles.length && !embeddedLesson && <Empty>{current ? "В этой категории пока нет материалов." : "Пока нет доступных материалов. Когда преподаватель откроет доступ, папки появятся здесь."}</Empty>}
        </>}</>;
    })()}
    <ErrorBox msg={act.error} />
  </>;
}
