import { defineTest } from "../../domain/testFormat.ts";
// Пример файла теста. Подробности формата — в README, раздел «Как создавать тесты».
export default defineTest({
  sourceKey: "algebra-7-linear-equations-01",
  title: "Линейные уравнения",
  subject: "Математика",
  grade: 7,
  topic: "Линейные уравнения",
  description: "Короткая проверка: решение линейных уравнений с одной переменной.",
  durationMin: 10,
  showAnswers: true,
  questions: [
    { id: "q1", type: "single", text: "Решите уравнение: 3x + 5 = 20", options: [{ id: "a", text: "x = 3" }, { id: "b", text: "x = 5" }, { id: "c", text: "x = 25/3" }], correct: "b" },
    { id: "q2", type: "multiple", text: "Какие числа являются корнем уравнения x² = 9?", options: [{ id: "a", text: "−3" }, { id: "b", text: "0" }, { id: "c", text: "3" }, { id: "d", text: "9" }], correct: ["a", "c"] },
    { id: "q3", type: "number", text: "Найдите x: 2x − 7 = 4 (округлите до десятых)", correct: 5.5, tolerance: 0.05 },
  ],
});
