import { useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { api, type Equipment } from '../api'
import { TopBar } from '../components/Layout'
import { Chip, ErrorBox, Icon, Loading, useAsync } from '../components/ui'
import { fmtMonth } from '../format'

const num = (v: FormDataEntryValue | null) => (v === null || v === '' ? null : Number(v))

export default function Assets() {
  const [params] = useSearchParams()
  const q = params.get('q') ?? ''
  const { data, error, loading } = useAsync(() => api.equipment(q), [q])
  const dlg = useRef<HTMLDialogElement>(null)
  const [formErr, setFormErr] = useState('')
  const [kind, setKind] = useState<Equipment['kind']>('piping')
  const nav = useNavigate()

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const body: Partial<Equipment> = {
      tag: String(f.get('tag')).trim(), name: String(f.get('name')).trim(), kind, sector: String(f.get('sector')),
      unit: String(f.get('unit') || '') || null, piping_class: kind === 'piping' ? String(f.get('piping_class')) : null,
      material: String(f.get('material') || '') || null, nominal_thickness: num(f.get('nominal_thickness')),
      design_pressure: num(f.get('design_pressure')), design_temperature: num(f.get('design_temperature')),
      outside_diameter: kind === 'piping' ? num(f.get('dim')) : null, inside_radius: kind !== 'piping' ? num(f.get('dim')) : null,
      allowable_stress: num(f.get('allowable_stress')), joint_efficiency: num(f.get('joint_efficiency')) ?? 1,
      structural_min: num(f.get('structural_min')), t_required: num(f.get('t_required')),
    }
    try {
      const eq = await api.createEquipment(body)
      dlg.current?.close()
      nav(`/equipment/${eq.id}`)
    } catch (err) { setFormErr((err as Error).message) }
  }

  return (
    <>
      <TopBar crumb="Assets" title="Equipment register"
        actions={<button className="btn pri" onClick={() => { setFormErr(''); dlg.current?.showModal() }}><Icon name="plus" size={18} /><span className="wide">Add equipment</span></button>} />
      <div className="content">
        <h1 className="h" style={{ fontSize: 26, fontWeight: 700 }}>Equipment register{q && <span className="muted" style={{ fontSize: 16, fontWeight: 500 }}> · matching “{q}”</span>}</h1>
        {error && <ErrorBox msg={error} />}
        {loading && !data && <Loading />}
        {data && data.length === 0 && <div className="card">No equipment yet. Add your first line, vessel or tank.</div>}
        {data && data.length > 0 && (
          <section className="card flush">
            <div className="wide scrollX">
              <table className="data" style={{ minWidth: 640 }}>
                <thead><tr><th scope="col">Tag</th><th scope="col">Name</th><th scope="col">Type</th><th scope="col">Sector</th><th scope="col" className="r">CMLs</th><th scope="col">Governing</th><th scope="col">Next due</th><th scope="col">Status</th></tr></thead>
                <tbody>{data.map(e => (
                  <tr key={e.id}>
                    <td style={{ fontWeight: 600, whiteSpace: 'nowrap' }}><Link to={`/equipment/${e.id}`}>{e.tag}</Link></td><td>{e.name}</td>
                    <td style={{ textTransform: 'capitalize' }}>{e.kind}{e.piping_class ? `, Class ${e.piping_class}` : ''}</td>
                    <td style={{ textTransform: 'capitalize' }}>{e.sector}</td><td className="r num">{e.cml_count}</td>
                    <td className="num">{e.governing_cml ? `${e.governing_cml.code}, ${e.governing_cml.remaining_life.toFixed(1)} yr` : '–'}</td>
                    <td>{fmtMonth(e.next_due)}</td><td><Chip status={e.status} /></td>
                  </tr>))}</tbody>
              </table>
            </div>
            <div className="narrow">{data.map(e => (
              <Link key={e.id} to={`/equipment/${e.id}`} className="listRow" style={{ padding: '14px 16px' }}>
                <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontWeight: 600 }}>{e.tag}</div><div className="sm muted">{e.name} · {e.cml_count} CMLs · next {fmtMonth(e.next_due)}</div></div>
                <Chip status={e.status} />
              </Link>))}</div>
          </section>
        )}
      </div>

      <dialog ref={dlg} aria-labelledby="addEqTitle">
        <form onSubmit={create} style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="cardHead"><h2 id="addEqTitle" className="h" style={{ fontSize: 20 }}>Add equipment</h2>
            <button type="button" className="btn icon" aria-label="Close" onClick={() => dlg.current?.close()}><Icon name="close" /></button></div>
          {formErr && <div className="error" role="alert">{formErr}</div>}
          <div className="formGrid">
            <label className="field">Tag<input name="tag" required maxLength={64} placeholder="P-CR-104" /></label>
            <label className="field">Name<input name="name" required placeholder="Crude overhead line" /></label>
            <label className="field">Type<select value={kind} onChange={e => setKind(e.target.value as Equipment['kind'])}><option value="piping">Piping</option><option value="vessel">Pressure vessel</option><option value="tank">Storage tank</option></select></label>
            <label className="field">Sector<select name="sector"><option value="refinery">Refinery</option><option value="chemical">Chemical</option><option value="power">Power</option><option value="other">Other</option></select></label>
            <label className="field">Unit<input name="unit" placeholder="Unit 2" /></label>
            {kind === 'piping' && <label className="field">Piping class<select name="piping_class" defaultValue="2"><option>1</option><option>2</option><option>3</option><option>4</option></select></label>}
            <label className="field">Material<input name="material" placeholder="CS A106 Gr B" /></label>
            <label className="field">Nominal thickness (mm)<input name="nominal_thickness" type="number" step="0.01" min="0" inputMode="decimal" /></label>
            <label className="field">Design pressure (MPa)<input name="design_pressure" type="number" step="0.01" min="0" inputMode="decimal" /></label>
            <label className="field">Design temperature (°C)<input name="design_temperature" type="number" step="1" inputMode="decimal" /></label>
            <label className="field">{kind === 'piping' ? 'Outside diameter (mm)' : 'Inside radius (mm)'}<input name="dim" type="number" step="0.1" min="0" inputMode="decimal" /></label>
            <label className="field">Allowable stress (MPa)<input name="allowable_stress" type="number" step="0.1" min="0" inputMode="decimal" /><span className="hint">At design temperature, from your code tables</span></label>
            <label className="field">Joint efficiency<input name="joint_efficiency" type="number" step="0.01" min="0" max="1" defaultValue="1" inputMode="decimal" /></label>
            <label className="field">Structural minimum (mm)<input name="structural_min" type="number" step="0.01" min="0" inputMode="decimal" /></label>
            <label className="field">t-required override (mm)<input name="t_required" type="number" step="0.01" min="0" inputMode="decimal" /><span className="hint">Leave empty to calculate from design data</span></label>
          </div>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
            <button type="button" className="btn" onClick={() => dlg.current?.close()}>Cancel</button>
            <button className="btn pri">Create equipment</button>
          </div>
        </form>
      </dialog>
    </>
  )
}
