// @vitest-environment jsdom
// Admin -> OpenRouter management (backend ADM-1396, OPENROUTER_ACCOUNT_ADMIN_PLAN.md phase 1 step 1): the management
// key is pasted, checked by the server with OpenRouter before it is kept, and never shown again.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

const api = vi.hoisted(() => ({
  openRouterManagementStatus: vi.fn(), openRouterManagementSaveKey: vi.fn(),
  openRouterManagementTest: vi.fn(), openRouterManagementRemove: vi.fn(),
  openRouterManagementKeys: vi.fn(), openRouterManagementCreateKey: vi.fn(), openRouterManagementUpdateKey: vi.fn(),
  openRouterManagementDeleteKey: vi.fn(), openRouterManagementUseAsAadml: vi.fn(),
  openRouterManagementOps: vi.fn(), openRouterManagementOpSchema: vi.fn(), openRouterManagementOp: vi.fn(),
  openRouterManagementUsageReport: vi.fn(),
  openRouterManagementAutoTopUp: vi.fn(async () => ({ data: { enabled: false, below_usd: '20.00', amount_usd: '50.00', monthly_cap_usd: '200.00', payment_method: null, can_turn_on: false, why_off: 'No payment method is connected yet.', min_purchase_usd: '10.00' } })),
  openRouterManagementSaveAutoTopUp: vi.fn(),
}))
vi.mock('../../services/api', () => ({ default: api }))
const notifyMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('../../composables/useNotify', () => ({ notify: notifyMock }))
const confirmMock = vi.hoisted(() => vi.fn())
vi.mock('../../composables/useConfirm', () => ({ confirm: confirmMock }))

import AdminOpenRouterManagement from './AdminOpenRouterManagement.vue'
import { resetOps } from './openRouterOps'

const KEY = 'sk-or-v1-mgmt-never-shown'
const connection = { id: '00000000-0000-4000-8000-000000000015', name: 'sajid', is_active: true }
const none = { connection, has_key: false, added_at: null, expires_on: null, checked_at: null, account: '' }
const added = { connection, has_key: true, added_at: '2026-11-30T10:00:00Z', expires_on: '2099-02-28',
  checked_at: '2026-11-30T10:00:00Z', account: 'organization' }
const balance = { total_credits: '25', total_usage: '20.5', balance_usd: '4.5' }
const stubs = { 'router-link': { template: '<a><slot /></a>' } }

const SECRET = 'sk-or-v1-new-secret-shown-once'
const keyRow = (n, over = {}) => ({ hash: `h${n}`, name: `key ${n}`, label: `sk-or-v1-x${n}...${n}`, disabled: false,
  limit: null, limit_remaining: null, limit_reset: null, include_byok_in_limit: false, usage: 1, usage_daily: 0,
  usage_weekly: 0, usage_monthly: 0.5, byok_usage: 0, created_at: '2026-11-01T00:00:00Z', last_used_at: null,
  expires_at: null, in_use_by_aadml: false, protected: false, ...over })
const keysPayload = (over = {}) => ({ keys: [keyRow(1, { label: 'sk-or-v1-aad...1', in_use_by_aadml: true, protected: true }),
  keyRow(2, { limit: 10, limit_remaining: 4, limit_reset: 'monthly' })], aadml_label: 'sk-or-v1-aad...1', aadml_key_known: true, ...over })

let w
const CATALOG = { ops: { 'workspaces.list': { method: 'GET' }, 'guardrails.list': { method: 'GET' } } }
beforeEach(() => {
  vi.clearAllMocks()
  resetOps()
  window.history.replaceState(null, '', '#')
  api.openRouterManagementKeys.mockResolvedValue({ data: keysPayload() })
  api.openRouterManagementOps.mockResolvedValue({ data: CATALOG })
  api.openRouterManagementOp.mockResolvedValue({ data: { data: [], total_count: 0 } })
})
afterEach(() => { w?.unmount() })

