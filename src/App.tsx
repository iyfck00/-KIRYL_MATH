import { BrowserRouter, Routes, Route } from "react-router-dom"
import RootLayout from "./RootLayout"
import GradeFiveCourse from "./GradeFiveCourse"
import StudentPage from "./components/StudentPage"
import AdminTheory from "./components/AdminTheory"

function App() {
  return (
    <BrowserRouter basename= "-KIRYL_MATH"> 
      <Routes> 
        <Route path="/" element={<RootLayout />}>
          <Route index element={<h1>Math Supabase Project</h1>} />
          <Route path="student/:folderId/page/:pageId" element={<StudentPage />} />
          <Route path="grade-five/course" element={<GradeFiveCourse />} />
          <Route path="admin/theory" element={<AdminTheory />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}

export default App