import { describe, it, expect } from 'vitest'
import { changedFields, snapshot, withoutReadOnly, idListsFrom } from './agentDiff'

// Object ids are UUIDs (ADM-1452); the old number is kept as the last digits.
const AGENT = '00000000-0000-4000-8000-000000000001'
const TOOL_1 = '00000000-0000-4000-8001-000000000001'
const TOOL_2 = '00000000-0000-4000-8001-000000000002'
const TOOL_3 = '00000000-0000-4000-8001-000000000003'
const KNOWLEDGE_2 = '00000000-0000-4000-8002-000000000002'
const KNOWLEDGE_4 = '00000000-0000-4000-8002-000000000004'
const KNOWLEDGE_7 = '00000000-0000-4000-8002-000000000007'
const SUB_AGENT_3 = '00000000-0000-4000-8003-000000000003'
const SUB_AGENT_9 = '00000000-0000-4000-8003-000000000009'
const SKILL_4 = '00000000-0000-4000-8004-000000000004'
const KNOWLEDGE_FILE_5 = '00000000-0000-4000-8005-000000000005'
const WORKFLOW_6 = '00000000-0000-4000-8006-000000000006'

describe('agent editor saves only what changed', () => {
  it('does not send a field it did not edit, so a run mode changed elsewhere survives', () => {
    const server = snapshot({ id: AGENT, name: 'A', agent_run_mode: 'manual', tool_ids: [TOOL_1, TOOL_2] })
    const editing = { ...server, name: 'B' }
    expect(changedFields(editing, server)).toEqual({ name: 'B' })
  })

  it('sends nested changes whole', () => {
    const server = snapshot({ tool_ids: [TOOL_1, TOOL_2], policy: { a: 1 } })
    expect(changedFields({ tool_ids: [TOOL_1, TOOL_2, TOOL_3], policy: { a: 1 } }, server)).toEqual({ tool_ids: [TOOL_1, TOOL_2, TOOL_3] })
  })

  it('sends nothing when nothing changed', () => {
    const server = snapshot({ id: AGENT, name: 'A' })
    expect(changedFields(snapshot(server), server)).toEqual({})
  })
})

describe('agent editor never sends what the server only returns', () => {
  it('drops every read-only key and keeps the writable ones', () => {
    const changes = {
      name: 'B', tool_ids: [TOOL_1], knowledge_source_ids: [KNOWLEDGE_2], sub_agent_ids: [SUB_AGENT_3], skill_ids: [SKILL_4],
      tools: [{ id: TOOL_1 }], knowledge_sources: [{ id: KNOWLEDGE_2 }], sub_agents: [{ id: SUB_AGENT_3 }], skills: [{ id: SKILL_4 }],
      knowledge_files: [{ id: KNOWLEDGE_FILE_5 }], web_intelligence: { search_model: null },
      workflow_ids: [WORKFLOW_6], workflows: [{ id: WORKFLOW_6 }],
    }
    expect(withoutReadOnly(changes)).toEqual({
      name: 'B', tool_ids: [TOOL_1], knowledge_source_ids: [KNOWLEDGE_2], sub_agent_ids: [SUB_AGENT_3], skill_ids: [SKILL_4], workflow_ids: [WORKFLOW_6],
    })
  })

  it('does not mutate what it was given, and tolerates nothing', () => {
    const changes = { tools: [{ id: TOOL_1 }], name: 'B' }
    withoutReadOnly(changes)
    expect(changes).toEqual({ tools: [{ id: TOOL_1 }], name: 'B' })
    expect(withoutReadOnly(undefined)).toEqual({})
  })
})

describe('agent editor derives the id lists from what the server returned', () => {
  const loaded = {
    id: AGENT, name: 'A',
    tools: [{ id: TOOL_1 }, { id: TOOL_2 }], knowledge_sources: [{ id: KNOWLEDGE_7 }], sub_agents: [{ id: SUB_AGENT_9, name: 'x' }], skills: [],
  }

  it('derives all four, so opening a step no longer dirties the draft', () => {
    const a = { ...loaded, ...idListsFrom(loaded) }
    expect(a.tool_ids).toEqual([TOOL_1, TOOL_2])
    expect(a.knowledge_source_ids).toEqual([KNOWLEDGE_7])
    expect(a.sub_agent_ids).toEqual([SUB_AGENT_9])
    expect(a.skill_ids).toEqual([])
    // What a step's own ensureIds() would have set is already there: nothing to send.
    const server = snapshot(a)
    expect(withoutReadOnly(changedFields({ ...a, skill_ids: a.skills.map(s => s.id) }, server))).toEqual({})
  })

  it('gives an empty list for rows the server did not return', () => {
    expect(idListsFrom({ id: AGENT })).toEqual({ tool_ids: [], knowledge_source_ids: [], sub_agent_ids: [], skill_ids: [], workflow_ids: [] })
    expect(idListsFrom(undefined)).toEqual({ tool_ids: [], knowledge_source_ids: [], sub_agent_ids: [], skill_ids: [], workflow_ids: [] })
  })

  it('leaves alone the lists a partial response says nothing about', () => {
    expect(idListsFrom({ sub_agents: [{ id: SUB_AGENT_3 }] }, { onlyReturned: true })).toEqual({ sub_agent_ids: [SUB_AGENT_3] })
    expect(idListsFrom({ knowledge_source_ids: [KNOWLEDGE_4] }, { onlyReturned: true })).toEqual({})
  })
})
