/** Зеркало серверных правил set_lesson_state() — для подписей/кнопок в UI и для тестов. Источник истины — БД. */
export type LessonView = { status: "scheduled" | "cancelled"; conducted: boolean; paid: boolean };
export type Action = "conduct" | "conduct_pay" | "pay" | "unpay" | "unconduct" | "cancel";
export type Tone = "grey" | "orange" | "green" | "red";
export function lessonLabel(l: LessonView): { text: string; tone: Tone } {
  if (l.status === "cancelled") return { text: "Отменено", tone: "red" };
  if (l.conducted && l.paid) return { text: "Проведено и оплачено", tone: "green" };
  if (l.conducted) return { text: "Проведено, не оплачено", tone: "orange" };
  return { text: "Не проведено, не оплачено", tone: "grey" };
}
export function allowedActions(l: LessonView): Action[] {
  if (l.status === "cancelled") return [];
  if (!l.conducted) return ["conduct", "conduct_pay", "cancel"];
  return l.paid ? ["unpay"] : ["pay", "unconduct"];
}
export function applyAction(l: LessonView, a: Action): LessonView {
  if (l.status === "cancelled") throw new Error("lesson_cancelled");
  switch (a) {
    case "cancel": if (l.conducted) throw new Error("already_conducted"); return { ...l, status: "cancelled" };
    case "conduct": return { ...l, conducted: true };
    case "conduct_pay": return { ...l, conducted: true, paid: true };
    case "pay": if (!l.conducted) throw new Error("not_conducted"); return { ...l, paid: true };
    case "unpay": return { ...l, paid: false };
    case "unconduct": if (l.paid) throw new Error("paid_cannot_unconduct"); if (!l.conducted) throw new Error("not_conducted"); return { ...l, conducted: false };
  }
}
/** Доход: считаются только проведённые, не отменённые занятия; цена — из price_snapshot. */
export function totals(rows: { status: string; conducted: boolean; paid: boolean; price: number }[]) {
  let received = 0, pending = 0;
  for (const r of rows) { if (r.status !== "scheduled" || !r.conducted || r.price < 0) continue; if (r.paid) received += r.price; else pending += r.price; }
  return { received, pending };
}
