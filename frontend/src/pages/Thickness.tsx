import { useState } from 'react'
import { api } from '../api'
import { TopBar } from '../components/Layout'
import { ErrorBox, Loading, useAsync } from '../components/ui'
import { CmlTable } from './EquipmentPage'

const FILTERS = [['', 'All'], ['alert', 'Alert'], ['monitor', 'Monitor'], ['ok', 'OK']]

export default function Thickness() {
  const [status, setStatus] = useState('')
  const { data, error, loading } = useAsync(() => api.cmls(status || undefined), [status])
  return (
    <>
      <TopBar crumb="Thickness monitoring" title="All CMLs" />
      <div className="content">
        <section style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 12 }}>
          <div style={{ flex: '1 1 260px' }}><h1 className="h" style={{ fontSize: 26, fontWeight: 700 }}>CMLs by priority</h1>
            <p className="muted" style={{ margin: '4px 0 0' }}>Sorted by status, then shortest remaining life.</p></div>
          <div role="group" aria-label="Status filter" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {FILTERS.map(([k, l]) => <button key={k} className={`btn pill${status === k ? ' pri' : ''}`} aria-pressed={status === k} onClick={() => setStatus(k)}>{l}</button>)}
          </div>
        </section>
        {error && <ErrorBox msg={error} />}
        {loading && !data && <Loading />}
        {data && <section className="card flush">{data.length ? <CmlTable rows={data} showEquipment /> : <p className="muted" style={{ padding: 16, margin: 0 }}>No CMLs match.</p>}</section>}
      </div>
    </>
  )
}
