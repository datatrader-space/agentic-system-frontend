// The builder frame's pure rules (ADM-1413 plan §10.1): the trigger chip, Active, step search, and the workflow JSON of
// Export, Import, Copy and Paste (secrets left out going out, kept coming back in).
import { describe, expect, it } from 'vitest'
import {
  SECRET_PLACEHOLDER, activeState, explainErrorText, findSteps, keepSecrets, newNoteId, readWorkflowJson, redactGraph, triggerChip, workflowJson,
} from './wfFrameBar'

describe('triggerChip', () => {
  it("says the trigger's summary: the schedule in words, or the trigger kind", () => {
    expect(triggerChip([{ id: 's', type: 'trigger.schedule', data: { mode: 'minutes', every: 15, timezone: 'UTC' } }]))
      .toMatchObject({ nodeId: 's', text: 'Every 15 minutes', more: 0 })
    expect(triggerChip([{ id: 's', type: 'trigger.schedule', data: { mode: 'weekdays', at: '08:00' } }]).text).toBe('Weekdays 08:00')
    expect(triggerChip([{ id: 's', type: 'trigger.schedule', data: { mode: 'cron' } }]).text).toBe('Schedule not set')
    expect(triggerChip([{ id: 'w', type: 'trigger.webhook', data: {} }]).text).toBe('Webhook')
    expect(triggerChip([{ id: 'm', type: 'trigger.manual', data: {} }]).text).toBe('Manual')
    expect(triggerChip([{ id: 't', type: 'trigger.table', data: {} }]).text).toBe('Table row')
    expect(triggerChip([{ id: 'c', type: 'trigger.connector', data: { provider: 'github', event_type: 'push' } }]).text).toBe('Github · push')
    // ADM-1548: a list of events reads as its first one and how many more.
    expect(triggerChip([{ id: 'c', type: 'trigger.connector', data: { provider: 'github', event_types: ['pull_request', 'push', 'issues'] } }]).text).toBe('Github · pull_request +2')
  })

  it('counts the other triggers, and is null with no trigger', () => {
    const chip = triggerChip([{ id: 'x', type: 'action.http', data: {} }, { id: 'm', type: 'trigger.manual', data: {} }, { id: 'w', type: 'trigger.webhook', data: {} }])
    expect(chip).toMatchObject({ nodeId: 'm', more: 1 })
    expect(triggerChip([{ id: 'x', type: 'action.http', data: {} }])).toBeNull()
  })
})

describe('activeState', () => {
  it('on when published, off when paused, and not offered for a never-published draft', () => {
    expect(activeState('published', 3)).toBe('on')
    expect(activeState('paused', 3)).toBe('off')
    expect(activeState('draft', null)).toBe('draft')
    // edited after publishing: the published version still serves, so it is active
    expect(activeState('draft', 3)).toBe('on')
  })
})

describe('findSteps', () => {
  const nodes = [
    { id: 'fetch', type: 'action.http', data: { label: 'Fetch orders' } },
    { id: 'think', type: 'llm.call', data: {} },
    { id: 'notify', type: 'action.channel', data: { label: 'Tell the team' } },
  ]
  it('matches the name, the id or the type name, without case; every match is listed', () => {
    expect(findSteps(nodes, 'ORDERS').map((r) => r.id)).toEqual(['fetch'])
    expect(findSteps(nodes, 'think').map((r) => r.id)).toEqual(['think'])
    expect(findSteps(nodes, 'model call').map((r) => r.id)).toEqual(['think'])
    expect(findSteps(nodes, 'e').length).toBe(3)
    expect(findSteps(nodes, '  ')).toEqual([])
  })
})

describe('the workflow JSON', () => {
  const graph = {
    nodes: [{ id: 'a', type: 'action.http', position: { x: 0, y: 0 }, data: { url: 'https://x' } }],
    edges: [], notes: [{ id: 'n', text: 'hi', x: 0, y: 0, color: 'yellow' }],
    vars: { key: { secret: true, default: 'sk-live-123' }, plain: { default: 'x' } },
  }

  it('Export and Copy leave the secret values out, as the server export does', () => {
    const text = workflowJson('Orders', graph)
    expect(text).not.toContain('sk-live-123')
    const v = JSON.parse(text)
    expect(v).toMatchObject({ format: 'workflow-graph/v1', name: 'Orders' })
    expect(v.graph.vars.key.default).toBe(SECRET_PLACEHOLDER)
    expect(v.graph.vars.plain.default).toBe('x')
    expect(v.graph.notes).toEqual(graph.notes)
    expect(graph.vars.key.default).toBe('sk-live-123')
    expect(redactGraph({}).nodes).toBeUndefined()
  })

  it('reads the export format, a bare { graph } and a bare graph, and says why a text is not a workflow', () => {
    expect(readWorkflowJson(workflowJson('Orders', graph)).graph.nodes).toHaveLength(1)
    expect(readWorkflowJson(JSON.stringify({ graph: { nodes: [] } })).graph).toEqual({ nodes: [], edges: [] })
    expect(readWorkflowJson(JSON.stringify({ nodes: [], edges: [] })).name).toBe('')
    expect(() => readWorkflowJson('{ nope')).toThrow('not valid JSON')
    expect(() => readWorkflowJson(JSON.stringify({ hello: 1 }))).toThrow('no list of steps')
  })

  it("Import and Paste keep this workflow's own secret values where the file left them out", () => {
    const imported = { key: { secret: true, default: SECRET_PLACEHOLDER }, other: { secret: true, default: SECRET_PLACEHOLDER } }
    expect(keepSecrets(imported, { key: { secret: true, default: 'mine' } })).toEqual({
      key: { secret: true, default: 'mine' }, other: { secret: true, default: SECRET_PLACEHOLDER },
    })
  })
})

describe('newNoteId', () => {
  it('is a UUID', () => {
    expect(newNoteId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  })
})

describe('explainErrorText (ADM-1413 live check: the panel showed "summary_model_unavailable")', () => {
  const fail = (status, data) => ({ response: { status, data } })
  it("says the server's sentence (detail, message, or a sentence in error), never its code", () => {
    expect(explainErrorText(fail(503, { error: 'summary_model_unavailable', detail: 'No summary model is set: set one in Platform models.' })))
      .toBe('No summary model is set: set one in Platform models.')
    expect(explainErrorText(fail(502, { message: 'The model timed out.' }))).toBe('The model timed out.')
    expect(explainErrorText(fail(400, { error: 'There is nothing to explain.' }))).toBe('There is nothing to explain.')
  })
  it('falls back to words for each code, then the status', () => {
    expect(explainErrorText(fail(503, { error: 'summary_model_unavailable' }))).toContain('No summary model is set up')
    expect(explainErrorText(fail(503, { error: 'budget_unavailable' }))).toContain('nothing was spent')
    expect(explainErrorText(fail(502, { error: 'model_failed' }))).toBe('The summary model did not answer. Try again.')
    expect(explainErrorText(fail(400, { error: 'empty' }))).toContain('add some steps first')
    expect(explainErrorText(fail(500, { error: 'weird_code' }))).toBe('The workflow could not be explained (error 500, weird_code).')
    expect(explainErrorText(new Error('Network Error'))).toBe('Network Error')
  })
})
