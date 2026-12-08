// The pure logic of "Start from an example" (ADM-1448 Phase 4): groups, the requires checklist, the steps of a
// preview in layout order, the "What to set after you copy it" rows, the notification and the error sentences.
import { describe, it, expect, vi } from 'vitest'
import {
  EXAMPLE_GROUPS, copiedMessage, copyErrorText, filterExamples, frameFirst, groupExamples, openCopiedExample, orderedNodes, previewSteps, requiresList, roleLabel,
  stepsSentence, toSetRows,
} from './workflowExamples'
// The workflows made are named by their UUIDs (ADM-1452).
const FIRST = '00000000-0000-4000-8000-000000000001'
const SECOND = '00000000-0000-4000-8000-000000000002'

const ex = (key, group) => ({ key, name: key, group, requires: {}, workflows: [] })

describe('groupExamples', () => {
  it('orders the groups as the server names them, keeps the server order inside a group, and puts a new group last', () => {
    const out = groupExamples([ex('a', 'Security'), ex('b', 'Getting started'), ex('c', 'Brand new'), ex('d', 'Security'), ex('e', '')])
    expect(out.map((g) => g.group)).toEqual(['Getting started', 'Security', 'Brand new', 'Other'])
    expect(out[1].examples.map((e) => e.key)).toEqual(['a', 'd'])
    expect(EXAMPLE_GROUPS).toEqual(['Getting started', 'Security', 'Counting', 'Operations', 'People', 'Privacy'])
  })
  it('drops rows without a key or name and reads a missing list as none', () => {
    expect(groupExamples(null)).toEqual([])
    expect(groupExamples([{ name: 'x' }, null])).toEqual([])
  })
})

describe('requiresList and roleLabel', () => {
  it('turns {need: sentence} into a checklist in order, skipping empty sentences', () => {
    expect(requiresList({ zone: 'Redraw the zone.', table: ' Pick the table. ', x: '' })).toEqual([
      { need: 'zone', text: 'Redraw the zone.' }, { need: 'table', text: 'Pick the table.' },
    ])
    expect(requiresList(null)).toEqual([])
    expect(requiresList(['a'])).toEqual([])
  })
  it('names each trigger as the builder does', () => {
    expect(roleLabel('frame')).toBe('Each camera frame')
    expect(roleLabel('event')).toBe('On the event')
    expect(roleLabel('other')).toBe('Workflow')
    expect(stepsSentence(['Each camera frame', 'Find objects'])).toBe('Each camera frame, then Find objects')
  })
})

const WF = {
  role: 'event', name: 'Intrusion - verify and alert',
  graph: {
    nodes: [
      { id: 'log', type: 'data.table', position: { x: 912, y: 232 } },
      { id: 'ev', type: 'trigger.training.stream_event', position: { x: 0, y: 120 } },
      { id: 'alert', type: 'action.alert', position: { x: 912, y: 120 } },
      { id: 'verify', type: 'llm.call', position: { x: 304, y: 120 } },
    ],
    edges: [],
  },
  to_set: [{ node: 'log', field: 'table', need: 'table' }],
}
const CATALOG_STEPS = ['Camera event', 'Ask AI', 'Alert people', 'Data table']
const REQ = { table: 'Pick the Data table to write to.', zone: 'Redraw the zone.' }

describe('the preview', () => {
  it('lays the steps out left to right, then top to bottom, as the server does', () => {
    expect(orderedNodes(WF.graph).map((n) => n.id)).toEqual(['ev', 'verify', 'alert', 'log'])
  })
  it('names each step from the registry, else the catalog label at the same place, and marks the one to set', () => {
    const stepDef = (t) => (t === 'llm.call' ? { label: 'Ask a model' } : null)
    expect(previewSteps(WF, { stepDef, catalogSteps: CATALOG_STEPS })).toEqual([
      { id: 'ev', type: 'trigger.training.stream_event', label: 'Camera event', toSet: false },
      { id: 'verify', type: 'llm.call', label: 'Ask a model', toSet: false },
      { id: 'alert', type: 'action.alert', label: 'Alert people', toSet: false },
      { id: 'log', type: 'data.table', label: 'Data table', toSet: true },
    ])
  })
  it('"What to set" names the step, the field by its registry title, and the requires sentence', () => {
    const stepDef = (t) => (t === 'data.table' ? { label: 'Data table', fields: [{ key: 'table', title: 'Table to use' }] } : null)
    expect(toSetRows(WF, REQ, { stepDef, catalogSteps: CATALOG_STEPS })).toEqual([
      { key: 'log:table', step: 'Data table', field: 'Table to use', text: 'Pick the Data table to write to.' },
    ])
  })
  it('without the registry it still names the field (from its key) and the step (from the catalog)', () => {
    const rows = toSetRows({ ...WF, to_set: [{ node: 'keypoints', field: 'pose_model', need: 'pose_model' }, ...WF.to_set] }, REQ,
      { catalogSteps: CATALOG_STEPS })
    expect(rows).toEqual([
      { key: 'keypoints:pose_model', step: 'Keypoints', field: 'Pose model', text: '' },
      { key: 'log:table', step: 'Data table', field: 'Table', text: 'Pick the Data table to write to.' },
    ])
  })
})

