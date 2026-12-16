import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { TopBar } from '../components/Layout'
import { Chip, ErrorBox, Kpi, Loading, useAsync } from '../components/ui'
import { dayOf, fmt, fmtLife, monShort } from '../format'

const SECTORS = [['all', 'All sites'], ['refinery', 'Refinery'], ['chemical', 'Chemical'], ['power', 'Power']]
const BAND_COLORS = ['#B42318', '#E07A2E', '#E8B931', '#3D8B63', '#1D5BD8']

export default function Dashboard() {
  const [sector, setSector] = useState('all')
  const { data, error, loading } = useAsync(() => api.dashboard(sector), [sector])
  const maxBand = Math.max(1, ...(data?.life_bands.map(b => b.count) ?? [1]))

  return (
    <>
      <TopBar crumb="Integrity overview" title="Dashboard" />
      <div className="content">
        <section style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: '12px 16px' }}>
          <div style={{ flex: '1 1 260px', minWidth: 0 }}>
            <h1 className="h" style={{ fontSize: 28, fontWeight: 700 }}>Integrity overview</h1>
            <p className="muted" style={{ margin: '4px 0 0' }}>Thickness monitoring across your piping, vessels and tanks.</p>
          </div>
          <div role="group" aria-label="Sector" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {SECTORS.map(([k, label]) => (
              <button key={k} className={`btn pill${sector === k ? ' pri' : ''}`} aria-pressed={sector === k} onClick={() => setSector(k)}>{label}</button>
            ))}
          </div>
        </section>

        {error && <ErrorBox msg={error} />}
        {loading && !data && <Loading />}
        {data && <>
          <section className="k2 k4" aria-label="Key figures">
            <Kpi label="Equipment tracked" value={data.kpis.equipment} note={`${data.kpis.cmls} CMLs`} />
            <Kpi label="Active CMLs" value={data.kpis.cmls.toLocaleString()} note="Each with its own trend" />
            <Kpi label="Overdue inspections" value={data.kpis.overdue} tone={data.kpis.overdue ? '#A51C12' : undefined} note="Past next due date" />
            <Kpi label="Near t-required" value={data.kpis.near_t_required} tone={data.kpis.near_t_required ? '#7A4E00' : undefined} note="Remaining life under 2 years" />
          </section>

          <section className="g3">
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="cardHead"><h2 className="h" style={{ fontSize: 17 }}>Inspections due in the next 90 days</h2><Link to="/equipment" className="sm" style={{ fontWeight: 600 }}>All equipment</Link></div>
              {data.due.length === 0 && <p className="muted" style={{ margin: 0 }}>Nothing due in the next 90 days.</p>}
              {data.due.map(d => (
                <Link key={d.equipment_id} to={`/equipment/${d.equipment_id}`} className="row">
                  <div className="datebox"><span style={{ fontSize: 10, fontWeight: 600, color: '#56657A' }}>{monShort(d.next_due)}</span><span className="num" style={{ fontWeight: 700, lineHeight: 1 }}>{dayOf(d.next_due)}</span></div>
                  <div style={{ flex: '1 1 150px', minWidth: 0 }}><div style={{ fontWeight: 600 }}>{d.tag} {d.name}</div><div className="sm muted">Thickness survey, {d.cml_count} CMLs</div></div>
                  {d.overdue ? <Chip status="alert">Overdue</Chip> : <Chip status="monitor">Due soon</Chip>}
                </Link>
              ))}
            </div>
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div><h2 className="h" style={{ fontSize: 17 }}>Remaining life spread</h2><p className="sm muted" style={{ margin: '2px 0 0' }}>Equipment by governing remaining life</p></div>
              {data.life_bands.map((b, i) => (
                <div key={b.band} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span className="sm" style={{ width: 64, flex: 'none', fontWeight: 500 }}>{b.band}</span>
                  <div className="bar" role="img" aria-label={`${b.band}: ${b.count}`}><div style={{ width: `${(b.count / maxBand) * 100}%`, background: BAND_COLORS[i] }} /></div>
                  <span className="sm num" style={{ width: 32, textAlign: 'right', fontWeight: 600 }}>{b.count}</span>
                </div>
              ))}
            </div>
          </section>

          <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div className="cardHead" style={{ marginBottom: 6 }}><h2 className="h" style={{ fontSize: 17 }}>Highest short-term corrosion rates</h2><Link to="/thickness" className="sm" style={{ fontWeight: 600 }}>All CMLs</Link></div>
            {data.top_rates.map(r => (
              <Link key={r.id} to={`/cml/${r.id}`} className="listRow">
                <div style={{ flex: '1 1 200px', minWidth: 0 }}><div style={{ fontWeight: 600 }}>{r.code} {r.location}</div><div className="sm muted">{r.equipment_tag} {r.equipment_name}</div></div>
                <div className="num" style={{ width: 96 }}><div style={{ fontWeight: 600 }}>{fmt(r.assessment.short_term_rate, 3)}</div><div className="sm muted">mm/y</div></div>
                <div className="num" style={{ width: 80 }}><div style={{ fontWeight: 600 }}>{fmtLife(r.assessment)}</div><div className="sm muted">RL</div></div>
                <Chip status={r.assessment.status} />
              </Link>
            ))}
          </section>
        </>}
      </div>
    </>
  )
}
