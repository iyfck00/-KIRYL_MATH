/** Единый формат теста. Файл теста — .ts (defineTest) или .json той же формы. Ключи ответов отделяются от вопросов при импорте. */
export type Option = { id: string; text: string };
type Base = { id: string; text: string };
export type SingleQ = Base & { type: "single"; options: Option[]; correct: string };
export type MultiQ = Base & { type: "multiple"; options: Option[]; correct: string[] };
export type NumberQ = Base & { type: "number"; correct: number; tolerance?: number; unit?: string };
export type ShortTextQ = Base & { type: "short_text"; correct: string | string[] };
export type Question = SingleQ | MultiQ | NumberQ | ShortTextQ;
export type TestDefinition = { sourceKey: string; title: string; subject: string; grade: number; topic: string; description: string; durationMin: number; showAnswers: boolean; questions: Question[] };
export const defineTest = (t: TestDefinition): TestDefinition => t;

export type PublicQuestion = { id: string; type: Question["type"]; text: string; options?: Option[]; unit?: string };
export type AnswerKey = { id: string; type: Question["type"]; correct?: string[]; value?: number; tolerance?: number; accepted?: string[] };

export function validateTest(t: unknown): string[] {
  const e: string[] = [];
  const d = t as Partial<TestDefinition>;
  if (!d || typeof d !== "object") return ["Файл не содержит объект теста"];
  if (typeof d.sourceKey !== "string" || !/^[a-z0-9][a-z0-9._-]{2,80}$/.test(d.sourceKey)) e.push("sourceKey: 3–81 символ, строчные латинские буквы, цифры, . _ -");
  if (!d.title || typeof d.title !== "string") e.push("title обязателен");
  if (!Number.isInteger(d.grade) || (d.grade as number) < 1 || (d.grade as number) > 11) e.push("grade: целое от 1 до 11");
  if (!Number.isInteger(d.durationMin) || (d.durationMin as number) < 1) e.push("durationMin: целое ≥ 1");
  if (typeof d.showAnswers !== "boolean") e.push("showAnswers: true или false");
  if (!Array.isArray(d.questions) || d.questions.length < 1 || d.questions.length > 200) return [...e, "questions: от 1 до 200 вопросов"];
  const ids = new Set<string>();
  d.questions.forEach((q, i) => {
    const n = `Вопрос ${i + 1}`;
    if (!q.id || ids.has(q.id)) e.push(`${n}: id пустой или повторяется`);
    ids.add(q.id);
    if (!q.text) e.push(`${n}: нет текста`);
    if (q.type === "single" || q.type === "multiple") {
      const opts = (q.options ?? []).map((o) => o.id);
      if (opts.length < 2 || new Set(opts).size !== opts.length) e.push(`${n}: нужно ≥ 2 вариантов с разными id`);
      const correct = q.type === "single" ? [q.correct] : q.correct;
      if (!Array.isArray(correct) || correct.length < 1 || correct.some((c) => !opts.includes(c))) e.push(`${n}: правильный ответ должен быть среди вариантов`);
    } else if (q.type === "number") {
      if (typeof q.correct !== "number" || !Number.isFinite(q.correct)) e.push(`${n}: correct должен быть числом`);
      if (q.tolerance !== undefined && !(q.tolerance >= 0)) e.push(`${n}: tolerance ≥ 0`);
    } else if (q.type === "short_text") {
      const accepted = Array.isArray(q.correct) ? q.correct : [q.correct];
      if (!accepted.length || accepted.length > 10 || accepted.some((x) => typeof x !== "string" || !x.trim())) e.push(`${n}: short_text — одна или несколько непустых строк правильного ответа`);
    } else e.push(`${n}: неизвестный тип`);
  });
  return e;
}
export function splitForImport(t: TestDefinition) {
  const questions: PublicQuestion[] = t.questions.map((q) => ({ id: q.id, type: q.type, text: q.text, ...(q.type === "single" || q.type === "multiple" ? { options: q.options } : q.type === "number" ? { unit: q.unit } : {}) }));
  const keys: AnswerKey[] = t.questions.map((q) => q.type === "number" ? { id: q.id, type: q.type, value: q.correct, tolerance: q.tolerance ?? 0 } : q.type === "short_text" ? { id: q.id, type: q.type, accepted: (Array.isArray(q.correct) ? q.correct : [q.correct]).map((x) => x.trim()) } : { id: q.id, type: q.type, correct: q.type === "single" ? [q.correct] : q.correct });
  const meta = { title: t.title, subject: t.subject, grade: t.grade, topic: t.topic, description: t.description, duration_min: t.durationMin, show_answers: t.showAnswers };
  return { meta, questions, keys };
}
