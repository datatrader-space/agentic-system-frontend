// @vitest-environment jsdom
// The active workspace kept in this browser is named by its UUID (ADM-1452). One kept from before, with a number for
// its id, names nothing now: it is dropped on load, never sent as X-Workspace-ID.
import { describe, it, expect, beforeEach, vi } from 'vitest'

vi.mock('../services/api', () => ({ clearApiCache: vi.fn(), default: {} }))
vi.mock('../services/tenancyApi', () => ({ default: { getMyOrgs: vi.fn() } }))

const WS = '00000000-0000-4000-8000-000000000007'
const ORG = '00000000-0000-4000-8000-000000000003'

async function load() {
  vi.resetModules()
  const { useWorkspace } = await import('./useWorkspace')
  const { getActiveWorkspaceId: activeWorkspaceId } = await import('../services/activeWorkspace')
  return { ws: useWorkspace(), activeWorkspaceId }
}

describe('useWorkspace: the stored active workspace (ADM-1452)', () => {
  beforeEach(() => localStorage.clear())

  it('keeps a stored workspace named by its UUID', async () => {
    localStorage.setItem('activeWorkspace', JSON.stringify({ id: WS, name: 'Team' }))
    localStorage.setItem('activeOrg', JSON.stringify({ id: ORG, name: 'Acme' }))
    localStorage.setItem('activeWorkspaceId', WS)
    const { ws, activeWorkspaceId } = await load()
    expect(ws.activeWorkspace.value).toEqual({ id: WS, name: 'Team' })
    expect(ws.activeOrg.value).toEqual({ id: ORG, name: 'Acme' })
    expect(activeWorkspaceId()).toBe(WS)
  })

  it('drops a stored workspace whose id is a number, and never sends it', async () => {
    localStorage.setItem('activeWorkspace', JSON.stringify({ id: 7, name: 'Team' }))
    localStorage.setItem('activeOrg', JSON.stringify({ id: 3, name: 'Acme' }))
    localStorage.setItem('activeWorkspaceId', '7')
    const { ws, activeWorkspaceId } = await load()
    expect(ws.activeWorkspace.value).toBeNull()
    expect(ws.activeOrg.value).toBeNull()
    expect(activeWorkspaceId()).toBe('')
    expect(localStorage.getItem('activeWorkspace')).toBeNull()
    expect(localStorage.getItem('activeOrg')).toBeNull()
    expect(localStorage.getItem('activeWorkspaceId')).toBeNull()
  })

  it('activeWorkspaceId reads a stored number as no workspace', async () => {
    localStorage.setItem('activeWorkspaceId', '12')
    const { getActiveWorkspaceId: activeWorkspaceId } = await import('../services/activeWorkspace')
    expect(activeWorkspaceId()).toBe('')
  })

  it('switchWorkspace stores the UUID as it is', async () => {
    const { ws, activeWorkspaceId } = await load()
    ws.switchWorkspace({ id: WS, name: 'Team' }, { id: ORG, name: 'Acme' })
    expect(localStorage.getItem('activeWorkspaceId')).toBe(WS)
    expect(activeWorkspaceId()).toBe(WS)
  })
})
