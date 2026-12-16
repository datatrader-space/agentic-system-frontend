// ADM-1581: which workflows ask for a ticket on Run, and the picker's small rules.
import { describe, expect, it } from 'vitest'
import { listError, mergeTickets, searchHint, ticketTrigger, ticketWord, typedKey } from './wfTicket'

const node = (id, type, data = {}) => ({ id, type, data })

describe('ticketTrigger', () => {
  it('is the one Jira, GitHub or Linear trigger', () => {
    expect(ticketTrigger([node('t', 'trigger.connector', { provider: 'Jira' }), node('a', 'action.agent')])).toEqual({ nodeId: 't', provider: 'jira' })
    expect(ticketTrigger([node('g', 'trigger.connector', { provider: 'github' })])).toEqual({ nodeId: 'g', provider: 'github' })
    expect(ticketTrigger([node('l', 'trigger.connector', { provider: 'linear' })])).toEqual({ nodeId: 'l', provider: 'linear' })
  })
  it('is null for another trigger, another app, or several triggers (the server starts those as before)', () => {
    expect(ticketTrigger([node('m', 'trigger.manual')])).toBeNull()
    expect(ticketTrigger([node('s', 'trigger.connector', { provider: 'slack' })])).toBeNull()
    expect(ticketTrigger([node('t', 'trigger.connector', { provider: 'jira' }), node('m', 'trigger.manual')])).toBeNull()
    expect(ticketTrigger([])).toBeNull()
    expect(ticketTrigger(null)).toBeNull()
  })
})

describe('picker rules', () => {
  it('names a GitHub issue an issue and the others tickets', () => {
    expect(ticketWord('github')).toBe('issue')
    expect(ticketWord('jira')).toBe('ticket')
    expect(searchHint('jira')).toMatch(/AUT-25/)
  })
  it('takes one typed word as a key', () => {
    expect(typedKey(' AUT-25 ')).toBe('AUT-25')
    expect(typedKey('login bug')).toBe('')
    expect(typedKey('')).toBe('')
  })
  it('adds a page once per key', () => {
    expect(mergeTickets([{ key: 'A-1' }], [{ key: 'A-1' }, { key: 'A-2' }, {}]).map((t) => t.key)).toEqual(['A-1', 'A-2'])
  })
  it("says the server's sentence, else a plain one", () => {
    expect(listError({ response: { status: 400, data: { error: 'No Jira connection.' } } }, 'jira')).toBe('No Jira connection.')
    expect(listError({ response: { status: 502, data: {} } }, 'linear')).toMatch(/Linear \(error 502\)/)
    expect(listError(new Error('x'), 'github')).toMatch(/issues could not be read from GitHub/)
  })
})
