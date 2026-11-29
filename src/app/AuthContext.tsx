import { createContext, ReactNode, useContext, useEffect, useState } from "react";
import { authMessage, login, Role } from "../lib/telegram";
import { supabase } from "../lib/supabase";

type Ctx = { role: Role; tz: string; setTz: (tz: string) => void };
const C = createContext<Ctx | null>(null);
export const useAuth = () => { const v = useContext(C); if (!v) throw new Error("no auth"); return v; };

export function AuthProvider({ children }: { children: ReactNode }) {
  const [st, setSt] = useState<{ role?: Role; tz: string; error?: string }>({ tz: "Europe/Minsk" });
  useEffect(() => {
    (async () => {
      try {
        const role = await login();
        const { data } = await supabase.from("app_settings").select("timezone").eq("id", 1).single();
        setSt({ role, tz: data?.timezone ?? "Europe/Minsk" });
      } catch (e) { setSt({ tz: "Europe/Minsk", error: authMessage((e as Error).message) }); }
    })();
  }, []);
  if (st.error) return <div className="center card" role="alert">{st.error}</div>;
  if (!st.role) return <div className="center muted">Загрузка…</div>;
  return <C.Provider value={{ role: st.role, tz: st.tz, setTz: (tz) => setSt((s) => ({ ...s, tz })) }}>{children}</C.Provider>;
}
