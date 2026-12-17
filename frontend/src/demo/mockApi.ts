/**
 * In-browser demo backend. Mirrors engine/ and backend/ closely enough to run the
 * whole app without a server (used by `npm run build:demo`). Data lives in memory
 * and in localStorage, so a viewer's changes stay on their own device only.
 */
import type { Assessment, CmlDetail, CmlRow, Dashboard, Equipment, EquipmentDetail, EquipmentListItem, NewReading, ReadingOut, Status } from '../api'
import { ApiError } from '../api'

type Cml = { id: number; equipment_id: number; code: string; location: string; t_required: number | null; nominal_thickness: number | null; injection_point: boolean; assumed_rate: number | null }
type Rd = Omit<ReadingOut, 'minimum'>
type DB = { eq: Equipment[]; cml: Cml[]; rd: Rd[]; next: number }

const RULES = { piping: { half: 0.5, cls: { '1': 5, '2': 10, '3': 10, '4': null } as Record<string, number | null>, inj: 3 },
  vessel: { half: 0.5, max: 10, short: 4, cap: 2 }, tank: { half: 0.5, max: 15, unknown: 5 } }
const DAY = 864e5, YEAR = 365.25
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const pd = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d) }
const yrs = (a: string, b: string) => (pd(b).getTime() - pd(a).getTime()) / DAY / YEAR
const addY = (s: string, y: number) => iso(new Date(pd(s).getTime() + Math.round(y * YEAR) * DAY))
const r4 = (v: number | null) => (v === null || !isFinite(v) ? v : Math.round(v * 1e4) / 1e4)

// ---------- engine ----------
function interval(kind: string, life: number | null, cls: string | null, inj: boolean, t: number, treq: number, rate: number | null, last: string) {
  const fin = (y: number | null, by: string, ex: string) => ({ interval_years: y === null ? null : Math.round(y * 100) / 100, next_due: y === null ? null : addY(last, y), governed_by: by, explanation: ex })
  if (kind === 'tank') {
    if (t <= treq) return fin(0, 'at or below t-required', 'Shell course is at or below minimum: evaluate now.')
    if (rate === null) return fin(RULES.tank.unknown, 'unknown rate', `Corrosion rate unknown, so the ${RULES.tank.unknown} yr interval applies.`)
    if (rate <= 0) return fin(RULES.tank.max, 'maximum interval', `No measurable loss, so the ${RULES.tank.max} yr maximum applies.`)
    const y = (t - treq) * RULES.tank.half / rate
    return y <= RULES.tank.max ? fin(y, 'RCA over twice the rate', `Remaining corrosion allowance ${(t - treq).toFixed(2)} mm over twice ${rate.toFixed(3)} mm/y is ${y.toFixed(1)} yr.`)
      : fin(RULES.tank.max, 'maximum interval', `RCA based interval is ${y.toFixed(1)} yr, so the ${RULES.tank.max} yr maximum governs.`)
  }
  if (life === 0) return fin(0, 'at or below t-required', 'Thickness is at or below t-required: repair, replace or fitness-for-service review now.')
  if (kind === 'vessel') {
    const v = RULES.vessel
    if (life === null || life === Infinity) return fin(v.max, 'maximum interval', `No remaining life limit, so the ${v.max} yr maximum applies.`)
    if (life <= v.short) return fin(Math.min(life, v.cap), 'short remaining life', `Remaining life is ${life.toFixed(1)} yr, so the interval is the full life up to ${v.cap} yr.`)
    const h = life * v.half
    return h <= v.max ? fin(h, 'half remaining life', `Half of ${life.toFixed(1)} yr is ${h.toFixed(1)} yr.`) : fin(v.max, 'maximum interval', `Half remaining life is ${h.toFixed(1)} yr, so the ${v.max} yr maximum governs.`)
  }
  const mx = inj ? RULES.piping.inj : RULES.piping.cls[cls ?? '2']
  const label = inj ? 'injection point limit' : `Class ${cls ?? '2'} limit`
  const half = life === null || life === Infinity ? null : life * RULES.piping.half
  if (half === null && mx === null) return fin(null, 'owner-defined', 'No measurable loss and no class maximum: set the interval by owner-user procedure.')
  if (half === null) return fin(mx, label, `No remaining life limit, so the ${label} of ${mx} yr applies.`)
  if (mx === null || half <= mx) return fin(half, 'half remaining life', `Half of the ${life!.toFixed(1)} yr remaining life is ${half.toFixed(1)} yr${mx !== null ? `, inside the ${label} of ${mx} yr.` : '.'}`)
  return fin(mx, label, `Half remaining life is ${half.toFixed(1)} yr, so the ${label} of ${mx} yr governs.`)
}

