// @vitest-environment jsdom
// The platform administrators' Video Studio community moderation queue. The page talks to the server through the REAL
// src/services/api.js (only axios' transport is replaced), so every request is checked as it leaves: the active
// workspace in X-Workspace-ID, the exact admin URL and body. Restore and Remove ask first in the app's own confirm
// dialog (never a native one); a 403 from the server shows the not-allowed state; the page is reachable only inside
// the admin shell's requiresAdmin route and navigation.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const net = vi.hoisted(() => ({ calls: [], routes: {} }))
vi.mock('../../services/api', async (importOriginal) => {
  const axios = (await import('axios')).default
  // The transport only: interceptors, headers and the API methods are the real ones.
  axios.defaults.adapter = async (config) => {
    const url = config.url
    net.calls.push({ method: config.method, url, headers: { ...config.headers }, data: config.data ? JSON.parse(config.data) : undefined })
    const route = net.routes[`${config.method} ${url}`] || { status: 404, data: { error: { code: 'not_found', message: 'Not found.' } } }
    const response = { status: route.status, statusText: '', data: route.data, headers: {}, config, request: {} }
    if (route.status >= 200 && route.status < 300) return response
    throw new axios.AxiosError(`Request failed with status code ${route.status}`, 'ERR_BAD_RESPONSE', config, {}, response)
  }
  return importOriginal()
})
const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }))
const confirm = vi.hoisted(() => vi.fn())
vi.mock('@/composables/useNotify', () => ({ notify }))
vi.mock('@/composables/useConfirm', () => ({ confirm, default: confirm }))

import AdminCommunityReviews from './AdminCommunityReviews.vue'
import { adminItems, adminGroups } from '../../components/admin-shell/adminNavigation'

const WS_7 = '00000000-0000-4000-8001-000000000007'
const TPL_1 = '00000000-0000-4000-8003-000000000001'
const TPL_2 = '00000000-0000-4000-8003-000000000002'
const LIST = 'get /video/community/admin/reviews/'
const MODERATE = `post /video/community/admin/templates/${TPL_1}/moderate/`
const tpl = (over = {}) => ({
  template_id: TPL_1, title: 'Coffee ad', description: 'A 15 second coffee ad.', tags: ['coffee'], publisher: 'Ana',
  status: 'under_review', rights_statement: 'I made everything. Anyone may remix it.', remix_count: 2,
  includes: { brief: true, scenes: 2, timeline: false, files: [{ media_type: 'image', role: '' }] },
  scenes: [{ title: 'Pour', intent: 'Close-up of the pour', planned_ms: 3000 }],
  created_at: '2026-12-01T10:00:00Z',
  reports: [{ reason: 'rights', details: 'This is my photo.', created_at: '2026-12-02T09:00:00Z' },
            { reason: 'spam', details: '', created_at: '2026-12-02T10:00:00Z' },
            { reason: 'unsafe', details: 'Hidden message', created_at: '2026-12-03T11:00:00Z' }],
  ...over,
})

beforeEach(() => {
  vi.clearAllMocks()
  net.calls = []
  net.routes = { [LIST]: { status: 200, data: { templates: [tpl(), tpl({ template_id: TPL_2, title: 'Tea ad', reports: [] })] } } }
  localStorage.setItem('activeWorkspaceId', WS_7)
  vi.spyOn(window, 'confirm').mockImplementation(() => { throw new Error('native confirm used') })
})

async function page() {
  const w = mount(AdminCommunityReviews, { attachTo: document.body })
  await flushPromises()
  return w
}

