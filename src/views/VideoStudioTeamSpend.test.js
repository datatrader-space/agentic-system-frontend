// @vitest-environment jsdom
// Team spend (ADM-1248): what each member spent this month and their limit; an admin sets a limit or pauses a member,
// everyone else only reads what the server returned.
import { mount, flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../services/api', () => ({ default: { get: vi.fn(), put: vi.fn() }, clearApiCache: vi.fn() }))
import api from '../services/api'
import VideoStudioTeamSpend from './VideoStudioTeamSpend.vue'
import { useWorkspace, _nav } from '../composables/useWorkspace'
import { ref } from 'vue'
const WS_ACME = '00000000-0000-4000-8000-000000000007'
const WS_TESTS = '00000000-0000-4000-8000-000000000004'
const ORG_ACME = '00000000-0000-4000-8000-000000000001'
const ORG_TESTS = '00000000-0000-4000-8000-000000000002'
const BEN = '00000000-0000-4000-8001-000000000002'
const CY = '00000000-0000-4000-8001-000000000003'

const rows = (canManage) => ({ workspace: { id: WS_ACME, name: 'Acme film' }, month: '2026-11', can_manage: canManage, members: [
  { user: { id: BEN, name: 'Ben', email: 'ben@acme.com' }, role: 'member', spent_usd: '4.50', held_usd: '1.00', monthly_limit_usd: '10.00', paused: false },
  { user: { id: CY, name: 'Cy', email: 'cy@acme.com' }, role: 'member', spent_usd: '0', held_usd: '0', monthly_limit_usd: null, paused: false },
] })
function route(canManage) {
  return () => Promise.resolve({ data: rows(canManage) })
}

describe('VideoStudioTeamSpend', () => {
  // The Studio menu's workspace is Acme film: the page works in it.
  beforeEach(async () => { vi.clearAllMocks(); localStorage.clear(); vi.spyOn(_nav, 'reload').mockImplementation(() => {}); await useWorkspace().switchWorkspace({ id: WS_ACME, name: 'Acme film', slug: 'acme-film' }, { id: ORG_ACME, name: 'Acme', slug: 'acme' }) })

  it('lets an admin set a limit and pause a member', async () => {
    api.get.mockImplementation(route(true))
    api.put.mockResolvedValue({ data: { user: { id: CY, name: 'Cy', email: 'cy@acme.com' }, role: 'member', spent_usd: '0', held_usd: '0', monthly_limit_usd: '25.00', paused: true } })
    const w = mount(VideoStudioTeamSpend); await flushPromises()
    expect(api.get).toHaveBeenCalledWith(`/billing/workspaces/${WS_ACME}/member-spend/`)
    expect(w.text()).toContain('$4.50')
    const cy = w.findAll('[data-test="vts-row"]')[1]
    expect(cy.get('[data-test="vts-save"]').attributes('disabled')).toBeDefined()
    await cy.get('[data-test="vts-limit"]').setValue('25')
    await cy.get('[data-test="vts-paused"]').setValue(true)
    await cy.get('[data-test="vts-save"]').trigger('click'); await flushPromises()
    expect(api.put).toHaveBeenCalledWith(`/billing/workspaces/${WS_ACME}/member-spend/${CY}/`, { monthly_limit_usd: '25.00', paused: true })
    expect(w.text()).toContain('Saved for Cy.')
  })

  it('refuses an amount that is not money', async () => {
    api.get.mockImplementation(route(true))
    const w = mount(VideoStudioTeamSpend); await flushPromises()
    const ben = w.findAll('[data-test="vts-row"]')[0]
    await ben.get('[data-test="vts-limit"]').setValue('ten')
    expect(ben.get('[data-test="vts-save"]').attributes('disabled')).toBeDefined()
    expect(ben.text()).toContain('Enter an amount')
  })

  it('shows a member the numbers without any control', async () => {
    api.get.mockImplementation(route(false))
    const w = mount(VideoStudioTeamSpend); await flushPromises()
    expect(w.find('[data-test="vts-limit"]').exists()).toBe(false)
    expect(w.find('[data-test="vts-save"]').exists()).toBe(false)
    expect(w.text()).toContain('$10.00'); expect(w.text()).toContain('No limit')
  })
})

// ISSUE-19, ADM-1418: the page works in the ACTIVE workspace only. It shows it as a label, has no workspace picker,
// never lists "my workspaces", and loads again when the active workspace changes.
describe('VideoStudioTeamSpend workspace', () => {
  const answer = url => Promise.resolve({ data: { ...rows(false), workspace: { id: /workspaces\/([^/]+)/.exec(url)?.[1], name: 'W' } } })
  beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); vi.spyOn(_nav, 'reload').mockImplementation(() => {}); vi.spyOn(_nav, 'assign').mockImplementation(() => {}) })

  it('opens on the active workspace, shows it as a label, and reloads its data when the active workspace changes', async () => {
    const ws = useWorkspace(); await ws.switchWorkspace({ id: WS_ACME, name: 'Acme film' }, { id: ORG_ACME, name: 'Acme', slug: 'acme' })
    api.get.mockImplementation(answer)
    const w = mount(VideoStudioTeamSpend); await flushPromises()
    expect(w.get('[data-test="vts-workspace"]').text()).toContain('Acme film')
    expect(api.get).toHaveBeenCalledWith(`/billing/workspaces/${WS_ACME}/member-spend/`)
    // Every request names the active workspace and nothing else: no list of "my workspaces", no other workspace.
    expect(api.get.mock.calls.map(c => c[0])).toEqual([`/billing/workspaces/${WS_ACME}/member-spend/`])
    await ws.switchWorkspace({ id: WS_TESTS, name: 'ADM-243 Acceptance 2026-08-31' }, { id: ORG_TESTS, name: 'Tests', slug: 'tests' }); await flushPromises()
    expect(w.get('[data-test="vts-workspace"]').text()).toContain('ADM-243 Acceptance 2026-08-31')
    expect(api.get).toHaveBeenLastCalledWith(`/billing/workspaces/${WS_TESTS}/member-spend/`)
    expect(api.get.mock.calls.map(c => c[0])).not.toContain('/v2/workspaces/')
    w.unmount()
  })

  it('has no workspace picker on the page', async () => {
    await useWorkspace().switchWorkspace({ id: WS_ACME, name: 'Acme film' }, { id: ORG_ACME, name: 'Acme', slug: 'acme' })
    api.get.mockImplementation(answer)
    const w = mount(VideoStudioTeamSpend); await flushPromises()
    expect(w.find('select').exists()).toBe(false)
    expect(w.get('[data-test="vts-workspace"]').element.tagName).not.toBe('SELECT')
    expect(w.text()).not.toMatch(/personal mode|choose a workspace/i)
    w.unmount()
  })

  it("says spend comes from the organization's balance, with an admin's member limit or pause", async () => {
    await useWorkspace().switchWorkspace({ id: 7, name: 'Acme film' }, { id: 1, name: 'Acme', slug: 'acme' })
    api.get.mockImplementation(answer)
    const w = mount(VideoStudioTeamSpend); await flushPromises()
    const intro = w.get('.vts-head p').text()
    expect(intro).toContain("Members' renders are paid from the organization's balance.")
    expect(intro).toContain('An admin can set a monthly limit for a member, or pause their renders.')
    expect(intro).not.toContain('their own balance')
    w.unmount()
  })
})

