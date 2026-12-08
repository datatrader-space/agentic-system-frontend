// @vitest-environment jsdom
// A tool's inputs (ADM-1470): the one list every part of the builder reads, the nested place of a wrapped input, what a
// Tool step leaves missing, Fill from previous step's links and Match the next step's output fields.
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  choiceLabel, fillLinks, inputStillMissing, inputsAsParameters, loadToolInputs, missingRequired, outputFieldsFor,
  previousSteps, resetToolInputs, toolInputsState,
} from './toolInputs'
import { declaredKeys, paramValue, withParam } from './toolParams'

const api = vi.hoisted(() => ({ getWorkflowToolInputs: vi.fn() }))
vi.mock('@/services/api', () => ({ default: api }))

// The ids are UUIDs, as the API names them (ADM-1452); the old number is the last digits.
const WS_A = '00000000-0000-4000-8000-000000000005'
const WS_B = '00000000-0000-4000-8000-000000000006'
const AGENT = '00000000-0000-4000-8000-000000000003'
const OTHER_AGENT = '00000000-0000-4000-8000-000000000002'

const VIDEO = [
  { name: 'prompt', type: 'string', required: true, description: 'What it shows', enum: null },
  { name: 'model', type: 'string', required: false, required_when: 'no_agent', enum: ['veo-3'], enum_labels: { 'veo-3': 'Veo 3' } },
  { name: 'duration', type: 'int', required: false, enum: null, default: 5 },
]
const JIRA = [
  { name: 'path.issueIdOrKey', type: 'string', required: true, wrapper: 'path' },
  { name: 'query.jql', type: 'string', required: false, wrapper: 'query' },
]

afterEach(() => { resetToolInputs(); localStorage.clear(); api.getWorkflowToolInputs.mockReset() })

describe('the inputs as the form parameters', () => {
  it('maps enum, labels, wrapper and the inner name; required_when "no_agent" follows the step', () => {
    const [prompt, model] = inputsAsParameters(VIDEO, {})
    expect(prompt).toMatchObject({ name: 'prompt', required: true, description: 'What it shows', choices: null, wrapper: null, field: 'prompt' })
    expect(model).toMatchObject({ required: true, choices: ['veo-3'], choiceLabels: { 'veo-3': 'Veo 3' } })
    expect(inputsAsParameters(VIDEO, { agent_id: AGENT })[1].required).toBe(false)
    expect(inputsAsParameters(JIRA, {})[0]).toMatchObject({ name: 'path.issueIdOrKey', wrapper: 'path', field: 'issueIdOrKey' })
  })

  it('reads and writes a wrapped value nested, removing an empty wrapper; a wrapper is a declared key', () => {
    const [key, jql] = inputsAsParameters(JIRA, {})
    let params = withParam({}, key, 'ADM-1')
    params = withParam(params, jql, 'x = 1')
    expect(params).toEqual({ path: { issueIdOrKey: 'ADM-1' }, query: { jql: 'x = 1' } })
    expect(paramValue(params, key)).toBe('ADM-1')
    expect(withParam(params, jql, undefined)).toEqual({ path: { issueIdOrKey: 'ADM-1' } })
    expect([...declaredKeys(inputsAsParameters(JIRA, {}))]).toEqual(['path', 'query'])
  })
})

describe('what a Tool step leaves missing', () => {
  it('a required input with no value is missing; a fixed value or a reference counts; empty text does not', () => {
    expect(missingRequired(VIDEO, { params: {} }).map((m) => m.input)).toEqual(['prompt', 'model'])
    expect(missingRequired(VIDEO, { params: { prompt: '{{nodes.a.output.prompt}}', model: 'veo-3' } })).toEqual([])
    expect(missingRequired(VIDEO, { params: { prompt: '  ', model: 'veo-3' } }).map((m) => m.input)).toEqual(['prompt'])
    expect(missingRequired(VIDEO, { agent_id: OTHER_AGENT, params: { prompt: 'x' } })).toEqual([])
    // The document's JSON text is what the step holds while it is edited.
    expect(missingRequired(JIRA, { params_json: '{ "path": { "issueIdOrKey": "A-1" } }' })).toEqual([])
    expect(missingRequired(JIRA, { params: { issueIdOrKey: 'A-1' } }).map((m) => m.input)).toEqual(['path.issueIdOrKey'])
  })

  it('inputStillMissing reads a flattened name at its wrapper, even with no list loaded', () => {
    expect(inputStillMissing(null, { params: { path: { issueIdOrKey: 'A-1' } } }, 'path.issueIdOrKey')).toBe(false)
    expect(inputStillMissing(null, { params: {} }, 'path.issueIdOrKey')).toBe(true)
    expect(inputStillMissing(VIDEO, { params: { model: 'veo-3' } }, 'model')).toBe(false)
  })
})

