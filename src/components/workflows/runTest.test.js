// ADM-1448 Phase 4, ADM-1517: the rules of the frame workflow's Run panel (WfRunPanel.vue, runTest.js).
import { describe, expect, it } from 'vitest'
import {
  frameStepStates,
  clockText, costText, draftListens, fileKind, frameSummary, lastFrame, mergeFrames, previewError, shownValue, stepRows,
  testActive, testStateText, answeredRate, liveRateText,
  LIVE_DEFAULT_RATE, LIVE_RATES, SOURCES, defaultShownStep, detectionObjects, endedText, findLikeSteps, frameFileName, frameJson,
  hourlyText, hourlyUsd, isLiveSource, lineSteps, pictureSteps, stepObjects, stepPicture, testSocketPath, timeLeftText, timelineFrame, zoneSteps,
} from './runTest'

describe('fileKind', () => {
  it('tells a photo from a video and says why it refuses', () => {
    expect(fileKind({ type: 'image/png', size: 10, name: 'a.png' })).toEqual({ kind: 'photo', problem: '' })
    expect(fileKind({ type: 'image/png', size: 3 * 1024 * 1024, name: 'a.png' }).problem).toMatch(/at most 2 MB/)
    expect(fileKind({ type: 'video/mp4', size: 10, name: 'a.mp4' }).kind).toBe('video')
    expect(fileKind({ type: '', size: 10, name: 'clip.MOV' }).kind).toBe('video')
    expect(fileKind({ type: 'video/x-msvideo', size: 10, name: 'a.avi' }).problem).toMatch(/MP4, WebM or MOV/)
    expect(fileKind({ type: 'video/mp4', size: 101 * 1024 * 1024, name: 'a.mp4' }).kind).toBe('video')
    expect(fileKind({ type: 'video/mp4', size: 20 * 1024 ** 3 + 1, name: 'a.mp4' }).problem).toMatch(/20 GB/)
    expect(fileKind({ type: 'application/pdf', size: 1, name: 'a.pdf' }).problem).toMatch(/JPEG, PNG or WebP/)
    expect(fileKind(null).problem).toBe('Choose a photo or a video.')
  })
})

it('a draft listens only with a Sounds heard step that is on', () => {
  expect(draftListens([{ type: 'vision.sounds', data: {} }])).toBe(true)
  expect(draftListens([{ type: 'vision.sounds', data: { disabled: true } }])).toBe(false)
  expect(draftListens([{ type: 'vision.model', data: {} }])).toBe(false)
})

describe('frames', () => {
  it('are kept by frame number, a newer copy replacing the older, none dropped', () => {
    const merged = mergeFrames([{ frame: 0, a: 1 }, { frame: 2, a: 1 }], [{ frame: 1 }, { frame: 2, a: 2 }])
    expect(merged.map((f) => f.frame)).toEqual([0, 1, 2])
    expect(merged[2].a).toBe(2)
    expect(lastFrame(merged)).toBe(2)
    expect(lastFrame([])).toBeNull()
  })
  it('a test runs while queued or running', () => {
    expect(testActive({ state: 'running' })).toBe(true)
    expect(testActive({ state: 'done' })).toBe(false)
    expect(testStateText({ state: 'running', frames: 3 })).toBe('Testing: 3 frames so far…')
    expect(testStateText({ state: 'failed', error: 'no camera' })).toBe('The test failed: no camera')
  })
})

describe('previewError', () => {
  const titleOf = (id) => ({ find: 'Find objects' }[id] || id)
  it('names the step a draft cannot run on frames (409)', () => {
    const e = { response: { status: 409, data: { error: 'Send email cannot run on a frame.', code: 'frame.step', step: 'find' } } }
    expect(previewError(e, titleOf)).toMatchObject({ text: 'Find objects: Send email cannot run on a frame.', step: 'find', status: 409 })
  })
  it('keeps the server\'s words, and says it plainly when there are none', () => {
    expect(previewError({ response: { status: 400, data: { error: 'The input min is a number.', field: 'inputs' } } })).toMatchObject({ text: 'The input min is a number.', field: 'inputs' })
    expect(previewError({ response: { status: 402, data: {} } }).text).toMatch(/balance/)
    expect(previewError({ response: { status: 429, data: {} } }).text).toMatch(/Too many/)
    expect(previewError({ message: 'Network Error' }).text).toBe('Network Error')
  })
})

