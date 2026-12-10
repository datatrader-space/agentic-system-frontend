// ADM-1448: the computer's camera, shared by Training Data's Webcam source and the builder's run panel.
import { describe, expect, it, vi } from 'vitest'
import { cameraProblem, captureJpeg, stillSize, videoInputs, webcamConstraints } from './webcamDevices'

describe('webcamConstraints', () => {
  it('asks for the picked camera, or the browser\'s choice, with no sound', () => {
    expect(webcamConstraints('cam-2').video.deviceId).toEqual({ exact: 'cam-2' })
    expect(webcamConstraints().video.deviceId).toBeUndefined()
    expect(webcamConstraints('', { fps: 15 }).video.frameRate).toEqual({ ideal: 15 })
    expect(webcamConstraints().audio).toBe(false)
  })
})

describe('videoInputs', () => {
  it('lists the cameras, named once allowed', async () => {
    const devices = { enumerateDevices: async () => [{ kind: 'videoinput', deviceId: 'a', label: '' }, { kind: 'audioinput', deviceId: 'm' }, { kind: 'videoinput', deviceId: 'b', label: 'Desk' }] }
    expect(await videoInputs(devices)).toEqual([{ id: 'a', label: 'Camera 1' }, { id: 'b', label: 'Desk' }])
    expect(await videoInputs({ enumerateDevices: async () => { throw new Error('no') } })).toEqual([])
  })
})

describe('cameraProblem', () => {
  it('says why, naming the button to press again', () => {
    expect(cameraProblem({ name: 'NotAllowedError' }, 'Start webcam test')).toMatch(/not allowed.*Start webcam test again/)
    expect(cameraProblem({ name: 'NotReadableError' })).toMatch(/in use by another app/)
    expect(cameraProblem({ name: 'NotFoundError' })).toMatch(/Choose another one/)
    expect(cameraProblem(new Error('x'))).toMatch(/could not be opened/)
  })
})

describe('captureJpeg', () => {
  it('shrinks a still to the longer side, never enlarges', () => {
    expect(stillSize(1920, 1080, 1280)).toEqual({ width: 1280, height: 720 })
    expect(stillSize(640, 480, 1280)).toEqual({ width: 640, height: 480 })
    expect(stillSize(0, 0)).toBeNull()
    // The chosen picture size (ADM-1531): the short side at most `short`, the aspect kept, never enlarged.
    expect(stillSize(1920, 1080, 1920, 480)).toEqual({ width: 853, height: 480 })
    expect(stillSize(1080, 1920, 1920, 360)).toEqual({ width: 360, height: 640 })
    expect(stillSize(640, 360, 1920, 720)).toEqual({ width: 640, height: 360 })
  })
  it('encodes at a falling quality until it fits, and gives up with null', async () => {
    const sizes = []
    const canvas = { width: 0, height: 0, getContext: () => ({ drawImage: vi.fn() }), toBlob: (cb, _t, q) => { sizes.push(q); cb({ size: q > 0.6 ? 5000 : 900 }) } }
    const doc = { createElement: () => canvas }
    const blob = await captureJpeg({ videoWidth: 1280, videoHeight: 720 }, { maxBytes: 1000, doc })
    expect(blob.size).toBe(900)
    expect(sizes).toEqual([0.85, 0.7, 0.55])
    const never = { ...canvas, toBlob: (cb) => cb({ size: 99999 }) }
    expect(await captureJpeg({ videoWidth: 10, videoHeight: 10 }, { maxBytes: 1, doc: { createElement: () => never } })).toBeNull()
    expect(await captureJpeg({ videoWidth: 0, videoHeight: 0 }, { doc })).toBeNull()
  })
})
