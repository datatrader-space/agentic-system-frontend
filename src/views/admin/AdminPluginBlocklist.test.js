// @vitest-environment jsdom
// ADM-1429: the admin's plugin blocklist page. It lists every block (active and lifted), adds one with the plugin id,
// reason and the words people see (a bad id is refused before any request), and lifts a block only after the custom
// confirm dialog says yes (never a native dialog).
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }))
const confirm = vi.hoisted(() => vi.fn())
vi.mock('../../services/api', () => ({ default: api }))
vi.mock('@/composables/useNotify', () => ({ notify }))
vi.mock('@/composables/useConfirm', () => ({ confirm, default: confirm }))

import AdminPluginBlocklist from './AdminPluginBlocklist.vue'

const ACTIVE = { id: 'a1', plugin: 'bad@mkt', reason: 'security', text: 'It sends your files away.', active: true,
                 created_at: '2026-12-02T10:00:00.000Z', added_by: 'admin@example.test' }
const LIFTED = { id: 'b2', plugin: 'old@mkt', reason: 'broken', text: 'It crashed.', active: false,
                 created_at: '2026-11-01T10:00:00.000Z', added_by: null }

beforeEach(() => {
  vi.clearAllMocks()
  api.get.mockResolvedValue({ data: { results: [ACTIVE, LIFTED], reasons: ['security', 'malware', 'broken', 'policy', 'other'] } })
  vi.spyOn(window, 'confirm').mockImplementation(() => { throw new Error('native confirm used') })
})

async function page() {
  const w = mount(AdminPluginBlocklist, { attachTo: document.body, global: { stubs: { Icon: true } } })
  await flushPromises()
  return w
}
const button = (w, text) => w.findAll('button').find(b => b.text() === text)

describe('AdminPluginBlocklist', () => {
  it('lists active and lifted blocks with their reason, words and status', async () => {
    const w = await page()
    expect(api.get).toHaveBeenCalledWith('/admin/plugin-blocklist/')
    const rows = w.findAll('tbody tr')
    expect(rows).toHaveLength(2)
    expect(rows[0].text()).toContain('bad@mkt')
    expect(rows[0].text()).toContain('Security')
    expect(rows[0].text()).toContain('It sends your files away.')
    expect(rows[0].text()).toContain('Blocked')
    expect(rows[1].text()).toContain('Lifted')
    expect(w.text()).toContain('1 blocked · 1 lifted')
    expect(w.findAll('select option').map(o => o.element.value)).toEqual(['security', 'malware', 'broken', 'policy', 'other'])
  })

  it('refuses a bad plugin id before any request, then adds a block and shows the notice people will see', async () => {
    const w = await page()
    await w.find('#pb-plugin').setValue('no-marketplace')
    await w.find('#pb-text').setValue('Steals tokens.')
    await w.find('form').trigger('submit')
    await flushPromises()
    expect(api.post).not.toHaveBeenCalled()
    expect(w.find('#pb-plugin-err').text()).toMatch(/<plugin>@<marketplace>/)
    expect(w.find('#pb-plugin').attributes('aria-invalid')).toBe('true')

    await w.find('#pb-plugin').setValue('Evil@Mkt')
    await w.find('#pb-reason').setValue('malware')
    expect(w.text()).toContain('evil@mkt was turned off: AADML blocked it (malware): Steals tokens.')
    const made = { id: 'c3', plugin: 'evil@mkt', reason: 'malware', text: 'Steals tokens.', active: true,
                   created_at: '2026-12-03T10:00:00.000Z', added_by: 'admin@example.test' }
    api.post.mockResolvedValue({ data: made })
    await w.find('form').trigger('submit')
    await flushPromises()
    expect(api.post).toHaveBeenCalledWith('/admin/plugin-blocklist/', { plugin: 'Evil@Mkt', reason: 'malware', text: 'Steals tokens.' })
    expect(w.findAll('tbody tr')).toHaveLength(3)
    expect(w.find('#pb-plugin').element.value).toBe('')
    expect(notify.success).toHaveBeenCalled()
  })

  it('shows the server refusal next to the field', async () => {
    const w = await page()
    api.post.mockRejectedValue({ response: { status: 409, data: { plugin: ['bad@mkt is already blocked.'] } } })
    await w.find('#pb-plugin').setValue('bad@mkt')
    await w.find('#pb-text').setValue('Again.')
    await w.find('form').trigger('submit')
    await flushPromises()
    expect(w.find('#pb-plugin-err').text()).toBe('bad@mkt is already blocked.')
    expect(notify.error).toHaveBeenCalledWith('bad@mkt is already blocked.')
  })

  it('lifts a block only after the custom confirm says yes', async () => {
    const w = await page()
    confirm.mockResolvedValueOnce(false)
    await button(w, 'Lift Block').trigger('click')
    await flushPromises()
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Lift the block on bad@mkt?', danger: true }))
    expect(api.post).not.toHaveBeenCalled()

    confirm.mockResolvedValueOnce(true)
    api.post.mockResolvedValue({ data: { ...ACTIVE, active: false } })
    await button(w, 'Lift Block').trigger('click')
    await flushPromises()
    expect(api.post).toHaveBeenCalledWith('/admin/plugin-blocklist/a1/deactivate/')
    expect(w.text()).toContain('0 blocked · 2 lifted')
    expect(window.confirm).not.toHaveBeenCalled()
  })
})
