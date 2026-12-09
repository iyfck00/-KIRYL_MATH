import { useState } from "react";
import { useParams } from "react-router-dom";
import { useAuth } from "../../app/AuthContext";
import { Async, Btn, Empty, ErrorBox, Modal, Tag } from "../../components/ui";
import { fmtDateTime } from "../../domain/time";
import { one, q, rpc } from "../../lib/api";
import { useAction, useAsync } from "../../lib/hooks";
import { supabase } from "../../lib/supabase";
import { StudentForm, StudentRow } from "./Students";

type WeeklySlot = { id: string; weekday: number; start_time: string; end_time: string; cancelled_at: string | null };
type A = { id: string; due_at: string; status: string; completed_at: string | null; tests: { title: string; show_answers: boolean } | { title: string; show_answers: boolean }[] | null; test_versions: { version: number } | { version: number }[] | null; test_attempts: { correct: number; total: number; duration_sec: number }[] | { correct: number; total: number; duration_sec: number } | null };

export default function StudentCard() {
  const { id } = useParams();
  const { tz } = useAuth();
  const [edit, setEdit] = useState(false);
  const act = useAction();
  const s = useAsync(async () => {
    const [st, schedule, tasks] = await Promise.all([
      q<StudentRow>(supabase.from("students").select("id,first_name,last_name,grade,telegram_id,active,student_private(lesson_price,note)").eq("id", id!).single()),
      q<WeeklySlot[]>(supabase.from("schedule_series").select("id,weekday,start_time,end_time,cancelled_at").eq("student_id", id!).is("cancelled_at", null).order("weekday").order("start_time")),
      q<A[]>(supabase.from("test_assignments").select("id,due_at,status,completed_at,tests(title,show_answers),test_versions(version),test_attempts(correct,total,duration_sec)").eq("student_id", id!).order("assigned_at", { ascending: false })),
    ]);
    return { st, schedule, tasks };
  }, [id]);
  return (
    <Async s={s}>{({ st, schedule, tasks }) => {
      const done = tasks.map((t) => ({ t, a: one(t.test_attempts) })).filter((x) => x.a);
      const avg = done.length ? Math.round(done.reduce((acc, x) => acc + (100 * x.a!.correct) / x.a!.total, 0) / done.length) : null;
      return (
        <>
          <h1>{st.last_name} {st.first_name}</h1>
          <div className="card">
            <span>{st.grade} класс · Telegram ID {st.telegram_id}</span>
            <span>Стоимость занятия: <b>{one(st.student_private)?.lesson_price}</b></span>
            {one(st.student_private)?.note && <span className="muted">{one(st.student_private)?.note}</span>}
            {!st.active && <Tag tone="grey">В архиве</Tag>}
            <div className="row"><Btn onClick={() => setEdit(true)}>Редактировать</Btn>
              <Btn disabled={act.busy} onClick={() => void act.run(async () => { await rpc("set_student_active", { p_id: st.id, p_active: !st.active }); s.reload(); })}>{st.active ? "В архив" : "Вернуть из архива"}</Btn></div>
            <ErrorBox msg={act.error} />
          </div>
          <h2>Статистика</h2>
          <div className="card">{done.length === 0 ? <span className="muted">Завершённых тестов пока нет</span> : <span>Завершено тестов: <b>{done.length}</b> · средний результат: <b>{avg}%</b></span>}</div>
          <h2>Тесты</h2>
          {tasks.length === 0 ? <Empty>Тесты не назначались.</Empty> : tasks.map((t) => { const a = one(t.test_attempts); return (
            <div className="card" key={t.id}><b>{one(t.tests)?.title}</b> <span className="muted">версия {one(t.test_versions)?.version}</span>
              <span>Срок: {fmtDateTime(t.due_at, tz)}</span>
              {a ? <Tag tone="green">{a.correct} из {a.total} — {Math.round((100 * a.correct) / a.total)}%</Tag> : <Tag tone={new Date(t.due_at) < new Date() ? "red" : "grey"}>{new Date(t.due_at) < new Date() ? "Не выполнено, срок прошёл" : "Ожидает выполнения"}</Tag>}</div>); })}
          <h2>Занятия</h2>
          {schedule.length === 0 ? <Empty>Регулярное расписание не задано.</Empty> : (
            <div className="card">{[...schedule].sort((a, b) => ((a.weekday + 6) % 7) - ((b.weekday + 6) % 7) || a.start_time.localeCompare(b.start_time)).map((slot) => (
              <div className="row between" key={slot.id}><b>{["Воскресенье", "Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота"][slot.weekday]}</b><span>{slot.start_time.slice(0, 5)}–{slot.end_time.slice(0, 5)}</span></div>
            ))}</div>
          )}
          {edit && <Modal title="Редактирование" onClose={() => setEdit(false)}><StudentForm initial={st} onDone={() => { setEdit(false); s.reload(); }} /></Modal>}
        </>
      );
    }}</Async>
  );
}
