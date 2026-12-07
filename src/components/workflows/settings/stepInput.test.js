// "Input from earlier steps" (ADM-1470): filled when a Model call or Run agent step is connected after another, never
// over a value the person set (a cleared one included), in the same history entry as the connection.
import { describe, expect, it } from 'vitest'
import { STEP_INPUT_FIELD, inputTokenFor, withInputPrefill, withStepInputField } from './stepInput'
import { applyWorkflowOps } from '@/composables/useWorkflowDoc'

const nodes = [
  { id: 'fetch', type: 'action.http', data: {} },
  { id: 'tool', type: 'action.tool', data: { tool: 'T' } },
  { id: 'agent', type: 'agent.run', data: { prompt: 'p' } },
  { id: 'llm', type: 'llm.call', data: { prompt: 'p', input: '' } },
  { id: 'set', type: 'agent.run', data: { input: '{{vars.x}}' } },
]
const edge = (source, target, extra = {}) => ({ op: 'add_edge', edge: { id: `${source}-${target}`, source, target, ...extra } })

describe('withInputPrefill', () => {
  it('a connection drawn to a step with no input fills it: a Tool step\'s result, any other step\'s text', () => {
    expect(withInputPrefill([edge('tool', 'agent')], nodes)).toEqual([edge('tool', 'agent'), { op: 'update_node', id: 'agent', data: { input: '{{nodes.tool.output.result}}' } }])
    expect(withInputPrefill([edge('fetch', 'agent')], nodes)[1].data.input).toBe('{{nodes.fetch.output.text}}')
    expect(inputTokenFor({ id: 'x', type: 'llm.call' })).toBe('{{nodes.x.output.text}}')
  })

  it('never overwrites: a set input, or one the person cleared (""), stays; other step types are not touched', () => {
    expect(withInputPrefill([edge('fetch', 'set')], nodes)).toEqual([edge('fetch', 'set')])
    expect(withInputPrefill([edge('fetch', 'llm')], nodes)).toEqual([edge('fetch', 'llm')])
    expect(withInputPrefill([edge('fetch', 'tool')], nodes)).toEqual([edge('fetch', 'tool')])
    expect(withInputPrefill([edge('tool', 'agent', { sourceHandle: 'error' })], nodes)).toEqual([edge('tool', 'agent', { sourceHandle: 'error' })])
  })

  it('a step added after another takes it in its own data (its empty default counts as none); only the first connection fills', () => {
    const added = { op: 'add_node', node: { id: 'llm_2', type: 'llm.call', data: { prompt: '', input: '' } } }
    const ops = withInputPrefill([added, edge('tool', 'llm_2'), edge('fetch', 'llm_2')], nodes)
    expect(ops[0].node.data.input).toBe('{{nodes.tool.output.result}}')
    expect(added.node.data.input).toBe('')        // the caller's op is not changed in place
    expect(ops).toHaveLength(3)
  })

  it('one undo takes the connection and the filled input back', () => {
    const state = { name: 'w', nodes: nodes.map((n) => ({ ...n, position: { x: 0, y: 0 } })), edges: [], vars: {} }
    const { state: after, inverse } = applyWorkflowOps(state, withInputPrefill([edge('tool', 'agent')], state.nodes))
    expect(after.nodes.find((n) => n.id === 'agent').data.input).toBe('{{nodes.tool.output.result}}')
    const { state: undone } = applyWorkflowOps(after, inverse)
    expect('input' in undone.nodes.find((n) => n.id === 'agent').data).toBe(false)
    expect(undone.edges).toEqual([])
  })
})

describe('withStepInputField', () => {
  it('puts the field right after the prompt, once', () => {
    const fields = [{ key: 'prompt' }, { key: 'system' }]
    expect(withStepInputField(fields).map((f) => f.key)).toEqual(['prompt', 'input', 'system'])
    expect(withStepInputField([{ key: 'prompt' }, { key: 'input' }])).toHaveLength(2)
    expect(withStepInputField([{ key: 'a' }]).at(-1)).toBe(STEP_INPUT_FIELD)
  })
})

describe('an AI Agent\'s attachment is not an earlier step (ADM-1471)', () => {
  it('plugging a Tool node into an agent fills no input', () => {
    const ops = [{ op: 'add_edge', edge: { id: 'p', source: 'tool', target: 'agent', sourceHandle: 'attach', targetHandle: 'ai_tool' } }]
    expect(withInputPrefill(ops, nodes)).toEqual(ops)
  })
  it('a step connected from an attached node by any connection never reads it: it never runs, so it has no output', () => {
    const withTool = [...nodes, { id: 'jira_search_tool', type: 'ai.tool', data: { tool: 'JIRA_SEARCHISSUESUSINGJQLENHANCED' } }]
    const added = { op: 'add_node', node: { id: 'video', type: 'agent.run', data: { input: '' } } }
    const ops = withInputPrefill([added, edge('jira_search_tool', 'video')], withTool)
    expect(ops[0].node.data.input).toBe('')
    expect(withInputPrefill([edge('jira_search_tool', 'agent')], withTool)).toEqual([edge('jira_search_tool', 'agent')])
  })
})