describe('copiedMessage', () => {
  it('names one workflow', () => {
    expect(copiedMessage({ name: 'Detect and draw' }, [{ id: FIRST, name: 'Detect and draw' }]))
      .toBe('Made 1 workflow from the example “Detect and draw”: “Detect and draw”. Set what it asks for, then publish it.')
  })
  it('names both, says the first is open and the second is in the Workflows list', () => {
    const m = copiedMessage({ name: 'Restricted area' }, [{ id: FIRST, name: 'Restricted area - intrusion' }, { id: SECOND, name: 'Intrusion - verify and alert' }])
    expect(m).toContain('Made 2 workflows from the example “Restricted area”')
    expect(m).toContain('“Restricted area - intrusion” is open now')
    expect(m).toContain('“Intrusion - verify and alert” is in your Workflows list')
  })
  it('says nothing for no workflow', () => { expect(copiedMessage({}, [])).toBe('') })
})

describe('copyErrorText', () => {
  it('a role that cannot make workflows (403) gets the copy\'s own server sentence', () => {
    const said = 'Your role in this workspace cannot make workflows. Ask an owner or an editor to copy the example, or to give you the editor role.'
    expect(copyErrorText({ response: { status: 403, data: { error: said, code: 'forbidden_role' } } })).toBe(said)
  })
  it('a 403 with no words still says what the role lacks', () => {
    expect(copyErrorText({ response: { status: 403, data: {} } }))
      .toBe('Your role in this workspace cannot make workflows. Ask an owner or an editor for the editor role.')
  })
  it('a 404 is in the server words', () => {
    expect(copyErrorText({ response: { status: 404, data: { error: 'No such workspace, or you cannot open it.', code: 'not_found' } } }))
      .toBe('No such workspace, or you cannot open it.')
  })
  it('a 400 gives the server sentence and each error it lists', () => {
    expect(copyErrorText({ response: { status: 400, data: { error: 'This example cannot be created.', errors: [{ message: 'Zone is empty.' }, 'Bad edge.'] } } }))
      .toBe('This example cannot be created. Zone is empty. Bad edge.')
  })
  it('no answer at all asks to check the connection', () => {
    expect(copyErrorText(new Error('Network Error'))).toBe('The example could not be copied. Check your connection and try again.')
  })
})

describe('frameFirst (each copied row names its role)', () => {
  it('moves the frame workflow to the front, the rest in the server order', () => {
    const rows = [{ id: 'e1', role: 'event' }, { id: 'f1', role: 'frame' }, { id: 'e2', role: 'event' }]
    expect(frameFirst(rows).map((w) => w.id)).toEqual(['f1', 'e1', 'e2'])
  })
  it('keeps the server order when the frame is first or no row is a frame', () => {
    expect(frameFirst([{ id: 'f1', role: 'frame' }, { id: 'e1', role: 'event' }]).map((w) => w.id)).toEqual(['f1', 'e1'])
    expect(frameFirst([{ id: 'a' }, { id: 'b', role: 'event' }]).map((w) => w.id)).toEqual(['a', 'b'])
  })
  it('drops rows without an id and reads anything else as no workflows', () => {
    expect(frameFirst([null, { name: 'x', role: 'frame' }, { id: 'e1', role: 'event' }]).map((w) => w.id)).toEqual(['e1'])
    expect(frameFirst(undefined)).toEqual([])
  })
})

describe('filterExamples', () => {
  const rows = [
    { key: 'a', name: 'Restricted area', description: 'After hours', group: 'Security', workflows: [{ name: 'Intrusion', steps: ['Find objects', 'Raise event'] }] },
    { key: 'b', name: 'Count people', description: '', group: 'Counting', workflows: [{ name: 'Line count', steps: ['Count crossings'] }] },
  ]
  it('keeps every example for an empty search', () => { expect(filterExamples(rows, '  ')).toHaveLength(2) })
  it('needs every word, in the name, description, group, workflow names or steps, case ignored', () => {
    expect(filterExamples(rows, 'RAISE').map((e) => e.key)).toEqual(['a'])
    expect(filterExamples(rows, 'counting crossings').map((e) => e.key)).toEqual(['b'])
    expect(filterExamples(rows, 'security crossings')).toEqual([])
  })
})

describe('openCopiedExample', () => {
  it('says what was made and opens the first workflow in the builder', () => {
    const router = { push: vi.fn() }
    const notify = { success: vi.fn() }
    openCopiedExample({ example: { name: 'Ex' }, workflows: [{ id: 'f1', name: 'A' }, { id: 'e1', name: 'B' }] }, { router, notify })
    expect(router.push).toHaveBeenCalledWith('/dashboard/workflow-builder/f1')
    expect(notify.success).toHaveBeenCalledWith(expect.stringContaining('“A” is open now'), { timeout: 10000 })
  })
  it('does nothing without a workflow', () => {
    const router = { push: vi.fn() }
    openCopiedExample({ example: {}, workflows: [] }, { router, notify: { success: vi.fn() } })
    expect(router.push).not.toHaveBeenCalled()
  })
})
