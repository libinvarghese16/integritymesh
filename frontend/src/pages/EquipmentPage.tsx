import { useRef, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api, type CmlRow } from '../api'
import { TopBar } from '../components/Layout'
import { Chip, ErrorBox, Icon, Kpi, Loading, useAsync } from '../components/ui'
import { fmt, fmtDate, fmtLife, fmtMonth } from '../format'

export function CmlTable({ rows, showEquipment = false }: { rows: CmlRow[]; showEquipment?: boolean }) {
  return (
    <>
      <div className="wide scrollX">
        <table className="data" style={{ minWidth: 640 }}>
          <thead><tr>
            <th scope="col">CML</th>{showEquipment && <th scope="col">Equipment</th>}<th scope="col">Location</th>
            <th scope="col" className="r">Last t (mm)</th><th scope="col" className="r">CR (mm/y)</th><th scope="col" className="r">RL</th>
            <th scope="col">Next due</th><th scope="col">Status</th>
          </tr></thead>
          <tbody>{rows.map(c => (
            <tr key={c.id}>
              <td style={{ fontWeight: 600, whiteSpace: 'nowrap' }}><Link to={`/cml/${c.id}`}>{c.code}</Link></td>
              {showEquipment && <td style={{ whiteSpace: 'nowrap' }}>{c.equipment_tag}</td>}
              <td>{c.location}</td>
              <td className="r num">{fmt(c.assessment.t_actual)}</td>
              <td className="r num">{fmt(c.assessment.governing_rate, 3)}</td>
              <td className="r num" style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{fmtLife(c.assessment)}</td>
              <td style={{ whiteSpace: 'nowrap' }}>{fmtMonth(c.assessment.next_due)}</td>
              <td><Chip status={c.assessment.status} /></td>
            </tr>))}</tbody>
        </table>
      </div>
      <div className="narrow">{rows.map(c => (
        <Link key={c.id} to={`/cml/${c.id}`} style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '14px 16px', borderTop: '1px solid #EEF2F7', color: 'inherit', textDecoration: 'none' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
            <div><div style={{ fontWeight: 600 }}>{c.code}{showEquipment && <span className="muted"> · {c.equipment_tag}</span>}</div><div className="sm muted">{c.location}</div></div>
            <Chip status={c.assessment.status} />
          </div>
          <div className="num sm" style={{ display: 'grid', gridTemplateColumns: 'repeat(4,minmax(0,1fr))', gap: 6 }}>
            <div><div className="muted">Last t</div><b>{fmt(c.assessment.t_actual)}</b></div>
            <div><div className="muted">CR</div><b>{fmt(c.assessment.governing_rate, 3)}</b></div>
            <div><div className="muted">RL</div><b>{fmtLife(c.assessment)}</b></div>
            <div><div className="muted">Next</div><b>{fmtMonth(c.assessment.next_due)}</b></div>
          </div>
        </Link>))}</div>
    </>
  )
}

