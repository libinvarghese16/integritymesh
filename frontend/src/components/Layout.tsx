import { useState, type FormEvent, type ReactNode } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { DEMO } from '../api'
import { resetDemo } from '../demo/mockApi'
import { Icon } from './ui'

const NAV = [
  { to: '/', icon: 'home', label: 'Dashboard', end: true },
  { to: '/equipment', icon: 'assets', label: 'Assets' },
  { to: '/thickness', icon: 'cml', label: 'Thickness' },
  { to: '/field', icon: 'field', label: 'Field entry' },
]
const SOON = [{ icon: 'plan', label: 'Inspection plan' }, { icon: 'report', label: 'Reports' }, { icon: 'risk', label: 'RBI risk (Phase 3)' }]

export function Layout() {
  return (
    <div className="shell">
      <nav className="side" aria-label="Main">
        <div className="brand" style={{ alignItems: 'center', gap: 10, padding: '4px 6px 18px', color: '#fff' }}>
          <div style={{ width: 36, height: 36, borderRadius: 10, background: '#1D5BD8', display: 'flex', alignItems: 'center', justifyContent: 'center', font: "700 15px 'Space Grotesk',sans-serif", flex: 'none' }}>RI</div>
          <div className="brandName"><div style={{ font: "700 16px 'Space Grotesk',sans-serif" }}>RBI Integrity</div>
            <div style={{ fontSize: 11, color: '#8FA1B9' }}>Asset integrity suite</div></div>
        </div>
        {NAV.map(n => (
          <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => `nav${isActive ? ' active' : ''}`}>
            <Icon name={n.icon} /><span>{n.label}</span>
          </NavLink>
        ))}
        <div className="navGroup" style={{ marginTop: 14, padding: '0 12px 6px', fontSize: 11, fontWeight: 600, letterSpacing: '.06em', textTransform: 'uppercase', color: '#6F829C' }}>Coming next</div>
        {SOON.map(s => <span key={s.label} className="nav soon" aria-disabled="true" title="Planned for a later phase"><Icon name={s.icon} /><span>{s.label}</span></span>)}
        <div className="sideFoot" style={{ marginTop: 'auto', padding: 12, borderRadius: 12, background: '#15243A', color: '#A9B8CC', fontSize: 12 }}>
          <div style={{ color: '#fff', fontWeight: 600 }}>Code basis</div>API 570 · API 510 · API 653<br />Interval limits are editable settings
        </div>
      </nav>
      <div className="main">
        {DEMO && <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '8px 16px', background: '#FFF0D1', color: '#5A3A00', fontSize: 13 }}>
          <span style={{ flex: '1 1 220px' }}>Demo with sample plant data. Your changes stay on this device only.</span>
          <button className="btn" style={{ minHeight: 36 }} onClick={() => { resetDemo(); window.location.reload() }}>Reset demo data</button>
        </div>}
        <Outlet />
      </div>
    </div>
  )
}

export function TopBar({ crumb, title, actions }: { crumb: ReactNode; title: ReactNode; actions?: ReactNode }) {
  const [q, setQ] = useState('')
  const nav = useNavigate()
  const submit = (e: FormEvent) => { e.preventDefault(); nav(`/equipment?q=${encodeURIComponent(q)}`) }
  return (
    <header className="top">
      <div className="title">
        <div className="sm muted">{crumb}</div>
        <div className="h" style={{ fontSize: 18, fontWeight: 600 }}>{title}</div>
      </div>
      <form className="search" role="search" onSubmit={submit}>
        <Icon name="search" size={18} />
        <input type="search" placeholder="Search tag or name" aria-label="Search equipment" value={q} onChange={e => setQ(e.target.value)} />
      </form>
      <button className="btn icon narrow" aria-label="Search" onClick={() => nav('/equipment')}><Icon name="search" size={18} /></button>
      {actions}
    </header>
  )
}
