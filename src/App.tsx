import { BrowserRouter, Routes, Route } from "react-router-dom"
import RootLayout from "./RootLayout"
import GradeFiveCourse from "./GradeFiveCourse"
import StudentPage from "./components/StudentPage"
import AdminTheory from "./components/AdminTheory"
import Home from "./components/Home"

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<RootLayout />} index={true}>
          <Route index element={<Home />} />
          <Route path="student/:folderId/page/:pageId" element={<StudentPage />} />
          <Route path="grade-five/course" element={<GradeFiveCourse />} />
          <Route path="admin/theory" element={<AdminTheory />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}

export default App