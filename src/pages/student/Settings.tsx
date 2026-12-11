import { FormEvent } from "react";
import { useTheme } from "../../app/ThemeContext";
import { Async, Btn, ErrorBox } from "../../components/ui";
import { q, rpc } from "../../lib/api";
import { useAction, useAsync } from "../../lib/hooks";
import { supabase } from "../../lib/supabase";

type Prefs = { lesson_reminder: boolean; new_test: boolean; new_theory: boolean | null };
export default function StudentSettings() {
  const act = useAction();
  const { theme, setTheme } = useTheme();
  const s = useAsync(async () => ({
    me: await q<{ first_name: string; last_name: string; grade: number }>(supabase.from("students").select("first_name,last_name,grade").single()),
    prefs: (await q<Prefs[]>(supabase.from("notification_preferences").select("lesson_reminder,new_test,new_theory"))) [0] ?? { lesson_reminder: true, new_test: true, new_theory: true },
  }), []);
  const toggle = (kind: keyof Prefs, value: boolean) => void act.run(async () => { await rpc("set_notification_pref", { p_kind: kind, p_value: value }); s.reload(); });
  async function saveProfile(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const f = new FormData(e.currentTarget);
    await act.run(async () => { await rpc("update_my_student_profile", { p_first: String(f.get("first")), p_last: String(f.get("last")) }); s.reload(); });
  }
  return (
    <>
      <h1>Настройки</h1>
      <Async s={s}>{({ me, prefs }) => (
        <>
          <h2>Мой профиль</h2>
          <form className="card" onSubmit={(e) => void saveProfile(e)}>
            <label>Имя<input name="first" defaultValue={me.first_name} maxLength={80} required /></label>
            <label>Фамилия<input name="last" defaultValue={me.last_name ?? ""} maxLength={80} /></label>
            <span className="muted">Класс: {me.grade}. Чтобы изменить класс или Telegram ID, обратись к преподавателю.</span>
            <Btn primary type="submit" disabled={act.busy}>Сохранить профиль</Btn>
          </form>
          <h2>Внешний вид</h2>
          <div className="card"><span className="muted">Оформление приложения на этом устройстве.</span><div className="seg"><button className={`btn ${theme === "light" ? "on" : ""}`} onClick={() => setTheme("light")}>Светлая</button><button className={`btn ${theme === "dark" ? "on" : ""}`} onClick={() => setTheme("dark")}>Тёмная</button></div></div>
          <h2>Уведомления в Telegram</h2>
          <div className="card">
            <label className="inline"><input type="checkbox" checked={prefs.lesson_reminder} disabled={act.busy} onChange={(e) => toggle("lesson_reminder", e.target.checked)} /> Напоминать о занятии за час</label>
            <label className="inline"><input type="checkbox" checked={prefs.new_test} disabled={act.busy} onChange={(e) => toggle("new_test", e.target.checked)} /> Сообщать о новых заданиях</label>
            <label className="inline"><input type="checkbox" checked={prefs.new_theory ?? true} disabled={act.busy} onChange={(e) => toggle("new_theory", e.target.checked)} /> Сообщать о новых материалах теории</label>
            <span className="muted">Чтобы получать сообщения, нужно один раз запустить бота (нажать «Старт»).</span>
          </div>
          <ErrorBox msg={act.error} />
        </>
      )}</Async>
    </>
  );
}
