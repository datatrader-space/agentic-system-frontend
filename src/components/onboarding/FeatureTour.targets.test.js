// ADM-1558: every step of the feature tour points at an element some page really renders. The "Inside the agent
// builder" step targeted [data-tour="agent-rail"], which no element had, so the tour had nothing to show.
import { describe, it, expect } from 'vitest'

const tour = import.meta.glob('./FeatureTour.vue', { query: '?raw', import: 'default', eager: true })['./FeatureTour.vue']
const pages = import.meta.glob(['../../**/*.{vue,js}', '!../../**/FeatureTour.vue', '!../../**/*.test.js'],
  { query: '?raw', import: 'default', eager: true })

const targets = [...tour.matchAll(/data-tour="([^"]+)"/g)].map(m => m[1])
// A mark is written as an attribute (data-tour="x") or on a nav item object ('data-tour': 'x').
const marked = new Set(Object.values(pages).flatMap(src =>
  [...src.matchAll(/data-tour="([^"]+)"|'data-tour':\s*'([^']+)'/g)].map(m => m[1] || m[2])))

describe('FeatureTour targets', () => {
  it('names at least the agent builder bar', () => {
    expect(targets).toContain('agent-rail')
  })

  it.each([...new Set(targets)])('data-tour="%s" is on a page', (name) => {
    expect(marked.has(name)).toBe(true)
  })

  it('the agent builder step bar carries the agent-rail mark', () => {
    const editor = Object.entries(pages).find(([p]) => p.endsWith('/views/AgentEditor.vue'))[1]
    expect(editor).toMatch(/<nav[^>]*data-tour="agent-rail"[^>]*aria-label="Agent setup steps"/)
  })
})
