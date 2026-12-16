// lastCallFailure (ADM-1573): what the Connectors page shows about an MCP connection's last call.
import { describe, it, expect } from 'vitest'
import { lastCallFailure } from './mcpCallHealth'

describe('lastCallFailure', () => {
  it('gives the reason and time when the last call failed', () => {
    expect(lastCallFailure({ call_health: 'degraded', last_call_error: ' The server answered HTTP 520. ', last_call_error_at: '2026-12-16T10:00:00Z' }))
      .toEqual({ reason: 'The server answered HTTP 520.', at: '2026-12-16T10:00:00Z' })
  })
  it('reads a nested connection', () => {
    expect(lastCallFailure({ oauth_connection: { call_health: 'degraded', last_call_error: 'Timed out.' } }))
      .toEqual({ reason: 'Timed out.', at: null })
  })
  it('gives nothing when the last call worked, health is unknown, or an older backend sends no fields', () => {
    expect(lastCallFailure({ call_health: 'ok', last_call_ok_at: '2026-12-16T10:00:00Z' })).toBe(null)
    expect(lastCallFailure({ call_health: null })).toBe(null)
    expect(lastCallFailure({ name: 'Linear', kind: 'mcp' })).toBe(null)
    expect(lastCallFailure(null)).toBe(null)
  })
})
