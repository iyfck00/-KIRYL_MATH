import { useTheme } from "../../app/ThemeContext";
import { ChangeEvent, useEffect, useState } from "react";
import { useAuth } from "../../app/AuthContext";
import { Btn, ErrorBox } from "../../components/ui";
import { rpc } from "../../lib/api";
import { useAction } from "../../lib/hooks";
import { ANON_KEY, SUPABASE_URL, supabase } from "../../lib/supabase";

type Summary = { created_at: string; format_version: number; tables: Record<string, number>; files: number };
const ERR: Record<string, string> = { backup_archive_too_large: "Архив превышает лимит 50 МБ. Уменьшите объём файлов в хранилище и повторите попытку",
  backup_record_failed: "Архив подготовлен, но не удалось записать его в журнал резервных копий",
  backup_audit_failed: "Не удалось записать операцию резервного копирования в журнал аудита",
  corrupt_archive: "Файл повреждён или это не ZIP-архив", no_manifest: "В архиве нет manifest.json", wrong_format: "Это не резервная копия KIRYL_MATH", unsupported_version: "Копия создана более новой версией приложения",
  confirmation_required: "Нужно подтверждение", snapshot_failed: "Не удалось сохранить снимок текущих данных — восстановление отменено", restore_failed: "Не удалось восстановить данные; текущие данные не изменены", forbidden: "Недостаточно прав", unauthorized: "Войдите заново" };
const errText = (code: string) => ERR[code] ?? (code.startsWith("checksum_mismatch") || code.startsWith("bad_table") || code.startsWith("bad_file") || code.startsWith("missing_table") ? `Копия повреждена (${code})` : "Ошибка сервера. Попробуйте позже");

async function call(path: string, init: RequestInit) {
  const { data } = await supabase.auth.getSession();
  const r = await fetch(`${SUPABASE_URL}/functions/v1/${path}`, { ...init, headers: { ...(init.headers ?? {}), apikey: ANON_KEY, Authorization: `Bearer ${data.session?.access_token ?? ""}` } });
  if (!r.ok) throw new Error(errText((await r.json().catch(() => ({}))).error ?? ""));
  return r;
}

