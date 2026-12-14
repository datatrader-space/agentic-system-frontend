// ADM-1471 part B: the built-in agent steps (Coding, Video, Training Data agent) are presets of the Agent step, offered
// in the AI tab from the server's registry, drawn and named as their preset on the card, and read by the Input pane.
import { describe, expect, it } from 'vitest'
import {
  PRESET_ICONS, agentPresets, costLine, labelSeconds, perSecond, presetBadge, presetConfigured, presetOf,
  presetPickItems, presetSample, routeChoices, routeOption,
} from './agentPresets'
import { aiSteps } from './picker/wfApps'
import { createNode } from './wfPickerItems'
import { nodeBadge, nodeIcon, nodeTitle } from './wfNodeData'
import { nodeIsConfigured } from '@/utils/wfNodeView'
import { buildSources } from './wfNodeModalModel'
// Routes, agents, code projects and training projects are named by their UUIDs (ADM-1452).
const ROUTE_ID = '00000000-0000-4000-8000-000000000004'
const AGENT = '00000000-0000-4000-8000-000000000003'
const OTHER_AGENT = '00000000-0000-4000-8000-000000000001'
const CODE_PROJECT = '00000000-0000-4000-8000-000000000011'
const TRAINING_PROJECT = '00000000-0000-4000-8000-000000000007'

const ROUTE = {
  kind: 'video', route_id: ROUTE_ID, model: 'kwaivgi/kling-v3.0-pro', name: 'Kling 3.0 Pro', price_label: '~$0.67 for 5 s at 720p',
  price_usd: 0.672, schema: { properties: { duration: { enum: [5, 10] }, resolution: { enum: ['720p'] }, aspect_ratio: { enum: ['16:9', '9:16'] } } },
}

describe('agentPresets: the three built-in agent steps from the server registry', () => {
  it('reads the presets the server sends with the Agent step, in its order', () => {
    expect(agentPresets().map((p) => p.id)).toEqual(['coding', 'video', 'training_data'])
    expect(agentPresets().map((p) => p.label)).toEqual(['Coding agent', 'Video agent', 'Training Data agent'])
  })

  it('names a step by its preset only when it is an Agent step with a known preset', () => {
    expect(presetOf('agent.run', { preset: 'video' }).agent).toBe('Video Studio')
    expect(presetOf('agent.run', { preset: 'nope' })).toBeNull()
    expect(presetOf('agent.run', { agent_id: AGENT })).toBeNull()
    expect(presetOf('llm.call', { preset: 'video' })).toBeNull()
  })

  it('a preset needs its task, and the Coding and Training Data agents their project', () => {
    expect(presetConfigured({ preset: 'video', prompt: 'A lighthouse' })).toBe(true)
    expect(presetConfigured({ preset: 'video', prompt: ' ' })).toBe(false)
    expect(presetConfigured({ preset: 'coding', prompt: 'Fix it', code_workspace: null })).toBe(false)
    expect(presetConfigured({ preset: 'coding', prompt: 'Fix it', code_workspace: CODE_PROJECT })).toBe(true)
    expect(presetConfigured({ preset: 'training_data', prompt: 'Label', training_project: TRAINING_PROJECT })).toBe(true)
    // The card no longer asks a preset for an agent: its agent is fixed.
    expect(nodeIsConfigured('agent.run', { preset: 'training_data', prompt: 'Label', training_project: TRAINING_PROJECT })).toBe(true)
    expect(nodeIsConfigured('agent.run', { prompt: 'Label' })).toBe(false)
  })

  it('the card shows the preset: its title, its icon and its agent with the choice that matters', () => {
    const video = { preset: 'video', prompt: 'x', video_model: 'kwaivgi/kling-v3.0-pro', duration: 5, aspect_ratio: '9:16' }
    expect(nodeTitle('agent.run', video)).toBe('Video agent')
    expect(nodeTitle('agent.run', { ...video, label: 'Make the teaser' })).toBe('Make the teaser')
    expect(nodeIcon('agent.run', video)).toBe(PRESET_ICONS.video)
    expect(nodeIcon('agent.run', { agent_id: OTHER_AGENT })).toBe('lucide:bot')
    expect(nodeBadge('agent.run', video).text).toBe('kwaivgi/kling-v3.0-pro · 5 s · 9:16')
    const coding = { preset: 'coding', prompt: 'x', code_workspace: CODE_PROJECT, pull_request: true }
    expect(nodeBadge('agent.run', coding)).toEqual({ text: 'Coding Agent · opens a pull request', needsSetup: false })
    // ADM-1548: a draft pull request, and an existing branch with no pull request
    expect(nodeBadge('agent.run', { ...coding, pull_request: 'draft' }).text).toBe('Coding Agent · opens a draft pull request')
    expect(nodeBadge('agent.run', { ...coding, pull_request: false, existing_branch: true }).text).toBe('Coding Agent · works on an existing branch')
    expect(nodeBadge('agent.run', { ...coding, pull_request: false }).text).toBe('Coding Agent')
    expect(presetBadge(presetOf('agent.run', { preset: 'training_data' }), { dataset: 'train_val-v2' }))
      .toBe('Training Assistant · train_val-v2')
    expect(nodeBadge('agent.run', { preset: 'coding', prompt: 'x' })).toEqual({ text: 'Needs setup', needsSetup: true })
  })

  it('the AI tab offers each preset right after the Agent step, as an Agent step with its own fields', () => {
    const ids = aiSteps().map((i) => i.id)
    const at = ids.indexOf('node:agent.run')
    expect(ids.slice(at, at + 4)).toEqual(['node:agent.run', 'preset:coding', 'preset:video', 'preset:training_data'])
    const item = presetPickItems().find((i) => i.id === 'preset:coding')
    const node = createNode(item, { existingIds: [] })
    expect(node.type).toBe('agent.run')
    expect(node.data).toMatchObject({ preset: 'coding', prompt: '', code_workspace: null, pull_request: false, branch: '' })
    expect(node.data.agent_id).toBeNull()                             // no agent of the person's: the built-in one runs
  })

  it('a camera workflow refuses the presets where it refuses the Agent step', () => {
    const agent = aiSteps({ frame: true }).find((i) => i.id === 'node:agent.run')
    const presets = aiSteps({ frame: true }).filter((i) => i.id.startsWith('preset:'))
    expect(presets).toHaveLength(3)
    for (const p of presets) expect(!!p.disabled).toBe(!!agent.disabled)
  })

  it('the Input pane shows what a preset hands on before it has run', () => {
    expect(presetSample(presetOf('agent.run', { preset: 'video' }))).toMatchObject({ attachment_id: '(text)', url: '(text)', renders: [] })
    const nodes = [
      { id: 't', type: 'trigger.manual', data: {} },
      { id: 'v', type: 'agent.run', data: { preset: 'video', prompt: 'x' } },
      { id: 'n', type: 'action.channel', data: {} },
    ]
    const edges = [{ id: 'e1', source: 't', target: 'v' }, { id: 'e2', source: 'v', target: 'n' }]
    const source = buildSources({ nodeId: 'n', nodes, edges }).find((s) => s.nodeId === 'v')
    expect(Object.keys(source.value)).toEqual(expect.arrayContaining(['attachment_id', 'url', 'job_id', 'cost_usd', 'renders']))
  })
})

