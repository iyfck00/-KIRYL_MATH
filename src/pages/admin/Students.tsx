import { FormEvent, useState } from "react";
import { Link } from "react-router-dom";
import { Async, Btn, Empty, ErrorBox, Modal, Tag } from "../../components/ui";
import { q, rpc, one } from "../../lib/api";
import { useAction, useAsync } from "../../lib/hooks";
import { supabase } from "../../lib/supabase";

export type StudentRow = { id: string; first_name: string; last_name: string | null; grade: number; telegram_id: number; active: boolean; student_private: { lesson_price: number; note: string | null } | { lesson_price: number; note: string | null }[] | null };

export function StudentForm({ initial, onDone }: { initial?: StudentRow; onDone: () => void }) {
  const act = useAction();
  const p = one(initial?.student_private ?? null);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const tgId = Number(f.get("tg"));
    if (!Number.isSafeInteger(tgId) || tgId <= 0) { act.setError("Telegram ID — положительное целое число"); return; }
    const args = { p_first: String(f.get("first")),  p_last: String(f.get("last") ?? "").trim(), p_grade: Number(f.get("grade")), p_tg: tgId, p_price: Number(f.get("price")), p_note: String(f.get("note") ?? "") };
    if (!(args.p_price >= 0) || !(args.p_grade >= 1 && args.p_grade <= 11)) { act.setError("Проверьте класс (1–11) и стоимость (≥ 0)"); return; }
    if (await act.run(() => initial ? rpc("update_student", { p_id: initial.id, ...args }) : rpc("add_student", args))) onDone();
  }
  return (
    <form onSubmit={submit}>
      <label>Имя<input name="first" defaultValue={initial?.first_name} required /></label>
     <label>Фамилия (необязательно)<input name="last" defaultValue={initial?.last_name ?? ""} /></label>
      <label>Класс<input name="grade" type="number" min={1} max={11} defaultValue={initial?.grade} required /></label>
      <label>Telegram ID<input name="tg" inputMode="numeric" defaultValue={initial?.telegram_id} required /></label>
      <label>Стоимость занятия<input name="price" type="number" min={0} step="0.01" defaultValue={p?.lesson_price} required /></label>
      <label>Заметка (необязательно)<input name="note" defaultValue={p?.note ?? ""} /></label>
      <ErrorBox msg={act.error} />
      <Btn primary type="submit" disabled={act.busy}>{act.busy ? "Сохраняю…" : "Сохранить"}</Btn>
    </form>
  );
}

export default function Students() {
  const [open, setOpen] = useState(false);
  const [archived, setArchived] = useState(false);
  const s = useAsync(() => q<StudentRow[]>(supabase.from("students").select("id,first_name,last_name,grade,telegram_id,active,student_private(lesson_price,note)").eq("active", !archived).order("last_name")), [archived]);
  return (
    <>
      <h1>Ученики</h1>
      <div className="row"><Btn primary onClick={() => setOpen(true)}>+ Добавить ученика</Btn><Btn onClick={() => setArchived(!archived)}>{archived ? "Показать активных" : "Показать архив"}</Btn></div>
      <Async s={s}>{(rows) => rows.length === 0 ? <Empty>{archived ? "Архив пуст." : "Учеников пока нет. Нажмите «+ Добавить ученика»."}</Empty> : rows.map((r) => (
        <Link key={r.id} to={`/students/${r.id}`} style={{ textDecoration: "none", color: "inherit" }}>
         <div className="card"><b>{[r.last_name, r.first_name].filter(Boolean).join(" ")}</b><span className="muted">{r.grade} класс · {one(r.student_private)?.lesson_price ?? "—"} за занятие</span>{!r.active && <Tag tone="grey">В архиве</Tag>}</div>
        </Link>
      ))}</Async>
      {open && <Modal title="Новый ученик" onClose={() => setOpen(false)}><StudentForm onDone={() => { setOpen(false); s.reload(); }} /></Modal>}
    </>
  );
}
