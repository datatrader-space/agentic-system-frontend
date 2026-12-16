// @vitest-environment jsdom
// ADM-1448 (plan §3.4, §10.2): the shape editor of the In zone, Time in zone and Line counter steps. Points are added
// by a click on the picture and moved by dragging; every point is also a button the arrow keys move and Delete removes,
// and the list under the picture edits each one in percent. It draws on a camera's still of the workflow's workspace
// or on a test photo, and copies a camera's saved zone. It never reads another workspace's cameras.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { h, ref } from 'vue'

const api = vi.hoisted(() => ({
  getWorkspaceCameras: vi.fn(),
  getCameraZones: vi.fn(),
}))
vi.mock('@/services/api', () => ({ default: api }))
vi.mock('@iconify/vue', () => ({ Icon: { name: 'Icon', props: ['icon'], render() { return h('i') } } }))

const { default: FrameShapeEditor } = await import('./FrameShapeEditor.vue')
const { resetCameraLists } = await import('./cameraLists')

// The ids are UUIDs, as the API names them (ADM-1452); the old number is the last digits.
const GATE = '00000000-0000-4000-8000-000000000003'
const ROAD = '00000000-0000-4000-8000-000000000004'
const BAY = '00000000-0000-4000-8000-000000000011'
const DOOR = '00000000-0000-4000-8000-000000000012'
const NEIGHBOUR = '00000000-0000-4000-8000-000000000013'
const WS_PLANT = '00000000-0000-4000-8000-000000000007'
const WS_OTHER = '00000000-0000-4000-8000-000000000009'

const CAMERAS = { sources: [
  { id: GATE, name: 'Gate', thumbnail: 'https://bucket.example/gate.jpg?sig=1' },
  { id: ROAD, name: 'Public road', thumbnail: 'https://bucket.example/road.jpg', shared: true },
] }
const ZONES = { zones: [
  { id: BAY, name: 'Bay', kind: 'zone', points: [[0.1, 0.1], [0.4, 0.1], [0.4, 0.5]], anchor: 'center' },
  { id: DOOR, name: 'Door', kind: 'line', points: [[0.2, 0.9], [0.8, 0.9]] },
  { id: NEIGHBOUR, name: 'Neighbour', kind: 'mask', points: [[0, 0], [0.1, 0], [0.1, 0.1]] },
] }

let wrapper
beforeEach(() => {
  resetCameraLists()
  localStorage.setItem('activeWorkspaceId', WS_PLANT)
  api.getWorkspaceCameras.mockReset().mockResolvedValue({ data: CAMERAS })
  api.getCameraZones.mockReset().mockResolvedValue({ data: ZONES })
})
afterEach(() => { wrapper?.unmount(); wrapper = null; localStorage.clear(); document.body.innerHTML = '' })

// The editor as a step window holds it: the parent keeps the shape and passes each change back in.
function mountEditor({ kind = 'zone', value = null, workspace = null, disabled = false, still = '' } = {}) {
  const shape = ref(value)
  const Host = {
    setup() {
      return () => h(FrameShapeEditor, {
        kind, idBase: 'shape', workspace, disabled, still, modelValue: shape.value,
        'onUpdate:modelValue': (v) => { shape.value = v },
      })
    },
  }
  wrapper = mount(Host, { attachTo: document.body })
  const board = wrapper.get('.fse-board')
  board.element.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 100, right: 200, bottom: 100 })
  return shape
}
const click = (x, y) => wrapper.get('.fse-board').trigger('click', { clientX: x, clientY: y })
const handles = () => wrapper.findAll('button.fse-point')
// jsdom has no PointerEvent: a pointer move is sent as a mouse event of that name, as a browser's has clientX / clientY.
async function pointer(type, x = 0, y = 0) {
  wrapper.get('.fse-board').element.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, bubbles: true }))
  await flushPromises()
}

