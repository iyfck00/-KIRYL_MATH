import { FormEvent, useState } from "react";
import { useAuth } from "../../app/AuthContext";
import { Async, Btn, Empty, ErrorBox, Modal, Tag } from "../../components/ui";
import { Action, allowedActions, lessonLabel } from "../../domain/lessonState";
import { addDays, fmtDayLong, fmtTimeRange, localDate, monthStart, nextMonthStart, weekdayMon0, weekStart, zonedToUtc } from "../../domain/time";
import { one, q, rpc } from "../../lib/api";
import { useAction, useAsync } from "../../lib/hooks";
import { supabase } from "../../lib/supabase";

type Mode = "day" | "week" | "month";
type L = { id: string; starts_at: string; ends_at: string; status: "scheduled" | "cancelled"; conducted_at: string | null; series_id: string | null;
  students: { first_name: string; last_name: string } | { first_name: string; last_name: string }[] | null; lesson_finance: { paid_at: string | null } | { paid_at: string | null }[] | null };
const ACTION_LABEL: Record<Action, string> = { conduct: "Провести", conduct_pay: "Провести и оплатить", pay: "Оплачено", unpay: "Снять оплату", unconduct: "Вернуть в запланированные", cancel: "Отменить занятие" };

function LessonCard({ l, tz, onChange }: { l: L; tz: string; onChange: () => void }) {
  const act = useAction();
  const [moveOpen, setMoveOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const moveDate = localDate(l.starts_at, tz);
  const moveStart = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(l.starts_at));
  const moveEnd = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(l.ends_at));
  const lb = lessonLabel({ status: l.status, conducted: !!l.conducted_at, paid: !!one(l.lesson_finance)?.paid_at });
  const st = one(l.students);
  const view = { status: l.status, conducted: !!l.conducted_at, paid: !!one(l.lesson_finance)?.paid_at };
  const run = (fn: () => Promise<unknown>) => void act.run(async () => { await fn(); onChange(); });
  return (
    <div className="card">
      <div className="row between"><b>{fmtTimeRange(l.starts_at, l.ends_at, tz)}</b><span>{st?.last_name} {st?.first_name}</span></div>
      <div><Tag tone={lb.tone}>{lb.text}</Tag></div>
      <div className="row">
        {allowedActions(view).map((a) => <Btn key={a} disabled={act.busy} onClick={() => {
          const message = a === "conduct" ? "Отметить занятие как проведённое?" :
            a === "conduct_pay" ? "Отметить занятие как проведённое и оплаченное?" :
            a === "unconduct" ? "Вернуть занятие в запланированные? Отметка о проведении будет снята." :
            a === "unpay" ? "Снять отметку об оплате?" : null;
          if (message && !window.confirm(message)) return;
          run(() => rpc("set_lesson_state", { p_lesson: l.id, p_action: a }));
        }}>{ACTION_LABEL[a]}</Btn>)}
        {view.status === "scheduled" && !view.conducted && <Btn disabled={act.busy} onClick={() => setMoveOpen(true)}>Перенести</Btn>}
        {l.series_id && view.status === "scheduled" && !view.conducted && <Btn disabled={act.busy} onClick={() => { if (window.confirm("Отменить эту серию и все будущие занятия?")) run(() => rpc("cancel_series", { p_series: l.series_id })); }}>Отменить серию</Btn>}
        {view.status === "cancelled" && <Btn disabled={act.busy} onClick={() => { setDeleteConfirmation(""); setDeleteOpen(true); }}>Удалить отменённое занятие</Btn>}
      </div>
      <ErrorBox msg={act.error} />
      {deleteOpen && <Modal title="Полное удаление занятия" onClose={() => setDeleteOpen(false)}>
        <p className="err">Запись занятия и связанная финансовая строка будут удалены навсегда. Действие необратимо.</p>
        <p>Для подтверждения введи слово <b>УДАЛИТЬ</b>.</p>
        <label>Подтверждение<input value={deleteConfirmation} onChange={(e) => setDeleteConfirmation(e.target.value)} autoComplete="off" /></label>
        <ErrorBox msg={act.error} />
        <Btn primary disabled={act.busy || deleteConfirmation.trim() !== "УДАЛИТЬ"} onClick={() => void act.run(async () => { await rpc("delete_cancelled_lesson", { p_lesson: l.id, p_confirmation: deleteConfirmation.trim() }); setDeleteOpen(false); onChange(); })}>{act.busy ? "Удаляю…" : "Удалить навсегда"}</Btn>
      </Modal>}
      {moveOpen && <Modal title="Перенести занятие" onClose={() => setMoveOpen(false)}>
        <form onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); const d = String(f.get("date")); const a = String(f.get("start")); const b = String(f.get("end")); void act.run(async () => { await rpc("move_lesson", { p_lesson: l.id, p_date: d, p_start: a, p_end: b }); setMoveOpen(false); onChange(); }); }}>
          <label>Новая дата<input name="date" type="date" defaultValue={moveDate} required /></label>
          <div className="row"><label className="grow">Начало<input name="start" type="time" defaultValue={moveStart} required /></label><label className="grow">Окончание<input name="end" type="time" defaultValue={moveEnd} required /></label></div>
          <span className="muted">Время указывается в часовом поясе {tz}. Переносится только это занятие, регулярная серия не меняется.</span>
          <ErrorBox msg={act.error} /><Btn primary type="submit" disabled={act.busy}>Сохранить перенос</Btn>
        </form>
      </Modal>}
    </div>
  );
}

