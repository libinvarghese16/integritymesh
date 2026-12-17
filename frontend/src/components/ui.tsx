import { useEffect, useState, type ReactNode } from 'react'
import type { Status } from '../api'
import { STATUS_LABEL } from '../format'

const PATHS: Record<string, ReactNode> = {
  home: <path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />,
  assets: <><path d="M3 7h13a3 3 0 0 1 3 3v11" /><path d="M3 12h9a2 2 0 0 1 2 2v7" /><path d="M3 4v11" /></>,
  cml: <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3" /><path d="M12 2v4M12 18v4M2 12h4M18 12h4" /></>,
  field: <><rect x="5" y="2" width="14" height="20" rx="3" /><path d="M9 7h6M9 11h6M9 15h3" /></>,
  plan: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></>,
  report: <><path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z" /><path d="M14 3v5h5M9 13h6M9 17h6" /></>,
  risk: <><path d="M12 3l9 16H3z" /><path d="M12 10v4M12 17v.5" /></>,
  search: <><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  back: <path d="M15 18l-6-6 6-6" />,
  wifi: <><path d="M2 2l20 20" /><path d="M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 5-2.7M12 20h.01" /></>,
  check: <path d="M5 12l5 5 9-10" />,
  trash: <><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" /></>,
  close: <path d="M6 6l12 12M18 6L6 18" />,
}

export function Icon({ name, size = 20 }: { name: keyof typeof PATHS | string; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">{PATHS[name]}</svg>
  )
}

export const Chip = ({ status, children }: { status: Status | 'neu'; children?: ReactNode }) =>
  <span className={`chip ${status}`}>{children ?? STATUS_LABEL[status as Status]}</span>

export function Kpi({ label, value, note, tone }: { label: string; value: ReactNode; note?: ReactNode; tone?: string }) {
  return (
    <div className="card kpi">
      <div className="sm muted" style={{ fontWeight: 500 }}>{label}</div>
      <div className="h num v" style={{ color: tone }}>{value}</div>
      {note && <div className="sm muted">{note}</div>}
    </div>
  )
}

export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [state, set] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true })
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let live = true
    set(s => ({ ...s, loading: true }))
    fn().then(data => live && set({ data, loading: false }), e => live && set({ error: String(e.message ?? e), loading: false }))
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick])
  return { ...state, reload: () => setTick(t => t + 1) }
}

export function Loading() {
  return <div className="g2"><div className="skeleton" /><div className="skeleton" /></div>
}

export const ErrorBox = ({ msg }: { msg: string }) =>
  <div className="error" role="alert">Could not load this page: {msg}. Check that the API server is running.</div>