function tReqOf(e: Equipment, c?: Cml): [number | null, string] {
  if (c?.t_required) return [c.t_required, 'CML override']
  if (e.t_required) return [e.t_required, 'equipment override']
  const P = e.design_pressure, S = e.allowable_stress, E = e.joint_efficiency || 1
  let t: number | null = null
  if (P && S && e.kind === 'piping' && e.outside_diameter) t = P * e.outside_diameter / (2 * (S * E + P * 0.4))
  if (P && S && e.kind !== 'piping' && e.inside_radius && S * E - 0.6 * P > 0) t = Math.max(P * e.inside_radius / (S * E - 0.6 * P), P * e.inside_radius / (2 * S * E + 0.4 * P))
  if (t !== null) return e.structural_min && e.structural_min > t ? [e.structural_min, 'calculated, structural minimum'] : [Math.round(t * 1000) / 1000, 'calculated, pressure']
  return e.structural_min ? [e.structural_min, 'structural minimum'] : [null, 'missing design data']
}

function assess(e: Equipment, c: Cml, rows: Rd[]): Assessment {
  const [treq, basis] = tReqOf(e, c)
  const nominal = c.nominal_thickness ?? e.nominal_thickness ?? null
  const rs = [...rows].sort((a, b) => a.taken_on.localeCompare(b.taken_on)).map(r => ({ d: r.taken_on, t: Math.min(...r.values) }))
  const base = { t_required: treq, t_required_basis: basis, nominal_thickness: nominal, long_term_rate: null, short_term_rate: null, regression_rate: null, governing_rate: null, rate_basis: 'none', remaining_life: null, retirement_date: null, interval: null, next_due: null, percent_of_nominal: null, no_measurable_loss: false }
  if (treq === null) return { ...base, t_actual: null, last_reading: null, status: 'no-data', warnings: ['Enter t-required or the design data needed to calculate it.'] }
  if (!rs.length) return { ...base, t_actual: null, last_reading: null, status: 'no-data', warnings: ['No readings recorded yet.'] }
  const last = rs[rs.length - 1], w: string[] = []
  const lt = rs.length > 1 ? (rs[0].t - last.t) / yrs(rs[0].d, last.d) : null
  const st = rs.length > 1 ? (rs[rs.length - 2].t - last.t) / yrs(rs[rs.length - 2].d, last.d) : null
  let reg: number | null = null
  if (rs.length >= 3) {
    const xs = rs.map(r => yrs(rs[0].d, r.d)), ys = rs.map(r => r.t), n = xs.length
    const mx = xs.reduce((a, b) => a + b) / n, my = ys.reduce((a, b) => a + b) / n
    const sxx = xs.reduce((a, x) => a + (x - mx) ** 2, 0)
    if (sxx) reg = -xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / sxx
  }
  let rate: number | null = null, rb = 'none'
  if (lt !== null && st !== null) { [rate, rb] = st > lt ? [st, 'short-term'] : [lt, 'long-term'] }
  else if (c.assumed_rate !== null) { rate = c.assumed_rate; rb = 'assumed'; w.push('Fewer than two surveys: using the assumed corrosion rate.') }
  else w.push('Fewer than two surveys and no assumed rate: remaining life cannot be calculated.')
  if ((lt ?? 0) < 0 || (st ?? 0) < 0) w.push('Negative rate (thickness increased). Check probe position, calibration or scale.')
  const accel = lt !== null && st !== null && lt > 0 && st > 1.25 * lt
  if (accel) w.push('Short-term rate is more than 25% above long-term: corrosion may be accelerating.')
  const life = last.t <= treq ? 0 : rate === null ? null : rate <= 0 ? Infinity : (last.t - treq) / rate
  if (last.t <= treq) w.unshift('Latest thickness is at or below t-required.')
  const iv = interval(e.kind, life, e.piping_class ?? null, c.injection_point, last.t, treq, rate, last.d)
  const status: Status = last.t <= treq || (life !== null && life < 2) ? 'alert' : (life !== null && life < 10) || accel ? 'monitor' : 'ok'
  return { ...base, t_actual: last.t, last_reading: last.d, long_term_rate: r4(lt), short_term_rate: r4(st), regression_rate: r4(reg), governing_rate: r4(rate), rate_basis: rb,
    remaining_life: life === Infinity ? null : r4(life), no_measurable_loss: life === Infinity, retirement_date: life === null || life === Infinity ? null : addY(last.d, life),
    interval: iv, next_due: iv.next_due, status, warnings: w, percent_of_nominal: nominal ? Math.round(1000 * last.t / nominal) / 10 : null }
}

