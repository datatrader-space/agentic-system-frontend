// ADM-1448 Phase 4: the rules of the frame workflow's run panel (WfFrameTest.vue).
import { describe, expect, it } from 'vitest'
import {
  clockText, costText, draftListens, fileKind, frameSummary, lastFrame, mergeFrames, previewError, shownValue, stepRows,
  testActive, testStateText,
} from './frameTest'

describe('fileKind', () => {
  it('tells a photo from a video and says why it refuses', () => {
    expect(fileKind({ type: 'image/png', size: 10, name: 'a.png' })).toEqual({ kind: 'photo', problem: '' })
    expect(fileKind({ type: 'image/png', size: 3 * 1024 * 1024, name: 'a.png' }).problem).toMatch(/at most 2 MB/)
    expect(fileKind({ type: 'video/mp4', size: 10, name: 'a.mp4' }).kind).toBe('video')
    expect(fileKind({ type: '', size: 10, name: 'clip.MOV' }).kind).toBe('video')
    expect(fileKind({ type: 'video/x-msvideo', size: 10, name: 'a.avi' }).problem).toMatch(/MP4, WebM or MOV/)
    expect(fileKind({ type: 'video/mp4', size: 101 * 1024 * 1024, name: 'a.mp4' }).problem).toMatch(/100 MB/)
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