describe('AdminCommunityReviews', () => {
  it('reads the queue with the active workspace on the request and shows each template with its reports', async () => {
    const w = await page()
    const read = net.calls.find(c => c.url === '/video/community/admin/reviews/')
    expect(read.method).toBe('get')
    expect(read.headers['X-Workspace-ID']).toBe(WS_7)
    expect(w.get('[data-test="cr-count"]').text()).toBe('2 templates')
    const item = w.get(`[data-test="cr-item-${TPL_1}"]`)
    expect(item.text()).toContain('Coffee ad')
    expect(item.text()).toContain('By Ana')
    expect(item.text()).toContain('Includes the brief, 2 scenes, 1 file.')
    expect(item.text()).toContain('I made everything. Anyone may remix it.')
    expect(item.text()).toContain('Pour')
    expect(item.text()).toContain('Reports (3)')
    const reports = item.get('[data-test="cr-reports"]').text()
    expect(reports).toContain('Uses others’ work')
    expect(reports).toContain('This is my photo.')
    expect(reports).toContain('Spam')
    expect(reports).toContain('Harmful or unsafe')
  })

  it('removes a template only after the app’s confirm dialog says yes, sending the decision with the workspace', async () => {
    net.routes[MODERATE] = { status: 200, data: tpl({ status: 'removed' }) }
    confirm.mockResolvedValueOnce(false)
    const w = await page()
    await w.get(`[data-test="cr-item-${TPL_1}"] [data-test="cr-remove"]`).trigger('click')
    await flushPromises()
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ confirmText: 'Remove', danger: true }))
    expect(net.calls.some(c => c.method === 'post')).toBe(false)

    confirm.mockResolvedValueOnce(true)
    await w.get(`[data-test="cr-item-${TPL_1}"] [data-test="cr-remove"]`).trigger('click')
    await flushPromises()
    const post = net.calls.find(c => c.method === 'post')
    expect(post.url).toBe(`/video/community/admin/templates/${TPL_1}/moderate/`)
    expect(post.data).toEqual({ status: 'removed' })
    expect(post.headers['X-Workspace-ID']).toBe(WS_7)
    expect(w.find(`[data-test="cr-item-${TPL_1}"]`).exists()).toBe(false)
    expect(w.get('[data-test="cr-count"]').text()).toBe('1 template')
    expect(notify.success).toHaveBeenCalledWith('“Coffee ad” is removed.')
  })

  it('restores a template to the gallery', async () => {
    net.routes[MODERATE] = { status: 200, data: tpl({ status: 'published' }) }
    confirm.mockResolvedValue(true)
    const w = await page()
    await w.get(`[data-test="cr-item-${TPL_1}"] [data-test="cr-restore"]`).trigger('click')
    await flushPromises()
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ confirmText: 'Restore' }))
    expect(confirm.mock.calls[0][0].danger).toBeFalsy()
    expect(net.calls.find(c => c.method === 'post').data).toEqual({ status: 'published' })
    expect(w.find(`[data-test="cr-item-${TPL_1}"]`).exists()).toBe(false)
    expect(notify.success).toHaveBeenCalledWith('“Coffee ad” is back in the gallery.')
  })

  it('keeps the template and shows the server’s own words when a decision is refused', async () => {
    net.routes[MODERATE] = { status: 400, data: { error: { code: 'bad_request', message: 'status must be published or removed', field: 'status' } } }
    confirm.mockResolvedValue(true)
    const w = await page()
    await w.get(`[data-test="cr-item-${TPL_1}"] [data-test="cr-restore"]`).trigger('click')
    await flushPromises()
    expect(notify.error).toHaveBeenCalledWith('status must be published or removed')
    expect(w.find(`[data-test="cr-item-${TPL_1}"]`).exists()).toBe(true)
    expect(w.get(`[data-test="cr-item-${TPL_1}"] [data-test="cr-restore"]`).attributes('disabled')).toBeUndefined()
  })

  it('drops a template another administrator already removed (404)', async () => {
    confirm.mockResolvedValue(true)
    const w = await page()
    await w.get(`[data-test="cr-item-${TPL_1}"] [data-test="cr-remove"]`).trigger('click')
    await flushPromises()
    expect(notify.error).toHaveBeenCalledWith('This template no longer exists.')
    expect(w.find(`[data-test="cr-item-${TPL_1}"]`).exists()).toBe(false)
  })

  it('shows the not-allowed state, and no queue, when the server refuses a person who is not a platform admin', async () => {
    net.routes[LIST] = { status: 403, data: { detail: 'You do not have permission to perform this action.' } }
    const w = await page()
    expect(w.get('[data-test="cr-denied"]').text()).toContain('Only platform administrators')
    expect(w.find(`[data-test="cr-item-${TPL_1}"]`).exists()).toBe(false)
    expect(w.find('[data-test="cr-count"]').exists()).toBe(false)
  })

  it('shows an error with Try again, then the empty state when nothing is waiting', async () => {
    net.routes[LIST] = { status: 500, data: {} }
    const w = await page()
    expect(w.get('[data-test="cr-error"]').text()).toContain('Couldn’t load the review queue.')
    net.routes[LIST] = { status: 200, data: { templates: [] } }
    await w.get('[data-test="cr-error"] button').trigger('click')
    await flushPromises()
    expect(w.get('[data-test="cr-empty"]').text()).toContain('Nothing is waiting')
  })

  it('lives only in the admin shell: one navigation item in one group, under /admin-dashboard', () => {
    const items = adminItems.filter(i => i.key === 'community-reviews')
    expect(items).toHaveLength(1)
    expect(items[0].to).toBe('/admin-dashboard/community-reviews')
    expect(adminGroups.filter(g => g.paths.includes('community-reviews'))).toHaveLength(1)
  })

  it('is routed only as a child of the requiresAdmin /admin-dashboard route (the is_staff guard)', () => {
    const main = readFileSync(join(process.cwd(), 'src/main.js'), 'utf8')
    expect(main.match(/AdminCommunityReviews\.vue/g)).toHaveLength(1)
    const start = main.indexOf("path: '/admin-dashboard',")
    const at = main.indexOf("path: 'community-reviews'")
    expect(start).toBeGreaterThan(-1)
    expect(at).toBeGreaterThan(start)
    const head = main.slice(start, main.indexOf('children: [', start))
    expect(head).toContain('requiresAdmin: true')
    // No other top-level route opens between the admin parent and this child.
    expect(main.slice(start, at)).not.toMatch(/\n {4}\{\s*\n\s*path: '\//)
  })
})