// ---------- data ----------
const KEY = 'rbi.demo.v1'
function seed(): DB {
  const db: DB = { eq: [], cml: [], rd: [], next: 1 }
  const S = ['2014-11-20', '2018-11-14', '2022-11-08', '2026-11-12']
  const add = (e: Omit<Equipment, 'id'>, cmls: [string, string, number | null, number | null][], surveys: string[]) => {
    const eq = { ...e, id: db.next++ } as Equipment; db.eq.push(eq)
    for (const [code, loc, lastT, rate] of cmls) {
      const c: Cml = { id: db.next++, equipment_id: eq.id, code, location: loc, t_required: null, nominal_thickness: null, injection_point: code === 'CML-07' && eq.tag === 'P-CR-104', assumed_rate: null }
      db.cml.push(c)
      const series: [string, number[]][] = lastT === null
        ? [[S[0], [7.02, 6.95, 7.08, 7.04]], [S[1], [6.30, 6.21, 6.38, 6.33]], [S[2], [5.61, 5.52, 5.70, 5.66]], [S[3], [4.71, 4.62, 4.80, 4.75]]]
        : surveys.map(d => { const t = lastT + rate! * yrs(d, surveys[surveys.length - 1]); return [d, [0.09, 0, 0.18, 0.13].map(s => Math.round((t + s) * 100) / 100)] })
      for (const [d, values] of series) db.rd.push({ id: db.next++, cml_id: c.id, taken_on: d, values, method: 'UT', instrument: 'UT gauge', probe: '5 MHz dual element', inspector: 'Demo' })
    }
  }
  add({ tag: 'P-CR-104', name: 'Crude overhead line', kind: 'piping', sector: 'refinery', unit: 'Unit 2', piping_class: '1', material: 'CS A106 Gr B', nominal_size: '6 in Sch 40', nominal_thickness: 7.11, design_pressure: 1.9, design_temperature: 150, corrosion_allowance: 3, outside_diameter: 168.3, allowable_stress: 138, joint_efficiency: 1, structural_min: 3.2, damage_mechanisms: 'HCl corrosion, CUI' },
    [['CML-01', 'Straight run, inlet', 6.64, 0.039], ['CML-03', 'Elbow 90°, upstream', 6.12, 0.083], ['CML-05', 'Tee branch', 5.40, 0.142], ['CML-07', 'Elbow after wash-water injection', null, null], ['CML-08', 'Reducer 6 x 4 in', 4.21, 0.248], ['CML-10', 'Straight run, outlet', 6.88, 0.020], ['CML-12', 'Dead leg at drain', 3.48, 0.180]], S)
  add({ tag: 'P-CR-110', name: 'Overhead reflux', kind: 'piping', sector: 'refinery', unit: 'Unit 2', piping_class: '1', material: 'CS A106 Gr B', nominal_size: '4 in Sch 40', nominal_thickness: 6.02, t_required: 2.8, damage_mechanisms: 'HCl corrosion' },
    [['CML-01', 'Elbow at pump discharge', 5.62, 0.035], ['CML-02', 'Straight run', 5.80, 0.020]], ['2016-12-22', '2021-12-22'])
  add({ tag: 'V-2101', name: 'Desalter', kind: 'vessel', sector: 'refinery', unit: 'Unit 2', material: 'SA-516 Gr 70', nominal_thickness: 25, design_pressure: 1.5, design_temperature: 150, corrosion_allowance: 3, inside_radius: 1500, allowable_stress: 138, joint_efficiency: 0.85, damage_mechanisms: 'Chloride pitting, under-deposit corrosion' },
    [['TML-01', 'Shell course 1, east', 24.1, 0.05], ['TML-02', 'Bottom head', 23.6, 0.08]], ['2007-01-08', '2017-01-08'])
  add({ tag: 'T-301', name: 'Crude storage tank', kind: 'tank', sector: 'refinery', unit: 'Tank farm', material: 'A283 Gr C', nominal_thickness: 14, t_required: 9.5, damage_mechanisms: 'Bottom side corrosion' },
    [['SH-1', 'Shell course 1', 13.2, 0.05]], ['2002-01-19', '2012-01-19'])
  add({ tag: 'HRSG-1-ECO', name: 'HRSG-1 HP economiser', kind: 'piping', sector: 'power', unit: 'HRSG-1', piping_class: '2', material: 'SA-210 A1', nominal_thickness: 4.5, t_required: 2.6, damage_mechanisms: 'Flow-accelerated corrosion' },
    [['TML-04', 'Economiser bend, row 3', 4.04, 0.162], ['TML-05', 'Header stub', 4.30, 0.04]], ['2017-11-03', '2022-05-03'])
  add({ tag: 'P-CH-220', name: 'Caustic line', kind: 'piping', sector: 'chemical', unit: 'Caustic unit', piping_class: '3', material: 'CS A106 Gr B', nominal_size: '3 in Sch 80', nominal_thickness: 7.62, t_required: 3.0, damage_mechanisms: 'Caustic SCC, CUI' },
    [['CML-01', 'Straight run', 7.2, 0.02]], ['2007-03-11', '2017-03-11'])
  return db
}
let db: DB = (() => { try { const s = localStorage.getItem(KEY); if (s) return JSON.parse(s) } catch { /* no storage */ } return seed() })()
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)) } catch { /* no storage */ } }
export const resetDemo = () => { db = seed(); save() }

