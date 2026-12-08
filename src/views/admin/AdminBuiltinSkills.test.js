// @vitest-environment jsdom
// The skills LIST carries no `body` (page-speed ADM-1076/1077), so Edit reads the built-in skill's detail
// before it fills the form, and a failed read shows the error instead of letting an empty body be saved.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const api = vi.hoisted(() => ({ get: vi.fn(), patch: vi.fn(), post: vi.fn(), delete: vi.fn() }))
const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }))
vi.mock('../../services/api', () => ({ default: api }))
vi.mock('@/composables/useNotify', () => ({ notify }))

import AdminBuiltinSkills from './AdminBuiltinSkills.vue'

const SKILL = '00000000-0000-4000-8000-000000000009'
const OFF_SKILL = '00000000-0000-4000-8000-000000000011'
const ON_SKILL = '00000000-0000-4000-8000-000000000012'
const UNTRUSTED_SKILL = '00000000-0000-4000-8000-000000000013'

const ROW = { id: SKILL, name: 'Release Checklist', description: 'Use when shipping.', visibility: 'system',
              category: 'ops', trust_status: 'trusted', files: [], lint: [] }   // a list row: no body
const BODY = 'Tag, build, verify from outside.'

let detail
beforeEach(() => {
  vi.clearAllMocks()
  api.get.mockImplementation((url) => url === '/skills/'
    ? Promise.resolve({ data: { results: [ROW], next: null } })
    : new Promise((resolve, reject) => { detail = { resolve, reject } }))
})

async function openEdit() {
  const w = mount(AdminBuiltinSkills, { global: { stubs: { Icon: true } } })
  await flushPromises()
  await w.find('button[title="Edit"]').trigger('click')
  await flushPromises()
  return w
}
const saveButton = (w) => w.findAll('button').find(b => b.text() === 'Save changes')

describe('AdminBuiltinSkills — Edit', () => {
  it('reads the detail, shows it loading, then fills the form and saves the real body', async () => {
    const w = await openEdit()
    expect(api.get).toHaveBeenCalledWith(`/skills/${SKILL}/`)
    expect(w.text()).toContain('Loading the skill')
    expect(saveButton(w).attributes('disabled')).toBeDefined()

    detail.resolve({ data: { ...ROW, body: BODY } })
    await flushPromises()
    expect(w.find('textarea').element.value).toBe(BODY)
    expect(saveButton(w).attributes('disabled')).toBeUndefined()

    api.patch.mockResolvedValue({ data: { ...ROW, body: BODY } })
    await saveButton(w).trigger('click')
    await flushPromises()
    expect(api.patch).toHaveBeenCalledWith(`/skills/${SKILL}/`, { name: ROW.name, description: ROW.description, body: BODY })
  })

  it('a failed read shows the error and never saves an empty body', async () => {
    const w = await openEdit()
    detail.reject({ response: { status: 404, data: { detail: 'Not found.' } } })
    await flushPromises()
    expect(w.find('[role="alert"]').text()).toContain('Not found.')
    expect(w.find('textarea').exists()).toBe(false)
    expect(saveButton(w).attributes('disabled')).toBeDefined()
    await w.vm.save()
    await flushPromises()
    expect(api.patch).not.toHaveBeenCalled()
  })
})

