import { useParams } from "react-router-dom"

export default function StudentPage() {
  const { folderId, pageId } = useParams()
  
  return (
    <div className="min-h-screen bg-gray-50 p-4">
      <h1 className="text-2xl font-bold">Страница ученика</h1>
      <p>Folder ID: {folderId}</p>
      <p>Page ID: {pageId}</p>
    </div>
  )
}