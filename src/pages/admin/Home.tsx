import { Link } from "react-router-dom";
import { Async, Empty } from "../../components/ui";
import { fmtDateTime } from "../../domain/time";
import { one, q } from "../../lib/api";
import { useAsync } from "../../lib/hooks";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../app/AuthContext";

type Les = { id: string; starts_at: string; students: { first_name: string; last_name: string } | { first_name: string; last_name: string }[] | null };
type Att = { correct: number; total: number; finished_at: string; test_assignments: { students: { first_name: string; last_name: string }[]; tests: { title: string }[] }[] };

export default function AdminHome() {
  const { tz } = useAuth();
  const s = useAsync(async () => {
    const [next, students, pending, recent] = await Promise.all([
      q<Les[]>(supabase.from("lessons").select("id,starts_at,students(first_name,last_name)").eq("status", "scheduled").is("conducted_at", null).gte("starts_at", new Date().toISOString()).order("starts_at").limit(5)),
      supabase.from("students").select("id", { count: "exact", head: true }).eq("active", true),
      supabase.from("test_assignments").select("id", { count: "exact", head: true }).eq("status", "assigned"),
      q<Att[]>(supabase.from("test_attempts").select("correct,total,finished_at,test_assignments(students(first_name,last_name),tests(title))").order("finished_at", { ascending: false }).limit(5)),
    ]);
    if (students.error) throw students.error;
    if (pending.error) throw pending.error;
    return { next, students: students.count ?? 0, pending: pending.count ?? 0, recent };
  }, []);
  return <Async s={s}>{(d) => <>
    <section className="welcome">
      <h1>Добро пожаловать, Кирилл!</h1>
      <p>Ваш личный кабинет преподавателя. Всё важное о занятиях и учениках — в одном месте.</p>
      <Link className="btn" to="/schedule">Перейти к занятиям&nbsp; →</Link>
    </section>
    <div className="dashboard-grid">
      <Link to="/students" className="metric-card" style={{textDecoration:"none",color:"inherit"}}><span className="metric-label">Мои ученики</span><strong className="metric-value">{d.students}</strong><span className="muted">Активных учеников</span></Link>
      <Link to="/schedule" className="metric-card dark" style={{textDecoration:"none",color:"inherit"}}><span className="metric-label">Задания к проверке</span><strong className="metric-value">{d.pending}</strong><span className="metric-label">Ожидают выполнения</span></Link>
      <Link to="/library" className="metric-card" style={{textDecoration:"none",color:"inherit"}}><span className="metric-label">Библиотека</span><strong className="metric-value">↗</strong><span className="muted">Тесты и материалы</span></Link>
      <Link to="/finance" className="metric-card dark" style={{textDecoration:"none",color:"inherit"}}><span className="metric-label">Финансы</span><strong className="metric-value">₽</strong><span className="metric-label">Учёт оплат и занятий</span></Link>
    </div>
    <div className="section-heading"><h2>Ближайшие занятия</h2><Link to="/schedule">Все →</Link></div>
    {d.next.length === 0 ? <Empty>Ближайших занятий нет. Добавьте их в разделе «Расписание».</Empty> : d.next.map((l) => <div className="lesson-highlight" key={l.id}><strong>{fmtDateTime(l.starts_at, tz)}</strong><div>{one(l.students)?.first_name} {one(l.students)?.last_name}</div></div>)}
    <div className="section-heading"><h2>Недавно выполненные тесты</h2><Link to="/library">Библиотека →</Link></div>
    {d.recent.length === 0 ? <Empty>Выполненных тестов пока нет.</Empty> : d.recent.map((a, i) => {
      const assignment = one(a.test_assignments), st = one(assignment?.students), t = one(assignment?.tests);
      const pct = a.total > 0 ? Math.round((100 * a.correct) / a.total) : 0;
      return <div className="card" key={`${a.finished_at}-${i}`}><b>{t?.title ?? "Тест"}</b><span>{st?.last_name} {st?.first_name}: {a.correct} из {a.total} — {pct}%</span></div>;
    })}
  </>}</Async>;
}