// ADM-1429: only a built-in skill an admin switches on is synced into AADML Code, and only while it is trusted.
describe('AdminBuiltinSkills — Sync to AADML Code', () => {
  const OFF = { ...ROW, id: OFF_SKILL, name: 'Deploy Guide', sync_to_aadml_code: false }
  const ON = { ...ROW, id: ON_SKILL, name: 'Review Guide', sync_to_aadml_code: true }
  const UNTRUSTED = { ...ROW, id: UNTRUSTED_SKILL, name: 'Imported Skill', trust_status: 'untrusted', sync_to_aadml_code: false }

  async function mountList(list) {
    api.get.mockImplementation(() => Promise.resolve({ data: { results: list, next: null } }))
    const w = mount(AdminBuiltinSkills, { global: { stubs: { Icon: true } } })
    await flushPromises()
    return w
  }
  const toggle = (w, name) => w.find(`button[aria-label="Sync ${name} to AADML Code"]`)
  const rowOf = (w, name) => w.findAll('tbody tr').find(r => r.text().includes(name))
  const pill = (w, name) => rowOf(w, name).find('.sync')

  it('shows the column, the pills and the count line', async () => {
    const w = await mountList([OFF, ON, UNTRUSTED])
    expect(w.find('thead').text()).toContain('AADML Code')
    expect(pill(w, 'Deploy Guide').text()).toBe('Off')
    expect(pill(w, 'Review Guide').text()).toBe('Syncs')
    expect(w.find('.sync-count').text()).toBe('1 of 3 sync to AADML Code')
    expect(w.text()).toContain('Only skills you switch on here are synced into AADML Code')
    expect(toggle(w, 'Deploy Guide').attributes('aria-pressed')).toBe('false')
    expect(toggle(w, 'Review Guide').attributes('aria-pressed')).toBe('true')
  })

  it('turns sync on and updates the row from the response', async () => {
    const w = await mountList([OFF])
    api.post.mockResolvedValue({ data: { ...OFF, sync_to_aadml_code: true } })
    await toggle(w, 'Deploy Guide').trigger('click')
    await flushPromises()
    expect(api.post).toHaveBeenCalledWith(`/skills/${OFF_SKILL}/aadml-code-sync/`, { sync: true })
    expect(pill(w, 'Deploy Guide').text()).toBe('Syncs')
    expect(toggle(w, 'Deploy Guide').attributes('aria-pressed')).toBe('true')
    expect(w.find('.sync-count').text()).toBe('1 of 1 sync to AADML Code')
    expect(notify.success).toHaveBeenCalled()
  })

  it('turns sync off', async () => {
    const w = await mountList([ON])
    api.post.mockResolvedValue({ data: { ...ON, sync_to_aadml_code: false } })
    await toggle(w, 'Review Guide').trigger('click')
    await flushPromises()
    expect(api.post).toHaveBeenCalledWith(`/skills/${ON_SKILL}/aadml-code-sync/`, { sync: false })
    expect(pill(w, 'Review Guide').text()).toBe('Off')
    expect(toggle(w, 'Review Guide').attributes('aria-pressed')).toBe('false')
    expect(w.find('.sync-count').text()).toBe('0 of 1 sync to AADML Code')
  })

  it("a 400 shows the server's message and leaves the row unchanged", async () => {
    const why = 'This skill came from https://github.com/x/y without its licence, so it cannot be passed on to AADML Code. Add the original LICENSE file to the skill first.'
    const w = await mountList([OFF])
    api.post.mockRejectedValue({ response: { status: 400, data: { sync: [why] } } })
    await toggle(w, 'Deploy Guide').trigger('click')
    await flushPromises()
    expect(notify.error).toHaveBeenCalledWith(why)
    expect(pill(w, 'Deploy Guide').text()).toBe('Off')
    expect(toggle(w, 'Deploy Guide').attributes('aria-pressed')).toBe('false')
    expect(toggle(w, 'Deploy Guide').attributes('disabled')).toBeUndefined()   // usable again after the failure
  })

  it('is disabled for an untrusted skill, titled "Trust the skill first", and never calls the server', async () => {
    const w = await mountList([UNTRUSTED])
    const b = toggle(w, 'Imported Skill')
    expect(b.attributes('disabled')).toBeDefined()
    expect(b.attributes('title')).toBe('Trust the skill first')
    await w.vm.toggleSync?.(UNTRUSTED)
    await b.trigger('click')
    await flushPromises()
    expect(api.post).not.toHaveBeenCalled()
  })
})
