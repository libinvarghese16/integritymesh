import type { Assessment, Status } from './api'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function parseDate(s: string): Date {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}
export const fmtDate = (s?: string | null) => {
  if (!s) return '–'
  const d = parseDate(s)
  return `${String(d.getDate()).padStart(2, '0')} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`
}
export const fmtMonth = (s?: string | null) => {
  if (!s) return '–'
  const d = parseDate(s)
  return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`
}
export const monShort = (s: string) => MONTHS[parseDate(s).getMonth()].toUpperCase()
export const dayOf = (s: string) => String(parseDate(s).getDate()).padStart(2, '0')

export const fmt = (v: number | null | undefined, dp = 2) => (v === null || v === undefined || !isFinite(v) ? '–' : v.toFixed(dp))
export const fmtLife = (a: Pick<Assessment, 'remaining_life' | 'no_measurable_loss'>) =>
  a.no_measurable_loss ? 'No loss' : a.remaining_life === null ? '–' : a.remaining_life > 20 ? '> 20 yr' : `${a.remaining_life.toFixed(1)} yr`

export const STATUS_LABEL: Record<Status, string> = { ok: 'OK', monitor: 'Monitor', alert: 'Alert', 'no-data': 'No data' }

export const todayIso = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
