// A render the agent asked for is a background task of kind 'media' (ADM-1412): it reads as a render, with its own
// icon, its result line and its own Open and Stop words, never as an unknown "Task".
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/composables/useConfirm', () => ({ confirm: vi.fn(async () => false) }))
vi.mock('@/composables/useNotify', () => ({ notify: { info: vi.fn() } }))

import { eventTitle, kindIcon, kindNoun, kindWord, openLabel, openType, showsOutput } from './backgroundTaskText'
import { stopWithConfirm } from './backgroundTaskActions'
import { confirm } from '@/composables/useConfirm'

const render = (extra = {}) => ({
  id: 't1', kind: 'media', name: 'Picture for "Product introduction" (black-forest-labs/flux-3-image)',
  state: 'finished', status: 'succeeded', exit_code: null, output_tail: 'Picture is ready: attachment_id=a1.',
  open: { type: 'output', handle: 'video-job:j1' }, ...extra,
})

describe('a render task', () => {
  it('has its own word, icon and noun', () => {
    expect(kindWord('media')).toBe('Render')
    expect(kindIcon('media')).toBe('lucide:clapperboard')
    expect(kindNoun('media')).toBe('render')
  })

  it('shows its result line and opens what it made', () => {
    const t = render()
    expect(showsOutput(t)).toBe(true)
    expect(openType(t)).toBe('output')
    expect(openLabel(t)).toBe('Open what the render made: ' + t.name)
    expect(eventTitle(t)).toMatch(/^Background render finished · Picture for "Product introduction"/)
  })

  it('reads as stopped when the person declined it', () => {
    expect(eventTitle(render({ status: 'cancelled' }))).toMatch(/^Background render stopped/)
  })

  it('says what stopping it does before it is stopped', async () => {
    const ctl = { stopping: false, stop: vi.fn() }
    await stopWithConfirm(ctl, render({ state: 'running', status: '' }))
    const asked = confirm.mock.calls[0][0]
    expect(asked.title).toBe('Stop this background render?')
    expect(asked.message).toMatch(/a card still waiting for you is declined, at no cost/)
    expect(ctl.stop).not.toHaveBeenCalled()                // the person kept it running
  })
})