const need = <T,>(v: T | undefined, what: string): T => { if (v === undefined) throw new ApiError(404, `${what} not found`); return v }
const eqOf = (id: number) => need(db.eq.find(e => e.id === id), 'Equipment')
const cmlOf = (id: number) => need(db.cml.find(c => c.id === id), 'CML')
const rowsOf = (c: Cml) => db.rd.filter(r => r.cml_id === c.id)
const row = (e: Equipment, c: Cml): CmlRow => ({ id: c.id, code: c.code, location: c.location, equipment_id: e.id, equipment_tag: e.tag, equipment_name: e.name, assessment: assess(e, c, rowsOf(c)) })
const ORDER: Record<Status, number> = { alert: 0, monitor: 1, ok: 2, 'no-data': 3 }

function summary(e: Equipment) {
  const rows = db.cml.filter(c => c.equipment_id === e.id).sort((a, b) => a.code.localeCompare(b.code)).map(c => row(e, c))
  const lived = rows.filter(r => r.assessment.remaining_life !== null)
  const g = lived.sort((a, b) => a.assessment.remaining_life! - b.assessment.remaining_life!)[0]
  const dues = rows.map(r => r.assessment.next_due).filter(Boolean).sort() as string[]
  const worst = [...rows].sort((a, b) => (b.assessment.governing_rate ?? 0) - (a.assessment.governing_rate ?? 0))[0]
  const lasts = rows.map(r => r.assessment.last_reading).filter(Boolean).sort() as string[]
  const counts = { ok: 0, monitor: 0, alert: 0, 'no-data': 0 } as Record<Status, number>
  rows.forEach(r => counts[r.assessment.status]++)
  const status = rows.map(r => r.assessment.status).sort((a, b) => ORDER[a] - ORDER[b])[0] ?? 'no-data'
  return { governing_cml: g ? { code: g.code, remaining_life: g.assessment.remaining_life! } : null, next_due: dues[0] ?? null,
    worst_rate: worst?.assessment.governing_rate ? { code: worst.code, rate: worst.assessment.governing_rate } : null,
    last_survey: lasts[lasts.length - 1] ?? null, counts, status, cmls: rows }
}

const later = <T,>(f: () => T): Promise<T> => new Promise((res, rej) => setTimeout(() => { try { res(f()) } catch (e) { rej(e) } }, 60))
const today = () => iso(new Date())

