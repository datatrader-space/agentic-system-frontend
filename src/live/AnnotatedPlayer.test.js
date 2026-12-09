// @vitest-environment jsdom
// The shared annotated player (src/live/AnnotatedPlayer.vue, ADM-1517): the boxes of the frame on the picture are drawn
// from the answers with no Draw step; a file's answers follow its currentTime; +-1 and +-10 step exactly one and ten
// analysed frames; "Frame N" and the emitted frame follow the picture; the keyboard plays, pauses and steps.
import { mount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AnnotatedPlayer from './AnnotatedPlayer.vue'
import { BoxTimeline } from './liveBoxes.js'

const drawn = []
function fakeContext(canvas) {
  return new Proxy({ canvas, measureText: () => ({ width: 20 }) }, {
    get(target, key) {
      if (key in target) return target[key]
      return (...args) => drawn.push([key, ...args])
    },
    set(target, key, value) { target[key] = value; return true },
  })
}

beforeEach(() => {
  drawn.length = 0
  HTMLCanvasElement.prototype.getContext = function getContext() { return fakeContext(this) }
  window.HTMLMediaElement.prototype.play = vi.fn(async function play() { this.dispatchEvent(new Event('playing')) })
  window.HTMLMediaElement.prototype.pause = vi.fn(function pause() { this.dispatchEvent(new Event('pause')) })
  window.HTMLMediaElement.prototype.load = vi.fn()
  window.requestAnimationFrame = (fn) => setTimeout(fn, 0)
  window.cancelAnimationFrame = (id) => clearTimeout(id)
})
afterEach(() => { vi.useRealTimers() })

function fileTimeline() {
  const t = new BoxTimeline({ keepSeconds: Infinity })
  for (let i = 0; i < 30; i += 1) {
    t.add({ type: 'frame', wall: i * 0.5, frame: i, objects: [{ class: i % 2 ? 'ball' : 'player', track: 1, score: 0.9, box: [0.1, 0.1, 0.3, 0.3] }] })
  }
  return t
}
async function settle() { await flushPromises(); await new Promise((r) => { setTimeout(r, 5) }); await flushPromises() }

describe('AnnotatedPlayer, a video file', () => {
  it('draws the boxes of the analysed frame at the video\'s time, and emits that frame', async () => {
    const timeline = fileTimeline()
    const w = mount(AnnotatedPlayer, { props: { source: { kind: 'file', url: 'blob:clip' }, timeline, fps: 2 } })
    const video = w.find('video').element
    video.currentTime = 3.2
    await w.find('video').trigger('timeupdate')
    await settle()
    expect(w.emitted('frame').at(-1)[0].frame).toBe(6)
    expect(w.find('[data-test="ap-frame"]').text()).toBe('Frame 7')
    expect(drawn.some((c) => c[0] === 'fillText' && c[1] === 'player #1 90%')).toBe(true)
    w.unmount()
  })

  it('steps exactly one and ten analysed frames, and back', async () => {
    const timeline = fileTimeline()
    const w = mount(AnnotatedPlayer, { props: { source: { kind: 'file', url: 'blob:clip' }, timeline, fps: 2 } })
    const video = w.find('video').element
    video.currentTime = 2                                       // frame 4
    await w.get('[data-test="ap-fwd1"]').trigger('click')
    expect(video.currentTime).toBeCloseTo(2.5, 5)
    await w.get('[data-test="ap-fwd10"]').trigger('click')
    expect(video.currentTime).toBeCloseTo(7.5, 5)
    await w.get('[data-test="ap-back1"]').trigger('click')
    expect(video.currentTime).toBeCloseTo(7, 5)
    await w.get('[data-test="ap-back10"]').trigger('click')
    expect(video.currentTime).toBeCloseTo(2, 5)
    w.unmount()
  })

  it('is keyboard operable: Space plays and pauses, arrows step, Shift steps ten, Home goes to the first answer', async () => {
    const timeline = fileTimeline()
    const w = mount(AnnotatedPlayer, { props: { source: { kind: 'file', url: 'blob:clip' }, timeline, fps: 2 } })
    const stage = w.get('.ap-stage')
    const video = w.find('video').element
    await stage.trigger('keydown', { key: ' ' })
    expect(video.play).toHaveBeenCalled()
    await flushPromises()
    expect(w.get('[data-test="ap-play"]').attributes('aria-label')).toBe('Pause')
    await stage.trigger('keydown', { key: 'ArrowRight' })
    expect(video.pause).toHaveBeenCalled()
    expect(video.currentTime).toBeCloseTo(0.5, 5)
    await stage.trigger('keydown', { key: 'ArrowRight', shiftKey: true })
    expect(video.currentTime).toBeCloseTo(5.5, 5)
    await stage.trigger('keydown', { key: 'Home' })
    expect(video.currentTime).toBe(0)
    expect(stage.attributes('tabindex')).toBe('0')
    w.unmount()
  })

  it('moves by the rate when nothing is answered yet', async () => {
    const w = mount(AnnotatedPlayer, { props: { source: { kind: 'file', url: 'blob:clip' }, timeline: new BoxTimeline({ keepSeconds: Infinity }), fps: 5 } })
    const video = w.find('video').element
    await w.get('[data-test="ap-fwd1"]').trigger('click')
    expect(video.currentTime).toBeCloseTo(0.2, 5)
    expect(w.find('[data-test="ap-frame"]').text()).toBe('Frame 2')
    w.unmount()
  })

  it('draws nothing when the boxes are off, and the chosen step\'s objects when the timeline picks them', async () => {
    const timeline = fileTimeline()
    timeline.setObjectsOf(() => [{ class: 'goal', box: [0, 0, 0.5, 0.5] }])
    const w = mount(AnnotatedPlayer, { props: { source: { kind: 'file', url: 'blob:clip' }, timeline, fps: 2 } })
    await w.find('video').trigger('timeupdate')
    await settle()
    expect(drawn.some((c) => c[0] === 'fillText' && c[1] === 'goal')).toBe(true)
    drawn.length = 0
    await w.setProps({ boxes: false })
    await settle()
    expect(drawn.some((c) => c[0] === 'strokeRect')).toBe(false)
    w.unmount()
  })
})

describe('AnnotatedPlayer, a photo and the webcam', () => {
  it('draws the newest answer on a photo, with no frame controls', async () => {
    const timeline = new BoxTimeline({ keepSeconds: Infinity })
    timeline.add({ type: 'frame', wall: 0, frame: 0, objects: [{ class: 'cup', box: [0.2, 0.2, 0.4, 0.4] }] })
    const w = mount(AnnotatedPlayer, { props: { source: { kind: 'photo', url: 'blob:photo' }, timeline, revision: 1 } })
    await settle()
    expect(w.find('img').attributes('src')).toBe('blob:photo')
    expect(w.find('.ap-bar').exists()).toBe(false)
    expect(w.emitted('frame').at(-1)[0].frame).toBe(0)
    expect(drawn.some((c) => c[0] === 'fillText' && c[1] === 'cup')).toBe(true)
    w.unmount()
  })

  it('plays the webcam stream and matches answers by the moment they were sent', async () => {
    const stream = { id: 'cam' }
    const timeline = new BoxTimeline()
    const sentAt = Date.now() / 1000
    timeline.add({ type: 'frame', wall: sentAt, frame: 0, objects: [{ class: 'hand', box: [0.1, 0.1, 0.2, 0.2] }] })
    const w = mount(AnnotatedPlayer, { props: { source: { kind: 'webcam', stream }, timeline } })
    await settle()
    expect(w.find('video').element.srcObject).toBe(stream)
    expect(w.find('[data-test="ap-back1"]').exists()).toBe(false)   // a live picture is not stepped
    expect(w.emitted('frame').at(-1)[0].frame).toBe(0)
    w.unmount()
  })
})
