import { useEffect } from "react";
import { HashRouter, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { AuthProvider, useAuth } from "./AuthContext";
import { ThemeProvider } from "./ThemeContext";
import { Logo } from "../components/Logo";
import AdminHome from "../pages/admin/Home";
import Students from "../pages/admin/Students";
import StudentCard from "../pages/admin/StudentCard";
import Schedule from "../pages/admin/Schedule";
import Library from "../pages/admin/Library";
import AdminTheory from "../pages/admin/Theory";
import Finance from "../pages/admin/Finance";
import AdminSettings from "../pages/admin/Settings";
import StudentHome from "../pages/student/Home";
import StudentSchedule from "../pages/student/Schedule";
import StudentFinance from "../pages/student/Finance";
import Tasks from "../pages/student/Tasks";
import TestRun from "../pages/student/TestRun";
import Results from "../pages/student/Results";
import StudentSettings from "../pages/student/Settings";
import StudentTheory from "../pages/student/Theory";

const ADMIN_NAV: [string, string, string][] = [
  ["/", "Главная", "⌂"], ["/library", "Библиотека", "▤"], ["/theory", "Теория", "▧"], ["/schedule", "Расписание", "▦"], ["/settings", "Настройки", "⚙"],
];
const STUDENT_NAV: [string, string, string][] = [
  ["/", "Главная", "⌂"], ["/schedule", "Расписание", "▦"], ["/tasks", "Задания", "✓"], ["/theory", "Теория", "▧"], ["/finance", "Финансы", "₽"], ["/settings", "Настройки", "⚙"],
];

function BackControl() {
  const location = useLocation();
  const navigate = useNavigate();
  const visible = location.pathname !== "/";
  useEffect(() => {
    const back = (window as unknown as { Telegram?: { WebApp?: { BackButton?: { show(): void; hide(): void; onClick(fn: () => void): void; offClick(fn: () => void): void } } } }).Telegram?.WebApp?.BackButton;
    if (!back) return;
    const goBack = () => { const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0; idx > 0 ? navigate(-1) : navigate("/"); };
    if (visible) { back.show(); back.onClick(goBack); } else back.hide();
    return () => { back.offClick(goBack); back.hide(); };
  }, [location.pathname, navigate, visible]);
  if (!visible) return null;
  return <button className="back-control" onClick={() => { const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0; idx > 0 ? navigate(-1) : navigate("/"); }} aria-label="Назад">← <span>Назад</span></button>;
}

function Shell() {
  const { role } = useAuth();
  const nav = role === "admin" ? ADMIN_NAV : STUDENT_NAV;
  const location = useLocation();
  return (
    <>
      <main>
        <Logo />
        <BackControl />
        {role === "admin" ? (
          <div className="page-transition" key={location.pathname}><Routes>
            <Route path="/" element={<AdminHome />} /><Route path="/students" element={<Students />} /><Route path="/students/:id" element={<StudentCard />} />
            <Route path="/schedule" element={<Schedule />} /><Route path="/library" element={<Library />} /><Route path="/theory" element={<AdminTheory />} /><Route path="/finance" element={<Finance />} />
            <Route path="/settings" element={<AdminSettings />} /><Route path="*" element={<Navigate to="/" />} />
          </Routes></div>
        ) : (
          <div className="page-transition" key={location.pathname}><Routes>
            <Route path="/" element={<StudentHome />} /><Route path="/schedule" element={<StudentSchedule />} /><Route path="/tasks" element={<Tasks />} />
            <Route path="/task/:id" element={<TestRun />} /><Route path="/theory" element={<StudentTheory />} /><Route path="/finance" element={<StudentFinance />} /><Route path="/results" element={<Results />} /><Route path="/results/:id" element={<Results />} />
            <Route path="/settings" element={<StudentSettings />} /><Route path="*" element={<Navigate to="/" />} />
          </Routes></div>
        )}
      </main>
      <nav className="bottom" aria-label="Навигация">
        {nav.map(([to, label, icon]) => <NavLink key={to} to={to} end={to === "/"} className={({ isActive }) => (isActive ? "active" : "")}><span className="nav-icon" aria-hidden="true">{icon}</span><span>{label}</span></NavLink>)}
      </nav>
    </>
  );
}
export default function App() {
  return <AuthProvider><ThemeProvider><HashRouter><Shell /></HashRouter></ThemeProvider></AuthProvider>;
}
