// @vitest-environment jsdom
// The job tray above the box: open work and failures, but a failure is superseded once a newer job starts in the same
// chat (owner, 2026-10-20: a refused render's card stayed after the retry had rendered).
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'

vi.mock('../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }))
vi.mock('../../composables/useNotify', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }))

import VideoJobsTray from './VideoJobsTray.vue'
import { useVideoStore } from '../../stores/useVideoStore'

const job = (id, state, at, over = {}) => ({ job_id: id, state, operation: 'generate', conversation_id: 'c1',
                                             created_at: at, error_message: 'Key limit exceeded', ...over })

describe('VideoJobsTray', () => {
  let video
  beforeEach(() => { setActivePinia(createPinia()); video = useVideoStore() })
  const ids = (w) => w.findAll('[data-test^="video-job-"]').map((c) => c.attributes('data-test'))

  it('keeps a failure in view until a newer job starts in the chat', async () => {
    video._put(job('a', 'failed', '2026-10-20T12:20:00Z'))
    const w = mount(VideoJobsTray, { props: { conversationId: 'c1' } })
    expect(ids(w)).toEqual(['video-job-failed'])
    video._put(job('b', 'awaiting_authorization', '2026-10-20T12:31:00Z'))
    await w.vm.$nextTick()
    expect(ids(w)).toEqual(['video-job-awaiting_authorization'])
    video._put(job('b', 'ready', '2026-10-20T12:31:00Z'))
    await w.vm.$nextTick()
    expect(w.find('[data-test="video-jobs-tray"]').exists()).toBe(false)     // the result is in the chat
  })

  it('announces a music job as audio, never as a video', async () => {
    video._put(job('m', 'awaiting_authorization', '2026-10-27T12:00:00Z', { operation: 'music', modality: 'audio' }))
    const w = mount(VideoJobsTray, { props: { conversationId: 'c1' } })
    video._put(job('m', 'running', '2026-10-27T12:00:00Z', { operation: 'music', modality: 'audio', phase: 'rendering' }))
    await w.vm.$nextTick()
    expect(w.find('[role="status"]').text()).toBe('Audio: rendering.')
  })

  it('a failure after the newest job still shows', async () => {
    video._put(job('a', 'ready', '2026-10-20T12:00:00Z'))
    video._put(job('b', 'failed', '2026-10-20T12:30:00Z'))
    const w = mount(VideoJobsTray, { props: { conversationId: 'c1' } })
    expect(ids(w)).toEqual(['video-job-failed'])
  })
})

// Owner, 2026-12-01: the cards were big; several renders are ONE collapsible card, and a long prompt is collapsible.
describe('VideoJobsTray grouping and compact cards', () => {
  let video
  beforeEach(() => { setActivePinia(createPinia()); video = useVideoStore() })
  const waiting = (id, most, prompt = 'A short prompt') => job(id, 'awaiting_authorization', `2026-12-01T13:5${id}:00Z`, {
    allowed_actions: ['start', 'decline'], effective_config: { prompt, duration: 10, aspect_ratio: '9:16' },
    quote: { pricing_status: 'exact', estimate_usd: '1.20', max_usd: most, adjustments: [],
             expires_at: '2999-01-01T00:00:00Z' } })

  it('puts two renders in one card with their total, and opens and closes it', async () => {
    video._put(waiting('1', '1.41'))
    video._put(waiting('2', '1.40'))
    const w = mount(VideoJobsTray, { props: { conversationId: 'c1' } })
    const group = w.find('[data-test="video-jobs-group"]')
    expect(group.exists()).toBe(true)
    expect(group.text()).toContain('2 renders waiting for you')
    expect(w.find('[data-test="video-jobs-group-total"]').text()).toBe('Up to $2.81 in all')
    const toggle = w.find('[data-test="video-jobs-group-toggle"]')
    expect(toggle.attributes('aria-expanded')).toBe('true')
    expect(w.findAll('[data-test="video-generate"]')).toHaveLength(2)       // every Generate in view
    await toggle.trigger('click')
    expect(toggle.attributes('aria-expanded')).toBe('false')
    expect(w.find('.vjt-glist').isVisible()).toBe(false)
  })

  it('keeps one render as its own card, with no group', () => {
    video._put(waiting('1', '1.41'))
    const w = mount(VideoJobsTray, { props: { conversationId: 'c1' } })
    expect(w.find('[data-test="video-jobs-group"]').exists()).toBe(false)
    expect(w.findAll('[data-test="video-generate"]')).toHaveLength(1)
  })

  it('says what is waiting and what is being made in a mixed group', () => {
    video._put(waiting('1', '1.41'))
    video._put(job('2', 'running', '2026-12-01T13:58:00Z', { phase: 'Rendering' }))
    const w = mount(VideoJobsTray, { props: { conversationId: 'c1' } })
    expect(w.find('[data-test="video-jobs-group"]').text()).toContain('2 renders: 1 waiting for you, 1 being made')
    expect(w.find('[data-test="video-jobs-group-total"]').text()).toBe('Up to $1.41 in all')
  })

  it('shows a long prompt in two lines with Show prompt', async () => {
    video._put(waiting('1', '1.41', 'Clip one of a premium vertical lifestyle advertisement. '.repeat(6)))
    const w = mount(VideoJobsTray, { props: { conversationId: 'c1' } })
    const p = w.find('[data-test="job-prompt"]')
    const t = w.find('[data-test="job-prompt-toggle"]')
    expect(p.classes()).not.toContain('is-open')
    expect(t.text()).toBe('Show prompt')
    await t.trigger('click')
    expect(p.classes()).toContain('is-open')
    expect(t.text()).toBe('Hide prompt')
    expect(t.attributes('aria-expanded')).toBe('true')
  })

  it('shows a short prompt whole, with no toggle', () => {
    video._put(waiting('1', '1.41'))
    const w = mount(VideoJobsTray, { props: { conversationId: 'c1' } })
    expect(w.find('[data-test="job-prompt"]').classes()).toContain('is-open')
    expect(w.find('[data-test="job-prompt-toggle"]').exists()).toBe(false)
  })
})
