// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { runStopKind, fetchAllAgents } from './workflowRunPolling'

// An agent is named by its UUID (ADM-1452); the old number is kept as the last digits.
const AGENT_1 = '00000000-0000-4000-8000-000000000001'
const AGENT_2 = '00000000-0000-4000-8000-000000000002'
const AGENT_3 = '00000000-0000-4000-8000-000000000003'

describe('workflow run stop states', () => {
  it('stops on every final state, including dead', () => {
    for (const s of ['success', 'failed', 'cancelled', 'dead']) expect(runStopKind(s)).toBe('final')
  })
  it('stops on the states that wait on a person or a delay', () => {
    for (const s of ['waiting', 'paused', 'blocked']) expect(runStopKind(s)).toBe('held')
  })
  it('keeps polling while the run is moving', () => {
    for (const s of ['queued', 'running', undefined, '']) expect(runStopKind(s)).toBe(null)
  })
})

describe('fetchAllAgents', () => {
  it('returns the full list from the picker endpoint', async () => {
    const api = { getAgentPicker: vi.fn().mockResolvedValue({ data: [{ id: AGENT_1 }, { id: AGENT_2 }] }) }
    expect(await fetchAllAgents(api)).toEqual([{ id: AGENT_1 }, { id: AGENT_2 }])
  })
  it('accepts a paginated shape', async () => {
    const api = { getAgentPicker: vi.fn().mockResolvedValue({ data: { results: [{ id: AGENT_3 }] } }) }
    expect(await fetchAllAgents(api)).toEqual([{ id: AGENT_3 }])
  })
})
