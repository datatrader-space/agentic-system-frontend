// The step window's pure logic (ADM-1333, ADM-1413): engine paths, the schema view, the mapping panel's sources and
// search, and number checks.
import { describe, expect, it } from 'vitest'
import {
  buildSources, filterValue, mergeNodeStates, numberProblem, pickerItems, prettyPathToEngine, resolvePath, schemaOf,
  schemaPaths, secretVarNames, tokenResolves, varsValue,
} from './wfNodeModalModel'
import { checkTemplateTokens } from '@/utils/wfVarExpr'
// A saved script is named by its UUID (ADM-1452).
const SCRIPT = '00000000-0000-4000-8000-000000000003'

const nodes = [
  { id: 'start', type: 'trigger.manual', data: { inputs: [{ key: 'city', default: 'Oslo' }] } },
  { id: 'fetch', type: 'action.tool', data: { label: 'Fetch' } },
  { id: 'think', type: 'llm.call', data: {} },
  { id: 'side', type: 'action.http', data: {} },
  { id: 'loop', type: 'logic.foreach', data: {} },
]
const edges = [
  { id: 'e1', source: 'start', target: 'fetch' },
  { id: 'e2', source: 'fetch', target: 'think' },
  { id: 'e3', source: 'start', target: 'side' },
  { id: 'e4', source: 'think', target: 'loop' },
]

describe('engine paths', () => {
  it('resolves keys and indexes the way the engine does', () => {
    const v = { result: { items: [{ sku: 'a' }, { sku: 'b' }] }, 'x-y': 3 }
    expect(resolvePath(v, 'result.items[1].sku')).toBe('b')
    expect(resolvePath(v, 'x-y')).toBe(3)
    expect(resolvePath(v, 'result.items[5].sku')).toBeUndefined()
    expect(resolvePath(v, 'result.missing')).toBeUndefined()
  })

  it("turns vue-json-pretty's paths into engine paths, and refuses keys the engine cannot address", () => {
    expect(prettyPathToEngine('root')).toBe('')
    expect(prettyPathToEngine('root.result.items[0].sku')).toBe('result.items[0].sku')
    expect(prettyPathToEngine('root["x-y"]')).toBe('x-y')
    expect(prettyPathToEngine('root[3]')).toBe('[3]')
    expect(prettyPathToEngine('root["a.b"]')).toBeNull()
    expect(prettyPathToEngine('root["}"]')).toBeNull()
  })
})

describe('schema view', () => {
  it('reads every item of a list and merges their keys', () => {
    expect(schemaOf({ items: [{ a: 1 }, { b: 'x' }, { a: 'y' }] })).toEqual({ items: [{ a: 'number | string', b: 'string' }] })
    expect(schemaPaths({ items: [{ a: 1 }] }).map((p) => p.path)).toEqual(['items', 'items[0]', 'items[0].a'])
  })
})

