// The Run panel's report (ADM-1490 "aggregate over time"; owner 2026-12-15: "we dont have report or analytics node where
// all results shows organized to see when while workflow running or when end"). It is made in the page from the
// answered frames of a test or a whole-video analysis, so it is live while the frames arrive and final at the end:
//   totals     each Count crossings step's in / out / total, from the newest frame that has it (they run on);
//   values     the Outputs step's values of the newest frame;
//   objects    the distinct tracked objects per class (the Speed step's, else the last tracking step's);
//   speed      per tracked object its typical speed (the median of its readings, MIN_READINGS or more) and top speed;
//              the objects whose typical speed is over the step's "Too fast", with the moment and box of a reading
//              near their typical speed (one frame's spike does not make an object fast: live 2026-12-15 a counter of
//              too-fast crossings said 195 where 24 vehicles were typically over 30 km/h);
//   series     each total over the video's time, for the chart.
import { lineSteps } from './runTest.js'
import { roadStarted } from '../../utils/frameShapes.js'

// How the Speed step turned movement into a speed, for the report's note: its road area (real width and length,
// ADM-1490), its "Metres across", or neither (a share of the picture a second).
export function speedScale(data = {}) {
  if (roadStarted(data.road)) return { kind: 'road', width: num(Number(data.road_width)), length: num(Number(data.road_length)) }
  const metres = num(Number(data.metres_across))
  return metres !== null && metres > 0 ? { kind: 'metres', metres } : { kind: 'none' }
}

// The report's sentence on what the speeds rest on, by ``speedScale``.
export function scaleNote(scale = { kind: 'none' }, unit = 'km/h') {
  if (scale.kind === 'road') {
    return `The speeds are measured inside the Speed step's road area, ${scale.width ?? '?'} m wide and ${scale.length ?? '?'} m long; `
      + `give its real width and length for true ${unit}. An object outside the road area has no speed.`
  }
  if (scale.kind === 'metres') return `The speeds follow the Speed step's "Metres across" (${scale.metres} m); set it to the real distance for true ${unit}.`
  return 'The speeds are a share of the picture a second: draw a road area in the Speed step, or set its "Metres across", for km/h.'
}

export const MIN_READINGS = 3

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const on = (n) => n?.data?.disabled !== true

function median(values) {
  if (!values.length) return null
  const s = [...values].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}
/** The value below which `share` of the sorted values lie (nearest rank). */
export function quantile(sorted, share) {
  if (!sorted.length) return null
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(share * sorted.length) - 1))]
}
const round1 = (v) => (v === null ? null : Math.round(v * 10) / 10)

// A step's detection items: { items, size } of its `detections` output, else null.
function itemsOf(out) {
  const d = out?.detections
  if (!d || d.kind !== 'detections' || !Array.isArray(d.items)) return null
  return { items: d.items, size: Array.isArray(d.size) ? d.size : null }
}
const timeOf = (f) => (num(f?.wall) ?? num(Number(f?.t)) ?? 0)

/** The step whose tracked objects are reported: a Speed step, else the last tracking step whose items carry a track. */
export function trackingStep(nodes, frames) {
  const live = (nodes || []).filter(on)
  const speed = live.find((n) => n.type === 'vision.speed')
  if (speed) return speed
  const kinds = ['vision.stabilize', 'vision.track', 'vision.filter']
  const candidates = live.filter((n) => kinds.includes(n.type))
  for (let i = candidates.length - 1; i >= 0; i -= 1) {
    const id = candidates[i].id
    if ((frames || []).some((f) => (itemsOf(f?.steps?.[id])?.items || []).some((it) => it.track != null))) return candidates[i]
  }
  return null
}

/**
 * The report of `frames` (answered frames in time order: { wall|t, steps, values }) for the workflow `nodes`.
 * `titleOf(id)` names a step.
 */
