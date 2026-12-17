import type { Assessment, ReadingOut } from '../api'
import { parseDate } from '../format'

const yearOf = (s: string) => { const d = parseDate(s); return d.getFullYear() + (d.getMonth() * 30.4 + d.getDate()) / 365.25 }

/** Thickness trend: measured minimums, projection at the governing rate, t-required line and next due marker. */
export function TrendChart({ readings, a }: { readings: ReadingOut[]; a: Assessment }) {
  const pts = [...readings].sort((x, y) => x.taken_on.localeCompare(y.taken_on)).map(r => ({ x: yearOf(r.taken_on), t: r.minimum }))
  if (pts.length === 0 || a.t_required === null) return <p className="muted">No readings yet.</p>
  const last = pts[pts.length - 1]
  const tReq = a.t_required
  const rate = a.governing_rate && a.governing_rate > 0 ? a.governing_rate : null
  const retireX = rate ? last.x + (last.t - tReq) / rate : null
  const nextX = a.next_due ? yearOf(a.next_due) : null

  const x0 = Math.floor(pts[0].x)
  const x1 = Math.ceil(Math.max(last.x + 2, Math.min(retireX ?? last.x + 4, last.x + 15), nextX ?? 0))
  const tMax = Math.max(...pts.map(p => p.t)) * 1.06
  const tMin = Math.max(0, tReq - (tMax - tReq) * 0.12)
  const W = 600, H = 240
  const sx = (x: number) => ((x - x0) / (x1 - x0)) * W
  const sy = (t: number) => ((tMax - t) / (tMax - tMin)) * H
  const pct = (v: number, of: number) => `${(v / of) * 100}%`
  const ticksY = [0, 1, 2, 3].map(i => tMax - ((tMax - tMin) * i) / 3)
  const step = Math.max(1, Math.ceil((x1 - x0) / 6))
  const ticksX: number[] = []
  for (let y = x0; y <= x1; y += step) ticksX.push(y)
  const projEnd = retireX && retireX <= x1 ? { x: retireX, t: tReq } : rate ? { x: x1, t: last.t - rate * (x1 - last.x) } : null

  return (
    <figure style={{ margin: 0 }} aria-label={`Thickness trend, latest ${last.t.toFixed(2)} mm, t-required ${tReq.toFixed(2)} mm`}>
      <div style={{ display: 'flex', gap: 8 }}>
        <div className="sm muted num" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', height: H, textAlign: 'right', width: 32, flex: 'none' }}>
          {ticksY.map(t => <span key={t}>{t.toFixed(1)}</span>)}
        </div>
        <div style={{ position: 'relative', flex: 1, height: H, borderLeft: '1px solid #D3DAE4', borderBottom: '1px solid #D3DAE4', background: 'linear-gradient(#EEF2F7 1px,transparent 1px) 0 0/100% 33.33%' }}>
          <svg aria-hidden="true" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', overflow: 'visible' }}>
            {nextX && nextX > last.x && <rect x={sx(last.x)} y={0} width={Math.max(0, sx(Math.min(nextX, x1)) - sx(last.x))} height={H} fill="#FFF7E6" />}
            <line x1={0} y1={sy(tReq)} x2={W} y2={sy(tReq)} stroke="#B42318" strokeWidth={2} vectorEffect="non-scaling-stroke" />
            {nextX && nextX <= x1 && <line x1={sx(nextX)} y1={0} x2={sx(nextX)} y2={H} stroke="#7A4E00" strokeWidth={1.5} strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />}
            <polyline points={pts.map(p => `${sx(p.x)},${sy(p.t)}`).join(' ')} fill="none" stroke="#1D5BD8" strokeWidth={3} vectorEffect="non-scaling-stroke" />
            {projEnd && <line x1={sx(last.x)} y1={sy(last.t)} x2={sx(projEnd.x)} y2={sy(projEnd.t)} stroke="#1D5BD8" strokeWidth={2} strokeDasharray="6 5" vectorEffect="non-scaling-stroke" />}
          </svg>
          {pts.map((p, i) => (
            <div key={i}>
              <div style={{ position: 'absolute', left: pct(sx(p.x), W), top: pct(sy(p.t), H), width: 12, height: 12, margin: '-6px 0 0 -6px', borderRadius: '50%', background: '#fff', border: '3px solid #1D5BD8' }} />
              <div className="sm num" style={{ position: 'absolute', left: pct(sx(p.x), W), top: pct(sy(p.t), H), transform: `translate(${i === 0 ? '6px' : '-50%'},-30px)`, fontWeight: 600, background: '#fff', padding: '0 4px', borderRadius: 4 }}>{p.t.toFixed(2)}</div>
            </div>
          ))}
          {nextX && nextX <= x1 && <div className="sm" style={{ position: 'absolute', left: pct(sx(nextX), W), top: 8, transform: 'translateX(-50%)', fontWeight: 600, color: '#7A4E00', background: '#FFF0D1', padding: '2px 8px', borderRadius: 6, whiteSpace: 'nowrap' }}>Next due</div>}
          {retireX && <div className="sm" style={{ position: 'absolute', right: 0, top: pct(sy(tReq), H), transform: 'translateY(-130%)', fontWeight: 600, color: '#A51C12', background: '#fff', padding: '0 4px', borderRadius: 4, whiteSpace: 'nowrap' }}>Reaches t-req {Math.floor(retireX)}</div>}
        </div>
      </div>
      <div className="sm muted num" style={{ display: 'flex', justifyContent: 'space-between', paddingLeft: 40 }}>{ticksX.map(y => <span key={y}>{y}</span>)}</div>
      <figcaption className="sm" style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginTop: 8 }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}><span style={{ width: 14, height: 3, background: '#1D5BD8', borderRadius: 2 }} />Measured minimum</span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}><span style={{ width: 14, borderTop: '2px dashed #1D5BD8' }} />Projected</span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}><span style={{ width: 14, borderTop: '2px solid #B42318' }} />t-required {tReq.toFixed(2)} mm</span>
      </figcaption>
    </figure>
  )
}
