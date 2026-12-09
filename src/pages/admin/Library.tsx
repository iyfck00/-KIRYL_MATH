import { ChangeEvent, FormEvent, useState } from "react";
import { useAuth } from "../../app/AuthContext";
import { Async, Btn, Empty, ErrorBox, Modal } from "../../components/ui";
import { splitForImport, validateTest } from "../../domain/testFormat";
import { zonedToUtc } from "../../domain/time";
import { q, rpc } from "../../lib/api";
import { useAction, useAsync } from "../../lib/hooks";
import { supabase } from "../../lib/supabase";

type Folder = { id: string; parent_id: string | null; name: string };
type Test = { id: string; title: string; grade: number | null; topic: string | null; questions_count: number; created_at: string; folder_id: string | null; current_version: number };
type Dlg = { t: "newFolder" | "renameFolder" | "moveFolder" | "moveTest" | "renameTest" | "assign" | "import"; id?: string } | null;

export default function Library() {
  const { tz } = useAuth();
  const [cur, setCur] = useState<string | null>(null);
  const [dlg, setDlg] = useState<Dlg>(null);
  const [info, setInfo] = useState<string | null>(null);
  const act = useAction();
  const s = useAsync(async () => {
    const [folders, tests, students] = await Promise.all([
      q<Folder[]>(supabase.from("library_folders").select("id,parent_id,name")),
      q<Test[]>(supabase.from("tests").select("id,title,grade,topic,questions_count,created_at,folder_id,current_version").is("deleted_at", null).order("title")),
      q<{ id: string; first_name: string; last_name: string }[]>(supabase.from("students").select("id,first_name,last_name").eq("active", true).order("last_name")),
    ]);
    return { folders, tests, students };
  }, []);
  const done = () => { setDlg(null); s.reload(); };

  return (
    <Async s={s}>{({ folders, tests, students }) => {
      const byId = new Map(folders.map((f) => [f.id, f]));
      const path = (id: string | null): Folder[] => { const out: Folder[] = []; let x = id ? byId.get(id) : undefined; while (x) { out.unshift(x); x = x.parent_id ? byId.get(x.parent_id) : undefined; } return out; };
      const label = (id: string) => path(id).map((f) => f.name).join(" / ");
      const sortFolders = (items: Folder[]) => [...items].sort((a, b) => { const an = Number.parseInt(a.name, 10); const bn = Number.parseInt(b.name, 10); if (Number.isFinite(an) && Number.isFinite(bn)) return an - bn; return a.name.localeCompare(b.name, "ru"); });
      const sub = sortFolders(folders.filter((f) => f.parent_id === cur));
      const here = tests.filter((t) => t.folder_id === cur);
      const FolderSelect = ({ name, exclude }: { name: string; exclude?: string }) => (
        <label>Куда<select name={name}><option value="">Корень библиотеки</option>{sortFolders(folders.filter((f) => f.id !== exclude)).map((f) => <option key={f.id} value={f.id}>{label(f.id)}</option>)}</select></label>
      );
      async function submit(e: FormEvent<HTMLFormElement>) {
        e.preventDefault();
        const f = new FormData(e.currentTarget); const id = dlg!.id;
        const ok = await act.run(async () => {
          switch (dlg!.t) {
            case "newFolder": await rpc("folder_create", { p_parent: cur, p_name: String(f.get("name")) }); break;
            case "renameFolder": await rpc("folder_rename", { p_id: id, p_name: String(f.get("name")) }); break;
            case "moveFolder": await rpc("folder_move", { p_id: id, p_parent: String(f.get("to")) || null }); break;
            case "moveTest": await rpc("test_move", { p_test: id, p_folder: String(f.get("to")) || null }); break;
            case "renameTest": await rpc("test_rename", { p_test: id, p_title: String(f.get("name")) }); break;
            case "assign": {
              const [d, t] = String(f.get("due")).split("T");
              await rpc("assign_test", { p_test: id, p_student: String(f.get("student")), p_due: zonedToUtc(d, t, tz).toISOString() });
              break;
            }
          }
        });
        if (ok) done();
      }
      async function onFile(e: ChangeEvent<HTMLInputElement>) {
        const file = e.target.files?.[0]; e.target.value = "";
        if (!file) return;
        await act.run(async () => {
          let def: unknown;
          try { def = JSON.parse(await file.text()); } catch { throw new Error("Файл не является корректным JSON. Загружайте файлы из папки tests-json."); }
          const errs = validateTest(def);
          if (errs.length) throw new Error("Ошибки в тесте: " + errs.join("; "));
          const { meta, questions, keys } = splitForImport(def as Parameters<typeof splitForImport>[0]);
          const r = await rpc<{ version: number; new_version: boolean }>("import_test", { p_key: (def as { sourceKey: string }).sourceKey, p_meta: meta, p_questions: questions, p_keys: keys, p_folder: cur });
          setInfo(r.new_version ? `Тест обновлён: создана версия ${r.version}. Прежние назначения остались на старой версии.` : r.version === 1 ? "Тест импортирован." : "Этот тест уже есть в библиотеке без изменений.");
          s.reload();
        });
      }
      const tt = tests.find((t) => t.id === dlg?.id);
      return (
        <>
          <h1>Библиотека</h1>
          <div className="row">
            <Btn onClick={() => setDlg({ t: "newFolder" })}>+ Папка</Btn>
            <label className="btn primary" style={{ display: "inline-flex", alignItems: "center", margin: 0, color: "#fff" }}>Импортировать тест<input type="file" accept=".json,application/json" hidden onChange={(e) => void onFile(e)} /></label>
          </div>
          <ErrorBox msg={act.error} />{info && <p className="muted">{info}</p>}
          <p className="muted" style={{ margin: "8px 0" }}><a href="#/library" onClick={(e) => { e.preventDefault(); setCur(null); }}>Библиотека</a>{path(cur).map((f) => <span key={f.id}> / <a href="#/library" onClick={(e) => { e.preventDefault(); setCur(f.id); }}>{f.name}</a></span>)}</p>
          {sub.map((f) => (
            <div className="card" key={f.id}><div className="row between"><b role="button" tabIndex={0} style={{ cursor: "pointer" }} onClick={() => setCur(f.id)}>📁 {f.name}</b></div>
              <div className="row"><Btn onClick={() => setDlg({ t: "renameFolder", id: f.id })}>Переименовать</Btn><Btn onClick={() => setDlg({ t: "moveFolder", id: f.id })}>Переместить</Btn>
                <Btn disabled={act.busy} onClick={() => { if (window.confirm(`Удалить папку «${f.name}»? Удалить можно только пустую папку.`)) void act.run(async () => { await rpc("folder_delete", { p_id: f.id }); s.reload(); }); }}>Удалить</Btn></div></div>
          ))}
          {here.length === 0 && sub.length === 0 && <Empty>В этой папке пока пусто. Импортируйте тест или создайте вложенную папку.</Empty>}
          {here.map((t) => (
            <div className="card" key={t.id}><b>{t.title}</b>
              <span className="muted">{t.grade ? `${t.grade} класс · ` : ""}{t.topic ?? "без темы"} · вопросов: {t.questions_count} · версия {t.current_version} · добавлен {new Date(t.created_at).toLocaleDateString("ru-RU", { timeZone: tz })}</span>
              <div className="row"><Btn primary onClick={() => setDlg({ t: "assign", id: t.id })}>Выдать ученику</Btn><Btn onClick={() => setDlg({ t: "moveTest", id: t.id })}>Переместить</Btn><Btn onClick={() => setDlg({ t: "renameTest", id: t.id })}>Переименовать</Btn>
                <Btn disabled={act.busy} onClick={() => { if (window.confirm(`Удалить «${t.title}» из библиотеки? История и результаты сохранятся.`)) void act.run(async () => { await rpc("test_delete", { p_test: t.id }); s.reload(); }); }}>Удалить из библиотеки</Btn></div></div>
          ))}
          {dlg && dlg.t !== "import" && (
            <Modal title={{ newFolder: "Новая папка", renameFolder: "Переименовать папку", moveFolder: "Переместить папку", moveTest: "Переместить тест", renameTest: "Переименовать тест", assign: `Выдать: ${tt?.title ?? ""}` }[dlg.t]} onClose={() => setDlg(null)}>
              <form onSubmit={submit}>
                {(dlg.t === "newFolder" || dlg.t === "renameFolder" || dlg.t === "renameTest") && <label>Название<input name="name" required defaultValue={dlg.t === "renameFolder" ? byId.get(dlg.id!)?.name : dlg.t === "renameTest" ? tt?.title : ""} /></label>}
                {dlg.t === "moveFolder" && <FolderSelect name="to" exclude={dlg.id} />}
                {dlg.t === "moveTest" && <FolderSelect name="to" />}
                {dlg.t === "assign" && (students.length === 0 ? <Empty>Сначала добавьте ученика.</Empty> : <>
                  <label>Ученик<select name="student" required>{students.map((x) => <option key={x.id} value={x.id}>{x.last_name} {x.first_name}</option>)}</select></label>
                  <label>Дедлайн (время {tz})<input name="due" type="datetime-local" required /></label></>)}
                <ErrorBox msg={act.error} />
                <Btn primary type="submit" disabled={act.busy}>{act.busy ? "Сохраняю…" : "Готово"}</Btn>
              </form>
            </Modal>
          )}
        </>
      );
    }}</Async>
  );
}
