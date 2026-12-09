import { useTheme } from "../../app/ThemeContext";
import { ChangeEvent, useState } from "react";
import { useAuth } from "../../app/AuthContext";
import { Btn, ErrorBox } from "../../components/ui";
import { rpc } from "../../lib/api";
import { useAction } from "../../lib/hooks";
import { ANON_KEY, SUPABASE_URL, supabase } from "../../lib/supabase";

type Summary = { created_at: string; format_version: number; tables: Record<string, number>; files: number };
const ERR: Record<string, string> = { corrupt_archive: "Файл повреждён или это не ZIP-архив", no_manifest: "В архиве нет manifest.json", wrong_format: "Это не резервная копия KIRYL_MATH", unsupported_version: "Копия создана более новой версией приложения",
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
  const zones = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("timeZone") ?? [tz];

  async function backup() {
    await act.run(async () => {
      const r = await call("backup-export", { method: "POST" });
      const blob = await r.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob); a.download = r.headers.get("x-backup-name") ?? "kiryl-math-backup.zip"; document.body.appendChild(a); a.click(); a.remove();
      setMsg("Копия создана и скачана. Сохраните файл в надёжном месте (если загрузка не началась в Telegram — откройте приложение в браузере).");
    });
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
        <span>Копия включает учеников, расписание, оплаты, библиотеку и версии тестов, назначения, результаты и файлы хранилища. Секреты в неё не попадают.</span>
        <Btn primary disabled={act.busy} onClick={() => void backup()}>{act.busy ? "Подождите…" : "Создать резервную копию"}</Btn>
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