describe('OpenRouter management', () => {
  it('adds a key: sends it once, clears the field and shows the balance, never the key', async () => {
    api.openRouterManagementStatus.mockResolvedValue({ data: none })
    api.openRouterManagementSaveKey.mockResolvedValue({ data: { ...added, balance } })
    w = mount(AdminOpenRouterManagement, { global: { stubs } }); await flushPromises()
    const input = w.get('[data-test="orm-key-input"]')
    expect(input.attributes('type')).toBe('password')
    expect(w.get('[data-test="orm-save"]').attributes('disabled')).toBeDefined()
    await input.setValue(`  ${KEY} `)
    await w.get('[data-test="orm-expires-input"]').setValue('2099-02-28')
    await w.get('form').trigger('submit'); await flushPromises()
    expect(api.openRouterManagementSaveKey).toHaveBeenCalledWith({ key: KEY, expires_on: '2099-02-28' })
    expect(w.get('[data-test="orm-status"]').text()).toContain('Organization')
    expect(w.get('[data-test="orm-balance"]').text()).toContain('$4.50')
    expect(w.find('[data-test="orm-add"]').exists()).toBe(false)
    expect(w.html()).not.toContain(KEY)
    expect(notifyMock.success).toHaveBeenCalledWith('Management key added.')
  })

  it('says why OpenRouter refused a key, keeps nothing and empties the field', async () => {
    api.openRouterManagementStatus.mockResolvedValue({ data: none })
    api.openRouterManagementSaveKey.mockRejectedValue({ response: { status: 400, data: { error: 'refused',
      detail: 'OpenRouter refused this key: it is not a management key, it has expired, or it is workspace-scoped and cannot read the account balance.', ...none } } })
    w = mount(AdminOpenRouterManagement, { global: { stubs } }); await flushPromises()
    await w.get('[data-test="orm-key-input"]').setValue(KEY)
    await w.get('form').trigger('submit'); await flushPromises()
    expect(w.get('[data-test="orm-refusal"]').text()).toContain('not a management key')
    expect(w.get('[data-test="orm-key-input"]').element.value).toBe('')
    expect(w.find('[data-test="orm-status"]').exists()).toBe(false)
  })

  it('replace keeps the old key on screen when the new one is refused', async () => {
    api.openRouterManagementStatus.mockResolvedValue({ data: added })
    api.openRouterManagementSaveKey.mockRejectedValue({ response: { status: 400, data: { error: 'refused', detail: 'OpenRouter refused this key.', ...added } } })
    w = mount(AdminOpenRouterManagement, { global: { stubs } }); await flushPromises()
    expect(w.find('[data-test="orm-add"]').exists()).toBe(false)
    await w.get('[data-test="orm-replace"]').trigger('click')
    expect(w.get('#orm-add-title').text()).toBe('Replace the management key')
    await w.get('[data-test="orm-key-input"]').setValue('sk-or-v1-new')
    await w.get('form').trigger('submit'); await flushPromises()
    expect(w.get('[data-test="orm-status"]').text()).toContain('Added')
    expect(w.text()).toContain('OpenRouter refused this key.')
  })

  it('tests the stored key and shows the balance', async () => {
    api.openRouterManagementStatus.mockResolvedValue({ data: added })
    api.openRouterManagementTest.mockResolvedValue({ data: { ...added, balance } })
    w = mount(AdminOpenRouterManagement, { global: { stubs } }); await flushPromises()
    await w.get('[data-test="orm-test"]').trigger('click'); await flushPromises()
    expect(api.openRouterManagementTest).toHaveBeenCalled()
    expect(w.get('[data-test="orm-balance"]').text()).toContain('$25.00 bought')
  })

  it('removes only after the in-app confirmation', async () => {
    api.openRouterManagementStatus.mockResolvedValue({ data: added })
    api.openRouterManagementRemove.mockResolvedValue({ data: none })
    w = mount(AdminOpenRouterManagement, { global: { stubs } }); await flushPromises()
    confirmMock.mockResolvedValueOnce(false)
    await w.get('[data-test="orm-remove"]').trigger('click'); await flushPromises()
    expect(api.openRouterManagementRemove).not.toHaveBeenCalled()
    confirmMock.mockResolvedValueOnce(true)
    await w.get('[data-test="orm-remove"]').trigger('click'); await flushPromises()
    expect(api.openRouterManagementRemove).toHaveBeenCalled()
    expect(w.find('[data-test="orm-add"]').exists()).toBe(true)
  })

  it('without an OpenRouter connection, points to Platform APIs', async () => {
    api.openRouterManagementStatus.mockResolvedValue({ data: { connection: null, has_key: false } })
    w = mount(AdminOpenRouterManagement, { global: { stubs } }); await flushPromises()
    expect(w.get('[data-test="orm-no-connection"]').text()).toContain('Platform APIs')
    expect(w.find('[data-test="orm-key-input"]').exists()).toBe(false)
  })
})

