import { Link } from "react-router-dom";
import { useAuth } from "../../app/AuthContext";
import { Async, Tag } from "../../components/ui";
import { taskState } from "../../domain/deadline";
import { fmtDateTime } from "../../domain/time";
import { one, q } from "../../lib/api";
import { useAsync } from "../../lib/hooks";
import { supabase } from "../../lib/supabase";

type Asg = { id: string; due_at: string; tests: { title: string; grade: number | null; topic: string | null; questions_count: number } | { title: string; grade: number | null; topic: string | null; questions_count: number }[] | null };
export default function Tasks() {
  const { tz } = useAuth();
  const s = useAsync(() => q<Asg[]>(supabase.from("test_assignments").select("id,due_at,tests(title,grade,topic,questions_count)").eq("status", "assigned").order("due_at")), []);
  return (
    <>
      <h1>Мои задания</h1>
      <Async s={s}>{(list) => list.length === 0 ? <div className="card">Ты большой молодец! Все задания выполнены! На сегодня заданий больше нет. Отдыхай и продолжай в том же духе!</div> : list.map((t) => {
        const x = one(t.tests); const late = taskState(t.due_at, new Date(), tz) === "overdue";
        return (
          <Link key={t.id} to={`/task/${t.id}`} style={{ textDecoration: "none", color: "inherit" }}>
            <div className="card"><b>{x?.title}</b><span className="muted">{x?.grade ? `${x.grade} класс · ` : ""}{x?.topic} · вопросов: {x?.questions_count}</span>
              <span>Выполнить до {fmtDateTime(t.due_at, tz)}</span><span>{late ? <Tag tone="red">Просрочено</Tag> : <Tag tone="grey">Назначено</Tag>}</span></div>
          </Link>
        );
      })}</Async>
    </>
  );
}