describe('FrameShapeEditor', () => {
  it('a click on the picture adds a point as fractions of the frame; a zone is written as { name, points, anchor }', async () => {
    const shape = mountEditor()
    await click(50, 25)
    await click(150, 25)
    await click(100, 90)
    expect(shape.value).toEqual({ name: '', points: [[0.25, 0.25], [0.75, 0.25], [0.5, 0.9]], anchor: 'bottom' })
    await wrapper.get('#shape-name').setValue('Loading bay')
    await wrapper.get('#shape-anchor').setValue('center')
    expect(shape.value).toEqual({ name: 'Loading bay', points: [[0.25, 0.25], [0.75, 0.25], [0.5, 0.9]], anchor: 'center' })
    expect(handles().map((b) => b.attributes('aria-label'))[0]).toBe('Point 1: x 25 %, y 25 %. Arrow keys move it, Delete removes it.')
    expect(wrapper.find('polygon').exists()).toBe(true)
  })

  it('a line takes two points, written as { name, points } with no anchor; a third click adds nothing', async () => {
    const shape = mountEditor({ kind: 'line' })
    expect(wrapper.find('#shape-anchor').exists()).toBe(false)
    await click(20, 50)
    await click(180, 50)
    await click(100, 10)
    expect(shape.value).toEqual({ name: '', points: [[0.1, 0.5], [0.9, 0.5]] })
    expect(wrapper.text()).toContain('The arrow points to the in side')
    expect(wrapper.findAll('button').find((b) => b.text() === 'Add a point in the middle').attributes('disabled')).toBeDefined()
  })

  it('a road area (Speed and direction, ADM-1490) takes four corners, written as { name, points }, its width and length sides marked', async () => {
    const shape = mountEditor({ kind: 'road' })
    expect(wrapper.find('#shape-anchor').exists()).toBe(false)
    expect(wrapper.get('label[for="shape-name"]').text()).toBe('Road area name')
    expect(wrapper.text()).toContain('1 and 2 straight across the road')
    await click(20, 90)
    await click(180, 90)
    expect(wrapper.get('[data-test="fse-road-width"]').text()).toBe('width')
    expect(wrapper.find('[data-test="fse-road-length"]').exists()).toBe(false)
    await click(120, 30)
    await click(80, 30)
    await click(100, 60)                                           // a fifth corner is not taken
    expect(shape.value).toEqual({ name: '', points: [[0.1, 0.9], [0.9, 0.9], [0.6, 0.3], [0.4, 0.3]] })
    expect(wrapper.get('[data-test="fse-road-length"]').text()).toBe('length')
    expect(wrapper.findAll('.fse-num').map((n) => n.text())).toEqual(['Corner 1', 'Corner 2', 'Corner 3', 'Corner 4'])
    expect(wrapper.text()).toContain('Give the real width (corner 1 to 2) and length (corner 2 to 3) in metres.')
    expect(wrapper.find('.fse-msg').exists()).toBe(false)          // a good road area: no problem shown
  })

  it('a road area whose corners cross says to click them in order', async () => {
    mountEditor({ kind: 'road', value: { name: 'Road', points: [[0.1, 0.9], [0.6, 0.3], [0.9, 0.9], [0.4, 0.3]] } })
    await flushPromises()
    expect(wrapper.get('.fse-msg').text()).toMatch(/in order/)
  })

  it('the keyboard moves a point (arrows, Shift for 10 %) and removes it (Delete); a point is added without a pointer', async () => {
    const shape = mountEditor({ value: { name: 'Desk', points: [[0.5, 0.5], [0.2, 0.2], [0.8, 0.2]], anchor: 'bottom' } })
    await handles()[0].trigger('keydown', { key: 'ArrowRight' })
    expect(shape.value.points[0]).toEqual([0.51, 0.5])
    await handles()[0].trigger('keydown', { key: 'ArrowDown', shiftKey: true })
    expect(shape.value.points[0]).toEqual([0.51, 0.6])
    await handles()[1].trigger('keydown', { key: 'Delete' })
    expect(shape.value.points).toEqual([[0.51, 0.6], [0.8, 0.2]])
    expect(wrapper.text()).toContain('Click at least three points on the picture.')
    await wrapper.findAll('button').find((b) => b.text() === 'Add a point in the middle').trigger('click')
    expect(shape.value.points).toEqual([[0.51, 0.6], [0.8, 0.2], [0.5, 0.5]])
    // A key the editor does not use leaves the point where it is.
    await handles()[0].trigger('keydown', { key: 'a' })
    expect(shape.value.points[0]).toEqual([0.51, 0.6])
  })

  it('dragging a point moves it; the list edits a point in percent, removes one, and Clear empties the shape', async () => {
    const shape = mountEditor({ value: { name: 'Desk', points: [[0.5, 0.5], [0.2, 0.2], [0.8, 0.2]], anchor: 'bottom' } })
    await handles()[2].trigger('pointerdown', { pointerId: 1 })
    await pointer('pointermove', 190, 10)
    await pointer('pointerup')
    expect(shape.value.points[2]).toEqual([0.95, 0.1])
    await pointer('pointermove', 0, 0)
    expect(shape.value.points[2]).toEqual([0.95, 0.1])                     // no drag after the pointer is up

    await wrapper.get('input[aria-label="Point 2 across, percent of the frame"]').setValue('12.5')
    await wrapper.get('input[aria-label="Point 2 down, percent of the frame"]').setValue('140')
    expect(shape.value.points[1]).toEqual([0.125, 1])
    await wrapper.get('button[aria-label="Remove point 1"]').trigger('click')
    expect(shape.value.points).toEqual([[0.125, 1], [0.95, 0.1]])
    await wrapper.findAll('button').find((b) => b.text() === 'Clear the points').trigger('click')
    expect(shape.value).toEqual({ name: 'Desk', points: [], anchor: 'bottom' })
    expect(wrapper.find('ol.fse-list').exists()).toBe(false)
  })

  it('draws on a still of one of the workspace\'s own cameras, and copies a saved zone of it (never a mask or a line)', async () => {
    const shape = mountEditor()
    await flushPromises()
    expect(api.getWorkspaceCameras).toHaveBeenCalledTimes(1)
    const options = wrapper.findAll('#shape-camera option').map((o) => o.text())
    expect(options).toEqual(['No picture', 'A still of Gate'])            // a public camera of another workspace is not offered
    await wrapper.get('#shape-camera').setValue(GATE)
    await flushPromises()
    expect(api.getCameraZones).toHaveBeenCalledWith(GATE)
    expect(wrapper.get('.fse-board img').attributes('src')).toBe('https://bucket.example/gate.jpg?sig=1')
    expect(wrapper.findAll('#shape-saved option').map((o) => o.text())).toEqual(['Choose…', 'Bay (3 points)'])
    await wrapper.get('#shape-saved').setValue(BAY)
    await wrapper.findAll('button').find((b) => b.text() === 'Copy its points').trigger('click')
    expect(shape.value).toEqual({ name: 'Bay', points: [[0.1, 0.1], [0.4, 0.1], [0.4, 0.5]], anchor: 'center' })
  })

  it("a line shows its in side with an arrow and IN / OUT, and Swap in and out flips it (ADM-843)", async () => {
    // The server's rule (camera_core.side_of): crossing onto the right-hand side from point 1 to point 2 is "in". A
    // line drawn left to right across the picture: in is BELOW it (y grows downwards), out above.
    const shape = mountEditor({ kind: 'line', value: { name: 'Door', points: [[0.1, 0.5], [0.9, 0.5]] } })
    await flushPromises()
    const top = (sel) => parseFloat(wrapper.get(sel).attributes('style').match(/top: ([\d.]+)%/)[1])
    expect(top('[data-test="fse-in-label"]')).toBeGreaterThan(50)
    expect(top('[data-test="fse-out-label"]')).toBeLessThan(50)
    expect(wrapper.text()).toContain('The arrow points to the in side')
    await wrapper.get('[data-test="fse-swap"]').trigger('click')
    expect(shape.value.points).toEqual([[0.9, 0.5], [0.1, 0.5]])
    await flushPromises()
    expect(top('[data-test="fse-in-label"]')).toBeLessThan(50)                   // now in is above the line
  })

  it('a zone has no in side and no Swap button', () => {
    mountEditor({ kind: 'zone', value: { name: 'Bay', points: [[0.1, 0.1], [0.4, 0.1], [0.4, 0.5]], anchor: 'center' } })
    expect(wrapper.find('[data-test="fse-in-label"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="fse-swap"]').exists()).toBe(false)
  })

  it('a line copies a saved line of the camera', async () => {
    const shape = mountEditor({ kind: 'line', value: { name: 'Exit', points: [] } })
    await flushPromises()
    await wrapper.get('#shape-camera').setValue(GATE)
    await flushPromises()
    expect(wrapper.findAll('#shape-saved option').map((o) => o.text())).toEqual(['Choose…', 'Door (2 points)'])
    await wrapper.get('#shape-saved').setValue(DOOR)
    await wrapper.findAll('button').find((b) => b.text() === 'Copy its points').trigger('click')
    expect(shape.value).toEqual({ name: 'Exit', points: [[0.2, 0.9], [0.8, 0.9]] })   // the name the person wrote stays
  })

  it('draws on a test photo shown from this computer only; a file that is not a photo is refused', async () => {
    const made = vi.fn(() => 'blob:photo-1')
    const dropped = vi.fn()
    const was = { create: URL.createObjectURL, revoke: URL.revokeObjectURL }
    URL.createObjectURL = made
    URL.revokeObjectURL = dropped
    mountEditor()
    const input = wrapper.get('input[type="file"]')
    Object.defineProperty(input.element, 'files', { value: [new File(['x'], 'a.gif', { type: 'image/gif' })], configurable: true })
    await input.trigger('change')
    expect(wrapper.text()).toContain('Choose a JPEG, PNG or WebP photo.')
    Object.defineProperty(input.element, 'files', { value: [new File(['x'], 'bay.jpg', { type: 'image/jpeg' })], configurable: true })
    await input.trigger('change')
    expect(made).toHaveBeenCalledTimes(1)
    expect(wrapper.get('.fse-board img').attributes('src')).toBe('blob:photo-1')
    expect(wrapper.get('#shape-camera option').text()).toBe('Your test photo')
    wrapper.unmount(); wrapper = null
    expect(dropped).toHaveBeenCalledWith('blob:photo-1')
    URL.createObjectURL = was.create
    URL.revokeObjectURL = was.revoke
  })

  it('a workflow of another workspace reads none of the active workspace\'s cameras (fail-closed)', async () => {
    mountEditor({ workspace: WS_OTHER })
    await flushPromises()
    expect(api.getWorkspaceCameras).not.toHaveBeenCalled()
    expect(wrapper.findAll('#shape-camera option').map((o) => o.text())).toEqual(['No picture'])
    expect(wrapper.text()).toContain('This workflow is in another workspace.')
  })

  it('its own workspace (the same as the active one) reads them', async () => {
    mountEditor({ workspace: { id: WS_PLANT, name: 'Plant' } })
    await flushPromises()
    expect(api.getWorkspaceCameras).toHaveBeenCalledTimes(1)
  })

  it('a viewer sees the shape but cannot change it', async () => {
    const shape = mountEditor({ value: { name: 'Desk', points: [[0.5, 0.5], [0.2, 0.2], [0.8, 0.2]], anchor: 'bottom' }, disabled: true })
    await click(10, 10)
    await handles()[0].trigger('keydown', { key: 'ArrowRight' })
    expect(shape.value.points).toEqual([[0.5, 0.5], [0.2, 0.2], [0.8, 0.2]])
    expect(handles()[0].attributes('disabled')).toBeDefined()
  })

  // ADM-1517: the Run panel gives its paused test frame to draw on; a camera still can still be chosen instead.
  it('draws on the frame the host gives, named as the paused test frame', async () => {
    const shape = mountEditor({ still: 'blob:paused' })
    await flushPromises()
    expect(wrapper.get('.fse-board img').attributes('src')).toBe('blob:paused')
    expect(wrapper.get('#shape-camera option').text()).toBe('The paused test frame')
    await click(100, 50)
    expect(shape.value.points).toEqual([[0.5, 0.5]])
  })
})
