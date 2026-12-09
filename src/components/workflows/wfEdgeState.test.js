import { describe, it, expect } from 'vitest'
import { edgeKind, edgeRun } from './wfEdgeState'

describe('a wire\'s kind', () => {
  it('is coloured by the output it leaves', () => {
    expect(edgeKind({ source: 'a', target: 'b' })).toBe('standard')
    for (const h of ['true', 'claimed', 'exists', 'passed']) expect(edgeKind({ sourceHandle: h })).toBe('success')
    for (const h of ['error', 'fallback', 'false', 'already_claimed', 'missing']) expect(edgeKind({ sourceHandle: h })).toBe('error')
    expect(edgeKind({ sourceHandle: 'attach', targetHandle: 'ai_tool' })).toBe('sub')
    expect(edgeKind({ type: 'retry' })).toBe('retry')
  })
})

describe('a wire in a run', () => {
  const s = (a, b) => ({ a: a && { status: a }, b: b && { status: b } })
  const e = { source: 'a', target: 'b' }
  it('is idle before the run reaches it', () => {
    expect(edgeRun({}, e)).toBe('idle')
    expect(edgeRun(s('running'), e)).toBe('idle')
  })
  it('passes data while its source is done and its target works', () => {
    for (const t of ['running', 'waiting', 'queued', 'retrying']) expect(edgeRun(s('succeeded', t), e)).toBe('running')
  })
  it('stays green or red by its target, muted when skipped', () => {
    expect(edgeRun(s('succeeded', 'succeeded'), e)).toBe('succeeded')
    expect(edgeRun(s('succeeded', 'failed'), e)).toBe('failed')
    expect(edgeRun(s('failed'), e)).toBe('failed')
    expect(edgeRun(s('succeeded', 'skipped'), e)).toBe('skipped')
    expect(edgeRun(s('skipped', 'skipped'), e)).toBe('skipped')
  })
  it('an AI Agent\'s Model/Memory/Tool wire passes data while its agent works', () => {
    const att = { source: 'tool', target: 'agent' }
    expect(edgeRun({ agent: { status: 'running' } }, att, true)).toBe('running')
    expect(edgeRun({ agent: { status: 'succeeded' } }, att, true)).toBe('succeeded')
    expect(edgeRun({ agent: { status: 'failed' } }, att, true)).toBe('failed')
    expect(edgeRun({}, att, true)).toBe('idle')
  })
})
