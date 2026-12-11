import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Async, Btn, ErrorBox } from "../../components/ui";
import type { PublicQuestion } from "../../domain/testFormat";
import { one, q, rpc } from "../../lib/api";
import { useAction, useAsync } from "../../lib/hooks";
import { supabase } from "../../lib/supabase";

type Content = { title: string; subject: string; grade: number | null; description: string | null; duration_min: number; questions: PublicQuestion[] };
type Asg = { id: string; status: string; test_versions: { content: Content } | { content: Content }[] | null };
type Ans = Record<string, string[] | string>;
const answered = (v: string[] | string | undefined) => (Array.isArray(v) ? v.length > 0 : !!v && v.trim() !== "");

export default function TestRun() {
  const { id } = useParams();
  const nav = useNavigate();
  const act = useAction();
  const draftKey = `draft:${id}`;
  const s = useAsync(() => q<Asg>(supabase.from("test_assignments").select("id,status,test_versions(content)").eq("id", id!).single()), [id]);
  const [started, setStarted] = useState(false);
  const [i, setI] = useState(0);
  const [ans, setAns] = useState<Ans>({});
  const [result, setResult] = useState<{ correct: number; total: number } | null>(null);

  useEffect(() => {   // восстановление черновика после закрытия Mini App
    try { const d = localStorage.getItem(draftKey); if (d) { const p = JSON.parse(d) as { ans: Ans; i: number; started: boolean }; setAns(p.ans); setI(p.i); setStarted(p.started); } } catch { /* ignore */ }
  }, [draftKey]);
  useEffect(() => { if (started && !result) try { localStorage.setItem(draftKey, JSON.stringify({ ans, i, started })); } catch { /* ignore */ } }, [ans, i, started, result, draftKey]);

  return (
    <Async s={s}>{(a) => {
      const c = one(a.test_versions)?.content;
      if (!c) return <ErrorBox msg="Задание недоступно" />;
      if (a.status === "completed" && !result) return <div className="card">Этот тест уже выполнен. Результат — в разделе «Результаты».<Btn onClick={() => nav("/results")}>К результатам</Btn></div>;
      if (result) {
        const percent = result.total > 0 ? Math.round((100 * result.correct) / result.total) : 0;
        const celebration = percent === 100
          ? { icon: "🏆", title: "Невероятно! Идеальный результат!", text: "Ты настоящий математический чемпион. Так держать!" }
          : percent >= 90
            ? { icon: "🌟", title: "Потрясающая работа!", text: "Ты отлично справился. Видно, сколько сил ты вложил!" }
            : percent >= 75
              ? { icon: "👏", title: "Ты большой молодец!", text: "Очень хороший результат. Продолжай в том же духе!" }
              : percent >= 50
                ? { icon: "💪", title: "Хорошая работа!", text: "Ты уже многое знаешь. Немного практики — и будет ещё лучше!" }
                : { icon: "🌱", title: "Это шаг вперёд!", text: "Ошибки помогают учиться. Разберись с ответами — и в следующий раз получится лучше!" };
        return <section className={`test-celebration ${percent === 100 ? "perfect" : ""}`}>
          <div className="celebration-glow" aria-hidden="true" />
          <span className="celebration-icon" aria-hidden="true">{celebration.icon}</span>
          <span className="student-kicker">ТЕСТ ЗАВЕРШЁН</span>
          <h1>{celebration.title}</h1>
          <p>{celebration.text}</p>
          <div className="celebration-score"><strong>{percent}%</strong><span>{result.correct} правильных из {result.total}</span></div>
          <div className="bar celebration-bar" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${percent}%` }} /></div>
          <Btn primary onClick={() => nav(`/results/${a.id}`)}>Посмотреть ответы</Btn><Btn onClick={() => nav("/")}>На главную</Btn>
        </section>;
      }
      if (!started) return (
        <div className="card"><h1>{c.title}</h1><span>{c.subject}{c.grade ? ` · ${c.grade} класс` : ""}</span><span>Вопросов: {c.questions.length} · примерно {c.duration_min} мин.</span>{c.description && <span className="muted">{c.description}</span>}
          <ErrorBox msg={act.error} /><Btn primary disabled={act.busy} onClick={() => void act.run(async () => { await rpc("start_attempt", { p_assignment: a.id }); setStarted(true); })}>Приступить к тесту</Btn></div>
      );
      const qs = c.questions, cur = qs[i], v = ans[cur.id];
      const set = (x: string[] | string) => setAns({ ...ans, [cur.id]: x });
      async function finish() {
        const missing = qs.filter((x) => !answered(ans[x.id])).length;
        if (missing > 0 && !window.confirm(`Без ответа осталось вопросов: ${missing}. Завершить тест?`)) return;
        await act.run(async () => {
          const r = await rpc<{ correct: number; total: number }>("submit_attempt", { p_assignment: a.id, p_answers: ans });
          try { localStorage.removeItem(draftKey); } catch { /* ignore */ }
          setResult(r);
        });
      }
      return (
        <>
          <div className="row between"><b>Вопрос {i + 1} из {qs.length}</b><span className="muted">{qs.filter((x) => answered(ans[x.id])).length} с ответом</span></div>
          <div className="bar" role="progressbar" aria-valuenow={i + 1} aria-valuemax={qs.length}><i style={{ width: `${((i + 1) / qs.length) * 100}%` }} /></div>
          <div className="card"><b style={{ whiteSpace: "pre-wrap" }}>{cur.text}</b>
            {cur.type === "number" ? <label>Ответ (число){cur.unit ? `, ${cur.unit}` : ""}<input inputMode="decimal" value={typeof v === "string" ? v : ""} onChange={(e) => set(e.target.value)} />
              </label> : cur.type === "short_text" ? <label>Краткий ответ<input type="text" maxLength={300} value={typeof v === "string" ? v : ""} onChange={(e) => set(e.target.value)} placeholder="Введи ответ" /></label>
              : cur.options?.map((o) => { const sel = Array.isArray(v) && v.includes(o.id); return (
                <label key={o.id} className={`opt ${sel ? "sel" : ""}`} style={{ flexDirection: "row", color: "inherit", fontSize: 16 }}>
                  <input type={cur.type === "single" ? "radio" : "checkbox"} name={cur.id} checked={sel} onChange={() => set(cur.type === "single" ? [o.id] : sel ? (v as string[]).filter((x) => x !== o.id) : [...(Array.isArray(v) ? v : []), o.id])} />{o.text}</label>); })}
          </div>
          <ErrorBox msg={act.error} />
          <div className="row"><Btn disabled={i === 0} onClick={() => setI(i - 1)}>Назад</Btn>
            {i < qs.length - 1 ? <Btn primary onClick={() => setI(i + 1)}>Дальше</Btn> : <Btn primary disabled={act.busy} onClick={() => void finish()}>{act.busy ? "Проверяю…" : "Завершить тест"}</Btn>}
            {i < qs.length - 1 && <Btn disabled={act.busy} onClick={() => void finish()}>Завершить</Btn>}</div>
        </>
      );
    }}</Async>
  );
}
