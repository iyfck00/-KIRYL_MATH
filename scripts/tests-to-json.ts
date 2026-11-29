// Преобразует все src/data/tasks/*.ts в JSON-файлы в папке tests-json/ — их загружают в приложении (Библиотека → Импортировать тест).
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { validateTest } from "../src/domain/testFormat.ts";
const dir = new URL("../src/data/tasks/", import.meta.url);
mkdirSync(new URL("../tests-json/", import.meta.url), { recursive: true });
let bad = 0;
for (const f of readdirSync(dir).filter((x) => x.endsWith(".ts"))) {
  const t = (await import(new URL(f, dir).href)).default;
  const errs = validateTest(t);
  if (errs.length) { bad++; console.error(`✗ ${f}\n  ${errs.join("\n  ")}`); continue; }
  writeFileSync(new URL(`../tests-json/${f.replace(/\.ts$/, ".json")}`, import.meta.url), JSON.stringify(t, null, 2));
  console.log(`✓ ${f} → tests-json/${f.replace(/\.ts$/, ".json")}`);
}
process.exit(bad ? 1 : 0);