describe('the Input pane', () => {
  it('lists only ANCESTORS, plus the trigger and the variables; a secret value is never shown', () => {
    const vars = { api_key: { secret: true, default: 'sk-live' }, region: { default: 'eu' } }
    const sources = buildSources({ nodeId: 'think', nodes, edges, vars, states: {} })
    expect(sources.map((s) => s.id)).toEqual(['trigger', 'vars', 'node:fetch'])
    expect(sources.find((s) => s.id === 'vars').value).toEqual({ api_key: '(secret)', region: 'eu', city: 'Oslo' })
    expect(JSON.stringify(sources)).not.toContain('sk-live')
    expect(secretVarNames(vars)).toEqual(['api_key'])
    expect(varsValue({}, nodes)).toEqual({ city: 'Oslo' })
  })

  it('shows real tool output with its structure ({ text, result }) and the fired trigger payload', () => {
    const states = mergeNodeStates(
      { start: { status: 'succeeded', output: { text: '', trigger: { city: 'Bergen' } } } },
      { fetch: { status: 'succeeded', output: { text: '2 rows', result: { rows: [1, 2] } } } },
    )
    const sources = buildSources({ nodeId: 'think', nodes, edges, states })
    expect(sources.find((s) => s.id === 'trigger')).toMatchObject({ real: true, value: { city: 'Bergen' } })
    expect(sources.find((s) => s.id === 'node:fetch')).toMatchObject({ real: true, value: { result: { rows: [1, 2] } } })
    const items = pickerItems(sources).map((i) => i.id)
    expect(items).toContain('{{nodes.fetch.output.result.rows}}')
    expect(items).toContain('{{trigger.city}}')
  })

  it('before a run, a trigger that declares its payload shows it: the frame of "Each camera frame" (ADM-1351)', () => {
    const frameNodes = [{ id: 'frame', type: 'trigger.frame', data: {} }, { id: 'find', type: 'vision.model', data: {} }]
    const sources = buildSources({ nodeId: 'find', nodes: frameNodes, edges: [{ id: 'e1', source: 'frame', target: 'find' }] })
    const trigger = sources.find((s) => s.id === 'trigger')
    expect(trigger).toMatchObject({ real: false, value: { image: { kind: 'image' }, frame: 0, t: 0, source: { name: 'Camera' } } })
    const items = pickerItems(sources).map((i) => i.id)
    expect(items).toContain('{{trigger.image}}')
    expect(items).toContain('{{trigger.source.name}}')
    // A manual trigger declares none: its inputs alone, as before.
    expect(buildSources({ nodeId: 'fetch', nodes, edges }).find((s) => s.id === 'trigger').value).toEqual({ city: 'Oslo' })
  })

  it('before a run, a Run script step offers the image it may leave as {{nodes.<id>.output.image}} (ADM-1351 phase 4)', () => {
    const scriptNodes = [
      { id: 'start', type: 'trigger.manual', data: { inputs: [{ key: 'photo', type: 'image' }] } },
      { id: 'blur', type: 'action.script', data: { script_id: SCRIPT, image: '{{trigger.photo}}' } },
      { id: 'find', type: 'vision.model', data: {} },
    ]
    const scriptEdges = [{ id: 'e1', source: 'start', target: 'blur' }, { id: 'e2', source: 'blur', target: 'find' }]
    const sources = buildSources({ nodeId: 'find', nodes: scriptNodes, edges: scriptEdges })
    expect(sources.find((s) => s.id === 'node:blur')).toMatchObject({ real: false, value: { image: { kind: 'image' } } })
    const items = pickerItems(sources).map((i) => i.id)
    expect(items).toContain('{{nodes.blur.output.image}}')
    expect(items).toContain('{{nodes.blur.output.text}}')
  })

  it("a manual trigger's image input is an image in Variables too: a sample before a run, the real one after (ADM-1351)", () => {
    const imgNodes = [
      { id: 'start', type: 'trigger.manual', data: { inputs: [{ key: 'photo', type: 'image' }, { key: 'city', default: 'Oslo' }] } },
      { id: 'find', type: 'vision.model', data: {} },
    ]
    const imgEdges = [{ id: 'e1', source: 'start', target: 'find' }]
    const before = buildSources({ nodeId: 'find', nodes: imgNodes, edges: imgEdges })
    expect(before.find((s) => s.id === 'vars').value).toEqual({ photo: { kind: 'image', id: '(image)' }, city: 'Oslo' })
    const items = pickerItems(before)
    expect(items.find((i) => i.id === '{{vars.photo}}')).toMatchObject({ description: 'object' })
    expect(items.map((i) => i.id)).toContain('{{vars.photo.kind}}')

    const photo = { kind: 'image', id: 'asset-42', url: 'https://example.test/p.png' }
    const states = { start: { status: 'succeeded', output: { text: '', trigger: { photo, city: 'Bergen' } } } }
    const after = buildSources({ nodeId: 'find', nodes: imgNodes, edges: imgEdges, states })
    // The image is the payload's; a text input still shows its declared default, as before.
    expect(after.find((s) => s.id === 'vars').value).toEqual({ photo, city: 'Oslo' })
    // A run whose payload has no image leaves it empty, never a sample presented as real.
    expect(varsValue({}, imgNodes, { city: 'Bergen' })).toEqual({ photo: '', city: 'Oslo' })
    // A secret variable of the same name stays hidden.
    expect(varsValue({ photo: { secret: true, default: 'x' } }, imgNodes, { photo })).toMatchObject({ photo: '(secret)' })
  })

  it('offers {{item}} on a for-each step only', () => {
    expect(buildSources({ nodeId: 'loop', nodes, edges }).some((s) => s.base === 'item')).toBe(true)
    expect(buildSources({ nodeId: 'think', nodes, edges }).some((s) => s.base === 'item')).toBe(false)
  })

  it('a token is "found" only when the last run has a value at its path', () => {
    const states = { fetch: { status: 'succeeded', output: { result: { n: 1 } } } }
    const [ok, missing] = checkTemplateTokens('{{nodes.fetch.output.result.n}} {{nodes.fetch.output.result.z}}',
      { nodeId: 'think', nodeIds: nodes.map((n) => n.id), edges })
    expect(tokenResolves(ok, { states })).toBe(true)
    expect(tokenResolves(missing, { states })).toBe(false)
  })
})

describe('number settings (F5)', () => {
  const opts = { min: 0, max: 5, integer: true, optional: true, label: 'Retries' }
  it('accepts a number in range and an empty optional field', () => {
    expect(numberProblem('3', opts)).toBeNull()
    expect(numberProblem('', opts)).toBeNull()
  })
  it('says why a value is refused', () => {
    expect(numberProblem('9', opts)).toBe('Retries must be 5 or less.')
    expect(numberProblem('-1', opts)).toBe('Retries must be 0 or more.')
    expect(numberProblem('1.5', opts)).toBe('Retries must be a whole number.')
    expect(numberProblem(NaN, opts)).toBe('Retries must be a number.')
    expect(numberProblem('0', { min: 0, minExclusive: true, label: 'Timeout' })).toBe('Timeout must be more than 0.')
  })
})

