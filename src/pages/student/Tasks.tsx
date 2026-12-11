import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../../app/AuthContext";
import { Async, Empty, Tag } from "../../components/ui";
import { taskState } from "../../domain/deadline";
import { fmtDateTime } from "../../domain/time";
import { one, q } from "../../lib/api";
import { useAsync } from "../../lib/hooks";
import { supabase } from "../../lib/supabase";

type Asg = { id: string; due_at: string; tests: { title: string; grade: number | null; topic: string | null; questions_count: number } | { title: string; grade: number | null; topic: string | null; questions_count: number }[] | null };
type Filter = "all" | "open" | "overdue";
export default function Tasks() {
  const { tz } = useAuth();
  const [filter, setFilter] = useState<Filter>("all");
  const s = useAsync(() => q<Asg[]>(supabase.from("test_assignments").select("id,due_at,tests(title,grade,topic,questions_count)").eq("status", "assigned").order("due_at")), []);
  return <><h1>Мои задания</h1>
    <Async s={s}>{(list) => {
      const now = new Date();
      const rows = list.map((item) => ({ item, state: taskState(item.due_at, now, tz) })).filter((x) => x.state !== "expired");
      const visible = rows.filter((x) => filter === "all" || (filter === "overdue" ? x.state === "overdue" : x.state === "open"));
      const overdue = rows.filter((x) => x.state === "overdue").length;
      return <><div className="seg task-filters">
        <button className={`btn ${filter === "all" ? "on" : ""}`} onClick={() => setFilter("all")}>Все ({rows.length})</button>
        <button className={`btn ${filter === "open" ? "on" : ""}`} onClick={() => setFilter("open")}>В срок ({rows.length - overdue})</button>
        <button className={`btn ${filter === "overdue" ? "on" : ""}`} onClick={() => setFilter("overdue")}>Просрочено ({overdue})</button>
      </div>
      {!rows.length ? <div className="card task-empty"><b>Ты большой молодец! 🏆</b><span>Активных заданий нет. Можно немного отдохнуть или повторить теорию.</span></div>
        : !visible.length ? <Empty>{filter === "overdue" ? "Просроченных заданий нет." : "Все задания с наступившим сроком уже отображены в другой вкладке."}</Empty>
        : visible.map(({ item, state }) => { const x = one(item.tests); return <Link key={item.id} to={`/task/${item.id}`} className="task-list-link">
          <div className="card task-list-card"><div className="row between"><b>{x?.title}</b>{state === "overdue" ? <Tag tone="red">Просрочено</Tag> : <Tag tone="green">В срок</Tag>}</div>
            <span className="muted">{x?.grade ? `${x.grade} класс · ` : ""}{x?.topic ?? "Математика"} · вопросов: {x?.questions_count}</span>
            <span>Выполнить до {fmtDateTime(item.due_at, tz)}</span></div></Link>; })}
      </>;
    }}</Async>
  </>;
}
