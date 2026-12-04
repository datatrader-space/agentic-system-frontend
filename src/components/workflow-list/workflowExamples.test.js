// The pure logic of "Start from an example" (ADM-1448 Phase 4): groups, the requires checklist, the steps of a
// preview in layout order, the "What to set after you copy it" rows, the notification and the error sentences.
import { describe, it, expect } from 'vitest'
import {
  EXAMPLE_GROUPS, copiedMessage, copyErrorText, groupExamples, orderedNodes, previewSteps, requiresList, roleLabel,
  stepsSentence, toSetRows,
} from './workflowExamples'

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
    expect(copiedMessage({ name: 'Detect and draw' }, [{ id: 1, name: 'Detect and draw' }]))
      .toBe('Made 1 workflow from the example “Detect and draw”: “Detect and draw”. Set what it asks for, then publish it.')
  })
  it('names both, says the first is open and the second is in the Workflows list', () => {
    const m = copiedMessage({ name: 'Restricted area' }, [{ id: 1, name: 'Restricted area - intrusion' }, { id: 2, name: 'Intrusion - verify and alert' }])
    expect(m).toContain('Made 2 workflows from the example “Restricted area”')
    expect(m).toContain('“Restricted area - intrusion” is open now')
    expect(m).toContain('“Intrusion - verify and alert” is in your Workflows list')
  })
  it('says nothing for no workflow', () => { expect(copiedMessage({}, [])).toBe('') })
})

describe('copyErrorText', () => {
  it('a Viewer (403) is told they cannot create workflows here, never the folders sentence', () => {
    const t = copyErrorText({ response: { status: 403, data: { error: "You can see this workspace's folders and labels but not change them.", code: 'forbidden_role' } } })
    expect(t).toBe('You cannot create workflows in this workspace. Ask one of its Admins for the Member role.')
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
