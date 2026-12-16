// @vitest-environment jsdom
// The workspace's editor context policy follows the ACTIVE workspace, fail closed: nothing is shared until that
// workspace's policy is read, and a workspace change drops the old policy at once and reads the new one.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { nextTick } from 'vue'
import { flushPromises } from '@vue/test-utils'

const ws = vi.hoisted(() => ({ id: 'ws-a' }))
const activeWorkspace = vi.hoisted(() => ({ current: null }))
vi.mock('@/services/activeWorkspace', () => ({ getActiveWorkspaceId: () => ws.id }))
vi.mock('@/composables/useWorkspace', async () => {
  const { ref: r } = await import('vue')
  activeWorkspace.current = r({ id: 'ws-a' })
  return { useWorkspace: () => ({ activeWorkspace: activeWorkspace.current }) }
})
// What the server answers depends on the workspace the request carries (api.js sends getActiveWorkspaceId()).
const api = vi.hoisted(() => ({ getEditorContextPolicy: vi.fn(), saveEditorContextPolicy: vi.fn() }))
vi.mock('@/services/inlineEditorApi', () => ({ default: api }))

import { useEditorContextPolicy, _resetEditorContextPolicy } from './useEditorContextPolicy'

const ALL = { active: true, selection: true, cursor: true, open_tabs: true, unsaved: true }
const POLICY = { 'ws-a': { ...ALL, unsaved: false }, 'ws-b': { ...ALL, cursor: false } }

beforeEach(() => {
  _resetEditorContextPolicy()
  api.getEditorContextPolicy.mockReset()
  api.getEditorContextPolicy.mockImplementation(async () => ({ data: { allowed: POLICY[ws.id], can_edit: false } }))
})

describe('the editor context policy and the active workspace', () => {
  it('shares nothing until the policy is read, then follows it', async () => {
    const { policy, load } = useEditorContextPolicy()
    expect(Object.values(policy.allowed).every((v) => v === false)).toBe(true)
    await load()
    expect(policy.allowed).toEqual(POLICY['ws-a'])
    expect(policy.workspaceId).toBe('ws-a')
  })

  it('a workspace switch drops the old policy at once and reads the new one with the new workspace', async () => {
    const { policy, load } = useEditorContextPolicy()
    await load()
    let resolveB
    api.getEditorContextPolicy.mockImplementationOnce(() => {
      expect(ws.id).toBe('ws-b')                          // the request carries the new X-Workspace-ID
      return new Promise((res) => { resolveB = () => res({ data: { allowed: POLICY['ws-b'], can_edit: true } }) })
    })
    ws.id = 'ws-b'
    activeWorkspace.current.value = { id: 'ws-b' }
    await nextTick()
    expect(policy.loaded).toBe(false)
    await flushPromises()                                 // the read is on its way (the API module loads lazily)
    expect(Object.values(policy.allowed).every((v) => v === false)).toBe(true)   // fail closed meanwhile
    resolveB()
    await flushPromises()
    expect(policy.allowed).toEqual(POLICY['ws-b'])
    expect(policy.canEdit).toBe(true)
    expect(policy.workspaceId).toBe('ws-b')
    ws.id = 'ws-a'
    activeWorkspace.current.value = { id: 'ws-a' }
    await flushPromises()
  })

  it("an answer for a workspace that is no longer active is not taken; a failed read shares nothing", async () => {
    const { policy, load } = useEditorContextPolicy()
    let late
    api.getEditorContextPolicy.mockImplementationOnce(() => new Promise((res) => { late = res }))
    const p = load({ force: true })
    await flushPromises()                                 // ws-a's read is out
    ws.id = 'ws-b'
    activeWorkspace.current.value = { id: 'ws-b' }
    await flushPromises()
    late({ data: { allowed: { ...ALL }, can_edit: true } })        // ws-a's answer arrives after the switch
    await p
    await flushPromises()
    expect(policy.allowed).toEqual(POLICY['ws-b'])
    api.getEditorContextPolicy.mockRejectedValueOnce({ response: { status: 403, data: { error: 'workspace_access_denied' } } })
    await load({ force: true })
    expect(Object.values(policy.allowed).every((v) => v === false)).toBe(true)
    expect(policy.error).toBe('workspace_access_denied')
    ws.id = 'ws-a'
    activeWorkspace.current.value = { id: 'ws-a' }
    await flushPromises()
  })
})
