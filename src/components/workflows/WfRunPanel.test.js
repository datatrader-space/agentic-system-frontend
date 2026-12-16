// @vitest-environment jsdom
// The Workflow Builder's Run panel (WfRunPanel.vue, ADM-1517; contract WORKFLOW_BUILDER_LIVE_RUN_CONTRACT.md): it tests
// the DRAFT on a photo, a video, the webcam or a camera; the answers come over the test's socket; a live source runs at
// 2, 5 or 10 a second with its hourly cost; Stop and closing the panel end the test; pause and draw finds objects like
// a drawn box, saves a labelled photo to the remembered or picked project, and fills a zone step as a draft change.
import { mount, flushPromises } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const sockets = []
vi.mock('./runTestSocket', () => ({
  openTestSocket: vi.fn((graphId, id, handlers) => {
    const s = { graphId, id, handlers, closed: false }
    sockets.push(s)
    return () => { s.closed = true }
  }),
}))
const player = { pause: vi.fn(), play: vi.fn(), snapshot: vi.fn(async () => new Blob(['jpg'], { type: 'image/jpeg' })), momentShown: vi.fn(() => 1765280000.5) }
const playerVideo = { el: null }      // the webcam test reads its frames off the player's <video>
vi.mock('@/utils/webcamDevices', async (original) => ({
  ...(await original()),
  captureJpeg: vi.fn(async () => new Blob(['jpg'], { type: 'image/jpeg' })),
  videoInputs: vi.fn(async () => []),
}))
const fileSide = { short: null }     // a chosen video's own short side, as the browser reads it (ADM-1531)
vi.mock('@/live/streamChoices.js', async (original) => ({
  ...(await original()),
  videoShortSide: vi.fn(async () => fileSide.short),
}))
vi.mock('@/live/AnnotatedPlayer.vue', () => ({
  default: defineComponent({
    name: 'AnnotatedPlayer',
    props: ['source', 'token', 'timeline', 'revision', 'fps', 'boxes', 'label', 'waiting', 'shapesOf', 'square'],
    emits: ['frame', 'lost'],
    setup(props, { slots, expose }) {
      expose({ pause: () => player.pause(), play: () => player.play(), snapshot: () => player.snapshot(), momentShown: () => player.momentShown(), video: playerVideo.el })
      return () => h('div', { class: 'stub-player', 'data-kind': props.source?.kind || '' }, [slots.overlay?.(), slots.actions?.()])
    },
  }),
}))
// A video is uploaded into the Asset Library first (ADM-1556): here it arrives at once, as the library row it becomes.
const uploads = { listeners: new Set(), key: 0 }
vi.mock('@/services/libraryUploads', () => ({
  VIDEO_ACCEPT: 'video/mp4,.mp4',
  formatBytes: (n) => `${n} B`,
  onUploaded: (fn) => { uploads.listeners.add(fn); return () => uploads.listeners.delete(fn) },
  addFiles: vi.fn(async (files) => {
    const item = { key: ++uploads.key, name: files[0].name, kind: 'video', state: 'waiting', file_row: null }
    Promise.resolve().then(() => {
      Object.assign(item, { state: 'done', file_row: { attachment_id: 'att-up', title: files[0].name, url: '/media/library/up.mp4', size_bytes: 1 } })
      for (const fn of uploads.listeners) fn(item)
    })
    return [item]
  }),
}))
vi.mock('@/components/library/UploadQueue.vue', () => ({ default: defineComponent({ name: 'UploadQueue', props: ['kinds'], setup: () => () => h('div', { class: 'stub-queue' }) }) }))
const asked = { answer: true, last: null }
vi.mock('@/composables/useConfirm', () => ({ confirm: vi.fn(async (o) => { asked.last = o; return asked.answer }) }))
import WfRunPanel from './WfRunPanel.vue'
import BoxDrawer from '@/live/BoxDrawer.vue'
import { captureJpeg } from '@/utils/webcamDevices'

const GRAPH = '11111111-2222-4333-8444-555555555555'
const TEST = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const CAMERA = 'cccccccc-0000-4000-8000-000000000001'
const PROJECT = 'dddddddd-0000-4000-8000-000000000002'