describe('agentPresets: the Video agent\'s models and price', () => {
  it('works out the price per second from the Studio\'s price label', () => {
    expect(labelSeconds('~$0.67 for 5 s at 720p')).toBe(5)
    expect(labelSeconds('')).toBeNull()
    expect(perSecond(ROUTE)).toBeCloseTo(0.1344)
    expect(routeOption(ROUTE)).toEqual({ value: 'kwaivgi/kling-v3.0-pro', label: 'Kling 3.0 Pro · $0.134/s' })
    expect(routeOption({ ...ROUTE, price_usd: null, price_label: '' }).label).toBe('Kling 3.0 Pro · price not published')
  })

  it('offers a model\'s own lengths, resolutions and shapes', () => {
    expect(routeChoices(ROUTE, 'duration')).toEqual([5, 10])
    expect(routeChoices(ROUTE, 'aspect_ratio')).toEqual(['16:9', '9:16'])
    expect(routeChoices(null, 'duration')).toEqual([])
  })

  it('says the cost of each video, and what is held when the model publishes no price', () => {
    const data = { duration: 5, resolution: '720p', aspect_ratio: '9:16' }
    expect(costLine({ pricing_status: 'estimate', estimate_usd: '0.6720' }, data))
      .toBe('Each video costs about $0.67 (5 s, 720p, 9:16). You pay what the provider charges.')
    expect(costLine({ pricing_status: 'exact', estimate_usd: '1.5' }, { duration: 10 })).toBe('Each video costs $1.50 (10 s). You pay what the provider charges.')
    expect(costLine({ pricing_status: 'unknown', max_usd: '2' }, {})).toBe('This model publishes no exact price: at most $2.00 is held for each video.')
    expect(costLine(null, data)).toBe('')
  })
})
