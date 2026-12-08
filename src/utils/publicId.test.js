import { describe, it, expect } from 'vitest'
import { isPublicId, storedPublicId, samePublicId } from './publicId'

const U = '3f2b8c1e-9a4d-4e6f-8b2a-1c3d5e7f9a0b'

describe('publicId (ADM-1452)', () => {
  it('a UUID string is an id; a number or a numeric string is not', () => {
    expect(isPublicId(U)).toBe(true)
    expect(isPublicId(U.toUpperCase())).toBe(true)
    expect(isPublicId(42)).toBe(false)
    expect(isPublicId('42')).toBe(false)
    expect(isPublicId('')).toBe(false)
    expect(isPublicId(null)).toBe(false)
    expect(isPublicId(undefined)).toBe(false)
    expect(isPublicId(`${U}x`)).toBe(false)
  })

  it('a stored value that is not a UUID is dropped', () => {
    expect(storedPublicId(U)).toBe(U)
    expect(storedPublicId('17')).toBe(null)
    expect(storedPublicId(17)).toBe(null)
    expect(storedPublicId('null')).toBe(null)
  })

  it('compares ids as strings', () => {
    expect(samePublicId(U, U)).toBe(true)
    expect(samePublicId(U, '6a1e2b3c-4d5e-4f60-8a7b-9c0d1e2f3a4b')).toBe(false)
    expect(samePublicId(null, null)).toBe(false)
    expect(samePublicId('', '')).toBe(false)
  })
})