describe('what a frame shows', () => {
  const frame = {
    frame: 4, t: 2, error: '', step: '',
    objects: [{ class: 'person' }, { class: 'person' }, { class: 'car' }],
    steps: {
      out: { picture: { kind: 'image', width: 640, height: 360, picture: 'data:image/jpeg;base64,AA' }, values: { count: 2 } },
      find: { count: 3, detections: { items: [] }, ok: true, note: '' },
    },
  }
  const nodes = [{ id: 'frame' }, { id: 'find' }, { id: 'out' }]
  it('lists every step in the canvas order with each value by kind', () => {
    const rows = stepRows(frame, nodes, (id) => id.toUpperCase())
    expect(rows.map((r) => r.title)).toEqual(['FIND', 'OUT'])
    const find = rows[0].values
    expect(find.find((v) => v.key === 'count')).toMatchObject({ kind: 'number', text: '3' })
    expect(find.find((v) => v.key === 'detections')).toMatchObject({ kind: 'json', summary: '1 field' })
    expect(find.find((v) => v.key === 'ok')).toMatchObject({ kind: 'text', text: 'yes' })
    expect(find.find((v) => v.key === 'note')).toMatchObject({ kind: 'empty' })
    expect(rows[1].values[0]).toMatchObject({ kind: 'picture', picture: 'data:image/jpeg;base64,AA', width: 640 })
  })
  it('marks the step that failed, even when it gave no output', () => {
    const rows = stepRows({ frame: 1, error: 'model is down', step: 'find', steps: {} }, nodes)
    expect(rows).toEqual([{ id: 'find', title: 'find', failed: true, values: [] }])
    expect(frameSummary({ error: 'model is down', step: 'find' }, () => 'Find objects')).toBe('Find objects failed: model is down')
  })
  it('says what was found', () => {
    expect(frameSummary(frame)).toBe('2 person, 1 car')
    expect(frameSummary({ objects: [] })).toBe('Nothing found.')
    // The summary follows the step chosen in "Show results of", not always the workflow's output (live check 2026-12-09).
    const photo = { objects: [], steps: { find: { detections: [{ class: 'person' }, { class: 'person' }] } } }
    expect(frameSummary(photo, undefined, (f) => f.steps.find.detections)).toBe('2 person')
    expect(frameSummary(photo)).toBe('Nothing found.')
  })
  it('says a picture no longer kept, numbers rounded, times and money plainly', () => {
    expect(shownValue('p', { kind: 'image', picture: null }).text).toBe('The picture is no longer kept.')
    expect(shownValue('x', 0.123456).text).toBe('0.123')
    expect(clockText(7.5)).toBe('0:07.5')
    expect(clockText(65)).toBe('1:05')
    expect(costText(0.0123)).toBe('$0.0123')
    expect(costText('x')).toBe('$0.00')
  })
})

// ── ADM-1517: the Run panel's rules ──

