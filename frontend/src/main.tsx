import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, MemoryRouter, Route, Routes } from 'react-router-dom'
import { DEMO } from './api'
import { Layout } from './components/Layout'
import Assets from './pages/Assets'
import CmlPage from './pages/CmlPage'
import Dashboard from './pages/Dashboard'
import EquipmentPage from './pages/EquipmentPage'
import Field from './pages/Field'
import Thickness from './pages/Thickness'
import './styles.css'

const Router = DEMO ? MemoryRouter : BrowserRouter

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Router>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Dashboard />} />
          <Route path="equipment" element={<Assets />} />
          <Route path="equipment/:id" element={<EquipmentPage />} />
          <Route path="thickness" element={<Thickness />} />
          <Route path="cml/:id" element={<CmlPage />} />
          <Route path="field" element={<Field />} />
          <Route path="*" element={<div className="content"><h1 className="h">Page not found</h1></div>} />
        </Route>
      </Routes>
    </Router>
  </StrictMode>,
)