export default function EquipmentPage() {
  const id = Number(useParams().id)
  const { data, error, loading, reload } = useAsync(() => api.equipmentDetail(id), [id])
  const dlg = useRef<HTMLDialogElement>(null)
  const [err, setErr] = useState('')

  async function addCml(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    try {
      await api.createCml(id, { code: String(f.get('code')).trim(), location: String(f.get('location')).trim(),
        t_required: f.get('t_required') ? Number(f.get('t_required')) : null, injection_point: f.get('inj') === 'on' })
      dlg.current?.close(); reload()
    } catch (x) { setErr((x as Error).message) }
  }

  if (error) return <><TopBar crumb="Assets" title="Equipment" /><div className="content"><ErrorBox msg={error} /></div></>
  if (loading && !data) return <><TopBar crumb="Assets" title="Equipment" /><div className="content"><Loading /></div></>
  if (!data) return null
  const eq = data.equipment
  const spec: [string, string][] = [
    ['Design pressure', eq.design_pressure ? `${eq.design_pressure} MPa` : '–'],
    ['Design temperature', eq.design_temperature != null ? `${eq.design_temperature} °C` : '–'],
    ['Nominal thickness', eq.nominal_thickness ? `${eq.nominal_thickness} mm` : '–'],
    ['Corrosion allowance', eq.corrosion_allowance != null ? `${eq.corrosion_allowance} mm` : '–'],
    ['Required thickness', data.t_required ? `${data.t_required} mm (${data.t_required_basis})` : 'Missing design data'],
    ['Damage mechanisms', eq.damage_mechanisms || '–'],
  ]
  const g = data.governing_cml

  return (
    <>
      <TopBar crumb={<><Link to="/equipment">Assets</Link> · {eq.unit ?? eq.sector}</>} title={eq.tag} />
      <div className="content">
        <section style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: 16 }}>
          <div style={{ flex: '1 1 300px', minWidth: 0 }}>
            <h1 className="h" style={{ fontSize: 26, fontWeight: 700 }}>{eq.name} {eq.tag}</h1>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
              <Chip status="neu"><span style={{ textTransform: 'capitalize' }}>{eq.kind}</span></Chip>
              {eq.piping_class && <Chip status="neu">Piping Class {eq.piping_class}</Chip>}
              {eq.material && <Chip status="neu">{eq.material}</Chip>}
              {eq.nominal_size && <Chip status="neu">{eq.nominal_size}</Chip>}
              {data.counts.alert > 0 && <Chip status="alert">{data.counts.alert} CML in alert</Chip>}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button className="btn" onClick={() => { setErr(''); dlg.current?.showModal() }}><Icon name="plus" size={18} />Add CML</button>
            <Link className="btn pri" to={`/field?equipment=${eq.id}`}><Icon name="field" size={18} />Record readings</Link>
          </div>
        </section>

        <section className="k2 k4" aria-label="Summary">
          <Kpi label="Governing remaining life" value={g ? `${g.remaining_life.toFixed(1)} yr` : '–'} note={g?.code} tone={g && g.remaining_life < 2 ? '#A51C12' : undefined} />
          <Kpi label="Next inspection" value={fmtMonth(data.next_due)} note="Earliest CML due date" />
          <Kpi label="Worst corrosion rate" value={data.worst_rate ? data.worst_rate.rate.toFixed(3) : '–'} note={data.worst_rate ? `mm/y at ${data.worst_rate.code}` : undefined} />
          <Kpi label="Last survey" value={fmtDate(data.last_survey)} />
        </section>

        <section className="card">
          <h2 className="h" style={{ fontSize: 17, marginBottom: 12 }}>Design basis</h2>
          <div className="specGrid">{spec.map(([k, v]) => <div key={k}><div className="sm muted">{k}</div><div className="num" style={{ fontWeight: 600 }}>{v}</div></div>)}</div>
        </section>

        <section className="card flush">
          <div className="cardHead" style={{ padding: 16 }}>
            <h2 className="h" style={{ fontSize: 17 }}>Condition monitoring locations</h2>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Chip status="ok">OK {data.counts.ok}</Chip><Chip status="monitor">Monitor {data.counts.monitor}</Chip><Chip status="alert">Alert {data.counts.alert}</Chip>
            </div>
          </div>
          {data.cmls.length === 0 ? <p className="muted" style={{ padding: '0 16px 16px', margin: 0 }}>No CMLs yet. Add the first one.</p> : <CmlTable rows={data.cmls} />}
        </section>
      </div>

      <dialog ref={dlg} aria-labelledby="addCmlTitle">
        <form onSubmit={addCml} style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="cardHead"><h2 id="addCmlTitle" className="h" style={{ fontSize: 20 }}>Add CML to {eq.tag}</h2>
            <button type="button" className="btn icon" aria-label="Close" onClick={() => dlg.current?.close()}><Icon name="close" /></button></div>
          {err && <div className="error" role="alert">{err}</div>}
          <div className="formGrid">
            <label className="field">CML ID<input name="code" required maxLength={32} placeholder="CML-13" /></label>
            <label className="field">Location<input name="location" placeholder="Elbow 90°, downstream" /></label>
            <label className="field">t-required override (mm)<input name="t_required" type="number" step="0.01" min="0" inputMode="decimal" /><span className="hint">Empty uses the equipment value</span></label>
            <label className="field" style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}><input name="inj" type="checkbox" style={{ width: 22, height: 22 }} />Injection point</label>
          </div>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}><button type="button" className="btn" onClick={() => dlg.current?.close()}>Cancel</button><button className="btn pri">Add CML</button></div>
        </form>
      </dialog>
    </>
  )
}
