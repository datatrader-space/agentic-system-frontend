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
vi.mock('@/live/AnnotatedPlayer.vue', () => ({
  default: defineComponent({
    name: 'AnnotatedPlayer',
    props: ['source', 'token', 'timeline', 'revision', 'fps', 'boxes', 'label'],
    emits: ['frame', 'lost'],
    setup(props, { slots, expose }) {
      expose({ pause: () => player.pause(), play: () => player.play(), snapshot: () => player.snapshot(), momentShown: () => player.momentShown(), video: playerVideo.el })
      return () => h('div', { class: 'stub-player', 'data-kind': props.source?.kind || '' }, [slots.overlay?.(), slots.actions?.()])
    },
  }),
}))
import WfRunPanel from './WfRunPanel.vue'
import BoxDrawer from '@/live/BoxDrawer.vue'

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
}

beforeEach(() => {
  sockets.length = 0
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
    expect(rates.map((r) => r.find('.wrp-rate__n').text())).toEqual(['2', '5', '10'])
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
