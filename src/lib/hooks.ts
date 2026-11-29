import { useCallback, useEffect, useState } from "react";
import { humanError } from "./api";

export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [s, set] = useState<{ data: T | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: true });
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    set((x) => ({ ...x, loading: true, error: null }));
    fn().then((d) => live && set({ data: d, error: null, loading: false })).catch((e) => live && set({ data: null, error: humanError(e), loading: false }));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n]);
  const reload = useCallback(() => setN((x) => x + 1), []);
  return { ...s, reload };
}
/** Обёртка для действий: блокирует повторные нажатия, показывает ошибку. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(fn: () => Promise<unknown>): Promise<boolean> {
    if (busy) return false;
    setBusy(true); setError(null);
    try { await fn(); return true; } catch (e) { setError(humanError(e)); return false; } finally { setBusy(false); }
  }
  return { busy, error, run, setError };
}