describe('the Run panel (ADM-1517)', () => {
  it('reads four sources; a camera and the webcam run live at 2, 5, 10, 15 or 30 a second, 5 first', () => {
    expect(SOURCES.map((s) => s.id)).toEqual(['photo', 'video', 'webcam', 'camera'])
    expect(LIVE_RATES).toEqual([2, 5, 10, 15, 30])
    expect(LIVE_DEFAULT_RATE).toBe(5)
    expect(isLiveSource('camera') && isLiveSource('webcam') && !isLiveSource('video')).toBe(true)
  })

  it('places each frame on the clock its picture plays', () => {
    expect(timelineFrame({ frame: 4, t: 2.5, wall: null }, 'video')).toMatchObject({ type: 'frame', wall: 2.5, frame: 4 })
    expect(timelineFrame({ frame: 4, t: 9, wall: 1765280000.1, sent: 1765280000.3 }, 'camera')).toMatchObject({ wall: 1765280000.1, sent: 1765280000.3 })
    const cam = timelineFrame({ frame: 4, sent_at: 1765280000123, sent: 1765280001 }, 'webcam')
    expect(cam.wall).toBeCloseTo(1765280000.123, 3)
    expect('sent' in cam).toBe(false)                                    // the browser's own clock: no server clock
    expect(timelineFrame({ frame: 0 }, 'photo').wall).toBe(0)
    expect(timelineFrame({ frame: 1, wall: null }, 'camera')).toBeNull()
  })

  it('shows the last step that finds or tracks by default, and lists the steps pause and draw fills', () => {
    const nodes = [
      { id: 'a', type: 'vision.model', data: {} }, { id: 'b', type: 'vision.track', data: {} }, { id: 'c', type: 'vision.track', data: { disabled: true } },
      { id: 'z', type: 'vision.zone', data: {} }, { id: 't', type: 'vision.time_in_zone', data: {} }, { id: 'l', type: 'vision.line_counter', data: {} },
      { id: 'f', type: 'vision.find_like', data: {} }, { id: 'p', type: 'vision.blur', data: {} },
    ]
    expect(defaultShownStep(nodes)).toBe('f')
    expect(defaultShownStep([{ id: 'x', type: 'logic.condition' }])).toBe('')
    // A zone step is chosen by the person, never by default (it keeps only the objects inside its zone).
    expect(defaultShownStep([{ id: 'a', type: 'vision.model', data: {} }, { id: 'z', type: 'vision.zone', data: {} }])).toBe('a')
    // Owner 2026-12-16: the objects the Draw labels step labels (the Speed step's, with their speed) come first.
    const traffic = [
      { id: 'find', type: 'vision.model', data: {} }, { id: 'speed', type: 'vision.speed', data: {} },
      { id: 'steady', type: 'vision.stabilize', data: {} },
      { id: 'labels', type: 'vision.draw_labels', data: { text: '{{class}} {{speed}}', detections: '{{nodes.speed.output.detections}}' } },
    ]
    expect(defaultShownStep(traffic)).toBe('speed')
    expect(defaultShownStep(traffic.slice(0, 3))).toBe('steady')
    expect(zoneSteps(nodes).map((n) => n.id)).toEqual(['z', 't'])
    expect(lineSteps(nodes).map((n) => n.id)).toEqual(['l'])
    expect(findLikeSteps(nodes).map((n) => n.id)).toEqual(['f'])
    expect(pictureSteps(nodes).map((n) => n.id)).toEqual(['p'])
  })

  it('draws a step\'s detections in fractions of the frame, and the Outputs objects by default', () => {
    const det = { kind: 'detections', size: [200, 100], items: [{ class: 'p', box: [20, 10, 100, 50], track: 2, keypoints: [[100, 50, 0.9]] }] }
    expect(detectionObjects(det)).toEqual([{ class: 'p', box: [0.1, 0.1, 0.5, 0.5], track: 2, keypoints: [[0.5, 0.5, 0.9]] }])
    const frame = { objects: [{ class: 'out' }], steps: { a: { detections: det }, b: det, c: { count: 3 } } }
    expect(stepObjects(frame, '')).toEqual([{ class: 'out' }])
    expect(stepObjects(frame, 'a')[0].box).toEqual([0.1, 0.1, 0.5, 0.5])
    expect(stepObjects(frame, 'b')).toHaveLength(1)
    expect(stepObjects(frame, 'c')).toEqual([])
    expect(stepObjects(null, 'a')).toEqual([])
  })

  it('finds the picture a step made on a frame', () => {
    const frame = { steps: { blur: { image: { kind: 'image', width: 4, height: 3, picture: '/api/x.jpg' } }, gone: { image: { kind: 'image', picture: null } } } }
    expect(stepPicture(frame, 'blur')).toEqual({ picture: '/api/x.jpg', width: 4, height: 3 })
    expect(stepPicture(frame, 'gone')).toBeNull()
    expect(stepPicture(frame, '')).toBeNull()
  })

  it('prices an hour from the server\'s live rates, else the frame price', () => {
    const cost = { floor_usd: 0.0001, live_rates: [{ fps: 5, hour_usd: 1.8 }] }
    expect(hourlyUsd(cost, 5)).toBe(1.8)
    expect(hourlyUsd(cost, 2)).toBeCloseTo(0.72, 6)
    expect(hourlyText(cost, 5)).toBe('at least $1.80 an hour')
    expect(hourlyText(null, 5)).toBe('')
  })

  it('says why a test ended and how long a live one has left', () => {
    expect(endedText({ state: 'done', ended_because: 'cap' })).toMatch(/time limit/)
    // ADM-1556: a whole-video analysis that reached its last frame says so, never "time limit" (live 2026-12-15).
    expect(endedText({ state: 'done', ended_because: 'cap', whole: true })).toBe('The whole video was analysed.')
    // The server's reason code is never shown: "Done: 420 frames (cap)." was on the page live 2026-12-15.
    expect(testStateText({ state: 'done', frames: 420, ended_because: 'cap' })).toBe('Done: 420 frames.')
    expect(endedText({ state: 'cancelled', ended_because: 'balance' })).toMatch(/balance/)
    expect(endedText({ state: 'failed', error: 'boom' })).toBe('The test failed: boom')
    expect(timeLeftText('2026-12-09T10:10:00Z', Date.parse('2026-12-09T10:00:30Z'))).toBe('9:30 left')
    expect(timeLeftText('', 0)).toBe('')
  })

  it('writes the frame JSON and its file name, and builds only a test\'s socket path', () => {
    expect(frameJson({ type: 'frame', frame: 1, p: 'data:image/jpeg;base64,QUJD' })).not.toContain('"type"')
    expect(frameFileName({ frame: 9 }, 'My Soccer!')).toBe('my-soccer-frame-10.json')
    const g = '11111111-2222-4333-8444-555555555555'
    expect(testSocketPath(g, 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee')).toBe(`/ws/workflow-graphs/${g}/tests/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee/`)
    expect(testSocketPath(g, 'x/../y')).toBe('')
  })
})

describe('the real rate of a live test (ADM-1517)', () => {
  it('is measured over the last answers, and only once there are two a second apart', () => {
    expect(answeredRate([], 10000)).toBeNull()
    expect(answeredRate([9000], 10000)).toBeNull()
    expect(answeredRate([9600, 9800], 10000)).toBeNull()                 // under a second: no rate yet
    expect(answeredRate([6000, 7000, 8000, 9000, 10000], 10000)).toBe(1)
    expect(answeredRate([6000, 8000, 10000], 10000)).toBe(0.5)
    expect(answeredRate([1000, 20000, 25000], 25000)).toBe(0.2)          // older than 15 s left out
    expect(answeredRate([10000, 16000], 20000)).toBeCloseTo(0.1)         // a slow model still has a rate
  })
  it('says the rate, and when it is below the chosen one, by how much and why', () => {
    expect(liveRateText(null, 5)).toBe('')
    expect(liveRateText(4.8, 5)).toBe('4.8 frames a second answered')
    expect(liveRateText(1, 2)).toBe('1 of 2 frames a second answered: as fast as the model and the connection allow')
    expect(liveRateText(0.45, 5)).toBe('0.5 of 5 frames a second answered: as fast as the model and the connection allow')
  })
})

// ADM-1517 (owner 2026-12-11): the canvas lights each step by the frame on screen.
describe('frameStepStates', () => {
  it('marks answered steps succeeded and, on a frame that went through, the others skipped', () => {
    expect(frameStepStates({ steps: { a: {}, b: { n: 1 } } }, ['a', 'b', 'c'])).toEqual({
      a: { status: 'succeeded' }, b: { status: 'succeeded' }, c: { status: 'skipped' } })
  })
  it('marks the failed step with its error and leaves the steps it never reached unmarked', () => {
    expect(frameStepStates({ steps: { a: {} }, step: 'b', error: 'offline' }, ['a', 'b', 'c'])).toEqual({
      a: { status: 'succeeded' }, b: { status: 'failed', error: 'offline' } })
  })
  it('gives no states without a frame', () => {
    expect(frameStepStates(null, ['a'])).toEqual({})
  })
})
