import { Link } from "react-router-dom";
import { useAuth } from "../../app/AuthContext";
import { Async, Empty, Tag } from "../../components/ui";
import { taskState } from "../../domain/deadline";
import { dayRangeUtc, fmtDateTime, fmtTimeRange, fmtWeekday, localDate } from "../../domain/time";
import { one, q } from "../../lib/api";
import { useAsync } from "../../lib/hooks";
import { supabase } from "../../lib/supabase";

type Asg = { id: string; due_at: string; tests: { title: string } | { title: string }[] | null };
type Att = { correct: number; total: number; finished_at: string; test_assignments: { tests: { title: string }[] }[] };

export default function StudentHome() {
  const { tz } = useAuth();
  const s = useAsync(async () => {
    const today = localDate(new Date(), tz);
    const range = dayRangeUtc(today, tz);
    const [me, lessons, tasks, attempts] = await Promise.all([
      q<{ first_name: string; grade: number }>(supabase.from("students").select("first_name,grade").single()),
      q<{ id: string; starts_at: string; ends_at: string }[]>(supabase.from("lessons").select("id,starts_at,ends_at").eq("status", "scheduled").is("conducted_at", null).gte("starts_at", range.from.toISOString()).lt("starts_at", range.to.toISOString()).order("starts_at")),
      q<Asg[]>(supabase.from("test_assignments").select("id,due_at,tests(title)").eq("status", "assigned").order("due_at")),   // просроченные > 7 дней сюда не попадают (RLS)
      q<Att[]>(supabase.from("test_attempts").select("correct,total,finished_at,test_assignments(tests(title))").order("finished_at", { ascending: false })),
    ]);
    return { me, lessons, tasks, attempts };
  }, [tz]);
  return (
    <Async s={s}>{({ me, lessons, tasks, attempts }) => {
      const avg = attempts.length ? Math.round(attempts.reduce((a, x) => a + (100 * x.correct) / x.total, 0) / attempts.length) : null;
      return (
        <>
          <h1>{me.first_name}, {me.grade} класс</h1>
          <h2>Моё расписание</h2>
          {lessons.length === 0 ? <Empty>Ближайших занятий нет.</Empty> : lessons.map((l) => <div className="card" key={l.id}><b>{fmtWeekday(l.starts_at, tz)}</b> {fmtDateTime(l.starts_at, tz).slice(0, 5)} · {fmtTimeRange(l.starts_at, l.ends_at, tz)}</div>)}
          <h2><Link to="/tasks" style={{ color: "inherit" }}>Мои задания</Link></h2>
          {tasks.length === 0 ? <div className="card">Ты большой молодец! Все задания выполнены! На сегодня заданий больше нет. Отдыхай и продолжай в том же духе!</div> : tasks.map((t) => {
            const late = taskState(t.due_at, new Date(), tz) === "overdue";
            return <Link key={t.id} to={`/task/${t.id}`} style={{ textDecoration: "none", color: "inherit" }}><div className="card"><b>{one(t.tests)?.title}</b><span className="muted">до {fmtDateTime(t.due_at, tz)}</span>{late && <span><Tag tone="red">Просрочено</Tag></span>}</div></Link>;
          })}
          <h2><Link to="/results" style={{ color: "inherit" }}>Последние результаты</Link></h2>
          {attempts.length === 0 ? <Empty>Завершённых тестов пока нет.</Empty> : <>
            {attempts.slice(0, 3).map((a, i) => <div className="card" key={i}><b>{one(one(a.test_assignments)?.tests)?.title}</b><span>{a.correct} из {a.total} — {Math.round((100 * a.correct) / a.total)}%</span></div>)}
            <div className="card muted">Завершено тестов: {attempts.length} · средний результат: {avg}%</div></>}
        </>
      );
    }}</Async>
  );
}
