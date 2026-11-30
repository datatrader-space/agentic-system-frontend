// The Let's Code composer's / commands (AADML Code plan W2): only what the page really does, each carried out by the
// same handler as its button.
import { describe, it, expect, vi } from 'vitest'
import { slashCommands, runSlash } from './lcSlashCommands'

const ctx = () => ({ newChat: vi.fn(), openHistory: vi.fn(), compact: vi.fn(), rewindLast: vi.fn(), setMode: vi.fn(),
                     viewChanges: vi.fn(), newBranch: vi.fn() })

describe('the / commands', () => {
  it('are listed by group, each with words of its own', () => {
    const list = slashCommands()
    expect(list.map((c) => `${c.group}:${c.name}`)).toEqual([
      'Session:new', 'Session:clear', 'Session:history', 'Session:compact', 'Session:rewind',
      'Mode:chat', 'Mode:work', 'Mode:plan', 'Project:changes', 'Project:branch',
    ])
    for (const c of list) expect(c.description).not.toMatch(/^slash\./)
    expect(list.find((c) => c.name === 'compact').argumentHint).toBe('[what to keep]')
    // Never the word credits, never a command the web app cannot do.
    expect(JSON.stringify(list)).not.toMatch(/credit|fork|mcp|hooks/i)
  })

  it('each runs its handler; /compact passes what to keep', () => {
    const c = ctx()
    expect(runSlash('/compact keep the API notes', c)).toBe(true)
    expect(c.compact).toHaveBeenCalledWith('keep the API notes')
    runSlash('/plan', c); runSlash('/work', c); runSlash('/chat', c)
    expect(c.setMode.mock.calls.map((x) => x[0])).toEqual(['plan', 'work', 'chat'])
    runSlash('/new', c); runSlash('/clear', c)
    expect(c.newChat).toHaveBeenCalledTimes(2)
    runSlash('/history', c); runSlash('/rewind', c); runSlash('/changes', c); runSlash('/branch', c)
    for (const k of ['openHistory', 'rewindLast', 'viewChanges', 'newBranch']) expect(c[k]).toHaveBeenCalledTimes(1)
  })

  it('anything else is an ordinary message: a path, an unknown command, text', () => {
    const c = ctx()
    for (const t of ['/etc/hosts is wrong', '/model gpt', 'fix /compact', 'hello']) expect(runSlash(t, c)).toBe(false)
    expect(Object.values(c).some((f) => f.mock.calls.length)).toBe(false)
  })
})
