import { createBrowserRouter, Outlet, RouterProvider } from 'react-router-dom'
import Layout from './components/Layout'
import ViewPage from './pages/ViewPage'
import NotFound from './pages/NotFound'
import LoginPage from './pages/LoginPage'
import CommitsListPage from './pages/git/CommitsListPage'
import CommitDetailPage from './pages/git/CommitDetailPage'
import StatusPage from './pages/git/StatusPage'
import { GitInfoProvider } from './git/GitInfoContext'
import { CapabilitiesProvider } from './capabilities/CapabilitiesContext'
import GitGate from './git/GitGate'

// The app proper. It sits under GitInfoProvider and CapabilitiesProvider,
// which fetch once on mount; because /login lives outside them, logging in
// remounts the providers and both are fetched again, now with a session.
function AppShell() {
  return (
    <GitInfoProvider>
      <CapabilitiesProvider>
        <Outlet />
      </CapabilitiesProvider>
    </GitInfoProvider>
  )
}

// A data router, so the editor can block navigation while there are unsaved
// changes (useBlocker needs one).
const routes = [
  { path: '/login', element: <LoginPage /> },
  {
    element: <AppShell />,
    children: [
      {
        path: '/',
        element: <Layout />,
        children: [
          { index: true, element: <ViewPage /> },
          { path: 'view/*', element: <ViewPage /> },
          { path: 'git/commits', element: <GitGate><CommitsListPage /></GitGate> },
          { path: 'git/commits/:sha', element: <GitGate><CommitDetailPage /></GitGate> },
          { path: 'git/status', element: <GitGate><StatusPage /></GitGate> },
          { path: '*', element: <NotFound /> },
        ],
      },
    ],
  },
]

const router = createBrowserRouter(routes)

export default function App() {
  return <RouterProvider router={router} />
}