// ISSUE-15: the signed-in person is "You"; others by name with their email as the second line.
it('names the signed-in person "You" and others by name, email second', async () => {
  vi.spyOn(_nav, 'reload').mockImplementation(() => {})
  await useWorkspace().switchWorkspace({ id: WS_ACME, name: 'Acme film' }, { id: ORG_ACME, name: 'Acme', slug: 'acme' })
  api.get.mockImplementation(route(false))
  const w = mount(VideoStudioTeamSpend, { global: { provide: { studioUser: ref({ id: BEN, email: 'ben@acme.com' }) } } }); await flushPromises()
  const [ben, cy] = w.findAll('[data-test="vts-row"]')
  expect(ben.get('th strong').text()).toBe('You')
  expect(ben.get('th').text()).not.toContain('ben@acme.com')
  expect(cy.get('th strong').text()).toBe('Cy')
  expect(cy.get('th small').text()).toBe('cy@acme.com, member')
  w.unmount()
})

// ISSUE-17: on a phone each member is a stacked card: the table, its rows and cells are blocks no wider than the screen.
it('lays each member out as a stacked card on a phone, with nothing wider than the screen', async () => {
  const src = (await import('./VideoStudioTeamSpend.vue?raw')).default
  const phone = src.slice(src.indexOf('@media(max-width:720px)'))
  expect(phone).toContain('.vts-table,.vts-table tbody,.vts-table tr{display:block;width:100%')
  expect(phone).toContain('flex-wrap:wrap')
  expect(phone).toContain('.vts-save .vts-btn{width:100%}')
  expect(src).toMatch(/\.vts\{[^}]*min-width:0/)
})