describe('the mapping panel (ADM-1413 plan §4.4)', () => {
  it('filterValue keeps the matching keys and values with the path to them, and nothing else', () => {
    const v = { order: { id: 7, customer: { name: 'Ada' } }, other: 'x', list: [{ sku: 'A1' }, { sku: 'B2' }] }
    expect(filterValue(v, 'ada')).toEqual({ order: { customer: { name: 'Ada' } } })
    expect(filterValue(v, 'customer')).toEqual({ order: { customer: { name: 'Ada' } } })
    expect(filterValue(v, 'b2')).toEqual({ list: [null, { sku: 'B2' }] })
    expect(filterValue(v, 'nothing')).toBeUndefined()
    expect(filterValue(v, '')).toBe(v)
  })

  it('inside an Iterator scope `item` comes first; after its aggregator it is gone', () => {
    const ns = [
      { id: 'it', type: 'logic.iterator', data: { array: '{{nodes.src.output.rows}}' } },
      { id: 'src', type: 'action.http', data: {} },
      { id: 'in', type: 'action.http', data: {} },
      { id: 'agg', type: 'logic.text_aggregator', data: { source: 'it' } },
      { id: 'out', type: 'action.http', data: {} },
    ]
    const es = [{ source: 'src', target: 'it' }, { source: 'it', target: 'in' }, { source: 'in', target: 'agg' }, { source: 'agg', target: 'out' }]
    const states = { src: { status: 'succeeded', output: { rows: [{ a: 1 }] } } }
    const inside = buildSources({ nodeId: 'in', nodes: ns, edges: es, states })
    expect(inside[0]).toMatchObject({ id: 'item', base: 'item', value: { a: 1 }, real: true })
    expect(buildSources({ nodeId: 'out', nodes: ns, edges: es, states }).some((s) => s.id === 'item')).toBe(false)
    // After a run, the iterator's own per-item value wins.
    const ran = buildSources({ nodeId: 'in', nodes: ns, edges: es, states: { ...states, it: { status: 'succeeded', output: { value: { a: 9 }, index: 1, total: 1 } } } })
    expect(ran[0].value).toEqual({ a: 9 })
  })

  it('an upstream Set variable step adds {{vars.<name>}}: its run value when it ran, else the value it is given', () => {
    const ns = [{ id: 'sv', type: 'data.set_variable', data: { variables: [{ name: 'region', value: '{{trigger.r}}' }] } }, { id: 'x', type: 'action.http', data: {} }]
    const es = [{ source: 'sv', target: 'x' }]
    const before = buildSources({ nodeId: 'x', nodes: ns, edges: es, vars: { tier: 'gold' } }).find((s) => s.id === 'vars')
    expect(before.value).toEqual({ tier: 'gold', region: '{{trigger.r}}' })
    const after = buildSources({ nodeId: 'x', nodes: ns, edges: es, states: { sv: { status: 'succeeded', output: { variables: { region: 'eu' } } } } }).find((s) => s.id === 'vars')
    expect(after.value).toEqual({ region: 'eu' })
  })
})

describe('the Iterator item from the run (ADM-1413 live check: it showed "Sample" after a run)', () => {
  const ns = [
    { id: 'start', type: 'trigger.manual', data: {} },
    { id: 'it', type: 'logic.iterator', data: { label: 'Each name', array: '{{trigger.names}}' } },
    { id: 'route', type: 'action.http', data: {} },
  ]
  const es = [{ source: 'start', target: 'it' }, { source: 'it', target: 'route' }]
  const item = (opts) => buildSources({ nodeId: 'route', nodes: ns, edges: es, ...opts })[0]

  it("is the Iterator's per-item output value in the run's timeline", () => {
    const timeline = [{ node_id: 'it', iteration: 1, output: { value: 'Ann', index: 1, total: 2 } }, { node_id: 'it', iteration: 2, output: { value: 'Bob', index: 2, total: 2 } }]
    expect(item({ timeline })).toMatchObject({ id: 'item', value: 'Bob', real: true })
  })

  it('else the first item of the array the Iterator read from the trigger, JSON text parsed', () => {
    const states = { start: { status: 'succeeded', output: { text: '', trigger: { names: '["Ann", "Bob"]' } } }, it: { status: 'succeeded', output: { total: 2, text: '2 items' } } }
    expect(item({ states })).toMatchObject({ value: 'Ann', real: true })
    const listed = { start: { status: 'succeeded', output: { trigger: { names: ['Cy'] } } } }
    expect(item({ states: listed })).toMatchObject({ value: 'Cy', real: true })
  })

  it('else the item an attempt inside the scope was given; a sample only with no run', () => {
    expect(item({ timeline: [{ node_id: 'route', iteration: 3, iteration_of: 'it', input: { item: { id: 7 } } }] })).toMatchObject({ value: { id: 7 }, real: true })
    expect(item({})).toMatchObject({ real: false })
  })
})
