export type Status = 'ok' | 'monitor' | 'alert' | 'no-data'
export type Kind = 'piping' | 'vessel' | 'tank'

export interface Interval { interval_years: number | null; next_due: string | null; governed_by: string; explanation: string }
export interface Assessment {
  t_actual: number | null; last_reading: string | null; t_required: number | null; t_required_basis: string
  long_term_rate: number | null; short_term_rate: number | null; regression_rate: number | null
  governing_rate: number | null; rate_basis: string; remaining_life: number | null; no_measurable_loss?: boolean
  retirement_date: string | null; interval: Interval | null; next_due: string | null; status: Status
  warnings: string[]; nominal_thickness: number | null; percent_of_nominal: number | null
}
export interface Equipment {
  id: number; tag: string; name: string; kind: Kind; sector: string; unit?: string | null; piping_class?: string | null
  material?: string | null; nominal_size?: string | null; nominal_thickness?: number | null; design_pressure?: number | null
  design_temperature?: number | null; corrosion_allowance?: number | null; outside_diameter?: number | null
  inside_radius?: number | null; allowable_stress?: number | null; joint_efficiency?: number | null
  structural_min?: number | null; t_required?: number | null; damage_mechanisms?: string | null
}
export interface EquipmentListItem extends Equipment {
  status: Status; next_due: string | null; cml_count: number; governing_cml: { code: string; remaining_life: number } | null
}
export interface CmlRow { id: number; code: string; location: string; equipment_id: number; equipment_tag: string; equipment_name: string; assessment: Assessment }
export interface EquipmentDetail {
  equipment: Equipment; t_required: number | null; t_required_basis: string
  governing_cml: { code: string; remaining_life: number } | null; next_due: string | null
  worst_rate: { code: string; rate: number } | null; last_survey: string | null
  counts: Record<Status, number>; status: Status; cmls: CmlRow[]
}
export interface ReadingOut { id: number; cml_id: number; taken_on: string; values: number[]; minimum: number; method: string; instrument?: string | null; probe?: string | null; surface_temperature?: number | null; inspector?: string | null; notes?: string | null }
export interface CmlDetail extends CmlRow { equipment: Equipment; readings: ReadingOut[]; injection_point: boolean; t_required_override: number | null; assumed_rate: number | null }
export interface Dashboard {
  kpis: { equipment: number; cmls: number; overdue: number; near_t_required: number }
  due: { equipment_id: number; tag: string; name: string; kind: Kind; next_due: string; overdue: boolean; cml_count: number }[]
  life_bands: { band: string; count: number }[]
  top_rates: CmlRow[]
}
export interface NewReading { taken_on: string; values: number[]; method?: string; instrument?: string; probe?: string; surface_temperature?: number | null; inspector?: string; notes?: string }

export class ApiError extends Error { constructor(public status: number, message: string) { super(message) } }

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, { headers: { 'Content-Type': 'application/json' }, ...init })
  if (!res.ok) {
    let msg = res.statusText
    try {
      const body = await res.json()
      msg = typeof body.detail === 'string' ? body.detail
        : Array.isArray(body.detail) ? body.detail.map((d: { loc?: string[]; msg: string }) => `${d.loc?.slice(-1)[0] ?? ''}: ${d.msg}`).join('; ')
        : msg
    } catch { /* not json */ }
    throw new ApiError(res.status, msg)
  }
  return res.status === 204 ? (undefined as T) : res.json()
}

import { mockApi } from './demo/mockApi'

const post = (body: unknown) => ({ method: 'POST', body: JSON.stringify(body) })

const realApi = {
  dashboard: (sector?: string) => req<Dashboard>(`/dashboard${sector && sector !== 'all' ? `?sector=${sector}` : ''}`),
  equipment: (q?: string) => req<EquipmentListItem[]>(`/equipment${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  equipmentDetail: (id: number) => req<EquipmentDetail>(`/equipment/${id}`),
  createEquipment: (body: Partial<Equipment>) => req<Equipment>('/equipment', post(body)),
  createCml: (eqId: number, body: { code: string; location: string; t_required?: number | null; injection_point?: boolean }) =>
    req<CmlRow>(`/equipment/${eqId}/cmls`, post(body)),
  cmls: (status?: string) => req<CmlRow[]>(`/cmls${status ? `?status=${status}` : ''}`),
  cml: (id: number) => req<CmlDetail>(`/cmls/${id}`),
  addReading: (cmlId: number, body: NewReading) => req<{ reading: ReadingOut; assessment: Assessment }>(`/cmls/${cmlId}/readings`, post(body)),
  preview: (cmlId: number, body: { taken_on: string; values: number[] }) => req<Assessment>(`/cmls/${cmlId}/preview`, post(body)),
  deleteReading: (id: number) => req<void>(`/readings/${id}`, { method: 'DELETE' }),
}

export const DEMO = import.meta.env.VITE_DEMO === '1'
export const api: typeof realApi = DEMO ? mockApi : realApi
