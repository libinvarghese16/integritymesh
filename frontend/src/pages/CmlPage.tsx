import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api, type Assessment, type ReadingOut } from '../api'
import { TopBar } from '../components/Layout'
import { TrendChart } from '../components/TrendChart'
import { Chip, ErrorBox, Icon, Kpi, Loading, useAsync } from '../components/ui'
import { fmt, fmtDate, fmtLife, fmtMonth, parseDate } from '../format'

const yrs = (a: string, b: string) => (parseDate(b).getTime() - parseDate(a).getTime()) / (365.25 * 864e5)

function calcSteps(rs: ReadingOut[], a: Assessment) {
  const s = [...rs].sort((x, y) => x.taken_on.localeCompare(y.taken_on))
  const steps: { k: string; v: string; f: string }[] = []
  if (s.length >= 2) {
    const f = s[0], l = s[s.length - 1], p = s[s.length - 2]
    steps.push({ k: 'Long-term rate', v: `${fmt(a.long_term_rate, 3)} mm/y`, f: `(${fmt(f.minimum)} − ${fmt(l.minimum)}) ÷ ${yrs(f.taken_on, l.taken_on).toFixed(1)} yr` })
    steps.push({ k: 'Short-term rate', v: `${fmt(a.short_term_rate, 3)} mm/y`, f: `(${fmt(p.minimum)} − ${fmt(l.minimum)}) ÷ ${yrs(p.taken_on, l.taken_on).toFixed(1)} yr` })
  }
  if (a.regression_rate !== null) steps.push({ k: 'Regression rate (reference)', v: `${fmt(a.regression_rate, 3)} mm/y`, f: 'Least-squares slope through all surveys' })
  steps.push({ k: 'Governing rate', v: `${fmt(a.governing_rate, 3)} mm/y`, f: `Basis: ${a.rate_basis}` })
  steps.push({ k: 'Remaining life', v: fmtLife(a), f: a.governing_rate ? `(${fmt(a.t_actual)} − ${fmt(a.t_required)}) ÷ ${fmt(a.governing_rate, 3)}` : 'Needs a corrosion rate' })
  if (a.interval) steps.push({ k: 'Next inspection', v: a.interval.interval_years !== null ? `${a.interval.interval_years.toFixed(1)} yr` : 'Owner-defined', f: a.interval.explanation })
  return steps
}

