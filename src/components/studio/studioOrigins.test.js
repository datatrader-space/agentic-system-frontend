// @vitest-environment jsdom
import { beforeEach, it, expect, vi } from 'vitest'
import { rememberStudioOrigin, studioOrigin } from '../../services/studioOrigins'
import { studioFeatures } from '../../services/studioFeatures'
// Conversations and attachments are named by UUID (ADM-1452).
const C42 = '4f2a6c1e-0b3d-4e5f-8a7b-9c0d1e2f3a42'
const A43 = '4f2a6c1e-0b3d-4e5f-8a7b-9c0d1e2f3a43'
const A44 = '4f2a6c1e-0b3d-4e5f-8a7b-9c0d1e2f3a44'
const R1 = '4f2a6c1e-0b3d-4e5f-8a7b-9c0d1e2f3a01'
beforeEach(() => localStorage.clear())
it('keeps page origins scoped to the person and rejects unknown or unavailable target pages', () => {
  rememberStudioOrigin('one','conversation',C42,'image')
  expect(studioOrigin('one','conversation',C42).id).toBe('image')
  expect(studioOrigin('two','conversation',C42)).toBeNull()
  rememberStudioOrigin('one','attachment',A43,'https://external.invalid')
  expect(studioOrigin('one','attachment',A43)).toBeNull()
  // A page the server reports as not available yet is never offered as an origin.
  const before = studioFeatures.value
  studioFeatures.value = before.map(f => f.id === 'motion' ? { ...f, status: 'soon' } : f)
  rememberStudioOrigin('one','attachment',A44,'motion')
  expect(studioOrigin('one','attachment',A44)).toBeNull()
  studioFeatures.value = before
  expect(studioOrigin('one','attachment',A44).id).toBe('motion')
})
it('stores only the opaque ID and feature ID, and tolerates blocked storage', () => {
  rememberStudioOrigin('one','attachment',R1,'enhance')
  expect(JSON.parse(localStorage.getItem('aadml.studio.origins.one'))).toEqual({[`attachment:${R1}`]:'enhance'})
  const blocked = vi.spyOn(Storage.prototype,'getItem').mockImplementation(() => { throw new Error('blocked') })
  expect(studioOrigin('one','attachment',R1)).toBeNull()
  blocked.mockRestore()
})
it('drops an entry kept from before ADM-1452, whose id is a number', () => {
  localStorage.setItem('aadml.studio.origins.one', JSON.stringify({ 'conversation:42': 'image', [`conversation:${C42}`]: 'image' }))
  expect(studioOrigin('one','conversation','42')).toBeNull()
  expect(studioOrigin('one','conversation',C42).id).toBe('image')
})