function makeDoc(extra = []) {
  const nodes = { value: [
    { id: 'frame', type: 'trigger.frame', data: {} },
    { id: 'find', type: 'vision.model', data: { label: 'Find players' } },
    { id: 'like', type: 'vision.find_like', data: { label: 'Find like', examples: [{ image: { kind: 'image', id: 'old' }, name: 'ball' }] } },
    { id: 'zone', type: 'vision.zone', data: { label: 'Box area', zone: { name: 'Box', points: [], anchor: 'bottom' } } },
    ...extra,
  ] }
  return { nodes, name: { value: 'Soccer' }, meta: { workspace: null }, currentGraph: vi.fn(() => ({ nodes: nodes.value, edges: [] })) }
}
function makeApi(over = {}) {
  return {
    getWorkflowPreviewCameras: vi.fn(async () => ({ data: { cameras: [{ id: CAMERA, name: 'Pitch', state: 'ok' }], seconds: 600 } })),
    getWorkflowFrameCost: vi.fn(async () => ({ data: { floor_usd: 0.0001, live_rates: [{ fps: 2, hour_usd: 0.72 }, { fps: 5, hour_usd: 1.8 }, { fps: 10, hour_usd: 3.6 }] } })),
    getWorkflowPhotoProject: vi.fn(async () => ({ data: { project: null, may_change: true } })),
    getTrainingProjects: vi.fn(async () => ({ data: { projects: [{ id: PROJECT, name: 'Leads', rights: ['upload', 'label'] }, { id: 'x', name: 'Chat', family: 'llm' }] } })),
    previewWorkflowPhoto: vi.fn(async () => ({ data: { test: 'photo', frame: { frame: 0, t: 0, objects: [{ class: 'player', box: [0, 0, 0.5, 0.5] }], steps: {} }, cost_usd: 0.0012 } })),
    previewWorkflowVideo: vi.fn(async () => ({ data: { test: { id: TEST, kind: 'video', state: 'queued', socket: `/ws/workflow-graphs/${GRAPH}/tests/${TEST}/` }, frames: [], cost_usd: 0 } })),
    previewWorkflowStream: vi.fn(async () => ({ data: { test: { id: TEST, kind: 'stream', state: 'running', camera: { id: CAMERA, name: 'Pitch' }, ends_at: new Date(Date.now() + 600000).toISOString() }, frames: [], cost_usd: 0 } })),
    getWorkflowPreviewTest: vi.fn(async () => ({ data: { test: { id: TEST, kind: 'video', state: 'running' }, frames: [{ frame: 0, t: 0, objects: [] }], cost_usd: 0.001 } })),
    stopWorkflowPreviewTest: vi.fn(async () => ({ data: { test: { id: TEST, state: 'cancelled' }, frames: [], cost_usd: 0.01 } })),
    setWorkflowPreviewRate: vi.fn(async () => ({ data: {} })),
    getCameraLive: vi.fn(async () => ({ data: { playlist: '/live/srcabc/index.m3u8', whep: null, token: 'view', expires_in: 300, ready: true } })),
    getWorkflowPreviewFrame: vi.fn(async () => ({ data: new Blob(['jpg']), headers: { 'x-frame-wall': '1765280000.4' } })),
    drawOnWorkflowPreview: vi.fn(async () => ({ data: { said: 'Objects like ball are found from the next frame.', find: { step: 'like', examples: [{ image: { kind: 'image', id: 'new' }, name: 'ball' }] } } })),
    listWorkflowPreviewTests: vi.fn(async () => ({ data: { tests: [] } })),
    listLibraryVideos: vi.fn(async () => ({ data: { items: [{ attachment_id: 'att-lib', title: 'traffic.mp4', url: 'https://aadml.com/media/library/w/r/traffic.mp4', size_bytes: 9 * 1024 ** 3 }], has_more: false } })),
    quoteWorkflowVideo: vi.fn(async () => ({ data: { seconds: 7200.4, fps: 2, frames: 14400.8, video_fps: 25, price_per_frame: '0.0001', total_usd: '1.45' } })),
    ...over,
  }
}
function mountPanel({ api = makeApi(), doc = makeDoc(), props = {} } = {}) {
  return mount(WfRunPanel, {
    props: { open: true, graphId: GRAPH, doc, api, canRun: true, canEdit: true, ...props },
    global: { stubs: { FrameShapeEditor: { name: 'FrameShapeEditor', props: ['kind', 'modelValue', 'still', 'disabled'], emits: ['update:modelValue'], template: '<div class="stub-fse" />' } } },
    attachTo: document.body,
  })
}
async function pickFile(w, file) {
  const input = w.get('[data-test="wrp-file"]')
  Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
  await input.trigger('change')
  await flushPromises()
}

beforeEach(() => {
  sockets.length = 0
  asked.answer = true; asked.last = null
  fileSide.short = null
  localStorage.clear()
  globalThis.URL.createObjectURL = vi.fn(() => 'blob:local')
  globalThis.URL.revokeObjectURL = vi.fn()
  Object.values(player).forEach((fn) => fn.mockClear?.())
})