export default function CmlPage() {
  const id = Number(useParams().id)
  const { data, error, loading, reload } = useAsync(() => api.cml(id), [id])
  const [busy, setBusy] = useState<number | null>(null)
  const [armed, setArmed] = useState<number | null>(null)

  if (error) return <><TopBar crumb="CML" title="CML" /><div className="content"><ErrorBox msg={error} /></div></>
  if (loading && !data) return <><TopBar crumb="CML" title="CML" /><div className="content"><Loading /></div></>
  if (!data) return null
  const a = data.assessment
  const life = a.remaining_life
  const lifeTone = a.status === 'alert' ? { bg: '#FFF4F2', bd: '#F4B8B0', c: '#A51C12' } : a.status === 'monitor' ? { bg: '#FFF7E6', bd: '#F5D9A0', c: '#7A4E00' } : null

  async function remove(rid: number) {
    if (armed !== rid) { setArmed(rid); return }
    setBusy(rid)
    try { await api.deleteReading(rid); setArmed(null); reload() } finally { setBusy(null) }
  }

  return (
    <>
      <TopBar crumb={<><Link to={`/equipment/${data.equipment_id}`}>{data.equipment_tag}</Link> · CMLs</>} title={data.code} />
      <div className="content">
        <section style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: 16 }}>
          <div style={{ flex: '1 1 300px', minWidth: 0 }}>
            <h1 className="h" style={{ fontSize: 26, fontWeight: 700 }}>{data.code} remaining life</h1>
            <p className="muted" style={{ margin: '4px 0 0' }}>{data.location}, {data.equipment_tag}. Each reading uses the minimum of the points measured.{data.injection_point && ' Injection point.'}</p>
          </div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <Chip status={a.status} />
            <Link className="btn pri" to={`/field?equipment=${data.equipment_id}&cml=${data.id}`}><Icon name="plus" size={18} />Add reading</Link>
          </div>
        </section>

        {a.warnings.length > 0 && <div className={`card ${a.status === 'alert' ? 'alert' : 'monitor'}`} role="status" style={{ border: 0 }}>
          {a.warnings.map(w => <div key={w}>{w}</div>)}</div>}

        <section className="k2 k4" aria-label="Results">
          <div className="card kpi" style={lifeTone ? { background: lifeTone.bg, borderColor: lifeTone.bd } : undefined}>
            <div className="sm" style={{ fontWeight: 500, color: lifeTone?.c ?? '#56657A' }}>Remaining life</div>
            <div className="h num v" style={{ color: lifeTone?.c }}>{fmtLife(a)}</div>
            <div className="sm" style={{ color: lifeTone?.c ?? '#56657A' }}>{life !== null && a.retirement_date ? `Reaches t-required ${fmtMonth(a.retirement_date)}` : a.t_required_basis}</div>
          </div>
          <Kpi label="Next inspection" value={fmtMonth(a.next_due)} note={a.interval?.governed_by} />
          <Kpi label="Governing rate" value={fmt(a.governing_rate, 3)} note={`mm/y, ${a.rate_basis}`} />
          <Kpi label="Latest thickness" value={a.t_actual !== null ? `${fmt(a.t_actual)} mm` : '–'} note={a.percent_of_nominal ? `${a.percent_of_nominal}% of nominal ${a.nominal_thickness}` : `t-required ${fmt(a.t_required)} mm`} />
        </section>

        <section className="g3">
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <h2 className="h" style={{ fontSize: 17 }}>Thickness trend</h2>
            <TrendChart readings={data.readings} a={a} />
          </div>
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <h2 className="h" style={{ fontSize: 17 }}>How this was calculated</h2>
            {calcSteps(data.readings, a).map(s => (
              <div key={s.k} style={{ padding: 12, borderRadius: 12, background: '#F6F8FB' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'baseline' }}><span style={{ fontWeight: 600 }}>{s.k}</span><span className="num h" style={{ fontWeight: 700, fontSize: 16, whiteSpace: 'nowrap' }}>{s.v}</span></div>
                <div className="sm muted num" style={{ marginTop: 2 }}>{s.f}</div>
              </div>
            ))}
            <p className="sm muted" style={{ margin: 0 }}>t-required {fmt(a.t_required)} mm ({a.t_required_basis}). Interval limits are editable settings: check them against your licensed code edition.</p>
          </div>
        </section>

        <section className="card flush">
          <h2 className="h" style={{ fontSize: 17, padding: 16 }}>Reading history</h2>
          <div className="scrollX"><table className="data" style={{ minWidth: 560 }}>
            <thead><tr><th scope="col">Date</th><th scope="col">Values (mm)</th><th scope="col" className="r">Min (mm)</th><th scope="col">Method</th><th scope="col"><span className="sm">Actions</span></th></tr></thead>
            <tbody>{data.readings.map(r => (
              <tr key={r.id}>
                <td style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{fmtDate(r.taken_on)}</td>
                <td className="num">{r.values.map(v => v.toFixed(2)).join(' · ')}</td>
                <td className="r num" style={{ fontWeight: 700 }}>{r.minimum.toFixed(2)}</td>
                <td>{[r.method, r.probe].filter(Boolean).join(', ')}</td>
                <td>{armed === r.id
                  ? <button className="btn" style={{ color: '#A51C12', borderColor: '#F4B8B0' }} disabled={busy === r.id} onClick={() => remove(r.id)} onBlur={() => setArmed(null)} autoFocus>Delete?</button>
                  : <button className="btn icon" aria-label={`Delete reading of ${fmtDate(r.taken_on)}`} onClick={() => remove(r.id)}><Icon name="trash" size={18} /></button>}</td>
              </tr>))}</tbody>
          </table></div>
        </section>
      </div>
    </>
  )
}
