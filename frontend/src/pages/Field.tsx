import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { api, ApiError, type Assessment, type NewReading } from '../api'
import { TopBar } from '../components/Layout'
import { Chip, Icon, useAsync } from '../components/ui'
import { fmt, fmtLife, todayIso } from '../format'

const QUEUE_KEY = 'rbi.offlineReadings'
type Queued = { cmlId: number; label: string; body: NewReading }
const loadQueue = (): Queued[] => { try { return JSON.parse(localStorage.getItem(QUEUE_KEY) ?? '[]') } catch { return [] } }
const saveQueue = (q: Queued[]) => localStorage.setItem(QUEUE_KEY, JSON.stringify(q))

const DEFAULT_POINTS = ['0° (top)', '90°', '180° (bottom)', '270°']

export default function Field() {
  const [params, setParams] = useSearchParams()
  const eqId = Number(params.get('equipment')) || null
  const cmlId = Number(params.get('cml')) || null
  const nav = useNavigate()

  const eqs = useAsync(() => api.equipment(), [])
  const detail = useAsync(() => (eqId ? api.equipmentDetail(eqId) : Promise.resolve(null)), [eqId])
  const cmls = detail.data?.cmls ?? []
  const cml = cmls.find(c => c.id === cmlId) ?? null

  const [date, setDate] = useState(todayIso())
  const [points, setPoints] = useState<string[]>(['', '', '', ''])
  const [labels, setLabels] = useState<string[]>(DEFAULT_POINTS)
  const [meta, setMeta] = useState({ instrument: '', probe: '5 MHz dual element', surface_temperature: '', inspector: '', notes: '' })
  const [preview, setPreview] = useState<Assessment | null>(null)
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null)
  const [queue, setQueue] = useState<Queued[]>(loadQueue)
  const [online, setOnline] = useState(navigator.onLine)

  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false)
    window.addEventListener('online', on); window.addEventListener('offline', off)
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off) }
  }, [])

  const values = useMemo(() => points.map(p => parseFloat(p)).filter(v => !isNaN(v) && v > 0), [points])
  const tmin = values.length ? Math.min(...values) : null

  useEffect(() => {
    setPreview(null)
    if (!cmlId || !values.length || !online) return
    const t = setTimeout(() => { api.preview(cmlId, { taken_on: date, values }).then(setPreview, () => setPreview(null)) }, 300)
    return () => clearTimeout(t)
  }, [cmlId, date, values, online])

  const pick = (k: 'equipment' | 'cml', v: string) => {
    const p = new URLSearchParams(params)
    if (v) p.set(k, v); else p.delete(k)
    if (k === 'equipment') p.delete('cml')
    setParams(p, { replace: true })
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setMsg(null)
    if (!cmlId || !cml) return setMsg({ kind: 'error', text: 'Choose a CML first.' })
    if (!values.length) return setMsg({ kind: 'error', text: 'Enter at least one thickness value.' })
    const body: NewReading = { taken_on: date, values, method: 'UT', instrument: meta.instrument || undefined, probe: meta.probe || undefined,
      surface_temperature: meta.surface_temperature ? Number(meta.surface_temperature) : null, inspector: meta.inspector || undefined, notes: meta.notes || undefined }
    try {
      await api.addReading(cmlId, body)
      nav(`/cml/${cmlId}`)
    } catch (err) {
      if (err instanceof ApiError) return setMsg({ kind: 'error', text: err.message })
      const q = [...queue, { cmlId, label: `${cml.equipment_tag} ${cml.code} ${date}`, body }]
      setQueue(q); saveQueue(q)
      setMsg({ kind: 'ok', text: 'No connection: the reading is saved on this device and will be sent when you sync.' })
      setPoints(points.map(() => ''))
    }
  }

  async function sync() {
    const left: Queued[] = []
    const failed: string[] = []
    for (const item of queue) {
      try { await api.addReading(item.cmlId, item.body) } catch (err) {
        if (err instanceof ApiError) failed.push(`${item.label}: ${err.message}`); else left.push(item)
      }
    }
    setQueue(left); saveQueue(left)
    setMsg(failed.length ? { kind: 'error', text: `Not accepted: ${failed.join('; ')}` }
      : left.length ? { kind: 'error', text: 'Still offline. Try again when connected.' } : { kind: 'ok', text: 'All saved readings were sent.' })
    detail.reload()
  }

  const check = preview && (() => {
    const prev = cml?.assessment.t_actual ?? null
    if (preview.status === 'alert') return { cls: 'alert' as const, label: preview.t_actual !== null && preview.t_required !== null && preview.t_actual <= preview.t_required ? 'Below t-required' : 'Alert', bg: '#FFF4F2', bd: '#F4B8B0' }
    if (prev !== null && tmin !== null && tmin > prev + 0.05) return { cls: 'monitor' as const, label: 'Check reading', bg: '#FFF7E6', bd: '#F5D9A0', note: 'Thicker than the last survey. Confirm probe position and calibration.' }
    if (preview.status === 'monitor') return { cls: 'monitor' as const, label: 'Monitor', bg: '#FFF7E6', bd: '#F5D9A0' }
    return { cls: 'ok' as const, label: 'Within limits', bg: '#fff', bd: '#E1E6ED' }
  })()

  return (
    <>
      <TopBar crumb="Field survey" title="Thickness entry" />
      <div className="content">
        {(!online || queue.length > 0) && (
          <div className="banner" role="status"><Icon name="wifi" size={18} />
            <span style={{ flex: '1 1 200px' }}>{!online ? 'You are offline. ' : ''}{queue.length} reading{queue.length === 1 ? '' : 's'} saved on this device{queue.length ? ', waiting to sync.' : '.'}</span>
            {queue.length > 0 && online && <button className="btn" onClick={sync}>Sync now</button>}
          </div>)}
        <section style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 12 }}>
          <div style={{ flex: '1 1 260px', minWidth: 0 }}>
            <h1 className="h" style={{ fontSize: 26, fontWeight: 700 }}>Record thickness reading</h1>
            <p className="muted" style={{ margin: '4px 0 0' }}>{cml ? `${cml.code}, ${cml.location}, ${cml.equipment_tag}` : 'Choose the equipment and CML you are measuring.'}</p>
          </div>
        </section>
        {msg && <div className={msg.kind === 'error' ? 'error' : 'card ok'} role="alert" style={msg.kind === 'ok' ? { border: 0 } : undefined}>{msg.text}</div>}

        <section className="g3">
          <form className="card" style={{ display: 'flex', flexDirection: 'column', gap: 18 }} onSubmit={submit}>
            <div className="g2">
              <label className="field">Equipment
                <select value={eqId ?? ''} onChange={e => pick('equipment', e.target.value)} required>
                  <option value="">Choose…</option>
                  {eqs.data?.map(e => <option key={e.id} value={e.id}>{e.tag} {e.name}</option>)}
                </select></label>
              <label className="field">CML
                <select value={cmlId ?? ''} onChange={e => pick('cml', e.target.value)} required disabled={!eqId}>
                  <option value="">{eqId ? 'Choose…' : 'Choose equipment first'}</option>
                  {cmls.map(c => <option key={c.id} value={c.id}>{c.code} {c.location}</option>)}
                </select></label>
              <label className="field">Survey date<input type="date" value={date} max={todayIso()} onChange={e => setDate(e.target.value)} required /></label>
              <label className="field">Inspector<input value={meta.inspector} onChange={e => setMeta({ ...meta, inspector: e.target.value })} autoComplete="name" /></label>
            </div>
            <fieldset style={{ border: 0, margin: 0, padding: 0 }}>
              <legend className="h" style={{ fontSize: 17, marginBottom: 12 }}>Readings (mm)</legend>
              <div className="k2 k4">
                {points.map((p, i) => (
                  <label key={i} className="field">
                    <input aria-label={`Point label ${i + 1}`} value={labels[i] ?? ''} onChange={e => { const l = [...labels]; l[i] = e.target.value; setLabels(l) }}
                      style={{ height: 'auto', border: 0, padding: 0, fontWeight: 600, fontSize: 13, background: 'transparent' }} />
                    <input className={`quad${tmin !== null && parseFloat(p) === tmin ? ' min' : ''}`} type="text" inputMode="decimal" value={p} placeholder="0.00"
                      aria-label={`Thickness at ${labels[i] || `point ${i + 1}`}`}
                      onChange={e => { const n = [...points]; n[i] = e.target.value.replace(',', '.'); setPoints(n) }} />
                  </label>))}
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                <button type="button" className="btn" onClick={() => { setPoints([...points, '']); setLabels([...labels, `Point ${points.length + 1}`]) }}><Icon name="plus" size={16} />Add point</button>
                {points.length > 1 && <button type="button" className="btn" onClick={() => { setPoints(points.slice(0, -1)); setLabels(labels.slice(0, -1)) }}>Remove last</button>}
              </div>
            </fieldset>
            <div className="g2">
              <label className="field">Instrument<input value={meta.instrument} onChange={e => setMeta({ ...meta, instrument: e.target.value })} placeholder="UT gauge, serial no." /></label>
              <label className="field">Probe<input value={meta.probe} onChange={e => setMeta({ ...meta, probe: e.target.value })} /></label>
              <label className="field">Surface temperature (°C)<input type="text" inputMode="decimal" value={meta.surface_temperature} onChange={e => setMeta({ ...meta, surface_temperature: e.target.value })} /></label>
            </div>
            <label className="field">Inspector notes<textarea rows={3} value={meta.notes} onChange={e => setMeta({ ...meta, notes: e.target.value })} /></label>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              {cml && <Link className="btn" to={`/cml/${cml.id}`} style={{ flex: '1 1 140px' }}>Cancel</Link>}
              <button className="btn pri" style={{ flex: '2 1 200px' }} disabled={!cmlId || !values.length}>Save reading</button>
            </div>
          </form>

          <aside style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12, background: check?.bg, borderColor: check?.bd }} aria-live="polite">
              <div className="cardHead"><h2 className="h" style={{ fontSize: 17 }}>Live check</h2>{check ? <Chip status={check.cls}>{check.label}</Chip> : <Chip status="neu">Waiting</Chip>}</div>
              {!preview && <p className="sm muted" style={{ margin: 0 }}>{!online ? 'The live check needs a connection. You can still save the reading on this device.' : 'Choose a CML and enter readings to see the effect on remaining life.'}</p>}
              {preview && <>
                <div className="k2">
                  <div><div className="sm muted">Minimum reading</div><div className="h num" style={{ fontSize: 24, fontWeight: 700 }}>{fmt(preview.t_actual)} mm</div></div>
                  <div><div className="sm muted">Short-term rate</div><div className="h num" style={{ fontSize: 24, fontWeight: 700 }}>{fmt(preview.short_term_rate, 3)}</div><div className="sm muted">mm/y</div></div>
                  <div><div className="sm muted">Remaining life</div><div className="h num" style={{ fontSize: 24, fontWeight: 700 }}>{fmtLife(preview)}</div></div>
                  <div><div className="sm muted">Change since last</div><div className="h num" style={{ fontSize: 24, fontWeight: 700 }}>{cml?.assessment.t_actual != null && tmin !== null ? (tmin - cml.assessment.t_actual).toFixed(2) : '–'} mm</div></div>
                </div>
                {check?.note && <p className="sm" style={{ margin: 0 }}>{check.note}</p>}
                {preview.warnings.map(w => <p key={w} className="sm" style={{ margin: 0 }}>{w}</p>)}
              </>}
            </div>
            {cml && <div className="card"><h2 className="h" style={{ fontSize: 17, marginBottom: 10 }}>CML reference</h2>
              <div className="k2 sm">
                <div><div className="muted">Nominal</div><b>{fmt(cml.assessment.nominal_thickness)} mm</b></div>
                <div><div className="muted">t-required</div><b>{fmt(cml.assessment.t_required)} mm</b></div>
                <div><div className="muted">Last reading</div><b>{fmt(cml.assessment.t_actual)} mm</b></div>
                <div><div className="muted">Current RL</div><b>{fmtLife(cml.assessment)}</b></div>
              </div></div>}
          </aside>
        </section>
      </div>
    </>
  )
}
