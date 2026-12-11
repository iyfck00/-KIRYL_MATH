import { FormEvent, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../../app/AuthContext";
import { Async, Btn, Empty, ErrorBox, Modal, Tag } from "../../components/ui";
import { fmtDateTime, zonedToUtc } from "../../domain/time";
import { one, q, rpc } from "../../lib/api";
import { useAction, useAsync } from "../../lib/hooks";
import { supabase } from "../../lib/supabase";
import { StudentForm, StudentRow } from "./Students";

type WeeklySlot = { id: string; weekday: number; start_time: string; end_time: string; cancelled_at: string | null };
type FinanceLesson = { status: string; conducted_at: string | null; lesson_finance: { price_snapshot: number; paid_at: string | null } | { price_snapshot: number; paid_at: string | null }[] | null };
type Review = { allowed: boolean; items: { id: string; my: string[] | string | null; ok: boolean; key: { type: string; correct?: string[]; value?: number; accepted?: string[] } | null }[] };
type Question = { id: string; text: string; options?: { id: string; text: string }[] };
type A = { id: string; due_at: string; status: string; started_at: string | null; completed_at: string | null; tests: { title: string; show_answers: boolean } | { title: string; show_answers: boolean }[] | null; test_versions: { version: number; content: { questions: Question[] } } | { version: number; content: { questions: Question[] } }[] | null; test_attempts: { id: string; correct: number; total: number; duration_sec: number; finished_at: string }[] | { id: string; correct: number; total: number; duration_sec: number; finished_at: string } | null };
const WEEK = ["Воскресенье", "Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота"];
const localInput = (iso: string, tz: string) => {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(iso));
  const v = Object.fromEntries(p.map((x) => [x.type, x.value]));
  return `${v.year}-${v.month}-${v.day}T${v.hour}:${v.minute}`;
};

