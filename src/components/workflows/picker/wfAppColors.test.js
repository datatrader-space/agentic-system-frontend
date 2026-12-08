// The apps picker's coloured badges (owner, 2026-12-02): a known brand gets its colour, a built-in tool the colour of
// what it does, anything else a steady colour from its name; white on every one of them stays readable.
import { describe, it, expect } from 'vitest'
import { appColor } from './wfAppColors'
// Services and MCP servers in an app key are named by their UUIDs (ADM-1452).
const SLACK_SERVICE = '00000000-0000-4000-8000-000000000012'
const FIXTURE_SERVER = '00000000-0000-4000-8000-000000000007'
const ORDER_DESK = '00000000-0000-4000-8000-000000000003'
const ORDER_DESK_AGAIN = '00000000-0000-4000-8000-000000000099'
const STOCK_ROOM = '00000000-0000-4000-8000-000000000004'

// WCAG relative luminance of a #RRGGBB colour, and its contrast with white.
function contrastWithWhite(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  const l = 0.2126 * r + 0.7152 * g + 0.0722 * b
  return 1.05 / (l + 0.05)
}

describe('appColor', () => {
  it('a known service by its connector key or its name, a built-in tool by its slug', () => {
    expect(appColor({ key: 'connector.slack', name: 'Slack' })).toBe('#4A154B')
    expect(appColor({ key: `remote.${SLACK_SERVICE}`, name: 'Slack for Acme' })).toBe('#4A154B')
    expect(appColor({ key: 'builtin.google-drive', name: 'Google Drive & Docs' })).toBe('#188038')
    expect(appColor({ key: 'builtin.email', name: 'Email' })).toBe('#DC2626')
    expect(appColor({ key: `mcp.${FIXTURE_SERVER}`, name: 'Fixture MCP' })).toBe('#475569')
  })

  it('anything else gets a steady colour from its name', () => {
    const a = appColor({ key: `remote.${ORDER_DESK}`, name: 'Order desk' })
    expect(a).toMatch(/^hsl\(\d+ 55% 38%\)$/)
    expect(appColor({ key: `remote.${ORDER_DESK_AGAIN}`, name: 'Order desk' })).toBe(a)
    expect(appColor({ key: `remote.${STOCK_ROOM}`, name: 'Stock room' })).not.toBe(a)
  })

  it('white on every brand and tool colour reaches 4.5:1', async () => {
    const src = (await import('./wfAppColors.js?raw')).default
    const hexes = [...new Set(src.match(/#[0-9A-F]{6}/g))]
    expect(hexes.length).toBeGreaterThan(40)
    for (const hex of hexes) expect(contrastWithWhite(hex), hex).toBeGreaterThanOrEqual(4.5)
  })
})