describe('WfRunPanel', () => {
  it('offers Photo, Video, Webcam and Camera, and tests a photo of the draft at once', async () => {
    const api = makeApi()
    const doc = makeDoc()
    const w = mountPanel({ api, doc })
    await flushPromises()
    expect(w.findAll('[role="radiogroup"][aria-label="Test with"] [role="radio"]').map((b) => b.text())).toEqual(['Photo', 'Video', 'Webcam', 'Camera'])
    await w.get('[data-test="wrp-src-photo"]').trigger('click')
    await pickFile(w, new File(['x'], 'a.jpg', { type: 'image/jpeg' }))
    await w.get('form').trigger('submit')
    await flushPromises()
    expect(api.previewWorkflowPhoto).toHaveBeenCalledWith(GRAPH, expect.objectContaining({ graph: { nodes: doc.nodes.value, edges: [] }, inputs: {} }))
    expect(w.get('.stub-player').attributes('data-kind')).toBe('photo')
    expect(w.get('[data-test="wrp-cost"]').text()).toContain('$0.0012')
    w.unmount()
  })

  it('shows the last step that finds or tracks by default, and the step a "Test up to here" names', async () => {
    const w = mountPanel()
    await flushPromises()
    expect(w.get('[data-test="wrp-show"]').element.value).toBe('like')
    await w.setProps({ focusStep: 'find' })
    expect(w.get('[data-test="wrp-show"]').element.value).toBe('find')
    w.unmount()
  })

  it('tests a video over its socket: the frames before the socket once, then each pushed frame, until it ends', async () => {
    const api = makeApi()
    const w = mountPanel({ api })
    await flushPromises()
    await w.get('[data-test="wrp-src-video"]').trigger('click')
    await pickFile(w, new File(['x'], 'match.mp4', { type: 'video/mp4' }))
    await w.findAll('input[name="rate"]').find((r) => r.element.value === '2').setValue(true)
    await w.get('form').trigger('submit')
    await flushPromises()
    expect(api.previewWorkflowVideo).toHaveBeenCalledWith(GRAPH, expect.objectContaining({ fps: 2 }))
    expect(sockets).toHaveLength(1)
    expect(sockets[0]).toMatchObject({ graphId: GRAPH, id: TEST })
    sockets[0].handlers.onMessage({ type: 'ready', test: TEST, kind: 'video' })
    await flushPromises()
    expect(api.getWorkflowPreviewTest).toHaveBeenCalledTimes(1)
    sockets[0].handlers.onMessage({ type: 'frame', frame: 1, t: 0.5, objects: [], cost_usd: 0.002 })
    await flushPromises()
    expect(w.get('[data-test="wrp-cost"]').text()).toContain('$0.002')
    expect(w.find('[data-test="wrp-stop"]').exists()).toBe(true)
    // The count follows the frames that arrive, and the end carries the server's count (live 2026-12-10: "Done: 0
    // frames" after a video whose frames were answered).
    expect(w.get('.wrp-state').text()).toContain('2 frames so far')
    sockets[0].handlers.onMessage({ type: 'ended', state: 'done', ended_because: 'ended', cost_usd: 0.003, frames: 16 })
    await flushPromises()
    expect(w.get('.wrp-state').text()).toContain('Done: 16 frames')
    expect(w.find('[data-test="wrp-stop"]').exists()).toBe(false)
    expect(sockets[0].closed).toBe(true)
    expect(w.get('.stub-player').attributes('data-kind')).toBe('file')        // the video stays to scrub
    w.unmount()
  })

  // Live 2026-12-10, test bcc7544c: the model's machine was offline, the test failed in 0.14 s, its socket was refused
  // as gone (4404) and the panel said "the connection to the test was lost". It says the test's own ending now.
  const OFFLINE = 'RF-DETR Nano (objects, fast) is not running now: the machine it runs on is not online.'
  async function startVideo(api) {
    const w = mountPanel({ api })
    await flushPromises()
    await w.get('[data-test="wrp-src-video"]').trigger('click')
    await pickFile(w, new File(['x'], 'match.mp4', { type: 'video/mp4' }))
    await w.get('form').trigger('submit')
    await flushPromises()
    return w
  }

  // ADM-1517, owner 2026-12-11: the canvas showed nothing while a test ran. The frame on screen lights the canvas: each
  // step by its answer, the wires flowing while the test runs; nothing on screen or the panel closed gives it back.
  it('sends the canvas the state of each step on the frame on screen, and nothing once the panel closes', async () => {
    const api = makeApi()
    const w = await startVideo(api)
    const player = w.findComponent({ name: 'AnnotatedPlayer' })
    player.vm.$emit('frame', { frame: 3, t: 1.5, objects: [], steps: { frame: {}, find: { detections: [] } } })
    await flushPromises()
    expect(w.emitted('frame-states').at(-1)[0]).toEqual({
      live: true,
      states: { frame: { status: 'succeeded' }, find: { status: 'succeeded' }, like: { status: 'skipped' }, zone: { status: 'skipped' } },
    })
    player.vm.$emit('frame', { frame: 4, t: 2, objects: [], steps: { frame: {} }, step: 'find', error: 'SAM 3 is not running now.' })
    await flushPromises()
    expect(w.emitted('frame-states').at(-1)[0].states).toEqual({ frame: { status: 'succeeded' }, find: { status: 'failed', error: 'SAM 3 is not running now.' } })
    await w.setProps({ open: false })
    expect(w.emitted('frame-states').at(-1)[0]).toBeNull()
    w.unmount()
  })

  it('a test that ended before its socket joined says its own ending, not a lost connection', async () => {
    const api = makeApi({ getWorkflowPreviewTest: vi.fn(async () => ({ data: { test: { id: TEST, kind: 'video', state: 'failed', ended_because: 'error', error: OFFLINE }, frames: [], cost_usd: 0 } })) })
    const w = await startVideo(api)
    sockets[0].handlers.onClose({ code: 4404, reason: 'gone' })
    await flushPromises()
    expect(api.getWorkflowPreviewTest).toHaveBeenCalledWith(GRAPH, TEST)
    expect(w.get('[data-test="wrp-problem"]').text()).toBe(`The test failed: ${OFFLINE}`)
    expect(w.find('[data-test="wrp-stop"]').exists()).toBe(false)
    w.unmount()
  })

  it('a test the start already answers as failed opens no socket and says why', async () => {
    const api = makeApi({ previewWorkflowVideo: vi.fn(async () => ({ data: { test: { id: TEST, kind: 'video', state: 'failed', ended_because: 'error', error: OFFLINE }, frames: [], cost_usd: 0 } })) })
    const w = await startVideo(api)
    expect(sockets).toHaveLength(0)
    expect(w.get('[data-test="wrp-problem"]').text()).toBe(`The test failed: ${OFFLINE}`)
    w.unmount()
  })

  it('a socket lost while the test still runs says the connection was lost', async () => {
    const w = await startVideo(makeApi())
    sockets[0].handlers.onClose({ code: 1006, reason: 'lost' })
    await flushPromises()
    expect(w.get('[data-test="wrp-problem"]').text()).toContain('The connection to the test was lost')
    w.unmount()
  })

  it('runs a camera live at 5 a second by default, with each rate\'s hourly cost, changes the rate and stops', async () => {
    const api = makeApi()
    const w = mountPanel({ api })
    await flushPromises()
    await w.get('[data-test="wrp-src-camera"]').trigger('click')
    await flushPromises()
    const rates = w.findAll('.wrp-rate')
    expect(rates.map((r) => r.find('.wrp-rate__n').text()).slice(0, 5)).toEqual(['2', '5', '10', '15', '30'])
    expect(rates[2].text()).toContain('at least $3.60 an hour')
    expect(w.get('input[name="rate"]:checked').element.value).toBe('5')
    await w.get('form').trigger('submit')
    await flushPromises()
    expect(api.previewWorkflowStream).toHaveBeenCalledWith(GRAPH, expect.objectContaining({ source: CAMERA, fps: 5 }))
    expect(api.getCameraLive).toHaveBeenCalledWith(CAMERA, expect.anything())
    expect(w.get('.stub-player').attributes('data-kind')).toBe('live')
    expect(w.get('[data-test="wrp-left"]').text()).toMatch(/^(9:5\d|10:00) left$/)
    await w.findAll('input[name="rate"]').find((r) => r.element.value === '10').setValue(true)
    await flushPromises()
    expect(api.setWorkflowPreviewRate).toHaveBeenCalledWith(GRAPH, TEST, 10)
    await w.get('[data-test="wrp-stop"]').trigger('click')
    await flushPromises()
    expect(sockets[0].closed).toBe(true)
    expect(api.stopWorkflowPreviewTest).toHaveBeenCalledWith(GRAPH, TEST)
    w.unmount()
  })

  it('the webcam keeps four frames on the way, ignores a skipped one and says the rate it is answered at', async () => {
    // ADM-1517, live 2026-12-10: one frame at a time, 5 a second chosen and 0.45 answered, and the panel said nothing.
    playerVideo.el = {}
    const track = { stop: vi.fn() }
    Object.defineProperty(globalThis.navigator, 'mediaDevices', { configurable: true,
      value: { getUserMedia: vi.fn(async () => ({ getTracks: () => [track] })), enumerateDevices: vi.fn(async () => []) } })
    const answers = []
    const api = makeApi({
      openWorkflowPreviewSession: vi.fn(async () => ({ data: { session: 's1', fps: 5, max_bytes: 2097152, max_seconds: 600 } })),
      sendWorkflowPreviewFrame: vi.fn(() => new Promise((resolve) => { answers.push(resolve) })),
      closeWorkflowPreviewSession: vi.fn(async () => ({})),
    })
    const w = mountPanel({ api })
    await flushPromises()
    await w.get('[data-test="wrp-src-webcam"]').trigger('click')
    await flushPromises()
    await w.get('form').trigger('submit')
    await flushPromises()
    await new Promise((r) => { setTimeout(r, 1300) })
    // Frames go on at the chosen rate while the first ones are answered; no fifth while four are on the way.
    expect(api.sendWorkflowPreviewFrame).toHaveBeenCalledTimes(4)
    expect(w.get('.wrp-state').text()).toBe('Testing your webcam…')
    answers[0]({ data: { test: 'webcam', skipped: 'older', frame: null, cost_usd: 0 } })
    answers[1]({ data: { test: 'webcam', frame: { frame: 0, t: 0, sent_at: Date.now(), objects: [], steps: {} }, cost_usd: 0.001 } })
    await flushPromises()
    await new Promise((r) => { setTimeout(r, 500) })
    expect(api.sendWorkflowPreviewFrame.mock.calls.length).toBeGreaterThanOrEqual(5)    // room again: the next frames went
    expect(w.get('[data-test="wrp-cost"]').text()).toContain('$0.001')
    await w.get('[data-test="wrp-stop"]').trigger('click')
    await flushPromises()
    expect(api.closeWorkflowPreviewSession).toHaveBeenCalledWith(GRAPH, 's1')
    expect(track.stop).toHaveBeenCalled()
    playerVideo.el = null
    w.unmount()
  })

  it('a camera test says its real rate, and a Stop that fails still shows the test stopped', async () => {
    // ADM-1517, live 2026-12-10: 5 a second chosen and about 2.2 answered with nothing said; and a Stop answered 502
    // (AADML restarting) left "Testing: 92 frames so far…" although the closed socket had ended the test.
    const api = makeApi({ stopWorkflowPreviewTest: vi.fn(async () => { throw Object.assign(new Error('bad gateway'), { response: { status: 502, data: '<html>' } }) }) })
    const w = mountPanel({ api })
    await flushPromises()
    await w.get('[data-test="wrp-src-camera"]').trigger('click')
    await flushPromises()
    await w.get('form').trigger('submit')
    await flushPromises()
    const push = (n) => sockets[0].handlers.onMessage({ type: 'frame', frame: n, t: n, wall: 1765280000 + n, objects: [], steps: {} })
    push(0)
    await new Promise((r) => { setTimeout(r, 1100) })
    push(1)
    await new Promise((r) => { setTimeout(r, 1100) })      // the panel's clock ticks each second
    await flushPromises()
    expect(w.get('.wrp-state').text()).toMatch(/^Testing: 2 frames so far, 0\.\d of 5 frames a second answered: as fast as the model and the connection allow\.$/)
    await w.get('[data-test="wrp-stop"]').trigger('click')
    await flushPromises()
    expect(sockets[0].closed).toBe(true)
    expect(w.get('.wrp-state').text()).toBe('Stopped after 2 frames.')
    w.unmount()
  })

  // ── ADM-1531: the rate and the picture size the models look at, greyed above what the source sends ──
  const SIZES = [
    { value: '360p', label: '360p (640x360)', width: 640, height: 360 }, { value: '480p', label: '480p (854x480)', width: 854, height: 480 },
    { value: '720p', label: '720p (1280x720)', width: 1280, height: 720 }, { value: '1080p', label: '1080p (1920x1080)', width: 1920, height: 1080 },
  ]
  const choicesOf = (sends) => ({ data: { cameras: [{ id: CAMERA, name: 'Pitch', state: 'ok', sends }], seconds: 600, fps: [2, 5, 10, 15, 30], default_fps: 5,
    video_fps: [1, 2, 5, 10, 15, 30], video_default_fps: 1, frame_sizes: SIZES, default_frame_size: '720p' } })

  it('a camera test offers the sizes, 720p first, greys a rate and a size above what the camera sends and sends the size', async () => {
    const api = makeApi({ getWorkflowPreviewCameras: vi.fn(async () => choicesOf({ short: 720, fps: 12 })) })
    const w = mountPanel({ api })
    await flushPromises()
    await w.get('[data-test="wrp-src-camera"]').trigger('click')
    await flushPromises()
    expect(w.findAll('input[name="frame_size"]').map((r) => r.element.value)).toEqual(['360p', '480p', '720p', '1080p'])
    expect(w.get('input[name="frame_size"]:checked').element.value).toBe('720p')
    for (const f of ['15', '30']) {
      expect(w.get(`[data-test="wrp-rate-${f}"] input`).element.disabled).toBe(true)
      expect(w.get(`[data-test="wrp-rate-${f}"]`).attributes('title')).toBe('This camera sends 12 frames a second')
      expect(w.get(`[data-test="wrp-rate-${f}"] input`).attributes('aria-describedby')).toBe(`wrp-rate-${f}-why`)
    }
    expect(w.get('[data-test="wrp-rate-10"] input').element.disabled).toBe(false)
    expect(w.get('[data-test="wrp-size-1080p"] input').element.disabled).toBe(true)
    expect(w.get('[data-test="wrp-size-1080p"]').attributes('title')).toBe('This camera sends 720p')
    expect(w.get('[data-test="wrp-size-1080p"]').text()).toContain('This camera sends 720p')
    expect(w.get('[data-test="wrp-size-720p"] input').element.disabled).toBe(false)
    await w.get('[data-test="wrp-size-480p"] input').setValue(true)
    await w.get('form').trigger('submit')
    await flushPromises()
    expect(api.previewWorkflowStream).toHaveBeenCalledWith(GRAPH, expect.objectContaining({ source: CAMERA, fps: 5, frameSize: '480p' }))
    w.unmount()
  })

  it('a camera that sends less moves the choice to the largest it sends, never above the default', async () => {
    const api = makeApi({ getWorkflowPreviewCameras: vi.fn(async () => choicesOf({ short: 480, fps: 4 })) })
    const w = mountPanel({ api })
    await flushPromises()
    await w.get('[data-test="wrp-src-camera"]').trigger('click')
    await flushPromises()
    expect(w.get('input[name="rate"]:checked').element.value).toBe('2')
    expect(w.get('input[name="frame_size"]:checked').element.value).toBe('480p')
    await w.get('form').trigger('submit')
    await flushPromises()
    expect(api.previewWorkflowStream).toHaveBeenCalledWith(GRAPH, expect.objectContaining({ fps: 2, frameSize: '480p' }))
    w.unmount()
  })

  it('a video test offers the server\'s rates and greys the sizes above the video\'s own', async () => {
    fileSide.short = 480
    const api = makeApi({ getWorkflowPreviewCameras: vi.fn(async () => choicesOf({ short: null, fps: null })) })
    const w = mountPanel({ api })
    await flushPromises()
    await w.get('[data-test="wrp-src-video"]').trigger('click')
    await flushPromises()
    expect(w.findAll('input[name="rate"]').map((r) => r.element.value)).toEqual(['1', '2', '5', '10', '15', '30'])
    expect(w.findAll('input[name="rate"]').every((r) => !r.element.disabled)).toBe(true)
    await pickFile(w, new File(['x'], 'match.mp4', { type: 'video/mp4' }))
    await flushPromises()
    expect(w.get('[data-test="wrp-size-720p"] input').element.disabled).toBe(true)
    expect(w.get('[data-test="wrp-size-720p"]').attributes('title')).toBe('This video is 480p')
    expect(w.get('input[name="frame_size"]:checked').element.value).toBe('480p')
    await w.findAll('input[name="rate"]').find((r) => r.element.value === '15').setValue(true)
    await w.get('form').trigger('submit')
    await flushPromises()
    expect(api.previewWorkflowVideo).toHaveBeenCalledWith(GRAPH, expect.objectContaining({ fps: 15, frameSize: '480p' }))
    w.unmount()
  })

  it('the webcam sends the chosen size and scales each frame to the session\'s short side', async () => {
    playerVideo.el = {}
    const track = { stop: vi.fn() }
    const getUserMedia = vi.fn(async () => ({ getTracks: () => [track] }))
    Object.defineProperty(globalThis.navigator, 'mediaDevices', { configurable: true, value: { getUserMedia, enumerateDevices: vi.fn(async () => []) } })
    captureJpeg.mockClear()
    const api = makeApi({
      getWorkflowPreviewCameras: vi.fn(async () => choicesOf(null)),
      openWorkflowPreviewSession: vi.fn(async () => ({ data: { session: 's1', fps: 5, max_bytes: 2097152, max_seconds: 600, frame_size: '360p', max_side: 640, short_side: 360 } })),
      sendWorkflowPreviewFrame: vi.fn(async () => ({ data: { test: 'webcam', frame: null, skipped: 'older' } })),
      closeWorkflowPreviewSession: vi.fn(async () => ({})),
    })
    const w = mountPanel({ api })
    await flushPromises()
    await w.get('[data-test="wrp-src-webcam"]').trigger('click')
    await flushPromises()
    expect(w.get('input[name="frame_size"]:checked').element.value).toBe('720p')
    await w.get('[data-test="wrp-size-360p"] input').setValue(true)
    await w.get('form').trigger('submit')
    await flushPromises()
    await new Promise((r) => { setTimeout(r, 300) })
    expect(api.openWorkflowPreviewSession).toHaveBeenCalledWith(GRAPH, expect.objectContaining({ fps: 5, frameSize: '360p' }))
    expect(getUserMedia.mock.calls[0][0].video).toMatchObject({ width: { ideal: 640 }, height: { ideal: 360 } })
    expect(captureJpeg).toHaveBeenCalledWith(playerVideo.el, expect.objectContaining({ short: 360, side: 640 }))
    await w.get('[data-test="wrp-stop"]').trigger('click')
    await flushPromises()
    playerVideo.el = null
    w.unmount()
  })

  it('closing the panel ends a running test', async () => {
    const api = makeApi()
    const w = mountPanel({ api })
    await flushPromises()
    await w.get('[data-test="wrp-src-camera"]').trigger('click')
    await flushPromises()
    await w.get('form').trigger('submit')
    await flushPromises()
    await w.setProps({ open: false })
    await flushPromises()
    expect(sockets[0].closed).toBe(true)
    expect(api.stopWorkflowPreviewTest).toHaveBeenCalled()
    w.unmount()
  })

  it('a video from this computer is uploaded into the Asset Library first, and the test reads that library file', async () => {
    const api = makeApi()
    const w = mountPanel({ api })
    await flushPromises()
    await w.get('[data-test="wrp-src-video"]').trigger('click')
    expect(w.get('[data-test="wrp-start"]').attributes('disabled')).toBeDefined()
    await pickFile(w, new File(['x'], 'match.mp4', { type: 'video/mp4' }))
    await w.get('form').trigger('submit')
    await flushPromises()
    expect(api.previewWorkflowVideo).toHaveBeenCalledWith(GRAPH, expect.objectContaining({ attachmentId: 'att-up', whole: false, confirmTotal: null }))
    expect(api.quoteWorkflowVideo).not.toHaveBeenCalled()
    w.unmount()
  })

  it('the whole of an Asset Library video: its price confirmed first, and it runs on when the panel closes', async () => {
    const api = makeApi({
      previewWorkflowVideo: vi.fn(async () => ({ data: { test: { id: TEST, kind: 'video', state: 'queued', whole: true }, frames: [], cost_usd: 0 } })),
    })
    const w = mountPanel({ api })
    await flushPromises()
    await w.get('[data-test="wrp-src-video"]').trigger('click')
    await w.get('[data-test="wrp-from-library"]').trigger('click')
    await flushPromises()
    expect(api.listLibraryVideos).toHaveBeenCalledWith(expect.objectContaining({ page: 1 }))
    await w.get('[data-test="wrp-library"] [role="option"]').trigger('click')
    await w.get('[data-test="wrp-whole"]').setValue(true)
    await w.get('form').trigger('submit')
    await flushPromises()
    expect(api.quoteWorkflowVideo).toHaveBeenCalledWith(GRAPH, expect.objectContaining({ attachmentId: 'att-lib' }))
    expect(asked.last.message).toContain('2 h 0 min')
    expect(asked.last.confirmText).toBe('Start for up to $1.45')
    expect(api.previewWorkflowVideo).toHaveBeenCalledWith(GRAPH, expect.objectContaining({ attachmentId: 'att-lib', whole: true, confirmTotal: '1.45' }))
    expect(w.get('.stub-player').attributes('data-kind')).toBe('file')
    expect(api.listWorkflowPreviewTests).toHaveBeenCalledTimes(2)
    await w.setProps({ open: false })
    await flushPromises()
    expect(sockets[0].closed).toBe(true)
    expect(api.stopWorkflowPreviewTest).not.toHaveBeenCalled()
    w.unmount()
    expect(api.stopWorkflowPreviewTest).not.toHaveBeenCalled()
  })

  it('a whole video whose price is not confirmed does not start', async () => {
    asked.answer = false
    const api = makeApi()
    const w = mountPanel({ api })
    await flushPromises()
    await w.get('[data-test="wrp-src-video"]').trigger('click')
    await w.get('[data-test="wrp-from-library"]').trigger('click')
    await flushPromises()
    await w.get('[data-test="wrp-library"] [role="option"]').trigger('click')
    await w.get('[data-test="wrp-whole"]').setValue(true)
    await w.get('form').trigger('submit')
    await flushPromises()
    expect(api.quoteWorkflowVideo).toHaveBeenCalled()
    expect(api.previewWorkflowVideo).not.toHaveBeenCalled()
    expect(w.get('[data-test="wrp-start"]').attributes('disabled')).toBeUndefined()
    w.unmount()
  })

  it('says a finished whole-video analysis went through the whole video, never "time limit" (ADM-1556, live 2026-12-15)', async () => {
    const api = makeApi({
      listWorkflowPreviewTests: vi.fn(async () => ({ data: { tests: [{ id: TEST, source: 'traffic.mp4', state: 'done', ended_because: 'cap', frames: 420, max_frames: 420, whole: true, cost_usd: '0.42' }] } })),
    })
    const w = mountPanel({ api })
    await flushPromises()
    await w.get('[data-test="wrp-src-video"]').trigger('click')
    await flushPromises()
    const box = w.get('[data-test="wrp-analyses"]')
    expect(box.text()).toContain('The whole video was analysed. 420 of 420 frames, $0.42.')
    expect(box.text()).not.toContain('time limit')
    w.unmount()
  })

  it('opens a finished analysis with its own video, playing, before the Asset Library list is read (live 2026-12-16)', async () => {
    const api = makeApi({
      listWorkflowPreviewTests: vi.fn(async () => ({ data: { tests: [{ id: TEST, source: 'traffic.mp4', state: 'done', ended_because: 'cap', frames: 420, max_frames: 420, whole: true, cost_usd: '0.42' }] } })),
      getWorkflowPreviewTest: vi.fn(async () => ({ data: { test: { id: TEST, kind: 'video', state: 'done', ended_because: 'cap', whole: true, attachment_id: 'att-lib', video_url: 'https://aadml.com/media/uploads/traffic.mp4?sig=1' }, frames: [{ frame: 0, t: 0, objects: [] }], cost_usd: 0.42 } })),
    })
    const w = mountPanel({ api })
    await flushPromises()
    await w.get('[data-test="wrp-src-video"]').trigger('click')
    await flushPromises()
    await w.get('[data-test="wrp-analyses"]').findAll('button').find((b) => b.text() === 'Show results').trigger('click')
    await flushPromises()
    expect(api.listLibraryVideos).not.toHaveBeenCalled()
    expect(w.findComponent({ name: 'AnnotatedPlayer' }).props('source')).toEqual({ kind: 'file', url: '/media/uploads/traffic.mp4?sig=1', autoplay: true })
    w.unmount()
  })

  it('labels the boxes as the workflow does, draws its lines with their counts, and shows the video first (owner 2026-12-16)', async () => {
    const extra = [
      { id: 'speed', type: 'vision.speed', data: { too_fast: 30 } },
      { id: 'cars', type: 'vision.line_counter', data: { line: { name: 'Cars', points: [[0, 0.5], [1, 0.5]] } } },
      { id: 'labels', type: 'vision.draw_labels', data: { text: '{{class}} {{speed}} km/h', detections: '{{nodes.speed.output.detections}}' } },
      { id: 'shapes', type: 'vision.draw_shapes', data: { steps: 'cars' } },
    ]
    const frame = {
      frame: 0, t: 0, objects: [{ class: 'car', score: 0.92, box: [0, 0, 0.5, 0.5], track: 90 }],
      steps: { speed: { detections: { kind: 'detections', size: [100, 100], items: [{ class: 'car', score: 0.92, box: [0, 0, 50, 50], track: 90, speed: 10.31 }] } }, cars: { in: 2, out: 90, total: 92 } },
    }
    const api = makeApi({
      listWorkflowPreviewTests: vi.fn(async () => ({ data: { tests: [{ id: TEST, source: 'traffic.mp4', state: 'done', ended_because: 'cap', frames: 1, max_frames: 1, whole: true, cost_usd: '0.01' }] } })),
      getWorkflowPreviewTest: vi.fn(async () => ({ data: { test: { id: TEST, kind: 'video', state: 'done', ended_because: 'cap', whole: true, attachment_id: 'att-lib', video_url: '/media/uploads/traffic.mp4' }, frames: [frame], cost_usd: 0.01 } })),
    })
    const w = mountPanel({ api, doc: makeDoc(extra) })
    await flushPromises()
    await w.get('[data-test="wrp-src-video"]').trigger('click')
    await flushPromises()
    expect(w.get('.wrp-setup').attributes('open')).toBeDefined()
    expect(w.get('[data-test="wrp-show"]').element.value).toBe('speed')            // the objects Draw labels labels
    await w.get('[data-test="wrp-analyses"]').findAll('button').find((b) => b.text() === 'Show results').trigger('click')
    await flushPromises()
    const player = w.findComponent({ name: 'AnnotatedPlayer' })
    const timeline = player.props('timeline')
    expect(timeline.objectsOf(timeline.frames[0]).map((o) => o.drawn_label)).toEqual(['car 10.3 km/h'])
    expect(player.props('shapesOf')(timeline.frames[0])).toEqual([{ kind: 'line', points: [[0, 0.5], [1, 0.5]], colour: '#2563eb', text: 'Cars: in 2 / out 90' }])
    expect(player.props('square')).toBe(true)
    // The video first: the settings fold to one line (they open again with a click), Start or Stop stays in reach.
    expect(w.get('.wrp-body').classes()).toContain('has-media')
    expect(w.get('.wrp-setup').attributes('open')).toBeUndefined()
    expect(w.get('[data-test="wrp-setup"]').text()).toContain('Video, ')
    expect(w.get('.wrp-run [data-test="wrp-start"]').exists()).toBe(true)
    // Another step's boxes keep their own label.
    await w.get('[data-test="wrp-show"]').setValue('find')
    expect(timeline.objectsOf({ steps: { find: { kind: 'detections', size: [100, 100], items: [{ class: 'car', box: [0, 0, 1, 1] }] } } })[0].drawn_label).toBeUndefined()
    w.unmount()
  })

  it('lists the whole-video analyses that ran on, with their progress, and stops one', async () => {
    const api = makeApi({
      listWorkflowPreviewTests: vi.fn(async () => ({ data: { tests: [{ id: TEST, source: 'traffic.mp4', state: 'running', frames: 3600, max_frames: 14400, whole: true, cost_usd: '0.36' }] } })),
    })
    const w = mountPanel({ api })
    await flushPromises()
    await w.get('[data-test="wrp-src-video"]').trigger('click')
    await flushPromises()
    const box = w.get('[data-test="wrp-analyses"]')
    expect(box.text()).toContain('traffic.mp4')
    expect(box.text()).toContain('Running: 3,600 of 14,400 frames, $0.36 so far.')
    expect(box.get('[role="progressbar"]').attributes('aria-valuenow')).toBe('25')
    await box.findAll('button').find((b) => b.text() === 'Stop').trigger('click')
    await flushPromises()
    expect(api.stopWorkflowPreviewTest).toHaveBeenCalledWith(GRAPH, TEST)
    w.unmount()
  })

  it('pause and draw on a camera: the exact frame, Find objects like this, and the examples added to the draft', async () => {
    const api = makeApi()
    const w = mountPanel({ api })
    await flushPromises()
    await w.get('[data-test="wrp-src-camera"]').trigger('click')
    await flushPromises()
    await w.get('form').trigger('submit')
    await flushPromises()
    await w.get('[data-test="wrp-pause"]').trigger('click')
    await flushPromises()
    expect(player.pause).toHaveBeenCalled()
    expect(api.getWorkflowPreviewFrame).toHaveBeenCalledWith(GRAPH, TEST, 1765280000.5)
    w.findComponent(BoxDrawer).vm.$emit('update:modelValue', [{ box: [0.1, 0.1, 0.2, 0.2], name: 'ball' }])
    await flushPromises()
    await w.get('[data-test="wrp-find"]').trigger('click')
    await flushPromises()
    expect(api.drawOnWorkflowPreview).toHaveBeenCalledWith(GRAPH, expect.objectContaining({
      test: TEST, at: 1765280000.4, boxes: [{ box: [0.1, 0.1, 0.2, 0.2], name: 'ball' }], find: true, savePhoto: false, step: 'like',
    }))
    const [id, data] = w.emitted('edit-step').at(-1)
    expect(id).toBe('like')
    expect(data.examples.map((x) => x.image.id)).toEqual(['old', 'new'])
    expect(w.find('[data-test="wrp-draw"]').exists()).toBe(false)              // back to the video
    w.unmount()
  })

  it('"Save as a labelled photo" asks for a project the first time and sends only save_photo', async () => {
    const api = makeApi({ drawOnWorkflowPreview: vi.fn(async () => ({ data: { said: 'Saved to Leads.', photo: { photo: 'p1', project: { id: PROJECT, name: 'Leads' }, remembered: true } } })) })
    const w = mountPanel({ api })
    await flushPromises()
    await w.get('[data-test="wrp-src-video"]').trigger('click')
    await pickFile(w, new File(['x'], 'match.mp4', { type: 'video/mp4' }))
    await w.get('form').trigger('submit')
    await flushPromises()
    await w.get('[data-test="wrp-pause"]').trigger('click')
    await flushPromises()
    expect(player.snapshot).toHaveBeenCalled()
    w.findComponent(BoxDrawer).vm.$emit('update:modelValue', [{ box: [0.1, 0.1, 0.2, 0.2], name: 'ball' }])
    await flushPromises()
    expect(w.get('[data-test="wrp-save-photo"]').attributes('disabled')).toBeDefined()   // no project yet
    await w.get('[data-test="wrp-project"]').trigger('focus')
    await flushPromises()
    expect(w.findAll('[data-test="wrp-project"] option').map((o) => o.text())).toEqual(['Choose a project…', 'Leads'])
    await w.get('[data-test="wrp-project"]').setValue(PROJECT)
    await w.get('[data-test="wrp-save-photo"]').trigger('click')
    await flushPromises()
    const [, body] = api.drawOnWorkflowPreview.mock.calls[0]
    expect(body).toMatchObject({ test: TEST, savePhoto: true, find: false, project: PROJECT })
    expect(body.file).toBeInstanceOf(Blob)
    w.unmount()
  })

  it('draws a zone on the paused frame into the zone step\'s settings, as a draft change', async () => {
    const w = mountPanel()
    await flushPromises()
    await w.get('[data-test="wrp-src-video"]').trigger('click')
    await pickFile(w, new File(['x'], 'match.mp4', { type: 'video/mp4' }))
    await w.get('form').trigger('submit')
    await flushPromises()
    await w.get('[data-test="wrp-pause"]').trigger('click')
    await flushPromises()
    await w.get('[data-test="wrp-mode-zone"]').trigger('click')
    const editor = w.findComponent({ name: 'FrameShapeEditor' })
    expect(editor.props('still')).toBe('blob:local')
    const zone = { name: 'Box', points: [[0.1, 0.1], [0.5, 0.1], [0.5, 0.5]], anchor: 'bottom' }
    editor.vm.$emit('update:modelValue', zone)
    expect(w.emitted('edit-step').at(-1).slice(0, 2)).toEqual(['zone', { zone }])
    w.unmount()
  })

  it('draws a Speed and direction step\'s road area on the paused frame, with its real width and length (ADM-1490)', async () => {
    const w = mountPanel({ doc: makeDoc([{ id: 'speed', type: 'vision.speed', data: { label: 'Speed', road: null, road_width: 7 } }]) })
    await flushPromises()
    await w.get('[data-test="wrp-src-video"]').trigger('click')
    await pickFile(w, new File(['x'], 'road.mp4', { type: 'video/mp4' }))
    await w.get('form').trigger('submit')
    await flushPromises()
    await w.get('[data-test="wrp-pause"]').trigger('click')
    await flushPromises()
    await w.get('[data-test="wrp-mode-road"]').trigger('click')
    const editor = w.findComponent({ name: 'FrameShapeEditor' })
    expect(editor.props('kind')).toBe('road')
    expect(editor.props('still')).toBe('blob:local')
    const road = { name: 'Road', points: [[0.1, 0.9], [0.9, 0.9], [0.6, 0.3], [0.4, 0.3]] }
    editor.vm.$emit('update:modelValue', road)
    expect(w.emitted('edit-step').at(-1).slice(0, 2)).toEqual(['speed', { road }])
    expect(w.get('[data-test="wrp-road-width"]').element.value).toBe('7')
    await w.get('[data-test="wrp-road-length"]').setValue('12')
    await w.get('[data-test="wrp-road-length"]').trigger('change')
    expect(w.emitted('edit-step').at(-1).slice(0, 2)).toEqual(['speed', { road_length: 12 }])
    await w.get('[data-test="wrp-road-width"]').setValue('')
    await w.get('[data-test="wrp-road-width"]').trigger('change')
    expect(w.emitted('edit-step').at(-1).slice(0, 2)).toEqual(['speed', { road_width: null }])
    w.unmount()
  })

  it('road mode says so when the draft has no Speed and direction step', async () => {
    const w = mountPanel()
    await flushPromises()
    await w.get('[data-test="wrp-src-video"]').trigger('click')
    await pickFile(w, new File(['x'], 'road.mp4', { type: 'video/mp4' }))
    await w.get('form').trigger('submit')
    await flushPromises()
    await w.get('[data-test="wrp-pause"]').trigger('click')
    await flushPromises()
    await w.get('[data-test="wrp-mode-road"]').trigger('click')
    expect(w.text()).toContain('This draft has no Speed and direction step. Add one, then draw its road area here.')
    w.unmount()
  })

  it('a person who may not edit draws nothing into the draft', async () => {
    const w = mountPanel({ props: { canEdit: false } })
    await flushPromises()
    await w.get('[data-test="wrp-src-photo"]').trigger('click')
    await pickFile(w, new File(['x'], 'a.jpg', { type: 'image/jpeg' }))
    await w.get('form').trigger('submit')
    await flushPromises()
    await w.get('[data-test="wrp-pause"]').trigger('click')
    await flushPromises()
    const editor = w.findComponent({ name: 'FrameShapeEditor' })
    expect(editor.props('disabled')).toBe(true)
    editor.vm.$emit('update:modelValue', { name: 'Box', points: [] })
    expect(w.emitted('edit-step')).toBeUndefined()
    w.unmount()
  })

  it('says the server\'s refusal in its words and names the step', async () => {
    const api = makeApi({ previewWorkflowPhoto: vi.fn(async () => { throw Object.assign(new Error('x'), { response: { status: 409, data: { error: 'cannot run on a frame', step: 'find' } } }) }) })
    const w = mountPanel({ api })
    await flushPromises()
    await w.get('[data-test="wrp-src-photo"]').trigger('click')
    await pickFile(w, new File(['x'], 'a.jpg', { type: 'image/jpeg' }))
    await w.get('form').trigger('submit')
    await flushPromises()
    expect(w.get('[data-test="wrp-problem"]').text()).toContain('Find players: cannot run on a frame')
    w.unmount()
  })
})
