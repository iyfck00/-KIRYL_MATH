import { Outlet } from "react-router-dom"

export default function RootLayout() {
  return (
    <div className="min-h-screen bg-gray-50">
      {/* Здесь будет шапка, навигация и основной контент */}
      <Outlet />
    </div>
  )
}