export function buildReport(frames, nodes, titleOf = (id) => id) {
  const list = (frames || []).filter((f) => f && !f.error && f.steps)
  const answered = (frames || []).filter((f) => f && !f.error).length
  const failed = (frames || []).filter((f) => f?.error).length
  const report = { frames: answered, failed, from: list.length ? timeOf(list[0]) : 0, to: list.length ? timeOf(list[list.length - 1]) : 0,
    totals: [], values: [], objects: null, speed: null, series: [] }

  // Count crossings: the newest total of each, and its total over time (a point each time it changes, and the last).
  const counters = lineSteps(nodes)
  // A counter is named as the person renamed it, else by its line ("Cars"), not by its kind ("Line counter", live 2026-12-16).
  const counterTitle = (node) => String(node.data?.label || '').trim() || String(node.data?.line?.name || '').trim() || titleOf(node.id)
  const crossedBy = new Map()     // track -> Set of counter titles it crossed
  for (const node of counters) {
    let newest = null
    const points = []
    let lastTotal = null
    for (const f of list) {
      const out = f.steps[node.id]
      if (!out || num(out.total) === null) continue
      newest = out
      if (out.total !== lastTotal) { points.push([timeOf(f), out.total]); lastTotal = out.total }
      for (const c of Array.isArray(out.crossed) ? out.crossed : []) {
        if (c?.track == null) continue
        if (!crossedBy.has(c.track)) crossedBy.set(c.track, new Set())
        crossedBy.get(c.track).add(counterTitle(node))
      }
    }
    if (!newest) continue
    if (points.length && points[points.length - 1][0] !== report.to) points.push([report.to, lastTotal])
    report.totals.push({ id: node.id, title: counterTitle(node), in: num(newest.in) ?? 0, out: num(newest.out) ?? 0, total: newest.total })
    report.series.push({ id: node.id, title: counterTitle(node), points })
  }

  // The Outputs step's values, from the newest frame that has them.
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const values = list[i].values
    if (values && typeof values === 'object' && Object.keys(values).length) {
      report.values = Object.entries(values).filter(([, v]) => v === null || ['number', 'string', 'boolean'].includes(typeof v))
        .map(([name, value]) => ({ name, value }))
      break
    }
  }

  // The tracked objects, and their speeds when the step is a Speed step.
  const step = list.length ? trackingStep(nodes, list) : null
  if (!step) return report
  const tracks = new Map()
  for (const f of list) {
    const got = itemsOf(f.steps[step.id])
    if (!got) continue
    const [w, h] = got.size || [0, 0]
    for (const it of got.items) {
      if (it?.track == null) continue
      let t = tracks.get(it.track)
      if (!t) { t = { track: it.track, classes: {}, first: timeOf(f), last: timeOf(f), readings: [] }; tracks.set(it.track, t) }
      t.classes[it.class || 'object'] = (t.classes[it.class || 'object'] || 0) + 1
      t.last = timeOf(f)
      const speed = num(it.speed)
      if (speed !== null && it.moving !== false) {
        const box = Array.isArray(it.box) && it.box.length === 4 && w > 0 && h > 0
          ? [it.box[0] / w, it.box[1] / h, it.box[2] / w, it.box[3] / h] : null
        t.readings.push({ speed, at: timeOf(f), box })
      }
    }
  }
  const rows = [...tracks.values()].map((t) => {
    const cls = Object.entries(t.classes).sort((a, b) => b[1] - a[1])[0][0]
    const speeds = t.readings.map((r) => r.speed)
    const typical = speeds.length >= MIN_READINGS ? median(speeds) : null
    // The reading nearest its typical speed: the moment and box shown for it.
    let near = null
    if (typical !== null) for (const r of t.readings) if (!near || Math.abs(r.speed - typical) < Math.abs(near.speed - typical)) near = r
    return { track: t.track, class: cls, first: t.first, last: t.last, readings: speeds.length,
      typical: round1(typical), top: speeds.length ? round1(Math.max(...speeds)) : null,
      at: near ? near.at : t.first, box: near ? near.box : null, lines: [...(crossedBy.get(t.track) || [])] }
  }).sort((a, b) => a.first - b.first || a.track - b.track)

  const byClass = {}
  for (const r of rows) byClass[r.class] = (byClass[r.class] || 0) + 1
  report.objects = { step: step.id, title: titleOf(step.id), count: rows.length,
    byClass: Object.entries(byClass).sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count })), rows }

  if (step.type === 'vision.speed') {
    const limit = num(Number(step.data?.too_fast))
    const unit = list.map((f) => f.steps[step.id]?.unit).find((u) => typeof u === 'string' && u) || 'km/h'
    const typicals = rows.map((r) => r.typical).filter((v) => v !== null).sort((a, b) => a - b)
    const fastest = rows.filter((r) => r.typical !== null).sort((a, b) => b.typical - a.typical)[0] || null
    const over = limit === null ? [] : rows.filter((r) => r.typical !== null && r.typical > limit).sort((a, b) => b.typical - a.typical)
    const overByClass = {}
    for (const r of over) overByClass[r.class] = (overByClass[r.class] || 0) + 1
    report.speed = { step: step.id, unit, limit, scale: speedScale(step.data), measured: typicals.length,
      median: round1(median(typicals)), p90: round1(quantile(typicals, 0.9)), fastest,
      over, overByClass: Object.entries(overByClass).sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count })) }
  }
  return report
}

