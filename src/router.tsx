import { Navigate, Route, Routes } from 'react-router-dom'
import Overview from './pages/Overview'
import Records from './pages/Records'
import Workbench from './pages/Workbench'
import Handoff from './pages/Handoff'
import Patrol from './pages/Patrol'
import { routes } from './core/workspace'

export default function WorkspaceRoutes() {
  return <Routes>
    <Route path={routes[0]} element={<Overview />} />
    <Route path={routes[1]} element={<Records />} />
    <Route path={routes[2]} element={<Workbench />} />
    <Route path={routes[3]} element={<Handoff />} />
    <Route path={routes[4]} element={<Patrol />} />
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes>
}