export default function Settings() {
  const { tz, setTz } = useAuth();
  const act = useAction();
  const { theme, setTheme } = useTheme();
  const [zone, setZone] = useState(tz);
  const [file, setFile] = useState<{ bytes: ArrayBuffer; name: string } | null>(null);
  const [sum, setSum] = useState<Summary | null>(null);
  const [agree, setAgree] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [downloadName, setDownloadName] = useState("kiryl-math-backup.zip");
  const [teacherName, setTeacherName] = useState("Преподаватель");
  const [profileLoading, setProfileLoading] = useState(true);
  useEffect(() => {
    let live = true;
    void supabase.from("app_settings").select("teacher_name").eq("id", 1).single().then(({ data }) => {
      if (live) { setTeacherName(data?.teacher_name || "Преподаватель"); setProfileLoading(false); }
    });
    return () => { live = false; };
  }, []);

  const zones = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("timeZone") ?? [tz];

  async function backup() {
    setMsg(null);
    setDownloadUrl(null);
    await act.run(async () => {
      const r = await call("backup-export", { method: "POST" });
      const result = await r.json() as { downloadUrl?: string; name?: string };
      if (!result.downloadUrl) throw new Error("Сервер не вернул ссылку для скачивания");
      setDownloadUrl(result.downloadUrl);
      setDownloadName(result.name ?? "kiryl-math-backup.zip");
      setMsg("Резервная копия подготовлена. Нажмите «Скачать резервную копию». Ссылка действует 10 минут.");
    });
  }
  function downloadBackup() {
    if (!downloadUrl) return;
    const webApp = (window as unknown as { Telegram?: { WebApp?: { openLink?: (url: string) => void } } }).Telegram?.WebApp;
    if (webApp?.openLink) {
      webApp.openLink(downloadUrl);
    } else {
      window.open(downloadUrl, "_blank", "noopener,noreferrer");
    }
  }
  async function pick(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f) return;
    setSum(null); setAgree(false); setMsg(null);
    await act.run(async () => {
      const bytes = await f.arrayBuffer();
      const r = await call("backup-restore?mode=verify", { method: "POST", body: bytes });
      setFile({ bytes, name: f.name }); setSum((await r.json()).summary);
    });
  }
  async function restore() {
    if (!file || !agree) return;
    await act.run(async () => {
      const r = await call("backup-restore?mode=restore", { method: "POST", body: file.bytes, headers: { "x-confirm": "RESTORE" } });
      const j = await r.json();
      setMsg(`Данные восстановлены. Снимок прежнего состояния сохранён: ${j.snapshot}. Перезапустите приложение.`); setSum(null); setFile(null); setAgree(false);
    });
  }
  return (
    <>
      <h1>Настройки</h1>
      <h2>Профиль преподавателя</h2>
      <div className="card">
        <label>Имя для приветствия в кабинете<input value={teacherName} onChange={(e) => setTeacherName(e.target.value)} maxLength={80} /></label>
        <Btn disabled={act.busy || profileLoading || teacherName.trim().length < 2} onClick={() => void act.run(() => rpc("save_teacher_name", { p_name: teacherName }))}>Сохранить имя</Btn>
      </div>
      <h2>Внешний вид</h2>
      <div className="card">
        <span className="muted">Выбери оформление приложения на этом устройстве.</span>
        <div className="seg"><Btn primary={theme === "light"} onClick={() => setTheme("light")}>Светлая тема</Btn><Btn primary={theme === "dark"} onClick={() => setTheme("dark")}>Тёмная тема</Btn></div>
      </div>
      <h2>Часовой пояс</h2>
      <div className="card">
        <select value={zone} onChange={(e) => setZone(e.target.value)} aria-label="Часовой пояс">{zones.map((z) => <option key={z}>{z}</option>)}</select>
        <Btn disabled={act.busy || zone === tz} onClick={() => void act.run(async () => { await rpc("save_settings", { p_tz: zone }); setTz(zone); })}>Сохранить</Btn>
        <span className="muted">Влияет на показ времени, повторяющиеся занятия и дедлайны.</span>
      </div>
      <h2>Резервное копирование</h2>
      <div className="card">
        <span>Копия включает учеников, расписание, оплаты, библиотеку, теорию, назначения и результаты тестов, а также файлы хранилища. Секреты в неё не попадают.</span>
        <Btn primary disabled={act.busy} onClick={() => void backup()}>{act.busy ? "Подождите…" : "Создать резервную копию"}</Btn>
        {downloadUrl && (
          <Btn primary onClick={downloadBackup}>
            Скачать резервную копию
          </Btn>
        )}
      </div>
      <div className="card">
        <b>Восстановить из копии</b>
        <label className="btn" style={{ margin: 0 }}>Выбрать файл копии (.zip)<input type="file" accept=".zip,application/zip" hidden onChange={(e) => void pick(e)} /></label>
        {sum && (
          <>
            <span>Копия от {new Date(sum.created_at).toLocaleString("ru-RU", { timeZone: tz })}: учеников {sum.tables.students}, занятий {sum.tables.lessons}, тестов {sum.tables.tests}, назначений {sum.tables.test_assignments}, файлов {sum.files}. Файл проверен — повреждений нет.</span>
            <span className="err">Внимание: все текущие данные будут заменены данными из копии. Перед этим автоматически сохранится снимок текущего состояния.</span>
            <label className="inline"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> Я понимаю и хочу заменить текущие данные</label>
            <Btn primary disabled={!agree || act.busy} onClick={() => void restore()}>Восстановить данные</Btn>
          </>
        )}
      </div>
      <ErrorBox msg={act.error} />{msg && <p>{msg}</p>}
    </>
  );
}