const csvCell = (v) => {
  const s = v === null || v === undefined ? '' : String(v)
  return /[",\n\r]/.test(s) || /^[=+\-@]/.test(s) ? `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"` : s
}
const csvLine = (cells) => cells.map(csvCell).join(',')
/** Seconds as m:ss.s */
export function clockText(seconds) {
  const s = Math.max(0, Number(seconds) || 0)
  const m = Math.floor(s / 60)
  const r = s - m * 60
  return `${m}:${r < 10 ? '0' : ''}${r.toFixed(1)}`
}

/** The report as CSV: the totals and values first, then one row per tracked object. */
export function reportCsv(report) {
  const out = [csvLine(['Section', 'Name', 'Value'])]
  out.push(csvLine(['Video', 'Analysed', `${clockText(report.from)} to ${clockText(report.to)}`]))
  out.push(csvLine(['Video', 'Frames answered', report.frames]))
  for (const t of report.totals) out.push(csvLine(['Total', t.title, t.total]))
  for (const v of report.values) out.push(csvLine(['Output', v.name, v.value]))
  if (report.objects) for (const c of report.objects.byClass) out.push(csvLine(['Objects seen', c.name, c.count]))
  if (report.speed) {
    const u = report.speed.unit
    out.push(csvLine(['Speed', `Typical (${u})`, report.speed.median]))
    out.push(csvLine(['Speed', `9 in 10 below (${u})`, report.speed.p90]))
    if (report.speed.limit !== null) out.push(csvLine(['Speed', `Typically over ${report.speed.limit} ${u}`, report.speed.over.length]))
  }
  if (report.objects?.rows.length) {
    out.push('')
    const u = report.speed?.unit
    out.push(csvLine(['Track', 'Class', 'First seen (s)', 'Last seen (s)', ...(u ? [`Typical speed (${u})`, `Top speed (${u})`, 'Speed readings', 'Over the limit'] : []), 'Lines crossed']))
    for (const r of report.objects.rows) {
      const over = report.speed?.limit != null && r.typical !== null && r.typical > report.speed.limit
      out.push(csvLine([r.track, r.class, r.first.toFixed(1), r.last.toFixed(1),
        ...(u ? [r.typical, r.top, r.readings, over ? 'yes' : 'no'] : []), r.lines.join('; ')]))
    }
  }
  return `${out.join('\r\n')}\r\n`
}
