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

  it('slides each tracked box between two analysed frames, while the frame shown stays the one on screen (owner 2026-12-16)', async () => {
    const timeline = fileTimeline()
    const between = vi.spyOn(timeline, 'between')
    const w = mount(AnnotatedPlayer, { props: { source: { kind: 'file', url: 'blob:clip' }, timeline, fps: 2 } })
    const video = w.find('video').element
    video.currentTime = 3.2
    await w.find('video').trigger('timeupdate')
    await settle()
    expect(between).toHaveBeenCalledWith(3.2)
    expect(between.mock.results.at(-1).value).toHaveLength(1)
    expect(w.emitted('frame').at(-1)[0].frame).toBe(6)
    w.unmount()
  })

  it('draws the workflow\'s zones and lines of the frame on screen under the boxes, and its own labels (owner 2026-12-16)', async () => {
    const timeline = fileTimeline()
    timeline.setObjectsOf((f) => (f.objects || []).map((o) => ({ ...o, drawn_label: `${o.class} 32 km/h` })))
    const shapesOf = vi.fn((f) => [{ kind: 'line', points: [[0, 0.5], [1, 0.5]], colour: '#dc2626', text: `Cars: in 0 / out ${f ? f.frame : '-'}` }])
    const w = mount(AnnotatedPlayer, { props: { source: { kind: 'file', url: 'blob:clip' }, timeline, fps: 2, shapesOf } })
    const video = w.find('video').element
    video.currentTime = 3.2
    await w.find('video').trigger('timeupdate')
    await settle()
    expect(shapesOf.mock.calls.at(-1)[0].frame).toBe(6)
    const texts = drawn.filter((c) => c[0] === 'fillText').map((c) => c[1])
    expect(texts.slice(-2)).toEqual(['Cars: in 0 / out 6', 'player 32 km/h'])
    // A picture a step made is shown instead (boxes off): no shapes either.
    drawn.length = 0
    await w.setProps({ boxes: false })
    await settle()
    expect(drawn.filter((c) => c[0] === 'fillText')).toEqual([])
    w.unmount()
  })

  it('has one row of controls: play, sound, time, the frame steps and "Frame N" (owner 2026-12-16, like Roboflow\'s)', async () => {
    const w = mount(AnnotatedPlayer, { props: { source: { kind: 'file', url: 'blob:clip' }, timeline: fileTimeline(), fps: 2 } })
    const video = w.find('video').element
    expect(video.muted).toBe(true)
    await w.get('[data-test="ap-mute"]').trigger('click')
    expect(video.muted).toBe(false)
    expect(w.get('[data-test="ap-mute"]').attributes('aria-label')).toBe('Turn the sound off')
    await w.get('.ap-stage').trigger('keydown', { key: 'm' })
    expect(video.muted).toBe(true)
    const row = w.get('.ap-row')
    expect(row.findAll('[data-test]').map((b) => b.attributes('data-test'))).toEqual(['ap-play', 'ap-mute', 'ap-back10', 'ap-back1', 'ap-frame', 'ap-fwd1', 'ap-fwd10'])
    expect(w.get('[data-test="ap-scrub"]').element.closest('.ap-row')).toBeNull()       // the timeline is its own line above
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

describe('AnnotatedPlayer, a file whose answers are still being made (live 2026-12-15)', () => {
  it('starts by itself only when its source says autoplay', async () => {
    const quiet = mount(AnnotatedPlayer, { props: { source: { kind: 'file', url: 'blob:clip' }, timeline: fileTimeline() } })
    await settle()
    expect(quiet.find('video').element.play).not.toHaveBeenCalled()
    quiet.unmount()
    const w = mount(AnnotatedPlayer, { props: { source: { kind: 'file', url: 'blob:clip', autoplay: true }, timeline: fileTimeline() } })
    await settle()
    expect(w.find('video').element.play).toHaveBeenCalled()
    w.unmount()
  })

  it('waits at its newest answer, says so, and plays on once enough more is answered', async () => {
    const timeline = new BoxTimeline({ keepSeconds: Infinity })
    for (let i = 0; i <= 4; i += 1) timeline.add({ type: 'frame', wall: i * 0.5, frame: i, objects: [] })   // answered to 2 s
    const w = mount(AnnotatedPlayer, { props: { source: { kind: 'file', url: 'blob:clip', autoplay: true }, timeline, waiting: true, revision: 1 } })
    await settle()
    const video = w.find('video').element
    video.pause.mockClear(); video.play.mockClear()
    video.currentTime = 2.6                                     // played past 2 s + 0.3 s
    await w.find('video').trigger('timeupdate')
    w.find('video').element.dispatchEvent(new Event('playing'))
    await settle()
    expect(video.pause).toHaveBeenCalled()
    expect(w.get('[data-test="ap-hold"]').text()).toContain('waits for its results')
    expect(w.get('[data-test="ap-play"]').attributes('aria-label')).toBe('Pause')
    // One more second answered: not yet (it waits for 2 s ahead of the picture).
    timeline.add({ type: 'frame', wall: 3.5, frame: 7, objects: [] })
    await w.setProps({ revision: 2 })
    expect(video.play).not.toHaveBeenCalled()
    timeline.add({ type: 'frame', wall: 4.8, frame: 9, objects: [] })
    await w.setProps({ revision: 3 })
    await settle()
    expect(video.play).toHaveBeenCalled()
    expect(w.find('[data-test="ap-hold"]').exists()).toBe(false)
    w.unmount()
  })

  it('plays on when the answers end, and never waits when it is not told to', async () => {
    const timeline = new BoxTimeline({ keepSeconds: Infinity })
    timeline.add({ type: 'frame', wall: 0, frame: 0, objects: [] })
    const w = mount(AnnotatedPlayer, { props: { source: { kind: 'file', url: 'blob:clip', autoplay: true }, timeline, waiting: true } })
    await settle()
    const video = w.find('video').element
    video.currentTime = 1
    w.find('video').element.dispatchEvent(new Event('playing'))
    await settle()
    expect(w.find('[data-test="ap-hold"]').exists()).toBe(true)
    video.play.mockClear()
    await w.setProps({ waiting: false })
    await settle()
    expect(video.play).toHaveBeenCalled()
    expect(w.find('[data-test="ap-hold"]').exists()).toBe(false)
    // Not waiting: it plays past its answers (an ended test with frames left unanswered).
    video.pause.mockClear()
    video.currentTime = 5
    w.find('video').element.dispatchEvent(new Event('playing'))
    await settle()
    expect(video.pause).not.toHaveBeenCalled()
    w.unmount()
  })

  it('the person pressing pause while it waits keeps it paused', async () => {
    const timeline = new BoxTimeline({ keepSeconds: Infinity })
    timeline.add({ type: 'frame', wall: 0, frame: 0, objects: [] })
    const w = mount(AnnotatedPlayer, { props: { source: { kind: 'file', url: 'blob:clip', autoplay: true }, timeline, waiting: true, revision: 1 } })
    await settle()
    const video = w.find('video').element
    video.currentTime = 1
    video.dispatchEvent(new Event('playing'))
    await settle()
    await w.get('[data-test="ap-play"]').trigger('click')
    expect(w.get('[data-test="ap-play"]').attributes('aria-label')).toBe('Play')
    video.play.mockClear()
    timeline.add({ type: 'frame', wall: 9, frame: 18, objects: [] })
    await w.setProps({ revision: 2 })
    expect(video.play).not.toHaveBeenCalled()
    w.unmount()
  })

  it('shows no answer (boxes, frame) for a moment further than 1.5 s from the newest one', async () => {
    const timeline = new BoxTimeline({ keepSeconds: Infinity })
    timeline.add({ type: 'frame', wall: 0, frame: 0, objects: [{ class: 'car', track: 1, score: 0.9, box: [0.1, 0.1, 0.3, 0.3] }] })
    const w = mount(AnnotatedPlayer, { props: { source: { kind: 'file', url: 'blob:clip' }, timeline } })
    const video = w.find('video').element
    video.currentTime = 1
    await w.find('video').trigger('timeupdate')
    await settle()
    expect(w.emitted('frame').at(-1)[0].frame).toBe(0)
    video.currentTime = 4
    drawn.length = 0
    await w.find('video').trigger('timeupdate')
    await settle()
    expect(w.emitted('frame').at(-1)[0]).toBe(null)
    expect(drawn.some((c) => c[0] === 'fillText' && String(c[1]).startsWith('car'))).toBe(false)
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