describe('Fill from previous step', () => {
  const nodes = [
    { id: 'start', type: 'trigger.manual', data: {} },
    { id: 'agent', type: 'agent.run', data: { output_schema: [{ name: 'prompt' }, { name: 'issueIdOrKey' }] } },
    { id: 'tool', type: 'action.tool', data: {} },
  ]
  const sources = [
    { id: 'trigger', base: 'trigger', label: 'Trigger', value: { duration: 5 } },
    { id: 'node:agent', nodeId: 'agent', base: 'nodes.agent.output', label: 'Write prompt', value: { text: '(text)' } },
  ]

  it('lists the steps feeding the step with their fields (an Agent step\'s typed fields always), a trigger as trigger.*', () => {
    const prev = previousSteps('tool', { nodes, edges: [{ source: 'agent', target: 'tool' }, { source: 'start', target: 'tool' }], sources })
    expect(prev).toEqual([
      { nodeId: 'agent', label: 'Write prompt', base: 'nodes.agent.output', fields: ['text', 'prompt', 'issueIdOrKey'] },
      { nodeId: 'start', label: 'Trigger', base: 'trigger', fields: ['duration'] },
    ])
    const links = fillLinks([...inputsAsParameters(VIDEO, {}), ...inputsAsParameters(JIRA, {})], { prompt: 'mine' }, prev)
    expect(links.map((l) => [l.param.name, l.token, l.current])).toEqual([
      ['prompt', '{{nodes.agent.output.prompt}}', 'mine'],
      ['duration', '{{trigger.duration}}', undefined],
      ['path.issueIdOrKey', '{{nodes.agent.output.issueIdOrKey}}', undefined],
    ])
  })
})

describe('Match the next step and the card label', () => {
  it('turns the inputs into output fields: inner names, output types, required for this step, enum, description', () => {
    expect(outputFieldsFor(VIDEO, {})).toEqual([
      { name: 'prompt', type: 'string', required: true, description: 'What it shows' },
      { name: 'model', type: 'string', required: true, enum: ['veo-3'] },
      { name: 'duration', type: 'number', required: false },
    ])
    expect(outputFieldsFor(JIRA, {})[0]).toEqual({ name: 'issueIdOrKey', type: 'string', required: true })
  })

  it("a choice's label is its enum label, else the value", () => {
    expect(choiceLabel(VIDEO, 'model', 'veo-3')).toBe('Veo 3')
    expect(choiceLabel(VIDEO, 'model', 'other')).toBe('other')
    expect(choiceLabel(null, 'model', 'x')).toBe('x')
  })
})

describe('loading', () => {
  it('reads a tool once per workspace; a 404 says the tool is not usable and is not kept', async () => {
    api.getWorkflowToolInputs.mockResolvedValue({ data: { tool: 'GENERATE_VIDEO', inputs: VIDEO } })
    localStorage.setItem('activeWorkspaceId', WS_A)
    await loadToolInputs('generate_video')
    await loadToolInputs('GENERATE_VIDEO')
    expect(api.getWorkflowToolInputs).toHaveBeenCalledTimes(1)
    expect(api.getWorkflowToolInputs).toHaveBeenCalledWith('GENERATE_VIDEO')
    expect(toolInputsState('GENERATE_VIDEO').items).toEqual(VIDEO)
    // Another workspace's list is its own (its video models may differ).
    localStorage.setItem('activeWorkspaceId', WS_B)
    expect(toolInputsState('GENERATE_VIDEO').items).toBe(null)
    api.getWorkflowToolInputs.mockRejectedValue({ response: { status: 404 } })
    await loadToolInputs('GENERATE_VIDEO')
    expect(toolInputsState('GENERATE_VIDEO')).toMatchObject({ items: null, error: expect.stringContaining('not one you can use') })
  })
})
