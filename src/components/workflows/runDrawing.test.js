// The Run panel's player draws as the workflow draws (runDrawing.js; owner 2026-12-16: "why box not showing speeds",
// the player like Roboflow's with its zones and lines): the Draw labels step's text on each object and the Draw zones
// and lines step's shapes with their counts, by the server's own rules (draw_steps.py).
import { describe, expect, it } from 'vitest'
import { SHAPE_COLOURS, frameShapes, labelStep, labelled, objectText, shapePlan, shownValue } from './runDrawing.js'

const car = { class: 'car', track: 90, score: 0.923, speed: 32.4567, moving: true, in_zone_seconds: { 'Lane 1': 0.53, Door: 4 }, box: [0, 0, 1, 1] }

describe('labels from the Draw labels step', () => {
  it('finds the step and the objects it labels', () => {
    const nodes = [
      { id: 'a', type: 'vision.draw_labels', data: { text: '{{class}}', detections: '{{nodes.find.detections}}' } },
      { id: 'b', type: 'vision.draw_labels', data: { text: '{{class}} {{speed}} km/h', detections: '{{ nodes.speed.output.detections }}' } },
      { id: 'c', type: 'vision.draw_labels', data: { text: '{{class}}', disabled: true } },
      { id: 'd', type: 'vision.draw_labels', data: { text: '   ' } },
    ]
    expect(labelStep(nodes)).toEqual({ id: 'b', template: '{{class}} {{speed}} km/h', source: 'speed' })
    expect(labelStep([{ id: 'x', type: 'vision.draw_labels', data: { text: '{{class}}' } }])).toEqual({ id: 'x', template: '{{class}}', source: '' })
    expect(labelStep([{ id: 'x', type: 'vision.track', data: {} }])).toBeNull()
  })

  it('writes each field as the server does', () => {
    expect(objectText('{{class}} {{speed}} km/h', car)).toBe('car 32.5 km/h')
    expect(objectText('{{ class }} #{{track}} {{score}}', car)).toBe('car #90 92%')
    expect(objectText('{{in_zone_seconds}}s / {{in_zone_seconds.Lane 1}}s', car)).toBe('4s / 0.5s')
    expect(objectText('{{moving}} {{missing}}|{{trigger.camera}}', car)).toBe('yes |')
    expect(objectText('{{class}}: {{nodes.cars.total}} {{nodes.cars.output.out}}', car, { steps: { cars: { total: 7, out: 5 } } })).toBe('car: 7 5')
    expect(objectText('{{score}}', { score: null })).toBe('')
    expect([shownValue(3), shownValue(2.04), shownValue(2.5), shownValue([1, null, 'a']), shownValue(false), shownValue({})]).toEqual(['3', '2', '2.5', '1, a', 'no', ''])
  })

  it('puts the label on each object, leaving them as they are without a step', () => {
    const objects = [car, { class: 'truck', box: [0, 0, 1, 1] }]
    expect(labelled(objects, { template: '{{class}} {{speed}}' }, null).map((o) => o.drawn_label)).toEqual(['car 32.5', 'truck'])
    expect(labelled(objects, null, null)).toBe(objects)
  })
})

describe('zones and lines from the Draw zones and lines step', () => {
  const nodes = [
    { id: 'cars', type: 'vision.line_counter', data: { line: { name: 'Cars', points: [[0, 0.5], [1, 0.5]] } } },
    { id: 'lane', type: 'vision.zone', data: { zone: { name: '  Lane   1 ', points: [[0, 0], [1, 0], [1, 1]] } } },
    { id: 'empty', type: 'vision.left_behind', data: { zone: null } },
    { id: 'bad', type: 'vision.line_counter', data: { line: { points: [[0, 0]] } } },
    { id: 'find', type: 'vision.model', data: {} },
  ]

  it('draws every shape step in the server\'s colours when it names none, and only the ones it names', () => {
    const all = shapePlan([...nodes, { id: 'draw', type: 'vision.draw_shapes', data: {} }])
    expect(all.counts).toBe(true)
    expect(all.shapes.map((s) => [s.id, s.kind, s.name, s.colour])).toEqual([
      ['cars', 'line', 'Cars', SHAPE_COLOURS[0]], ['lane', 'zone', 'Lane 1', SHAPE_COLOURS[1]],
    ])
    const named = shapePlan([...nodes, { id: 'draw', type: 'vision.draw_shapes', data: { steps: 'lane, find', counts: false } }])
    expect(named.shapes.map((s) => [s.id, s.colour])).toEqual([['lane', SHAPE_COLOURS[0]]])
    expect(named.counts).toBe(false)
    expect(shapePlan(nodes)).toBeNull()                                           // no Draw zones and lines step
    expect(shapePlan([...nodes, { id: 'draw', type: 'vision.draw_shapes', data: { disabled: true } }])).toBeNull()
  })

  it('draws a Speed and direction step\'s road area when one is drawn, with its name and no count (ADM-1490)', () => {
    const road = { id: 'speed', type: 'vision.speed', data: { road: { name: 'Road', points: [[0.1, 0.9], [0.9, 0.9], [0.6, 0.3], [0.4, 0.3]] } } }
    const bare = { id: 'speed2', type: 'vision.speed', data: { road: null } }
    const plan = shapePlan([road, bare, { id: 'draw', type: 'vision.draw_shapes', data: {} }])
    expect(plan.shapes.map((s) => [s.id, s.kind, s.name])).toEqual([['speed', 'zone', 'Road']])
    expect(frameShapes(plan, { steps: { speed: { fastest: 40, moving: 2 } } }).map((s) => s.text)).toEqual(['Road'])
  })

  it('writes each shape\'s count on the frame', () => {
    const plan = shapePlan([...nodes, { id: 'draw', type: 'vision.draw_shapes', data: {} }])
    const frame = { steps: { cars: { in: 2, out: 90, total: 92 }, lane: { count: 3 } } }
    expect(frameShapes(plan, frame).map((s) => s.text)).toEqual(['Cars: in 2 / out 90', 'Lane 1: 3'])
    expect(frameShapes(plan, null).map((s) => s.text)).toEqual(['Cars', 'Lane 1'])
    expect(frameShapes({ ...plan, counts: false }, frame).map((s) => s.text)).toEqual(['Cars', 'Lane 1'])
    expect(frameShapes(null, frame)).toEqual([])
  })
})