function NewLesson({ date, onDone }: { date: string; onDone: () => void }) {
  const { tz } = useAuth();
  const act = useAction();
  const [weekly, setWeekly] = useState(false);
  const studs = useAsync(() => q<{ id: string; first_name: string; last_name: string }[]>(supabase.from("students").select("id,first_name,last_name").eq("active", true).order("last_name")), []);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (await act.run(() => rpc("create_lessons", { p_student: String(f.get("student")), p_date: String(f.get("date")), p_start: String(f.get("start")), p_end: String(f.get("end")), p_weeks: weekly ? Number(f.get("weeks")) : 1 }))) onDone();
  }
  return (
    <form onSubmit={submit}>
      <Async s={studs}>{(list) => list.length === 0 ? <Empty>Сначала добавьте ученика.</Empty> : (
        <label>Ученик<select name="student" required>{list.map((s) => <option key={s.id} value={s.id}>{s.last_name} {s.first_name}</option>)}</select></label>
      )}</Async>
      <label>Дата<input name="date" type="date" defaultValue={date} required /></label>
      <div className="row"><label className="grow">Начало<input name="start" type="time" required /></label><label className="grow">Окончание<input name="end" type="time" required /></label></div>
      <label className="inline"><input type="checkbox" checked={weekly} onChange={(e) => setWeekly(e.target.checked)} /> Повторять каждую неделю</label>
      {weekly && <label>Сколько недель (2–52)<input name="weeks" type="number" min={2} max={52} defaultValue={12} /></label>}
      <span className="muted">Часовой пояс: {tz}</span>
      <ErrorBox msg={act.error} />
      <Btn primary type="submit" disabled={act.busy}>{act.busy ? "Создаю…" : "Создать"}</Btn>
    </form>
  );
}

export default function Schedule() {
  const { tz } = useAuth();
  const today = localDate(new Date(), tz);
  const [mode, setMode] = useState<Mode>("day");
  const [date, setDate] = useState(today);
  const [open, setOpen] = useState(false);
  const from = mode === "day" ? date : mode === "week" ? weekStart(date) : monthStart(date);
  const to = mode === "day" ? addDays(date, 1) : mode === "week" ? addDays(from, 7) : nextMonthStart(date);
  const s = useAsync(() => q<L[]>(supabase.from("lessons").select("id,starts_at,ends_at,status,conducted_at,series_id,students(first_name,last_name),lesson_finance(paid_at)")
    .gte("starts_at", zonedToUtc(from, "00:00", tz).toISOString()).lt("starts_at", zonedToUtc(to, "00:00", tz).toISOString()).order("starts_at")), [from, to, tz]);
  const step = (dir: 1 | -1) => setDate(mode === "day" ? addDays(date, dir) : mode === "week" ? addDays(date, 7 * dir) : dir === 1 ? nextMonthStart(date) : monthStart(addDays(monthStart(date), -1)));
  const byDay = (list: L[]) => { const m = new Map<string, L[]>(); for (const l of list) { const d = localDate(l.starts_at, tz); m.set(d, [...(m.get(d) ?? []), l]); } return m; };
  const title = mode === "month" ? new Date(`${from}T12:00:00Z`).toLocaleDateString("ru-RU", { month: "long", year: "numeric", timeZone: "UTC" }) : mode === "week" ? `${fmtDayLong(from)} — ${fmtDayLong(addDays(from, 6))}` : fmtDayLong(date);
  return (
    <>
      <h1>Расписание</h1>
      <div className="seg">{(["day", "week", "month"] as Mode[]).map((m) => <button key={m} className={`btn ${mode === m ? "on" : ""}`} onClick={() => setMode(m)}>{m === "day" ? "День" : m === "week" ? "Неделя" : "Месяц"}</button>)}</div>
      <div className="row between" style={{ margin: "8px 0" }}><Btn onClick={() => step(-1)}>←</Btn><b style={{ textAlign: "center" }}>{title}</b><Btn onClick={() => step(1)}>→</Btn></div>
      <Btn primary onClick={() => setOpen(true)}>Новое занятие</Btn>
      <Async s={s}>{(list) => {
        const days = byDay(list);
        if (mode === "month") {
          const n = Math.round((zonedToUtc(to, "00:00", "UTC").getTime() - zonedToUtc(from, "00:00", "UTC").getTime()) / 86400000);
          return (
            <>
              <div className="grid7 muted" style={{ marginTop: 8 }}>{["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"].map((d) => <span key={d} style={{ textAlign: "center" }}>{d}</span>)}</div>
              <div className="grid7">
                {Array.from({ length: weekdayMon0(from) }, (_, i) => <span key={`b${i}`} />)}
                {Array.from({ length: n }, (_, i) => { const d = addDays(from, i); const c = (days.get(d) ?? []).filter((l) => l.status === "scheduled").length;
                  return <button key={d} className={`day ${d === today ? "today" : ""}`} aria-label={`${d}: занятий ${c}`} onClick={() => { setDate(d); setMode("day"); }}>{i + 1}{c > 0 && <span className="dot">{c}</span>}</button>; })}
              </div>
            </>
          );
        }
        if (list.length === 0) return <Empty>{mode === "day" ? "На этот день занятий нет." : "На этой неделе занятий нет."}</Empty>;
        if (mode === "day") return <>{list.map((l) => <LessonCard key={l.id} l={l} tz={tz} onChange={s.reload} />)}</>;
        return <>{[...days.entries()].map(([d, ls]) => <div key={d}><h3>{fmtDayLong(d)}</h3>{ls.map((l) => <LessonCard key={l.id} l={l} tz={tz} onChange={s.reload} />)}</div>)}</>;
      }}</Async>
      {open && <Modal title="Новое занятие" onClose={() => setOpen(false)}><NewLesson date={date} onDone={() => { setOpen(false); s.reload(); }} /></Modal>}
    </>
  );
}
