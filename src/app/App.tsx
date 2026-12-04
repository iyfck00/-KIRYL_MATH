import { HashRouter, NavLink, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "./AuthContext";
import { Logo } from "../components/Logo";
import AdminHome from "../pages/admin/Home";
import Students from "../pages/admin/Students";
import StudentCard from "../pages/admin/StudentCard";
import Schedule from "../pages/admin/Schedule";
import Library from "../pages/admin/Library";
import Finance from "../pages/admin/Finance";
import AdminSettings from "../pages/admin/Settings";
import StudentHome from "../pages/student/Home";
import StudentSchedule from "../pages/student/Schedule";
import Tasks from "../pages/student/Tasks";
import TestRun from "../pages/student/TestRun";
import Results from "../pages/student/Results";
import StudentSettings from "../pages/student/Settings";

const ADMIN_NAV: [string, string, string][] = [
  ["/", "Главная", "⌂"], ["/library", "Библиотека", "▤"], ["/finance", "Финансы", "▥"], ["/settings", "Настройки", "⚙"],
];
const STUDENT_NAV: [string, string, string][] = [
  ["/", "Главная", "⌂"], ["/schedule", "Расписание", "▦"], ["/tasks", "Задания", "✓"], ["/settings", "Настройки", "⚙"],
];

function Shell() {
  const { role } = useAuth();
  const nav = role === "admin" ? ADMIN_NAV : STUDENT_NAV;
  return (
    <>
      <main>
        <Logo />
        {role === "admin" ? (
          <Routes>
            <Route path="/" element={<AdminHome />} /><Route path="/students" element={<Students />} /><Route path="/students/:id" element={<StudentCard />} />
            <Route path="/schedule" element={<Schedule />} /><Route path="/library" element={<Library />} /><Route path="/finance" element={<Finance />} />
            <Route path="/settings" element={<AdminSettings />} /><Route path="*" element={<Navigate to="/" />} />
          </Routes>
        ) : (
          <Routes>
            <Route path="/" element={<StudentHome />} /><Route path="/schedule" element={<StudentSchedule />} /><Route path="/tasks" element={<Tasks />} />
            <Route path="/task/:id" element={<TestRun />} /><Route path="/results" element={<Results />} /><Route path="/results/:id" element={<Results />} />
            <Route path="/settings" element={<StudentSettings />} /><Route path="*" element={<Navigate to="/" />} />
          </Routes>
        )}
      </main>
      <nav className="bottom" aria-label="Навигация">
        {nav.map(([to, label, icon]) => <NavLink key={to} to={to} end={to === "/"} className={({ isActive }) => (isActive ? "active" : "")}><span className="nav-icon" aria-hidden="true">{icon}</span><span>{label}</span></NavLink>)}
      </nav>
    </>
  );
}
export default function App() {
  return <AuthProvider><HashRouter><Shell /></HashRouter></AuthProvider>;
}
