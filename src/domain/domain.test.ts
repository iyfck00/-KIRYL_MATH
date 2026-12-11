import test from "node:test";
import assert from "node:assert/strict";
import { zonedToUtc, addDays, dayRangeUtc, weekStart, localDate } from "./time.ts";
import { graceEnd, taskState } from "./deadline.ts";
import { allowedActions, applyAction, lessonLabel, totals } from "./lessonState.ts";
import { splitForImport, validateTest } from "./testFormat.ts";
import example from "../data/tasks/example-linear-equations.ts";

test("время: Минск = UTC+3, Нью-Йорк учитывает летнее время", () => {
  assert.equal(zonedToUtc("2026-11-28", "17:00", "Europe/Minsk").toISOString(), "2026-11-28T14:00:00.000Z");
  assert.equal(zonedToUtc("2026-07-01", "12:00", "America/New_York").toISOString(), "2026-07-01T16:00:00.000Z");
  assert.equal(zonedToUtc("2026-12-01", "12:00", "America/New_York").toISOString(), "2026-12-01T17:00:00.000Z");
});
test("границы дня и недели", () => {
  const r = dayRangeUtc("2026-11-28", "Europe/Minsk");
  assert.equal(r.from.toISOString(), "2026-11-27T21:00:00.000Z");
  assert.equal(r.to.toISOString(), "2026-11-28T21:00:00.000Z");
  assert.equal(weekStart("2026-11-28"), "2026-11-23");           // суббота → понедельник
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(localDate("2026-11-27T21:00:00Z", "Europe/Minsk"), "2026-11-28");
});
const TZ = "Europe/Minsk";
test("дедлайн и 7-дневный период: границы", () => {
  const due = "2026-11-10T15:00:00Z"; // 18:00 Минск
  const end = graceEnd(due, TZ);
  assert.equal(end.toISOString(), "2026-11-17T15:00:00.000Z");
  assert.equal(taskState(due, new Date("2026-11-10T14:59:59Z"), TZ), "open");
  assert.equal(taskState(due, new Date("2026-11-10T15:00:00Z"), TZ), "overdue");      // ровно дедлайн → просрочено
  assert.equal(taskState(due, new Date("2026-11-17T14:59:59Z"), TZ), "overdue");      // последняя секунда льготы
  assert.equal(taskState(due, new Date("2026-11-17T15:00:00Z"), TZ), "expired");      // ровно конец → исчезло
});
test("семь календарных дней через переход на зимнее время (США)", () => {
  const due = zonedToUtc("2026-10-28", "18:00", "America/New_York");                  // EDT
  assert.equal(graceEnd(due, "America/New_York").toISOString(), "2026-11-04T23:00:00.000Z"); // 18:00 EST, а не +168 часов
});
test("занятия: отменённое нельзя оплатить, оплата идемпотентна", () => {
  const fresh = { status: "scheduled", conducted: false, paid: false } as const;
  assert.throws(() => applyAction(fresh, "pay"), /not_conducted/);
  const cancelled = applyAction(fresh, "cancel");
  assert.deepEqual(allowedActions(cancelled), []);
  for (const a of ["pay", "conduct", "conduct_pay"] as const) assert.throws(() => applyAction(cancelled, a), /lesson_cancelled/);
  const paid = applyAction(fresh, "conduct_pay");
  assert.deepEqual(applyAction(paid, "pay"), paid);
  assert.throws(() => applyAction(paid, "cancel"), /already_conducted/);
  assert.equal(lessonLabel(paid).text, "Проведено и оплачено");
  assert.equal(lessonLabel(applyAction(fresh, "conduct")).tone, "orange");
  const conducted = applyAction(fresh, "conduct");
  assert.deepEqual(allowedActions(conducted), ["pay", "unconduct"]);
  assert.deepEqual(applyAction(conducted, "unconduct"), fresh);
  assert.throws(() => applyAction(paid, "unconduct"), /paid_cannot_unconduct/);
assert.deepEqual(allowedActions(applyAction(paid, "unpay")), ["pay", "unconduct"]);
});
test("финансы: отменённые не в доходе, оплата не удваивается", () => {
  const rows = [
    { status: "scheduled", conducted: true, paid: true, price: 20 },
    { status: "scheduled", conducted: true, paid: false, price: 15 },
    { status: "cancelled", conducted: false, paid: false, price: 99 },
    { status: "scheduled", conducted: false, paid: false, price: 50 },
  ];
  assert.deepEqual(totals(rows), { received: 20, pending: 15 });
});
test("формат теста: пример валиден, ключи не попадают в публичные вопросы", () => {
  assert.deepEqual(validateTest(example), []);
  const { questions, keys } = splitForImport(example);
  assert.ok(!JSON.stringify(questions).includes("correct"));
  assert.deepEqual(keys[1].correct, ["a", "c"]);
  assert.equal(keys[2].value, 5.5);
  const bad = structuredClone(example) as any; bad.questions[0].correct = "zzz"; bad.sourceKey = "X";
  assert.equal(validateTest(bad).length, 2);
});

test("формат теста: краткий текстовый ответ поддерживает несколько вариантов", () => {
  const t = { ...example, sourceKey: "short-text-example", questions: [{ id: "q1", type: "short_text", text: "Столица Беларуси?", correct: ["Минск", "минск"] }] };
  assert.deepEqual(validateTest(t), []);
  const split = splitForImport(t as any);
  assert.equal(split.questions[0].type, "short_text");
  assert.deepEqual(split.keys[0].accepted, ["Минск", "минск"]);
  assert.ok(!JSON.stringify(split.questions).includes("Минск"));
});
