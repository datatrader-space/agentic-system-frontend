// @vitest-environment jsdom
// Steps missing a required input (ADM-1470): the server's refusal read, the canvas marks, the check before a run or a
// publish (from the tools' inputs and the last Validate's findings that still hold), and the dialog with Go to step.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { MISSING_INPUT, inputLabel, issueMap, missingFromResponse, precheckMissing, stillMissing } from './wfMissingInputs'
import { loadToolInputs, resetToolInputs } from './settings/toolInputs'
import WfMissingInputs from './WfMissingInputs.vue'

const INPUTS = {
  GENERATE_VIDEO: [
    { name: 'prompt', type: 'string', required: true },
    { name: 'model', type: 'string', required: false, required_when: 'no_agent' },
  ],
  JIRA_GET_ISSUE: [{ name: 'path.issueIdOrKey', type: 'string', required: true, wrapper: 'path' }],
}
const api = vi.hoisted(() => ({ getWorkflowToolInputs: vi.fn() }))
vi.mock('@/services/api', () => ({ default: api }))

beforeEach(() => {
  api.getWorkflowToolInputs.mockImplementation(async (tool) => {
    if (!INPUTS[tool]) throw Object.assign(new Error('x'), { response: { status: 500 } })
    return { data: { tool, inputs: INPUTS[tool] } }
  })
})
afterEach(() => { resetToolInputs(); document.body.innerHTML = '' })

const tool = (id, toolName, params, extra = {}) => ({ id, type: 'action.tool', position: { x: 0, y: 0 }, data: { tool: toolName, params, ...extra } })
const finding = (node_id, input, message = `${input} is missing.`) => ({ node_id, path: `nodes.${node_id}.data.params.${input}`, code: MISSING_INPUT, input, message })

describe('the server refusal and the marks', () => {
  it('reads the 400 missing_inputs list and nothing else; a step missing two inputs says both on its card', () => {
    const body = { error: 'missing_inputs', message: 'Some steps are missing inputs.', errors: [finding('v1', 'prompt'), finding('v1', 'model'), { node_id: 'x', code: 'other', message: 'no' }] }
    expect(missingFromResponse(body)).toHaveLength(2)
    expect(missingFromResponse({ error: 'concurrency_limit' })).toBe(null)
    expect(issueMap(body.errors)).toEqual({ v1: 'prompt is missing. model is missing.' })
    expect(inputLabel('path.issueIdOrKey')).toBe('issueIdOrKey (Path)')
    expect(inputLabel('prompt')).toBe('prompt')
  })
})

describe('precheckMissing', () => {
  it('finds each Tool step whose required input has no value; a fixed value or a reference counts; an agent supplies the model', async () => {
    const nodes = [
      tool('v1', 'GENERATE_VIDEO', { prompt: '{{nodes.a.output.prompt}}' }),
      tool('v2', 'GENERATE_VIDEO', { prompt: 'a cat', model: 'veo-3' }),
      tool('v3', 'GENERATE_VIDEO', { prompt: 'a cat' }, { agent_id: 4 }),
      tool('j1', 'JIRA_GET_ISSUE', { issueIdOrKey: 'A-1' }),        // not nested: the tool reads path.issueIdOrKey
      tool('off', 'GENERATE_VIDEO', {}, { disabled: true }),          // a step turned off does not run
    ]
    const found = await precheckMissing({ nodes })
    expect(found.map((e) => [e.node_id, e.input])).toEqual([['v1', 'model'], ['j1', 'path.issueIdOrKey']])
    expect(found[1]).toMatchObject({ code: MISSING_INPUT, path: 'data.params.path.issueIdOrKey', message: expect.stringContaining('issueIdOrKey (Path)') })
  })

  it('a test up to a step checks only that step and the steps before it', async () => {
    const nodes = [tool('a', 'GENERATE_VIDEO', {}), tool('b', 'GENERATE_VIDEO', {})]
    const found = await precheckMissing({ nodes, edges: [{ id: 'e', source: 'a', target: 'b' }], untilNode: 'a' })
    expect(new Set(found.map((e) => e.node_id))).toEqual(new Set(['a']))
  })

  it("adds the last Validate's findings that still hold, drops the ones fixed since, and leaves an unreadable tool to the server", async () => {
    const nodes = [tool('x', 'UNKNOWN_TOOL', {}), tool('y', 'UNKNOWN_TOOL', { q: 'set' })]
    const found = await precheckMissing({ nodes, validationErrors: [finding('x', 'q'), finding('y', 'q'), finding('gone', 'q')] })
    expect(found.map((e) => e.node_id)).toEqual(['x'])
  })

  it('stillMissing keeps a refusal\'s finding until its input is given', async () => {
    await loadToolInputs('JIRA_GET_ISSUE')
    const errors = [finding('j', 'path.issueIdOrKey')]
    expect(stillMissing(errors, [tool('j', 'JIRA_GET_ISSUE', {})])).toHaveLength(1)
    expect(stillMissing(errors, [tool('j', 'JIRA_GET_ISSUE', { path: { issueIdOrKey: 'A-1' } })])).toHaveLength(0)
    expect(stillMissing(errors, [])).toHaveLength(0)
  })
})

describe('WfMissingInputs (the dialog)', () => {
  it('names each step, input and reason, with Go to step; Close closes', async () => {
    const nodes = [tool('v1', 'GENERATE_VIDEO', {}, { label: 'Make the video' })]
    const w = mount(WfMissingInputs, { attachTo: document.body, props: { open: true, nodes, errors: [finding('v1', 'model', 'Choose a video model.'), finding('gone', 'q')] } })
    await w.vm.$nextTick()
    const dialog = document.body.querySelector('[role="dialog"]')
    expect(dialog.textContent).toContain('Some steps are missing inputs')
    expect(dialog.textContent).toContain('2 steps need a value')
    const rows = [...dialog.querySelectorAll('li')]
    expect(rows[0].textContent).toContain('Make the video')
    expect(rows[0].textContent).toContain('model')
    expect(rows[0].textContent).toContain('Choose a video model.')
    // A step that is no longer on the canvas has nothing to go to.
    expect(rows[1].querySelector('button')).toBe(null)
    rows[0].querySelector('button[aria-label="Go to step Make the video"]').click()
    expect(w.emitted('go')).toEqual([['v1']])
    ;[...dialog.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Close').click()
    expect(w.emitted('update:open')).toEqual([[false]])
    w.unmount()
  })
})
