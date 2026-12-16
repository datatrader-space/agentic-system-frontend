// ADM-1448 (plan §10.2): the shape rules the Workflow Builder's shape editor and the Training Data Zones tab share.
import { describe, expect, it } from 'vitest'
import {
  addPoint, arrowNudge, cleanPoints, convexQuad, frameStill, movePoint, nudgePoint, pointText, pointsLeft, removePoint, zonePoint,
  zoneProblems, zoneSvgPoints, ZONE_POINTS_MAX,
} from './frameShapes'

describe('shapes drawn on a frame, as fractions of it', () => {
  it('a click becomes a point of the frame, rounded to 4 places and kept inside it', () => {
    expect(zonePoint(50, 25, 200, 100)).toEqual([0.25, 0.25])
    expect(zonePoint(-5, 130, 200, 100)).toEqual([0, 1])
    expect(zonePoint(1, 1, 3, 3)).toEqual([0.3333, 0.3333])
    expect(zoneSvgPoints([[0.25, 0.5], [1, 0]])).toBe('250,500 1000,0')
  })

  it('adds points up to the shape\'s most: a line takes 2, a zone 50', () => {
    let line = []
    line = addPoint('line', line, [0.1, 0.2])
    line = addPoint('line', line, [0.9, 0.2])
    expect(addPoint('line', line, [0.5, 0.5])).toEqual([[0.1, 0.2], [0.9, 0.2]])
    expect(pointsLeft('line', line)).toBe(0)
    const full = Array.from({ length: ZONE_POINTS_MAX }, (_, i) => [i / 100, 0.5])
    expect(addPoint('zone', full, [0.9, 0.9])).toHaveLength(ZONE_POINTS_MAX)
    expect(pointsLeft('zone', [])).toBe(50)
    expect(addPoint('zone', [], ['x', 1])).toEqual([])
  })

  it('moves, nudges (kept inside the frame) and removes a point, and never changes the list it was given', () => {
    const pts = [[0.1, 0.1], [0.5, 0.5], [0.995, 0.2]]
    expect(movePoint(pts, 1, [2, -1])).toEqual([[0.1, 0.1], [1, 0], [0.995, 0.2]])
    expect(nudgePoint(pts, 2, 0.01, 0)).toEqual([[0.1, 0.1], [0.5, 0.5], [1, 0.2]])
    expect(nudgePoint(pts, 0, 0, -0.01)).toEqual([[0.1, 0.09], [0.5, 0.5], [0.995, 0.2]])
    expect(removePoint(pts, 0)).toEqual([[0.5, 0.5], [0.995, 0.2]])
    expect(pts).toEqual([[0.1, 0.1], [0.5, 0.5], [0.995, 0.2]])
    expect(cleanPoints([[0.2, 0.3], 'x', [1], null, [Number.NaN, 1]])).toEqual([[0.2, 0.3]])
  })

  it('the arrow keys move a point 1 % of the frame, ten times as far with Shift; other keys do nothing', () => {
    expect(arrowNudge('ArrowRight')).toEqual([0.01, 0])
    expect(arrowNudge('ArrowUp')).toEqual([0, -0.01])
    expect(arrowNudge('ArrowLeft', true)).toEqual([-0.1, 0])
    expect(arrowNudge('Enter')).toBeNull()
    expect(pointText([0.123, 0.4])).toBe('x 12 %, y 40 %')
  })

  it('says what is wrong before a shape is saved, as the server checks it', () => {
    expect(zoneProblems({ name: '', kind: 'zone', points: [] })).toEqual({ name: 'Name the shape.', points: 'Click at least three points on the picture.' })
    expect(zoneProblems({ name: 'Door', kind: 'line', points: [[0, 0]] }).points).toMatch(/two points/)
    expect(zoneProblems({ name: 'Desk', kind: 'zone', points: [[0, 0], [1, 0], [1, 1]] })).toEqual({})
    expect(zoneProblems({ name: 'x'.repeat(61), kind: 'line', points: [[0, 0], [1, 1]] }).name).toMatch(/60/)
  })

  it('a camera\'s still is used only from an https address or a path of this site', () => {
    expect(frameStill({ thumbnail: 'https://bucket.example/t.jpg?sig=1' })).toBe('https://bucket.example/t.jpg?sig=1')
    expect(frameStill({ thumbnail_url: '/media/t.jpg' })).toBe('/media/t.jpg')
    expect(frameStill({ thumbnail: 'http://evil.example/t.jpg' })).toBe('')
    expect(frameStill({ thumbnail: '//evil.example/t.jpg' })).toBe('')
    expect(frameStill({ thumbnail: 'javascript:alert(1)' })).toBe('')
  })
})

// Speed and direction's road area (ADM-1490): four corners, 1 and 2 across the road, 3 and 4 further along it.
describe('a road area', () => {
  const ROAD = [[0.1, 0.9], [0.9, 0.9], [0.6, 0.3], [0.4, 0.3]]

  it('takes exactly four corners', () => {
    expect(pointsLeft('road', [])).toBe(4)
    expect(pointsLeft('road', ROAD)).toBe(0)
    expect(addPoint('road', ROAD, [0.5, 0.5])).toEqual(ROAD)
    expect(zoneProblems({ name: 'Road', kind: 'road', points: ROAD })).toEqual({})
    expect(zoneProblems({ name: 'Road', kind: 'road', points: ROAD.slice(0, 3) }).points).toMatch(/four corners/)
  })

  it('refuses corners that do not go round it in order, as the server does (camera_core.convex_quad)', () => {
    const crossed = [ROAD[0], ROAD[2], ROAD[1], ROAD[3]]
    expect(convexQuad(ROAD)).toBe(true)
    expect(convexQuad([...ROAD].reverse())).toBe(true)          // either way round
    expect(convexQuad(crossed)).toBe(false)
    expect(convexQuad([[0, 0], [0.5, 0], [1, 0], [0.5, 1]])).toBe(false)   // three in a line
    expect(zoneProblems({ name: 'Road', kind: 'road', points: crossed }).points).toMatch(/in order/)
  })
})
