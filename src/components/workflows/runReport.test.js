// @vitest-environment jsdom
// The Run panel's report (src/components/workflows/runReport.js, WfRunReport.vue; ADM-1490): totals of the Count
// crossings steps, the Outputs values, the tracked objects per class, each object's typical speed and the ones
// typically over "Too fast" (a one-frame spike does not count: live 2026-12-15 a too-fast crossing counter said 195
// where 24 vehicles were typically over 30 km/h), the totals over time, and the CSV.
import { mount, flushPromises } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { buildReport, reportCsv, quantile, scaleNote, speedScale } from './runReport.js'
import WfRunReport from './WfRunReport.vue'
import { BoxTimeline } from '@/live/liveBoxes.js'

const nodes = [
  { id: 'track', type: 'vision.track', data: {} },
  { id: 'speed', type: 'vision.speed', data: { too_fast: 30 } },
  { id: 'cars', type: 'vision.line_counter', data: { title: 'Cars' } },
  { id: 'off', type: 'vision.line_counter', data: { disabled: true } },
]
const titleOf = (id) => ({ cars: 'Cars', speed: 'Speed', track: 'Track' }[id] || id)

// Vehicle 1: a car at 20 km/h with ONE 90 km/h spike (typically 20). Vehicle 2: a motorcycle at 40 (typically 40).
// Vehicle 3: a truck seen twice (too few readings to have a typical speed).
function frames() {
  const out = []
  const speeds1 = [20, 20, 90, 20, 20]
  const speeds2 = [38, 40, 42, 40]
  for (let i = 0; i < 6; i += 1) {
    const items = []
    if (i < speeds1.length) items.push({ class: 'car', track: 1, box: [0, 0, 72, 128], speed: speeds1[i], moving: true })
    if (i >= 1 && i <= speeds2.length) items.push({ class: 'motorcycle', track: 2, box: [360, 640, 432, 768], speed: speeds2[i - 1], moving: true })
    if (i >= 4) items.push({ class: 'truck', track: 3, box: [0, 0, 10, 10], speed: 50, moving: true })
    out.push({
      frame: i, t: i * 0.5, wall: i * 0.5, values: { cars: i >= 3 ? 1 : 0, fastest: 90 },
      steps: {
        speed: { detections: { kind: 'detections', size: [720, 1280], items }, unit: 'km/h' },
        cars: { in: 0, out: i >= 3 ? 1 : 0, total: i >= 3 ? 1 : 0, crossed: i === 3 ? [{ track: 1, class: 'car', direction: 'out' }] : [] },
      },
    })
  }
  out.push({ frame: 6, t: 3, wall: 3, error: 'The model did not answer.' })
  return out
}

describe('buildReport', () => {
  it('names a counter by its line, unless the person renamed the step (live 2026-12-16: every tile said "Line counter")', () => {
    const kind = () => 'Line counter'
    const byLine = [{ id: 'cars', type: 'vision.line_counter', data: { line: { name: 'Cars' } } }]
    const r = buildReport(frames(), byLine, kind)
    expect(r.totals[0].title).toBe('Cars')
    expect(r.series[0].title).toBe('Cars')
    const renamed = [{ id: 'cars', type: 'vision.line_counter', data: { label: 'Cars leaving', line: { name: 'Cars' } } }]
    expect(buildReport(frames(), renamed, kind).totals[0].title).toBe('Cars leaving')
    const unnamed = [{ id: 'cars', type: 'vision.line_counter', data: {} }]
    expect(buildReport(frames(), unnamed, kind).totals[0].title).toBe('Line counter')
  })

  it('reports the totals, values, objects and speeds of the frames', () => {
    const r = buildReport(frames(), nodes, titleOf)
    expect([r.frames, r.failed, r.from, r.to]).toEqual([6, 1, 0, 2.5])
    expect(r.totals).toEqual([{ id: 'cars', title: 'Cars', in: 0, out: 1, total: 1 }])
    expect(r.values).toEqual([{ name: 'cars', value: 1 }, { name: 'fastest', value: 90 }])
    expect(r.objects.count).toBe(3)
    expect(r.objects.byClass).toEqual([{ name: 'car', count: 1 }, { name: 'motorcycle', count: 1 }, { name: 'truck', count: 1 }])
    const car = r.objects.rows.find((x) => x.track === 1)
    expect([car.typical, car.top, car.readings, car.lines]).toEqual([20, 90, 5, ['Cars']])
    // The spike does not make the car fast; the motorcycle is typically over 30, with the moment and box of a reading.
    expect(r.speed.over.map((x) => x.track)).toEqual([2])
    expect(r.speed.overByClass).toEqual([{ name: 'motorcycle', count: 1 }])
    expect(r.speed.over[0].box).toEqual([0.5, 0.5, 0.6, 0.6])
    expect(r.speed.over[0].at).toBe(1)
    expect(r.objects.rows.find((x) => x.track === 3).typical).toBe(null)
    expect([r.speed.limit, r.speed.unit, r.speed.measured, r.speed.median, r.speed.fastest.track]).toEqual([30, 'km/h', 2, 30, 2])
    // The total over time: a point where it changed, and the last moment.
    expect(r.series).toEqual([{ id: 'cars', title: 'Cars', points: [[0, 0], [1.5, 1], [2.5, 1]] }])
  })

  it('without a Speed step reports the last tracking step\'s objects and no speeds; nothing at all without frames', () => {
    const plain = buildReport(frames().map((f) => (f.steps ? { ...f, steps: { track: f.steps.speed } } : f)), nodes.filter((n) => n.id !== 'speed'))
    expect(plain.objects.count).toBe(3)
    expect(plain.speed).toBe(null)
    const empty = buildReport([], nodes)
    expect([empty.frames, empty.totals, empty.objects]).toEqual([0, [], null])
  })

  it('has no "over the limit" list when the Speed step has no Too fast', () => {
    const r = buildReport(frames(), nodes.map((n) => (n.id === 'speed' ? { ...n, data: {} } : n)), titleOf)
    expect([r.speed.limit, r.speed.over]).toEqual([null, []])
  })

  it('says what the speeds rest on: the road area with its size, Metres across, or neither (ADM-1490)', () => {
    const road = { name: 'Middle lane', points: [[0.3, 0.7], [0.6, 0.7], [0.6, 0.5], [0.4, 0.5]] }
    const withRoad = buildReport(frames(), nodes.map((n) => (n.id === 'speed' ? { ...n, data: { road, road_width: 3.65, road_length: 15, metres_across: 30 } } : n)), titleOf)
    expect(withRoad.speed.scale).toEqual({ kind: 'road', width: 3.65, length: 15 })
    expect(scaleNote(withRoad.speed.scale, 'km/h')).toContain("inside the Speed step's road area, 3.65 m wide and 15 m long")
    expect(scaleNote(withRoad.speed.scale, 'km/h')).not.toContain('Metres across')
    expect(speedScale({ metres_across: 30 })).toEqual({ kind: 'metres', metres: 30 })
    expect(scaleNote(speedScale({ metres_across: 30 }), 'km/h')).toContain('"Metres across" (30 m)')
    for (const empty of [{}, { road: {} }, { road: '' }, { metres_across: 0 }]) expect(speedScale(empty)).toEqual({ kind: 'none' })
    expect(scaleNote(speedScale({}), '%/s')).toContain('draw a road area')
  })

  it('quantile is the nearest rank', () => {
    expect(quantile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.9)).toBe(9)
    expect(quantile([], 0.9)).toBe(null)
  })
})

