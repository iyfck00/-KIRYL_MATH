import { defineTest } from "../../domain/testFormat.ts";

export default defineTest({
  sourceKey: "integers-grade-6-addition-subtraction-negative-01",
  title: "Сложение и вычитание отрицательных чисел",
  subject: "Математика",
  grade: 6,
  topic: "Сложение и вычитание отрицательных чисел",
  description: "Тренировочный тест на сложение и вычитание положительных и отрицательных чисел.",
  durationMin: 15,
  showAnswers: true,
  questions: [
    {
      id: "q1",
      type: "single",
      text: "Вычислите: −5 + (−3)",
      options: [
        { id: "a", text: "−8" },
        { id: "b", text: "−2" },
        { id: "c", text: "8" },
        { id: "d", text: "2" }
      ],
      correct: "a"
    },
    {
      id: "q2",
      type: "single",
      text: "Вычислите: −7 + 12",
      options: [
        { id: "a", text: "−19" },
        { id: "b", text: "19" },
        { id: "c", text: "5" },
        { id: "d", text: "−5" }
      ],
      correct: "c"
    },
    {
      id: "q3",
      type: "single",
      text: "Вычислите: 8 + (−13)",
      options: [
        { id: "a", text: "21" },
        { id: "b", text: "−5" },
        { id: "c", text: "5" },
        { id: "d", text: "−21" }
      ],
      correct: "b"
    },
    {
      id: "q4",
      type: "single",
      text: "Вычислите: −15 − 6",
      options: [
        { id: "a", text: "−9" },
        { id: "b", text: "9" },
        { id: "c", text: "−21" },
        { id: "d", text: "21" }
      ],
      correct: "c"
    },
    {
      id: "q5",
      type: "single",
      text: "Вычислите: −9 − (−4)",
      options: [
        { id: "a", text: "−13" },
        { id: "b", text: "−5" },
        { id: "c", text: "5" },
        { id: "d", text: "13" }
      ],
      correct: "b"
    },
    {
      id: "q6",
      type: "single",
      text: "Вычислите: 14 − (−8)",
      options: [
        { id: "a", text: "6" },
        { id: "b", text: "−22" },
        { id: "c", text: "22" },
        { id: "d", text: "−6" }
      ],
      correct: "c"
    },
    {
      id: "q7",
      type: "single",
      text: "Вычислите: −18 + 25 − 12",
      options: [
        { id: "a", text: "−5" },
        { id: "b", text: "19" },
        { id: "c", text: "−55" },
        { id: "d", text: "5" }
      ],
      correct: "a"
    },
    {
      id: "q8",
      type: "single",
      text: "Вычислите: −6 − (−11) + (−4)",
      options: [
        { id: "a", text: "−21" },
        { id: "b", text: "1" },
        { id: "c", text: "−9" },
        { id: "d", text: "9" }
      ],
      correct: "b"
    },
    {
      id: "q9",
      type: "single",
      text: "Температура утром была −7 °C. Днём она повысилась на 12 °C, а вечером понизилась на 9 °C. Какая температура стала вечером?",
      options: [
        { id: "a", text: "−4 °C" },
        { id: "b", text: "14 °C" },
        { id: "c", text: "−28 °C" },
        { id: "d", text: "4 °C" }
      ],
      correct: "a"
    },
    {
      id: "q10",
      type: "single",
      text: "Вычислите: −24 − (−15) + (−8) − (−6)",
      options: [
        { id: "a", text: "−41" },
        { id: "b", text: "−11" },
        { id: "c", text: "11" },
        { id: "d", text: "−23" }
      ],
      correct: "b"
    }
  ]
});
