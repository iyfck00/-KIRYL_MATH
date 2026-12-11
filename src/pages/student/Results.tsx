import { Link, useParams } from "react-router-dom";
import { useAuth } from "../../app/AuthContext";
import { Async, Empty, Tag } from "../../components/ui";
import type { AnswerKey, PublicQuestion } from "../../domain/testFormat";
import { fmtDateTime } from "../../domain/time";
import { one, q, rpc } from "../../lib/api";
import { useAsync } from "../../lib/hooks";
import { supabase } from "../../lib/supabase";

type Row = { id: string; assignment_id: string; correct: number; total: number; finished_at: string; duration_sec: number; test_assignments: { tests: { title: string }[] }[] };
type Review = { allowed: boolean; items: { id: string; my: string[] | string | null; ok: boolean; key: AnswerKey | null }[] };
type Det = { title: string; questions: PublicQuestion[]; review: Review };

function Detail({ id }: { id: string }) {
  const s = useAsync(async (): Promise<Det> => {
    const a = await q<{ test_versions: { content: { title: string; questions: PublicQuestion[] } } | { content: { title: string; questions: PublicQuestion[] } }[] | null }>(supabase.from("test_assignments").select("test_versions(content)").eq("id", id).single());
    const c = one(a.test_versions)!.content;
    return { title: c.title, questions: c.questions, review: await rpc<Review>("get_attempt_review", { p_assignment: id }) };
  }, [id]);
  return (
    <>
      <p><Link to="/results">← Все результаты</Link></p>
      <Async s={s}>{(d) => (
        <>
          <h1>{d.title}</h1>
          {!d.review.allowed && <Empty>Преподаватель не открыл разбор ответов для этого теста.</Empty>}
          {d.review.allowed && d.review.items.map((it) => {
            const qu = d.questions.find((x) => x.id === it.id)!;
            const name = (ids: string[] | string | null | undefined) => (Array.isArray(ids) ? ids.map((x) => qu.options?.find((o) => o.id === x)?.text ?? x).join(", ") : ids ?? "—") || "—";
            return (
              <div className="card" key={it.id}><b>{qu.text}</b><Tag tone={it.ok ? "green" : "red"}>{it.ok ? "Верно" : "Неверно"}</Tag>
                <span>Твой ответ: {name(it.my)}</span>{!it.ok && <span>Правильный ответ: {it.key?.type === "number" ? it.key.value : it.key?.type === "short_text" ? (it.key.accepted ?? []).join(" / ") : name(it.key?.correct)}</span>}</div>
            );
          })}
        </>
      )}</Async>
    </>
  );
}

export default function Results() {
  const { id } = useParams();
  const { tz } = useAuth();
  const s = useAsync(() => q<Row[]>(supabase.from("test_attempts").select("id,assignment_id,correct,total,finished_at,duration_sec,test_assignments(tests(title))").order("finished_at", { ascending: false })), []);
  if (id) return <Detail id={id} />;
  return (
    <>
      <h1>Результаты</h1>
      <Async s={s}>{(rows) => rows.length === 0 ? <Empty>Завершённых тестов пока нет.</Empty> : rows.map((r) => (
        <Link key={r.id} to={`/results/${r.assignment_id}`} style={{ textDecoration: "none", color: "inherit" }}>
          <div className="card"><b>{one(one(r.test_assignments)?.tests)?.title}</b><span>{r.correct} из {r.total} — {Math.round((100 * r.correct) / r.total)}%</span><span className="muted">{fmtDateTime(r.finished_at, tz)} · {Math.max(1, Math.round(r.duration_sec / 60))} мин.</span></div>
        </Link>
      ))}</Async>
    </>
  );
}