describe('reportCsv', () => {
  it('writes the totals then one row per tracked object, and neutralises a cell a spreadsheet would run', () => {
    const r = buildReport(frames(), nodes, titleOf)
    const csv = reportCsv(r).split('\r\n')
    expect(csv[0]).toBe('Section,Name,Value')
    expect(csv).toContain('Total,Cars,1')
    expect(csv).toContain('Speed,Typically over 30 km/h,1')
    expect(csv).toContain('Track,Class,First seen (s),Last seen (s),Typical speed (km/h),Top speed (km/h),Speed readings,Over the limit,Lines crossed')
    expect(csv).toContain('1,car,0.0,2.0,20,90,5,no,Cars')
    expect(csv).toContain('2,motorcycle,0.5,2.0,40,42,4,yes,')
    r.values = [{ name: '=cmd()', value: 'a,b' }]
    expect(reportCsv(r)).toContain(`Output,"'=cmd()","a,b"`)
  })
})

describe('WfRunReport', () => {
  function timelineOf(list) {
    const t = new BoxTimeline({ keepSeconds: Infinity })
    for (const f of list) t.add({ ...f, type: 'frame' })
    return t
  }
  it('shows the totals, the speeds, the objects over the limit and the chart, and asks for a moment', async () => {
    const w = mount(WfRunReport, { props: { timeline: timelineOf(frames()), revision: 1, nodes, titleOf, running: false, name: 'Traffic' } })
    await flushPromises(); await new Promise((r) => { setTimeout(r, 5) }); await flushPromises()
    expect(w.get('[data-test="wrr-totals"]').text()).toContain('Cars')
    expect(w.get('[data-test="wrr-totals"]').text()).toContain('1')
    expect(w.get('[data-test="wrr-speed"]').text()).toContain('Typically over 30 km/h')
    expect(w.get('[data-test="wrr-scale"]').text()).toContain('draw a road area')        // this Speed step has neither
    expect(w.get('[data-test="wrr-objects"]').text()).toContain('3 tracked by Speed: 1 car, 1 motorcycle, 1 truck')
    const rows = w.findAll('[data-test="wrr-over"] tbody tr')
    expect(rows).toHaveLength(1)
    expect(rows[0].text()).toContain('motorcycle #2')
    await rows[0].get('button').trigger('click')
    expect(w.emitted('seek')[0]).toEqual([1])
    expect(w.find('[data-test="wrr-chart"]').exists()).toBe(true)
    expect(w.text()).toContain('Final')
    w.unmount()
  })
  it('shows nothing before a frame is answered, and says it updates while frames arrive', async () => {
    const empty = mount(WfRunReport, { props: { timeline: timelineOf([]), nodes, titleOf } })
    await flushPromises()
    expect(empty.find('[data-test="wrr"]').exists()).toBe(false)
    empty.unmount()
    const live = mount(WfRunReport, { props: { timeline: timelineOf(frames()), revision: 1, nodes, titleOf, running: true } })
    await flushPromises(); await new Promise((r) => { setTimeout(r, 5) }); await flushPromises()
    expect(live.text()).toContain('Updates as frames are answered')
    live.unmount()
  })
})
