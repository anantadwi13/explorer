import { BrowserRouter, Routes, Route } from 'react-router-dom'
import Layout from './components/Layout'
import ViewPage from './pages/ViewPage'
import NotFound from './pages/NotFound'
import LoginPage from './pages/LoginPage'
import CommitsListPage from './pages/git/CommitsListPage'
import CommitDetailPage from './pages/git/CommitDetailPage'
import StatusPage from './pages/git/StatusPage'
import { GitInfoProvider } from './git/GitInfoContext'
import GitGate from './git/GitGate'

// The app proper. It sits under GitInfoProvider, which fetches once on mount;
// because /login lives outside it, logging in remounts the provider and the
// git info is fetched again, now with a session.
function AppRoutes() {
  return (
    <GitInfoProvider>
      <Routes>
        <Route path="/" element={<Layout />}>
          <Route index element={<ViewPage />} />
          <Route path="view/*" element={<ViewPage />} />
          <Route path="git/commits" element={<GitGate><CommitsListPage /></GitGate>} />
          <Route path="git/commits/:sha" element={<GitGate><CommitDetailPage /></GitGate>} />
          <Route path="git/status" element={<GitGate><StatusPage /></GitGate>} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </GitInfoProvider>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="*" element={<AppRoutes />} />
      </Routes>
    </BrowserRouter>
  )
}
