// What a workflow's models look at (ADM-1531): the shared rules of the rate and the picture size, greyed above what the
// camera or the video sends, with the same slack as the server (backend streaming.fits_camera).
import { describe, expect, it } from 'vitest'
import {
  FRAME_SIZES, LIVE_RATES, VIDEO_RATES, rateAllowed, rateWhyNot, ratesOf, settleRate, settleSize, sizeAllowed, sizeWhyNot, sizesOf,
} from './streamChoices.js'

describe('streamChoices', () => {
  it('falls back to the server\'s lists', () => {
    expect(VIDEO_RATES).toEqual([1, 2, 5, 10, 15, 30])
    expect(LIVE_RATES).toEqual([2, 5, 10, 15, 30])
    expect(FRAME_SIZES.map((s) => s.value)).toEqual(['360p', '480p', '720p', '1080p'])
    expect(ratesOf(undefined, LIVE_RATES)).toEqual(LIVE_RATES)
    expect(ratesOf([2, 5])).toEqual([2, 5])
    expect(sizesOf([])).toEqual(FRAME_SIZES)
  })

  it('greys nothing while what the camera sends is not measured', () => {
    for (const sends of [null, {}, { short: null, fps: null }]) {
      expect(rateAllowed(30, sends)).toBe(true)
      expect(sizeAllowed('1080p', sends)).toBe(true)
      expect(rateWhyNot(30, sends)).toBe('')
    }
  })

  it('allows the camera\'s own rate and size with the server\'s slack, and says why above it', () => {
    expect(rateAllowed(30, { fps: 29.97 })).toBe(true)
    expect(rateAllowed(30, { fps: 25 })).toBe(false)
    expect(rateWhyNot(30, { fps: 25 })).toBe('This camera sends 25 frames a second')
    expect(sizeAllowed('1080p', { short: 1078 })).toBe(true)
    expect(sizeAllowed('1080p', { short: 720 })).toBe(false)
    expect(sizeWhyNot('1080p', { short: 720 })).toBe('This camera sends 720p')
    expect(sizeWhyNot(FRAME_SIZES[2], { short: 480 }, 'This video')).toBe('This video is 480p')
  })

  it('moves a greyed choice to the largest allowed not above the default, else the largest allowed', () => {
    expect(settleRate(30, LIVE_RATES, { fps: 12 }, 5)).toBe(5)
    expect(settleRate(10, LIVE_RATES, { fps: 12 }, 5)).toBe(10)
    expect(settleRate(5, LIVE_RATES, { fps: 3 }, 5)).toBe(2)
    expect(settleRate(1, [2, 5], { fps: 30 }, 5)).toBe(5)
    expect(settleSize('1080p', FRAME_SIZES, { short: 720 })).toBe('720p')
    expect(settleSize('720p', FRAME_SIZES, { short: 480 })).toBe('480p')
    expect(settleSize('1080p', FRAME_SIZES, { short: 1080 })).toBe('1080p')
    expect(settleSize('360p', FRAME_SIZES, { short: 200 })).toBe('360p')     // none fits: kept, the server says why
  })
})