export const mockApi = {
  dashboard: (sector?: string) => later<Dashboard>(() => {
    const eqs = db.eq.filter(e => !sector || sector === 'all' || e.sector === sector)
    const sums = eqs.map(e => [e, summary(e)] as const)
    const horizon = addY(today(), 90 / YEAR)
    const due = sums.filter(([, s]) => s.next_due && s.next_due <= horizon).map(([e, s]) => ({ equipment_id: e.id, tag: e.tag, name: e.name, kind: e.kind, next_due: s.next_due!, overdue: s.next_due! < today(), cml_count: s.cmls.length }))
      .sort((a, b) => a.next_due.localeCompare(b.next_due))
    const bands: [string, number, number][] = [['< 2 yr', 0, 2], ['2 to 5', 2, 5], ['5 to 10', 5, 10], ['10 to 20', 10, 20], ['> 20 yr', 20, Infinity]]
    const all = sums.flatMap(([, s]) => s.cmls)
    return { kpis: { equipment: eqs.length, cmls: all.length, overdue: due.filter(d => d.overdue).length, near_t_required: sums.filter(([, s]) => s.governing_cml && s.governing_cml.remaining_life < 2).length },
      due: due.slice(0, 10), life_bands: bands.map(([band, lo, hi]) => ({ band, count: sums.filter(([, s]) => s.governing_cml && s.governing_cml.remaining_life >= lo && s.governing_cml.remaining_life < hi).length })),
      top_rates: all.filter(r => r.assessment.short_term_rate !== null).sort((a, b) => b.assessment.short_term_rate! - a.assessment.short_term_rate!).slice(0, 5) }
  }),
  equipment: (q?: string) => later<EquipmentListItem[]>(() => db.eq.filter(e => !q || `${e.tag} ${e.name}`.toLowerCase().includes(q.toLowerCase())).sort((a, b) => a.tag.localeCompare(b.tag))
    .map(e => { const s = summary(e); return { ...e, status: s.status, next_due: s.next_due, cml_count: s.cmls.length, governing_cml: s.governing_cml } })),
  equipmentDetail: (id: number) => later<EquipmentDetail>(() => { const e = eqOf(id); const [t, b] = tReqOf(e); return { equipment: e, t_required: t, t_required_basis: b, ...summary(e) } }),
  createEquipment: (body: Partial<Equipment>) => later<Equipment>(() => {
    if (!body.tag || !body.name) throw new ApiError(422, 'Tag and name are required')
    if (db.eq.some(e => e.tag === body.tag)) throw new ApiError(409, 'That tag already exists')
    const e = { ...body, id: db.next++ } as Equipment; db.eq.push(e); save(); return e
  }),
  createCml: (eqId: number, body: { code: string; location: string; t_required?: number | null; injection_point?: boolean }) => later<CmlRow>(() => {
    const e = eqOf(eqId)
    if (db.cml.some(c => c.equipment_id === eqId && c.code === body.code)) throw new ApiError(409, `${body.code} already exists on ${e.tag}`)
    const c: Cml = { id: db.next++, equipment_id: eqId, code: body.code, location: body.location, t_required: body.t_required ?? null, nominal_thickness: null, injection_point: !!body.injection_point, assumed_rate: null }
    db.cml.push(c); save(); return row(e, c)
  }),
  cmls: (status?: string) => later<CmlRow[]>(() => db.cml.map(c => row(eqOf(c.equipment_id), c)).filter(r => !status || r.assessment.status === status)
    .sort((a, b) => ORDER[a.assessment.status] - ORDER[b.assessment.status] || (a.assessment.remaining_life ?? 1e9) - (b.assessment.remaining_life ?? 1e9))),
  cml: (id: number) => later<CmlDetail>(() => {
    const c = cmlOf(id), e = eqOf(c.equipment_id)
    const readings = rowsOf(c).sort((a, b) => b.taken_on.localeCompare(a.taken_on)).map(r => ({ ...r, minimum: Math.min(...r.values) }))
    return { ...row(e, c), equipment: e, readings, injection_point: c.injection_point, t_required_override: c.t_required, assumed_rate: c.assumed_rate }
  }),
  addReading: (cmlId: number, body: NewReading) => later(() => {
    const c = cmlOf(cmlId)
    if (body.taken_on > today()) throw new ApiError(422, 'Reading date cannot be in the future')
    if (rowsOf(c).some(r => r.taken_on === body.taken_on)) throw new ApiError(409, `${c.code} already has a reading on ${body.taken_on}`)
    if (body.values.some(v => v <= 0 || v > 500)) throw new ApiError(422, 'Thickness values must be between 0 and 500 mm')
    const r: Rd = { id: db.next++, cml_id: cmlId, method: 'UT', ...body }
    db.rd.push(r); save()
    return { reading: { ...r, minimum: Math.min(...r.values) }, assessment: assess(eqOf(c.equipment_id), c, rowsOf(c)) }
  }),
  preview: (cmlId: number, body: { taken_on: string; values: number[] }) => later<Assessment>(() => {
    const c = cmlOf(cmlId)
    const rows = [...rowsOf(c).filter(r => r.taken_on !== body.taken_on), { id: -1, cml_id: cmlId, method: 'UT', ...body }]
    return assess(eqOf(c.equipment_id), c, rows)
  }),
  deleteReading: (id: number) => later<void>(() => { db.rd = db.rd.filter(r => r.id !== id); save() }),
}
