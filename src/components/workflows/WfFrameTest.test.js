// @vitest-environment jsdom
// ADM-1448 Phase 4 (CAMERA_WORKFLOWS_ON_THE_CANVAS_PLAN.md §3.4): the Test tab of a frame workflow. The draft on screen is
// sent with the trigger's Inputs as Parameters; a photo answers at once with every step's output; a video or a camera
// test is read until it ends and can be stopped; the webcam opens a session, sends JPEG frames and lets the camera go on
// Stop and on leaving; a 409 names the step; a draft with Sounds heard asks the listening consent.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { ref } from 'vue'

const captureMock = vi.hoisted(() => vi.fn())
vi.mock('@/utils/webcamDevices', async (orig) => ({ ...(await orig()), captureJpeg: captureMock, videoInputs: vi.fn(async () => []) }))
vi.mock('@/services/api', () => ({ default: {} }))

const { default: WfFrameTest } = await import('./WfFrameTest.vue')

const PIC = 'data:image/jpeg;base64,AA'
// The workflow, the preview tests and the camera are named by their UUIDs (ADM-1452).
const GRAPH = '00000000-0000-4000-8000-000000000009'
const VIDEO_TEST = '00000000-0000-4000-8000-000000000007'
const STREAM_TEST = '00000000-0000-4000-8000-000000000008'
const CAMERA = '00000000-0000-4000-8000-000000000003'
const FRAME = (n, extra = {}) => ({
  frame: n, t: n / 2, error: '', step: '', objects: [{ class: 'person' }], values: { count: 1 },
  steps: { find: { count: 1 }, out: { picture: { kind: 'image', width: 64, height: 36, picture: PIC }, values: { count: 1 } } }, ...extra,
})
function makeDoc(nodes) {
  const graph = { nodes, edges: [] }
  return { nodes: ref(nodes), currentGraph: vi.fn(() => JSON.parse(JSON.stringify(graph))) }
}
const BASE_NODES = [
  { id: 'frame', type: 'trigger.frame', data: { inputs: [{ name: 'classes', type: 'list', default: 'person' }, { name: 'min', type: 'number', default: '0.4' }] } },
  { id: 'find', type: 'vision.model', data: {} },
  { id: 'out', type: 'output.frame', data: {} },
]

let wrapper
let api
beforeEach(() => {
  api = {
    previewWorkflowPhoto: vi.fn(async () => ({ data: { test: 'photo', frame: FRAME(0), cost_usd: 0.002, note: 'test: events are not raised' } })),
    previewWorkflowVideo: vi.fn(async () => ({ data: { test: { id: VIDEO_TEST, state: 'running', frames: 1 }, frames: [FRAME(0)] } })),
    previewWorkflowStream: vi.fn(async () => ({ data: { test: { id: STREAM_TEST, state: 'queued', frames: 0 }, frames: [] } })),
    getWorkflowPreviewTest: vi.fn(async () => ({ data: { test: { id: VIDEO_TEST, state: 'done', frames: 2 }, frames: [FRAME(1)] } })),
    stopWorkflowPreviewTest: vi.fn(async () => ({ data: { test: { id: STREAM_TEST, state: 'cancelled', frames: 0 }, frames: [] } })),
    getWorkflowPreviewCameras: vi.fn(async () => ({ data: { cameras: [{ id: CAMERA, name: 'Gate', state: 'ok' }], seconds: 120 } })),
    openWorkflowPreviewSession: vi.fn(async () => ({ data: { session: 's1', max_fps: 2, max_bytes: 1000 } })),
    sendWorkflowPreviewFrame: vi.fn(async () => ({ data: { test: 'webcam', frame: FRAME(0), cost_usd: 0.001 } })),
    closeWorkflowPreviewSession: vi.fn(async () => ({})),
    getWorkflowPreviewVideo: vi.fn(async () => ({ data: { url: 'https://x/v.mp4' } })),
  }
})
afterEach(() => { wrapper?.unmount(); wrapper = null; vi.useRealTimers(); document.body.innerHTML = '' })

function mountPanel(nodes = BASE_NODES) {
  const doc = makeDoc(nodes)
  wrapper = mount(WfFrameTest, { props: { graphId: GRAPH, doc, api }, attachTo: document.body })
  return doc
}
async function chooseFile(file) {
  const input = wrapper.get('#wft-file')
  Object.defineProperty(input.element, 'files', { configurable: true, value: [file] })
  await input.trigger('change')
}
const startBtn = () => wrapper.findAll('button').find((b) => /test/i.test(b.text()) && b.classes('is-primary'))