describe('OpenRouter management: the account and its keys', () => {
  const mountAdded = async (over = {}) => {
    api.openRouterManagementStatus.mockResolvedValue({ data: { ...added, balance, ...over } })
    w = mount(AdminOpenRouterManagement, { global: { stubs } }); await flushPromises()
  }

  it('shows the balance on load, and a negative one as -$0.04 with the top-up note', async () => {
    await mountAdded({ balance: { total_credits: '1775', total_usage: '1775.0446', balance_usd: '-0.0446' } })
    expect(w.get('[data-test="orm-balance"]').text()).toContain('-$0.04')
    expect(w.get('[data-test="orm-balance"]').text()).toContain('$1775.00 bought')
    expect(w.get('[data-test="orm-empty-note"]').text()).toContain('no credit left')
  })

  it('lists every key, marks AADML\'s own and keeps its Disable and Delete off', async () => {
    await mountAdded()
    expect(api.openRouterManagementKeys).toHaveBeenCalled()
    expect(w.get('[data-test="orm-key-h1"] [data-test="orm-aadml-badge"]').text()).toBe("AADML's key")
    expect(w.get('[data-test="orm-disable-h1"]').attributes('disabled')).toBeDefined()
    expect(w.get('[data-test="orm-delete-h1"]').attributes('disabled')).toBeDefined()
    expect(w.get('[data-test="orm-delete-h2"]').attributes('disabled')).toBeUndefined()
    expect(w.get('[data-test="orm-key-h2"]').text()).toContain('$10.00 a month · $4.00 left')
  })

  it('changes a key only after the in-app confirmation, sending its fields', async () => {
    await mountAdded()
    api.openRouterManagementUpdateKey.mockResolvedValue({ data: { data: keyRow(2) } })
    await w.get('[data-test="orm-edit-h2"]').trigger('click')
    await w.get('[data-test="orm-edit-limit"]').setValue('25')
    confirmMock.mockResolvedValueOnce(false)
    await w.get('[data-test="orm-edit-form"]').trigger('submit'); await flushPromises()
    expect(api.openRouterManagementUpdateKey).not.toHaveBeenCalled()
    confirmMock.mockResolvedValueOnce(true)
    await w.get('[data-test="orm-edit-form"]').trigger('submit'); await flushPromises()
    expect(api.openRouterManagementUpdateKey).toHaveBeenCalledWith('h2', { name: 'key 2', limit: 25, limit_reset: 'monthly', include_byok_in_limit: false })
  })

  it('disables and deletes another key after confirming', async () => {
    await mountAdded()
    api.openRouterManagementUpdateKey.mockResolvedValue({ data: {} })
    api.openRouterManagementDeleteKey.mockResolvedValue({ data: { deleted: true } })
    confirmMock.mockResolvedValue(true)
    await w.get('[data-test="orm-disable-h2"]').trigger('click'); await flushPromises()
    expect(api.openRouterManagementUpdateKey).toHaveBeenCalledWith('h2', { disabled: true })
    await w.get('[data-test="orm-delete-h2"]').trigger('click'); await flushPromises()
    expect(api.openRouterManagementDeleteKey).toHaveBeenCalledWith('h2')
    expect(confirmMock.mock.calls[1][0].danger).toBe(true)
  })

  it('creates a key, shows its secret once, and forgets it on Done', async () => {
    await mountAdded()
    confirmMock.mockResolvedValue(true)
    api.openRouterManagementCreateKey.mockResolvedValue({ data: { key: SECRET, data: keyRow(9, { name: 'Chats 2' }) } })
    await w.get('[data-test="orm-create-open"]').trigger('click')
    await w.get('[data-test="orm-new-name"]').setValue('Chats 2')
    await w.get('[data-test="orm-new-limit"]').setValue('50')
    await w.get('[data-test="orm-create-form"]').trigger('submit'); await flushPromises()
    expect(api.openRouterManagementCreateKey).toHaveBeenCalledWith({ name: 'Chats 2', limit: 50, limit_reset: null, include_byok_in_limit: false })
    expect(w.get('[data-test="orm-secret-value"]').element.value).toBe(SECRET)
    await w.get('[data-test="orm-secret-done"]').trigger('click')
    expect(w.find('[data-test="orm-secret"]').exists()).toBe(false)
    expect(w.html()).not.toContain(SECRET)
  })

  it('switches AADML to the new key only when the server says the Test passed, then offers to disable the old key', async () => {
    await mountAdded()
    confirmMock.mockResolvedValue(true)
    api.openRouterManagementCreateKey.mockResolvedValue({ data: { key: SECRET, data: keyRow(9) } })
    await w.get('[data-test="orm-create-open"]').trigger('click')
    await w.get('[data-test="orm-new-name"]').setValue('Chats 2')
    await w.get('[data-test="orm-create-form"]').trigger('submit'); await flushPromises()
    api.openRouterManagementUseAsAadml.mockRejectedValueOnce({ response: { data: { error: 'test_failed', detail: 'The Test with the new key failed, so AADML still uses its old key: Insufficient credits' } } })
    await w.get('[data-test="orm-use-as-aadml"]').trigger('click'); await flushPromises()
    expect(w.get('[data-test="orm-switch-error"]').text()).toContain('still uses its old key')
    expect(w.get('[data-test="orm-secret-value"]').element.value).toBe(SECRET)
    api.openRouterManagementUseAsAadml.mockResolvedValueOnce({ data: { switched: true, previous_label: 'sk-or-v1-aad...1' } })
    await w.get('[data-test="orm-use-as-aadml"]').trigger('click'); await flushPromises()
    expect(api.openRouterManagementUseAsAadml).toHaveBeenLastCalledWith({ key: SECRET })
    expect(w.find('[data-test="orm-secret"]').exists()).toBe(false)
    expect(w.get('[data-test="orm-old-key-note"]').text()).toContain('sk-or-v1-aad...1')
    expect(w.find('[data-test="orm-disable-old"]').exists()).toBe(true)
  })

  it('a read-only management key hides the change buttons once OpenRouter says so', async () => {
    await mountAdded()
    confirmMock.mockResolvedValue(true)
    api.openRouterManagementUpdateKey.mockRejectedValue({ response: { data: { error: 'read_only', detail: 'This management key is read-only.' } } })
    await w.get('[data-test="orm-disable-h2"]').trigger('click'); await flushPromises()
    expect(w.get('[data-test="orm-read-only"]').text()).toContain('read-only')
    expect(w.find('[data-test="orm-delete-h2"]').exists()).toBe(false)
    expect(w.find('[data-test="orm-create-open"]').exists()).toBe(false)
  })

  it('says when AADML cannot tell which key it runs on', async () => {
    api.openRouterManagementKeys.mockResolvedValue({ data: keysPayload({ aadml_key_known: false, aadml_label: null,
      keys: [keyRow(2, { protected: true })] }) })
    await mountAdded()
    expect(w.find('[data-test="orm-aadml-unknown"]').exists()).toBe(true)
    expect(w.get('[data-test="orm-delete-h2"]').attributes('disabled')).toBeDefined()
  })
})