export default function StudentCard() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { tz } = useAuth();
  const [edit, setEdit] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteText, setDeleteText] = useState("");
  const [deadlineTask, setDeadlineTask] = useState<A | null>(null);
  const [review, setReview] = useState<{ task: A; data: Review } | null>(null);
  const [newDue, setNewDue] = useState("");
  const act = useAction();
  const s = useAsync(async () => {
    const [st, schedule, tasks, finance] = await Promise.all([
      q<StudentRow>(supabase.from("students").select("id,first_name,last_name,grade,telegram_id,active,student_private(lesson_price,note)").eq("id", id!).single()),
      q<WeeklySlot[]>(supabase.from("schedule_series").select("id,weekday,start_time,end_time,cancelled_at").eq("student_id", id!).is("cancelled_at", null).order("weekday").order("start_time")),
      q<A[]>(supabase.from("test_assignments").select("id,due_at,status,started_at,completed_at,tests(title,show_answers),test_versions(version,content),test_attempts(id,correct,total,duration_sec,finished_at)").eq("student_id", id!).order("assigned_at", { ascending: false })),
      q<FinanceLesson[]>(supabase.from("lessons").select("status,conducted_at,lesson_finance(price_snapshot,paid_at)").eq("student_id", id!)),
    ]);
    return { st, schedule, tasks, finance };
  }, [id]);
  async function deleteStudent() {
    const fullName = `${s.data?.st.last_name ?? ""} ${s.data?.st.first_name ?? ""}`.trim();
    const normalize = (value: string) => value.trim().replace(/\s+/g, " ").toLocaleLowerCase("ru");
    if (normalize(deleteText) !== normalize(fullName)) { act.setError("Имя введено не полностью или не совпадает."); return; }
    await act.run(async () => {
      const { error } = await supabase.functions.invoke("delete-student", { body: { studentId: id, confirmationName: deleteText.trim() } });
      if (error) throw error;
      navigate("/students", { replace: true });
    });
  }
  async function showReview(task: A) {
    await act.run(async () => setReview({ task, data: await rpc<Review>("get_attempt_review", { p_assignment: task.id }) }));
  }
  return (
    <Async s={s}>{({ st, schedule, tasks, finance }) => {
      const financeRows = finance.filter((x) => x.status === "scheduled" && !!x.conducted_at);
      const received = financeRows.reduce((sum, x) => { const f = one(x.lesson_finance); return sum + (f?.paid_at ? Number(f.price_snapshot) : 0); }, 0);
      const outstanding = financeRows.reduce((sum, x) => { const f = one(x.lesson_finance); return sum + (!f?.paid_at ? Number(f?.price_snapshot ?? 0) : 0); }, 0);
      const done = tasks.map((t) => ({ t, a: one(t.test_attempts) })).filter((x) => x.a);
      const avg = done.length ? Math.round(done.reduce((acc, x) => acc + (100 * x.a!.correct) / x.a!.total, 0) / done.length) : null;
      const fullName = `${st.last_name ?? ""} ${st.first_name}`.trim();
      return <>
        <h1>{fullName}</h1>
        <div className="card">
          <span>{st.grade} класс · Telegram ID {st.telegram_id}</span>
          <span>Стоимость занятия: <b>{one(st.student_private)?.lesson_price}</b></span>
          {one(st.student_private)?.note && <span className="muted">{one(st.student_private)?.note}</span>}
          {!st.active && <Tag tone="grey">В архиве</Tag>}
          <div className="row"><Btn onClick={() => setEdit(true)}>Редактировать</Btn>
            <Btn disabled={act.busy} onClick={() => void act.run(async () => { await rpc("set_student_active", { p_id: st.id, p_active: !st.active }); s.reload(); })}>{st.active ? "В архив" : "Вернуть из архива"}</Btn>
            <Btn onClick={() => { setDeleteText(""); act.setError(null); setDeleteOpen(true); }}>Удалить навсегда</Btn></div>
          <ErrorBox msg={act.error} />
        </div>
        <h2>Статистика</h2>
        <div className="card">{done.length === 0 ? <span className="muted">Завершённых тестов пока нет</span> : <span>Завершено тестов: <b>{done.length}</b> · средний результат: <b>{avg}%</b></span>}</div>
        <h2>Финансы ученика</h2>
        <div className="row"><div className="card grow"><span className="muted">Получено</span><b>{received.toFixed(2)}</b></div><div className="card grow"><span className="muted">Долг</span><b>{outstanding.toFixed(2)}</b></div></div>
        <span className="muted">Учитываются только проведённые занятия. Отменённые и будущие занятия не включаются.</span>
        <h2>Тесты</h2>
        {tasks.length === 0 ? <Empty>Тесты не назначались.</Empty> : tasks.map((t) => { const a = one(t.test_attempts); return (
          <div className="card" key={t.id}><b>{one(t.tests)?.title}</b> <span className="muted">версия {one(t.test_versions)?.version}</span>
            <span>Срок: {fmtDateTime(t.due_at, tz)}</span>
            {a ? <><Tag tone="green">{a.correct} из {a.total} — {Math.round((100 * a.correct) / a.total)}%</Tag><Btn onClick={() => void showReview(t)}>Посмотреть ответы</Btn></>
              : <><Tag tone={new Date(t.due_at) < new Date() ? "red" : "grey"}>{new Date(t.due_at) < new Date() ? "Не выполнено, срок прошёл" : "Ожидает выполнения"}</Tag>
                {t.status === "assigned" && !t.started_at && <Btn onClick={() => { setDeadlineTask(t); setNewDue(localInput(t.due_at, tz)); }}>Изменить дедлайн</Btn>}</>}
          </div>); })}
        <h2>Регулярное расписание</h2>
        {schedule.length === 0 ? <Empty>Регулярное расписание не задано.</Empty> : <div className="card">{[...schedule].sort((a, b) => ((a.weekday + 6) % 7) - ((b.weekday + 6) % 7) || a.start_time.localeCompare(b.start_time)).map((slot) => (
          <div className="row between" key={slot.id}><b>{WEEK[slot.weekday]}</b><span>{slot.start_time.slice(0, 5)}–{slot.end_time.slice(0, 5)}</span></div>
        ))}</div>}
        {edit && <Modal title="Редактирование ученика" onClose={() => setEdit(false)}><StudentForm initial={st} onDone={() => { setEdit(false); s.reload(); }} /></Modal>}
        {deleteOpen && <Modal title="Полное удаление ученика" onClose={() => setDeleteOpen(false)}>
          <p className="err">Это действие необратимо. Будут удалены профиль ученика, привязанный вход Telegram, расписание, история занятий, оплаты, назначения и результаты тестов, настройки и доступы к теории.</p>
          <p>Для подтверждения введи полное имя: <b>{fullName}</b></p>
          <label>Имя ученика<input value={deleteText} onChange={(e) => setDeleteText(e.target.value)} autoComplete="off" /></label>
          <ErrorBox msg={act.error} />
          <Btn primary disabled={act.busy || deleteText.trim().replace(/\s+/g, " ").toLocaleLowerCase("ru") !== fullName.trim().replace(/\s+/g, " ").toLocaleLowerCase("ru")} onClick={() => void deleteStudent()}>{act.busy ? "Удаляю…" : "Удалить ученика навсегда"}</Btn>
        </Modal>}
        {deadlineTask && <Modal title="Изменить срок выполнения" onClose={() => setDeadlineTask(null)}>
          <label>Новый дедлайн ({tz})<input type="datetime-local" value={newDue} onChange={(e) => setNewDue(e.target.value)} /></label>
          <ErrorBox msg={act.error} />
          <Btn primary disabled={act.busy || !newDue} onClick={() => void act.run(async () => { const [d, t] = newDue.split("T"); await rpc("update_assignment_deadline", { p_assignment: deadlineTask.id, p_due: zonedToUtc(d, t, tz).toISOString() }); setDeadlineTask(null); s.reload(); })}>Сохранить дедлайн</Btn>
        </Modal>}
        {review && <Modal title={`Ответы: ${one(review.task.tests)?.title ?? "тест"}`} onClose={() => setReview(null)}>
          {!review.data.allowed ? <Empty>Разбор ответов недоступен.</Empty> : review.data.items.map((item) => {
            const question = one(review.task.test_versions)?.content.questions.find((x) => x.id === item.id);
            const show = (v: string[] | string | null | undefined) => Array.isArray(v) ? v.map((x) => question?.options?.find((o) => o.id === x)?.text ?? x).join(", ") || "—" : v || "—";
            const key = item.key?.type === "number" ? String(item.key.value) : item.key?.type === "short_text" ? (item.key.accepted ?? []).join(" / ") : show(item.key?.correct);
            return <div className="card" key={item.id}><b>{question?.text ?? item.id}</b><Tag tone={item.ok ? "green" : "red"}>{item.ok ? "Верно" : "Неверно"}</Tag><span>Ответ ученика: {show(item.my)}</span>{!item.ok && <span>Правильный ответ: {key}</span>}</div>;
          })}
        </Modal>}
      </>;
    }}</Async>
  );
}