describe('File: a photo', () => {
  it('sends the draft and the typed Parameters, and shows every step of the frame with its picture and the cost', async () => {
    const doc = mountPanel()
    expect(wrapper.text()).toContain('test: events are not raised')
    await wrapper.get('#wft-in-classes').setValue('person, car')
    await chooseFile(new File(['x'], 'a.jpg', { type: 'image/jpeg' }))
    await startBtn().trigger('click')
    await flushPromises()
    const [id, body] = api.previewWorkflowPhoto.mock.calls[0]
    expect(id).toBe(GRAPH)
    expect(body.graph).toEqual(doc.currentGraph.mock.results[0].value)
    expect(body.inputs).toEqual({ classes: ['person', 'car'], min: 0.4 })
    expect(wrapper.text()).toContain('Cost so far: $0.002')
    expect(wrapper.text()).toContain('1 person')
    expect(wrapper.findAll('.wft-step').length).toBe(2)
    expect(wrapper.get('.wft-main img').attributes('src')).toBe(PIC)
    expect(wrapper.get('[aria-live="polite"]').text()).toMatch(/Frame 1: 1 person/)
  })

  it('refuses a Parameter of the wrong type next to its field, sending nothing', async () => {
    mountPanel()
    await wrapper.get('#wft-in-min').setValue('lots')
    await chooseFile(new File(['x'], 'a.jpg', { type: 'image/jpeg' }))
    await startBtn().trigger('click')
    await flushPromises()
    expect(api.previewWorkflowPhoto).not.toHaveBeenCalled()
    expect(wrapper.get('#wft-in-min-err').text()).toBe('min is a number.')
  })

  it('names the step of a 409 and offers to show it', async () => {
    api.previewWorkflowPhoto.mockRejectedValueOnce({ response: { status: 409, data: { error: 'cannot run on a frame', step: 'find' } } })
    mountPanel()
    await chooseFile(new File(['x'], 'a.jpg', { type: 'image/jpeg' }))
    await startBtn().trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('Find objects: cannot run on a frame')
    await wrapper.findAll('button').find((b) => b.text() === 'Show the step').trigger('click')
    expect(wrapper.emitted('focus-node')[0]).toEqual(['find'])
  })
})

describe('File: a video', () => {
  it('starts a test, reads it after the last frame until it ends, with a scrubber over the frames', async () => {
    vi.useFakeTimers()
    mountPanel()
    await chooseFile(new File(['x'], 'clip.mp4', { type: 'video/mp4' }))
    await startBtn().trigger('click')
    await flushPromises()
    expect(api.previewWorkflowVideo.mock.calls[0][1]).toMatchObject({ fps: 1, inputs: { classes: ['person'], min: 0.4 } })
    await vi.advanceTimersByTimeAsync(1600)
    await flushPromises()
    expect(api.getWorkflowPreviewTest).toHaveBeenCalledWith(GRAPH, VIDEO_TEST, 0)
    expect(wrapper.text()).toContain('Done: 2 frames.')
    const range = wrapper.get('input[type="range"]')
    expect(range.attributes('max')).toBe('1')
    await wrapper.get('button[aria-label="Previous frame"]').trigger('click')
    expect(wrapper.text()).toContain('Frame 1 at 0:00 (1 of 2)')
  })
})

describe('Stream: a camera', () => {
  it('lists the cameras, asks the listening consent for a draft that listens, and Stop ends the test', async () => {
    mountPanel([...BASE_NODES, { id: 'snd', type: 'vision.sounds', data: {} }])
    await wrapper.get('#wft-tab-stream').trigger('click')
    await flushPromises()
    expect(wrapper.get('#wft-source').element.value).toBe(CAMERA)
    await startBtn().trigger('click')
    await flushPromises()
    expect(api.previewWorkflowStream).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('This draft listens')
    await wrapper.get('input[name="listen_consent"]').setValue(true)
    await startBtn().trigger('click')
    await flushPromises()
    expect(api.previewWorkflowStream.mock.calls[0][1]).toMatchObject({ source: CAMERA, listenConsent: true })
    await wrapper.findAll('button').find((b) => b.text() === 'Stop').trigger('click')
    await flushPromises()
    expect(api.stopWorkflowPreviewTest).toHaveBeenCalledWith(GRAPH, STREAM_TEST)
    expect(wrapper.text()).toContain('Stopped after 0 frames.')
  })
})

describe('Webcam', () => {
  it('opens a session on the draft, sends JPEG frames, and lets the camera go when the panel is left', async () => {
    const stopTrack = vi.fn()
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: vi.fn(async () => ({ getTracks: () => [{ stop: stopTrack }] })), enumerateDevices: async () => [] } })
    captureMock.mockResolvedValue(new Blob(['jpg'], { type: 'image/jpeg' }))
    mountPanel()
    await wrapper.get('#wft-tab-webcam').trigger('click')
    await startBtn().trigger('click')
    await flushPromises()
    expect(api.openWorkflowPreviewSession.mock.calls[0][1].inputs).toEqual({ classes: ['person'], min: 0.4 })
    await vi.waitFor(() => expect(api.sendWorkflowPreviewFrame).toHaveBeenCalled())
    expect(api.sendWorkflowPreviewFrame.mock.calls[0][1]).toBe('s1')
    expect(captureMock.mock.calls[0][1]).toMatchObject({ maxBytes: 1000 })
    await vi.waitFor(() => expect(wrapper.text()).toContain('Cost so far: $0.001'))
    wrapper.unmount(); wrapper = null
    await flushPromises()
    expect(api.closeWorkflowPreviewSession).toHaveBeenCalledWith(GRAPH, 's1')
    expect(stopTrack).toHaveBeenCalled()
    delete navigator.mediaDevices
  })
})
