// @vitest-environment jsdom
// ADM-1520: an AI Agent step's preview link and a Visual diff step's before / after / difference (backend plan §5, §6).
import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import WfAutomiusOutput from './WfAutomiusOutput.vue'

vi.mock('@/services/api', () => ({ default: { get: vi.fn(async () => ({ data: {} })) } }))
const mountOut = (output) => mount(WfAutomiusOutput, { props: { output }, global: { stubs: { WfImagePreview: { props: ['image', 'label'], template: '<div class="img-stub">{{ label }}:{{ image.id }}</div>' } } } })

describe('WfAutomiusOutput', () => {
  it('draws nothing for an ordinary output', () => {
    expect(mountOut({ text: 'done' }).find('.ao').exists()).toBe(false)
  })

  it('a preview opens in a new tab, safely', () => {
    const w = mountOut({ preview_url: 'https://preview.example/abc', preview_expires_at: '2026-12-09T13:00:00Z' })
    const a = w.get('a.ao-btn')
    expect(a.attributes('href')).toBe('https://preview.example/abc')
    expect(a.attributes('target')).toBe('_blank')
    expect(a.attributes('rel')).toBe('noopener noreferrer')
    expect(w.text()).toContain('Link ends')
  })

  it('a preview that did not start says why; a javascript: link is never drawn', () => {
    expect(mountOut({ preview_error: 'npm run dev exited 1' }).text()).toContain('The preview did not start: npm run dev exited 1')
    expect(mountOut({ preview_url: 'javascript:alert(1)' }).find('a').exists()).toBe(false)
  })

  it('a visual diff shows each page before, after and difference, its percentage and verdict in words', () => {
    const w = mountOut({
      results: [{ name: 'Home', before_url: 'https://prod/', after_url: 'https://preview/', before: { kind: 'image', id: 'i1' }, after: { kind: 'image', id: 'i2' }, diff: { kind: 'image', id: 'i3' }, diff_percent: 2.5, passed: false }],
      max_diff_percent: 2.5, passed: false,
    })
    expect(w.get('.ao-verdict').text()).toBe('Changed')
    expect(w.findAll('.img-stub').map((s) => s.text())).toEqual(['Before of Home:i1', 'After of Home:i2', 'Difference of Home:i3'])
    expect(w.get('.ao-pct').text()).toMatch(/2[.,]5 % different/)
    expect(w.findAll('figcaption a').map((a) => a.attributes('href'))).toEqual(['https://prod/', 'https://preview/'])
  })
})
