// @vitest-environment jsdom
// The job card says what will happen and what it costs before anything is spent.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'

const { push } = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock('vue-router', () => ({ useRouter: () => ({ push }) }))

vi.mock('../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }))
vi.mock('../../composables/useNotify', () => ({
  notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}))

import api from '../../services/api'
import VideoJobCard from './VideoJobCard.vue'
import cardSource from './VideoJobCard.vue?raw'

const base = {
  job_id: 'j1', operation: 'generate', model: 'kwaivgi/kling-v3.0-pro', conversation_id: 'c1',
  created_at: '2026-10-15T10:00:00Z', effective_config: { prompt: 'a shoe', duration: 10, aspect_ratio: '16:9' },
  references: [{ attachment_id: 'a', role: 'subject' }],
}

describe('VideoJobCard', () => {
  beforeEach(() => { setActivePinia(createPinia()); vi.clearAllMocks() })

  it('a card the agent replaced says Replaced, and one the person declined stays Cancelled (ADM-1469)', () => {
    let w = mount(VideoJobCard, { props: { job: { ...base, state: 'cancelled', phase: 'Replaced', replaced_by: 'j2' } } })
    expect(w.find('.vjc-state').text()).toBe('Replaced')
    expect(w.find('[data-test="video-job-replaced"]').exists()).toBe(true)
    w.unmount()
    w = mount(VideoJobCard, { props: { job: { ...base, state: 'cancelled', phase: 'Declined', replaced_by: null } } })
    expect(w.find('.vjc-state').text()).toBe('Cancelled')
    expect(w.find('[data-test="video-job-replaced"]').exists()).toBe(false)
    w.unmount()
  })

  it('an estimate shows the price and the changes to accept, and Generate starts it', async () => {
    const job = { ...base, state: 'awaiting_authorization', allowed_actions: ['start', 'decline'],
                  quote: { estimate_usd: '1.120000', max_usd: '1.120000', pricing_status: 'exact',
                           adjustments: [{ field: 'duration', requested: 12, proposed: 10, reason: 'renders 3-10 s' }] } }
    api.post.mockResolvedValue({ data: { ...job, state: 'queued' } })
    const w = mount(VideoJobCard, { props: { job } })
    expect(w.text()).toContain('$1.12')
    expect(w.text()).toContain('Length')
    expect(w.text()).toContain('12 → 10')
    await w.find('[data-test="video-generate"]').trigger('click')
    expect(api.post).toHaveBeenCalledWith('/video/jobs/j1/start/', { accept: true })
  })

  it('the most shown is a promise: never charged above it, nothing for a failure (owner, 2026-11-11)', () => {
    const ranged = { ...base, state: 'awaiting_authorization',
                     quote: { estimate_usd: '0.30', max_usd: '0.50', pricing_status: 'range', adjustments: [] } }
    let w = mount(VideoJobCard, { props: { job: ranged } })
    expect(w.find('.vjc-price').text()).toBe(
      'About $0.30, at most $0.50. You pay what it costs, never more than $0.50. A failed render costs nothing.')
    w.unmount()
    const exact = { ...base, state: 'awaiting_authorization',
                    quote: { estimate_usd: '0.56', max_usd: '0.56', pricing_status: 'exact', adjustments: [] } }
    w = mount(VideoJobCard, { props: { job: exact } })
    expect(w.find('.vjc-price').text()).toBe(
      '$0.56. You pay what it costs, never more than $0.56. A failed render costs nothing.')
    w.unmount()
    const unknown = { ...base, state: 'awaiting_authorization',
                      quote: { estimate_usd: '0', max_usd: '2.000000', pricing_status: 'unknown', adjustments: [] } }
    w = mount(VideoJobCard, { props: { job: unknown } })
    expect(w.find('.vjc-price').text()).toBe(
      'The provider publishes no price for this request. You pay what it costs, never more than $2.00. A failed render costs nothing.')
    w.unmount()
  })

  it('a media job is titled by what it makes and shows the model by the name the picker used', () => {
    const speech = { ...base, operation: 'speech', modality: 'audio', model: 'eleven_flash_v2', model_name: 'Eleven Flash v2',
                     state: 'ready', effective_config: { prompt: 'Welcome' }, references: [], actual_cost_usd: '0.002320' }
    const w = mount(VideoJobCard, { props: { job: speech } })
    expect(w.find('.vjc-op').text()).toBe('Speech')
    expect(w.find('.vjc-model').text()).toBe('Eleven Flash v2')
    // An operation the card does not name yet takes the kind of thing it makes, never "Video" for a sound.
    const later = mount(VideoJobCard, { props: { job: { ...speech, operation: 'something_new', model_name: undefined } } })
    expect(later.find('.vjc-op').text()).toBe('Audio')
    expect(later.find('.vjc-model').text()).toBe('eleven_flash_v2')
  })

  it('a finished picture is described by what was asked for, not as a saved frame', () => {
    // 2026-10-27: a Characters portrait was announced to screen readers as "Saved frame".
    const portrait = { ...base, operation: 'image', modality: 'image', state: 'ready', references: [],
                       effective_config: { prompt: 'photorealistic portrait of an adult person' },
                       output: { attachment_id: 'a1', url: '/media/p.png' } }
    const w = mount(VideoJobCard, { props: { job: portrait } })
    expect(w.find('img').attributes('alt')).toBe('photorealistic portrait of an adult person')
    const frame = mount(VideoJobCard, { props: { job: { ...portrait, operation: 'frame', modality: undefined } } })
    expect(frame.find('img').attributes('alt')).toBe('Saved frame')
  })

  it('an unknown price says so and names the hold', () => {
    const job = { ...base, state: 'awaiting_authorization',
                  quote: { estimate_usd: '0', max_usd: '2.000000', pricing_status: 'unknown', adjustments: [] } }
    const w = mount(VideoJobCard, { props: { job } })
    expect(w.text()).toContain('publishes no price')
    expect(w.text()).toContain('$2.00')
  })

  it('a render in flight shows its phase and offers Stop waiting only when the server allows it, never a percentage', async () => {
    api.post.mockResolvedValue({ data: { ...base, state: 'cancelled', allowed_actions: [] } })
    const w = mount(VideoJobCard, { props: { job: { ...base, state: 'running', phase: 'Rendering', allowed_actions: ['stop'] } } })
    expect(w.text()).toContain('Rendering')
    expect(w.text()).not.toMatch(/\d+%/)
    await w.find('[data-test="video-stop"]').trigger('click')
    expect(api.post).toHaveBeenCalledWith('/video/jobs/j1/stop/')
    // The same render with no allowed action (a free local edit, or one the server can no longer stop): no Stop.
    const local = mount(VideoJobCard, { props: { job: { ...base, operation: 'trim', state: 'running', phase: 'Rendering', allowed_actions: [] } } })
    expect(local.find('[data-test="video-stop"]').exists()).toBe(false)
    // A paid render whose payload names no actions offers none either (fail closed).
    const unnamed = mount(VideoJobCard, { props: { job: { ...base, state: 'running', phase: 'Rendering' } } })
    expect(unnamed.text()).not.toContain('Stop waiting')
  })

  it('an estimate shows only the buttons the server allows', () => {
    const quote = { estimate_usd: '0.12', max_usd: '0.12', pricing_status: 'exact', adjustments: [] }
    const both = mount(VideoJobCard, { props: { job: { ...base, state: 'awaiting_authorization', quote, allowed_actions: ['start', 'decline'] } } })
    expect(both.find('[data-test="video-generate"]').exists()).toBe(true)
    expect(both.find('[data-test="video-decline"]').exists()).toBe(true)
    const declineOnly = mount(VideoJobCard, { props: { job: { ...base, state: 'awaiting_authorization', quote, allowed_actions: ['decline'] } } })
    expect(declineOnly.find('[data-test="video-generate"]').exists()).toBe(false)
    expect(declineOnly.find('[data-test="video-decline"]').exists()).toBe(true)
    const none = mount(VideoJobCard, { props: { job: { ...base, state: 'awaiting_authorization', quote, allowed_actions: [] } } })
    expect(none.findAll('button')).toHaveLength(0)
  })

  it('a finished job offers no Retry and no server action; another allowed action posts to its own address', async () => {
    const done = mount(VideoJobCard, { props: { job: { ...base, state: 'failed', error: { message: 'No.' }, allowed_actions: [] } } })
    expect(done.text()).not.toMatch(/Retry|Try again|Generate|Stop waiting/)
    api.post.mockResolvedValue({ data: { ...base, state: 'queued', allowed_actions: [] } })
    const other = mount(VideoJobCard, { props: { job: { ...base, state: 'queued', allowed_actions: ['cancel_hold', '../evil'] } } })
    const buttons = other.find('[data-test="video-job-other-actions"]').findAll('button')
    expect(buttons.map(b => b.text())).toEqual(['Cancel hold'])
    await buttons[0].trigger('click')
    expect(api.post).toHaveBeenCalledWith('/video/jobs/j1/cancel_hold/', {})
  })

  it('shows the other pictures of one request beside the first', async () => {
    const job = { ...base, operation: 'image', modality: 'image', state: 'ready', references: [], allowed_actions: [],
                  output: { attachment_id: 'p1', url: '/p1.png', thumbnail_url: '/api/library/p1/thumbnail/' },
                  extra_outputs: [{ attachment_id: 'p2', role: 'output', url: '/p2.png', version: 1, thumbnail_url: '/api/library/p2/thumbnail/' },
                                  { attachment_id: 'p3', role: 'output', url: '/p3.png', version: 1, thumbnail_url: '/api/library/p3/thumbnail/' }] }
    const w = mount(VideoJobCard, { props: { job, inStudio: true } })
    const extras = w.find('[data-test="video-job-extras"]')
    expect(extras.findAll('img').map(i => i.attributes('src'))).toEqual(['/api/library/p2/thumbnail/', '/api/library/p3/thumbnail/'])
    await extras.findAll('button')[1].trigger('click')
    expect(w.emitted('open')).toEqual([[2]])
    // Outside the Studio each one opens the full file.
    const out = mount(VideoJobCard, { props: { job } })
    expect(out.find('[data-test="video-job-extras"] a').attributes('href')).toBe('/p2.png')
  })

  it('a small picture of a video that is not made yet is asked for again until it comes, then shown as the poster', async () => {
    vi.useFakeTimers()
    const tried = []
    class FakeImage { set src(u) { tried.push(u); setTimeout(() => (tried.length < 3 ? this.onerror() : this.onload()), 0) } }
    vi.stubGlobal('Image', FakeImage)
    try {
      const job = { ...base, state: 'ready', output: { attachment_id: 'v9', url: '/media/v9.mp4', media_type: 'video' } }
      const w = mount(VideoJobCard, { props: { job } })
      expect(w.find('video').attributes('poster')).toBeUndefined()
      await vi.advanceTimersByTimeAsync(10000)
      expect(tried).toEqual(['/api/library/v9/thumbnail/', '/api/library/v9/thumbnail/?try=1', '/api/library/v9/thumbnail/?try=2'])
      expect(w.find('video').attributes('poster')).toBe('/api/library/v9/thumbnail/?try=2')
    } finally { vi.unstubAllGlobals(); vi.useRealTimers() }
  })

  it('a send the provider never confirmed is a failed card with its reason, never a "Checking" card', () => {
    // Live 2026-12-01, job 2d9f73d9: the card said "It will be checked" for two hours and nothing ever checked it.
    const message = 'The provider did not answer when this was sent, so it is not known whether it started. Nothing was charged and nothing is held: make it again.'
    const w = mount(VideoJobCard, { props: { job: { ...base, state: 'failed', phase: 'Failed',
                                                     error: { code: 'submission_uncertain', message } } } })
    expect(w.text()).toContain('did not answer when this was sent')
    expect(w.text()).not.toContain('Checking')
  })

  it('an expired estimate says so and offers a new one instead of a Generate that can only fail', async () => {
    // Live test 2026-10-16: Generate on a 15-minute-old estimate was refused ("This estimate has expired").
    const job = { ...base, state: 'awaiting_authorization', allowed_actions: ['start', 'decline'],
                  quote: { estimate_usd: '0.12', max_usd: '0.12', pricing_status: 'exact', adjustments: [],
                           expires_at: '2020-01-01T00:00:00Z' } }
    api.post.mockResolvedValue({ data: { ...job, state: 'cancelled' } })
    const heard = []
    const onCompose = (e) => heard.push(e.detail.text)
    window.addEventListener('video-compose', onCompose)
    const w = mount(VideoJobCard, { props: { job } })
    expect(w.find('[data-test="video-generate"]').exists()).toBe(false)
    expect(w.find('[data-test="video-estimate-expired"]').exists()).toBe(true)
    await w.find('[data-test="video-reestimate"]').trigger('click')
    await new Promise((r) => setTimeout(r, 0))
    window.removeEventListener('video-compose', onCompose)
    expect(api.post).toHaveBeenCalledWith('/video/jobs/j1/decline/')
    expect(heard).toEqual(['a shoe'])
  })

  // ADM-1399 live test (run 223105): on a workflow's card the old re-estimate declined the job and failed the run.
  it("a workflow step's expired estimate is quoted again by the server, never declined", async () => {
    const job = { ...base, state: 'awaiting_authorization', allowed_actions: ['start', 'decline', 'reestimate'],
                  quote: { estimate_usd: '0.12', max_usd: '0.12', pricing_status: 'exact', adjustments: [],
                           expires_at: '2020-01-01T00:00:00Z' } }
    api.post.mockClear()
    api.post.mockResolvedValue({ data: { ...job, state: 'cancelled' } })
    const heard = []
    const onCompose = (e) => heard.push(e.detail.text)
    window.addEventListener('video-compose', onCompose)
    const w = mount(VideoJobCard, { props: { job } })
    await w.find('[data-test="video-reestimate"]').trigger('click')
    await new Promise((r) => setTimeout(r, 0))
    window.removeEventListener('video-compose', onCompose)
    expect(api.post).toHaveBeenCalledWith('/video/jobs/j1/reestimate/', {})
    expect(api.post.mock.calls.some(([url]) => String(url).includes('/decline/'))).toBe(false)
    expect(heard).toEqual([])
    expect(w.text()).not.toContain('Reestimate')        // never a second, generic button for it
  })

  it('a fresh estimate keeps its Generate button', () => {
    const job = { ...base, state: 'awaiting_authorization', allowed_actions: ['start', 'decline'],
                  quote: { estimate_usd: '0.12', max_usd: '0.12', pricing_status: 'exact', adjustments: [],
                           expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString() } }
    const w = mount(VideoJobCard, { props: { job } })
    expect(w.find('[data-test="video-generate"]').exists()).toBe(true)
  })

  it('a price under ten cents keeps a third digit only when it has one', () => {
    const at = usd => mount(VideoJobCard, { props: { job: { ...base, state: 'ready', actual_cost_usd: usd, output: { attachment_id: 'o', url: '/o.mp4' } } } }).text()
    expect(at('0.090000')).toContain('Cost $0.09')
    expect(at('0.090000')).not.toContain('$0.090')
    expect(at('0.038731')).toContain('Cost $0.039')
    expect(at('0.002000')).toContain('Cost $0.002')
    expect(at('0.560000')).toContain('Cost $0.56')
  })

  it('a clip shorter than asked says so in the words the server gives; a clip of the right length says nothing (ADM-1291)', () => {
    const out = { attachment_id: 'v1', url: '/media/v.mp4', media_type: 'video', duration_ms: 5167 }
    const short = { ...base, state: 'ready', output: { ...out, short_by_ms: 4833, length_note: 'It came back 5.2 s of the 10 s asked.' } }
    const w = mount(VideoJobCard, { props: { job: short } })
    expect(w.find('[data-test="video-job-length-note"]').text()).toBe('It came back 5.2 s of the 10 s asked.')
    const fine = mount(VideoJobCard, { props: { job: { ...base, state: 'ready', output: { ...out, length_note: null } } } })
    expect(fine.find('[data-test="video-job-length-note"]').exists()).toBe(false)
  })

  it('a failure shows the reason', () => {
    const w = mount(VideoJobCard, { props: { job: { ...base, state: 'failed', error: { message: 'Monthly limit reached.' } } } })
    expect(w.find('[role="alert"]').text()).toContain('Monthly limit reached.')
  })

  it('a finished picture loads at once and opens in the Studio preview like a video (ADM-1247)', async () => {
    // Live 2026-11-16: lazy pictures in the Jobs tray dialog never loaded, and an image result had no View result.
    const picture = { ...base, operation: 'image', modality: 'image', state: 'ready', references: [],
                      effective_config: { prompt: 'a red bicycle' }, output: { attachment_id: 'img1', url: '/media/b.png' } }
    const w = mount(VideoJobCard, { props: { job: picture, inStudio: true } })
    expect(w.find('img').attributes('loading')).toBe('eager')
    const view = w.findAll('button').find((b) => b.text() === 'View result')
    expect(view).toBeTruthy()
    await view.trigger('click')
    expect(w.emitted('open')).toBeTruthy()
    // Outside the Studio a picture offers no "Open in Video Studio": only a video does.
    const outside = mount(VideoJobCard, { props: { job: picture } })
    expect(outside.findAll('button').some((b) => b.text() === 'Open in Video Studio')).toBe(false)
  })

  it("shows a result by the file's own media type, never by the operation name (live 2026-11-17)", () => {
    // A frame saved from a video (the job's modality is video) is a PNG: a picture with alt text, not a player at 0:00.
    const frame = { ...base, operation: 'frame', modality: 'video', state: 'ready', conversation_id: null,
                    origin: { label: 'From MCP: Claude' }, references: [], effective_config: {},
                    output: { attachment_id: 'f1', url: '/media/f1', media_type: 'image', mime_type: 'image/png' } }
    const w = mount(VideoJobCard, { props: { job: frame, inStudio: true } })
    expect(w.find('video').exists()).toBe(false)
    expect(w.find('img').attributes('alt')).toBe('Saved frame')
    // A video stays a video even when the job's modality says otherwise.
    const clip = mount(VideoJobCard, { props: { job: { ...frame, operation: 'trim', modality: 'image',
                                                       output: { attachment_id: 'v1', url: '/media/v1', media_type: 'video' } } } })
    expect(clip.find('video').exists()).toBe(true)
    expect(clip.find('img').exists()).toBe(false)
  })

  it('never asks for a thumbnail of a caption file or a sound; it shows a type icon (live 2026-11-17)', () => {
    // A captions job: the video, then its WebVTT file as an extra result (the API sends extras with no media type).
    const captions = { ...base, operation: 'caption', modality: 'video', state: 'ready', references: [],
                       output: { attachment_id: 'v', url: '/media/v.mp4', media_type: 'video', thumbnail_url: '/api/library/v/thumbnail/' },
                       extra_outputs: [{ attachment_id: 'cap', url: '/media/v.vtt', version: 1, thumbnail_url: null }] }
    const w = mount(VideoJobCard, { props: { job: captions, inStudio: true } })
    expect(w.html()).not.toContain('/api/library/cap/thumbnail/')
    expect(w.find('.vjc-extras [data-test="media-thumb-file"]').exists()).toBe(true)
    // A caption job whose output itself is the caption file is a link, with no thumbnail request.
    const vtt = mount(VideoJobCard, { props: { job: { ...captions, extra_outputs: [],
                                                     output: { attachment_id: 'c2', url: '/media/c2.vtt', media_type: 'other', mime_type: 'text/vtt' } } } })
    expect(vtt.find('video').exists()).toBe(false)
    expect(vtt.find('a[href="/media/c2.vtt"]').text()).toBe('Open the captions')
    expect(vtt.html()).not.toContain('/thumbnail/')
    // A sound plays in an audio player sized to the card, with no thumbnail.
    const music = mount(VideoJobCard, { props: { job: { ...captions, operation: 'music', modality: 'audio', extra_outputs: [],
                                                       output: { attachment_id: 's', url: '/media/s.mp3', media_type: 'audio' } } } })
    expect(music.find('audio.vjc-audio').exists()).toBe(true)
    expect(music.html()).not.toContain('/thumbnail/')
  })

  it('no player widens the card past the Jobs tray at phone width (live 2026-11-17, 375 px)', () => {
    // An <audio> is 300 px wide by default; it widened the card's column and the tray scrolled sideways.
    expect(cardSource).toMatch(/\.vjc \{[^}]*grid-template-columns: minmax\(0, 1fr\)/)
    expect(cardSource).toMatch(/\.vjc-audio \{ width: 100%/)
  })

  it('a job with no chat says where it came from, in the server\'s words (ADM-1247)', () => {
    const fromMcp = { ...base, conversation_id: null, state: 'ready', output: { attachment_id: 'o', url: '/c.mp4' },
                      origin: { kind: 'mcp', label: 'From MCP: ChatGPT', detail: 'ChatGPT', inferred: false } }
    const w = mount(VideoJobCard, { props: { job: fromMcp } })
    expect(w.find('[data-test="video-job-origin"]').text()).toBe('From MCP: ChatGPT')
    // A job in a chat is shown in that chat; no second source line.
    const inChat = mount(VideoJobCard, { props: { job: { ...fromMcp, conversation_id: 'c1',
                                                         origin: { kind: 'chat', label: 'From chat x' } } } })
    expect(inChat.find('[data-test="video-job-origin"]').exists()).toBe(false)
  })
})


it('opens a completed result in the dedicated studio with its conversation', async () => {
  setActivePinia(createPinia())
  const wrapper = mount(VideoJobCard, { props: { job: { ...base, state: 'ready', output: { attachment_id: 'out', url: '/clip.mp4' } } } })
  await wrapper.findAll('button').find((b) => b.text() === 'Open in Video Studio').trigger('click')
  expect(push).toHaveBeenCalledWith({ path: '/dashboard/video-studio', query: { conversation: 'c1' } })
  wrapper.unmount()
})

// ADM-1444 B9, M10, M9: the price's hold time, the elapsed time from Generate, and what "Stop waiting" leaves running.
describe('VideoJobCard times and Stop waiting', () => {
  beforeEach(() => { setActivePinia(createPinia()); vi.clearAllMocks() })
  const quote = (expires) => ({ estimate_usd: '0.50', max_usd: '0.80', pricing_status: 'estimated', expires_at: expires })

  it('says until when a valid estimate holds its price, in local time, and not once it has expired', () => {
    const at = new Date(Date.now() + 10 * 60 * 1000)
    const w = mount(VideoJobCard, { props: { job: { ...base, state: 'awaiting_authorization', allowed_actions: ['start', 'decline'], quote: quote(at.toISOString()) } } })
    expect(w.get('[data-test="video-estimate-held"]').text()).toBe(`Price held until ${at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`)
    w.unmount()
    const old = mount(VideoJobCard, { props: { job: { ...base, state: 'awaiting_authorization', allowed_actions: ['start', 'decline'], quote: quote('2020-01-01T00:00:00Z') } } })
    expect(old.find('[data-test="video-estimate-held"]').exists()).toBe(false)
    expect(old.find('[data-test="video-estimate-expired"]').exists()).toBe(true)
    old.unmount()
  })

  it('counts the elapsed time from Generate (authorized_at), not from the estimate', () => {
    const started = new Date(Date.now() - 30 * 1000).toISOString()
    const w = mount(VideoJobCard, { props: { job: { ...base, created_at: '2026-10-15T10:00:00Z', authorized_at: started, state: 'running', phase: 'Rendering', allowed_actions: ['stop'] } } })
    expect(w.get('.vjc-phase').text()).toMatch(/^Rendering · (29|30|31) s$/)
    w.unmount()
    const notStarted = mount(VideoJobCard, { props: { job: { ...base, state: 'queued', phase: 'Queued', allowed_actions: ['stop'] } } })
    expect(notStarted.get('.vjc-phase').text()).toBe('Queued')
    notStarted.unmount()
  })

  it('after Stop waiting says the result is still charged and still counts toward the running jobs', () => {
    const w = mount(VideoJobCard, { props: { job: { ...base, state: 'running', stopped_waiting: true, phase: 'Stopped waiting; result will be kept if it arrives', allowed_actions: [] } } })
    expect(w.get('[data-test="video-job-stopped"]').text()).toBe('If the provider still finishes, the result is kept in Versions and charged as usual. Until it ends, it still counts toward your paid jobs being made at once.')
    expect(w.find('[data-test="video-stop"]').exists()).toBe(false)
    w.unmount()
  })
})
