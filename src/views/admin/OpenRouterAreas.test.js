// @vitest-environment jsdom
// Admin -> OpenRouter management, phases 2 and 3 (backend ADM-1396): every other area of the OpenRouter account on the
// same page, through the operations the server pins from OpenRouter's own API spec. The forms are drawn from
// OpenRouter's request schemas; every change asks first; a rule on AADML's own key asks again.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

const api = vi.hoisted(() => ({
  openRouterManagementStatus: vi.fn(), openRouterManagementKeys: vi.fn(), openRouterManagementOps: vi.fn(),
  openRouterManagementOpSchema: vi.fn(), openRouterManagementOp: vi.fn(), openRouterManagementAadmlUsage: vi.fn(),
}))
vi.mock('../../services/api', () => ({ default: api }))
const notifyMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('../../composables/useNotify', () => ({ notify: notifyMock }))
const confirmMock = vi.hoisted(() => vi.fn())
vi.mock('../../composables/useConfirm', () => ({ confirm: confirmMock }))

import OpenRouterArea from './OpenRouterArea.vue'
import OpenRouterSchemaForm from './OpenRouterSchemaForm.vue'
import OpenRouterUsage from './OpenRouterUsage.vue'
import AdminOpenRouterManagement from './AdminOpenRouterManagement.vue'
import { HIDDEN, changedFields, cleanBody, controlOf, draftFrom, titleOf, unwrap } from './openRouterSchema'
import { readOnly, resetOps } from './openRouterOps'

const idParam = [{ name: 'id' }]
const OPS = {
  'guardrails.list': { method: 'GET', query_params: [{ name: 'workspace_id' }] },
  'guardrails.create': { method: 'POST', has_body: true }, 'guardrails.update': { method: 'PATCH', path_params: idParam, has_body: true },
  'guardrails.delete': { method: 'DELETE', path_params: idParam }, 'guardrails.assign_keys': { method: 'POST', path_params: idParam, has_body: true },
  'policies.budget.list': { method: 'GET', query_params: [{ name: 'workspace_id' }] },
  'organization.members': { method: 'GET' }, 'usage.activity': { method: 'GET' }, 'workspaces.list': { method: 'GET' },
}
const GUARDRAIL = {
  type: 'object', required: ['name'], additionalProperties: false,
  properties: {
    name: { type: 'string', maxLength: 200, description: 'Name for the new guardrail' },
    description: { type: ['string', 'null'], maxLength: 1000 },
    limit_usd: { type: ['number', 'null'] },
    reset_interval: { type: ['string', 'null'], enum: ['daily', 'weekly', 'monthly', null] },
    allowed_providers: { type: ['array', 'null'], items: { type: 'string' } },
    allowed_data_regions: { type: ['array', 'null'], items: { type: 'string', enum: ['global', 'europe', 'us'] } },
    enforce_zdr_openai: { type: ['boolean', 'null'] },
    include_byok_in_budgets: { type: 'boolean' },
    content_filters: { type: ['array', 'null'], items: { type: 'object', properties: { pattern: { type: 'string' } } } },
  },
}

beforeEach(() => {
  vi.clearAllMocks()
  resetOps()
  window.history.replaceState(null, '', '#')
  api.openRouterManagementOps.mockResolvedValue({ data: { ops: OPS } })
  api.openRouterManagementOpSchema.mockResolvedValue({ data: { body: GUARDRAIL } })
  confirmMock.mockResolvedValue(true)
})
let w
afterEach(() => { w?.unmount(); w = null })

describe('reading OpenRouter schemas', () => {
  it('tells each setting its control', () => {
    const p = GUARDRAIL.properties
    expect(controlOf('name', p.name)).toBe('string')
    expect(controlOf('reset_interval', p.reset_interval)).toBe('enum')
    expect(unwrap(p.reset_interval)).toEqual({ schema: { ...p.reset_interval, type: 'string', enum: ['daily', 'weekly', 'monthly'] }, nullable: true })
    expect(controlOf('limit_usd', p.limit_usd)).toBe('number')
    expect(controlOf('allowed_providers', p.allowed_providers)).toBe('list')
    expect(controlOf('allowed_data_regions', p.allowed_data_regions)).toBe('checks')
    expect(controlOf('content_filters', p.content_filters)).toBe('json')
    expect(controlOf('key', { type: 'string' })).toBe('secret')
    expect(controlOf('config', { type: 'object' })).toBe('json')
    expect(titleOf('limit_usd')).toBe('Limit USD')
    expect(titleOf('enforce_zdr_openai')).toBe('Enforce ZDR openai')
  })

  it('never sends an empty setting or the <hidden> mark', () => {
    expect(cleanBody({ name: 'A', description: '', allowed_providers: [], config: { secretKey: HIDDEN, baseUrl: 'u' }, x: undefined }))
      .toEqual({ name: 'A', config: { baseUrl: 'u' } })
  })

  it('a change sends only what changed, and clears an emptied setting with null where OpenRouter allows it', () => {
    const before = { id: 'g1', name: 'Team', description: 'old', limit_usd: 5, include_byok_in_budgets: true }
    const draft = draftFrom(before, GUARDRAIL)
    expect(draft).toEqual({ name: 'Team', description: 'old', limit_usd: 5, include_byok_in_budgets: true })
    delete draft.description
    delete draft.include_byok_in_budgets
    draft.limit_usd = 9
    expect(changedFields(before, draft, GUARDRAIL)).toEqual({ description: null, limit_usd: 9 })
  })

  it('a hidden secret is never put in a form', () => {
    expect(draftFrom({ name: 'Ours', key: HIDDEN, config: { publicKey: 'pk', secretKey: HIDDEN } },
      { properties: { name: { type: 'string' }, key: { type: 'string' }, config: { type: 'object' } } }))
      .toEqual({ name: 'Ours', config: { publicKey: 'pk' } })
  })
})

describe('the schema form', () => {
  it('draws the settings and keeps only those set', async () => {
    let value = {}
    w = mount(OpenRouterSchemaForm, { props: { schema: GUARDRAIL, modelValue: value, idPrefix: 't', 'onUpdate:modelValue': (v) => { value = v; w.setProps({ modelValue: v }) } } })
    await w.find('#t-name').setValue('Team')
    await w.find('#t-reset_interval').setValue('0')
    await w.find('#t-allowed_providers').setValue('openai\n anthropic \n\n')
    await w.find('#t-allowed_providers').trigger('change')
    expect(value).toEqual({ name: 'Team', reset_interval: 'daily', allowed_providers: ['openai', 'anthropic'] })
    await w.find('#t-name').setValue('')
    expect(value).not.toHaveProperty('name')
    expect(w.text()).toContain('Name for the new guardrail')
  })

  it('a large schema shows the required settings and "Add a setting" for the rest', async () => {
    const props = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`s${i}`, { type: 'string' }]))
    w = mount(OpenRouterSchemaForm, { props: { schema: { type: 'object', required: ['s3'], properties: props }, modelValue: {}, idPrefix: 'b' } })
    expect(w.findAll('.osf-field').length).toBe(1)
    await w.find('[data-test="osf-add"]').setValue('s7')
    expect(w.find('#b-s7').exists()).toBe(true)
  })

  it('a oneOf told apart by one field asks for it first', async () => {
    const schema = { oneOf: [
      { type: 'object', required: ['policy_type', 'name'], properties: { policy_type: { type: 'string', enum: ['budget'] }, name: { type: 'string' }, limit: { type: 'number' } } },
      { type: 'object', required: ['policy_type', 'name'], properties: { policy_type: { type: 'string', enum: ['moderation'] }, name: { type: 'string' }, pii: { type: 'boolean' } } },
    ] }
    let value = {}
    w = mount(OpenRouterSchemaForm, { props: { schema, modelValue: {}, idPrefix: 'o', 'onUpdate:modelValue': (v) => { value = v; w.setProps({ modelValue: v }) } } })
    expect(w.find('#o-name').exists()).toBe(false)
    await w.find('#o-branch').setValue('moderation')
    expect(value).toEqual({ policy_type: 'moderation' })
    expect(w.find('#o-pii').exists()).toBe(true)
    expect(w.find('#o-limit').exists()).toBe(false)
  })
})

const area = (extra = {}) => mount(OpenRouterArea, { props: { title: 'Guardrails', idPrefix: 'g', ops: { list: 'guardrails.list', create: 'guardrails.create', update: 'guardrails.update', remove: 'guardrails.delete' }, ...extra } })

describe('an area of the account', () => {
  it('lists every item, creates one after asking, and reloads', async () => {
    api.openRouterManagementOp.mockImplementation(async (op) => (op === 'guardrails.list'
      ? { data: { data: [{ id: 'g1', name: 'Team' }], total_count: 1 } } : { data: { data: { id: 'g2' } } }))
    w = area(); await flushPromises()
    expect(w.findAll('[data-test="ora-g-item"]').length).toBe(1)
    await w.find('[data-test="ora-g-create"]').trigger('click'); await flushPromises()
    await w.find('#g-f-name').setValue('Night')
    await w.find('[data-test="ora-g-form"]').trigger('submit'); await flushPromises()
    expect(confirmMock).toHaveBeenCalled()
    expect(api.openRouterManagementOp).toHaveBeenCalledWith('guardrails.create', 'POST', { params: {}, body: { name: 'Night' } })
    expect(notifyMock.success).toHaveBeenCalled()
  })

  it('each call gets only the values it declares; the workspace goes into a create body that holds it', async () => {
    api.openRouterManagementOpSchema.mockResolvedValue({ data: { body: { ...GUARDRAIL, properties: { ...GUARDRAIL.properties, workspace_id: { type: 'string' } } } } })
    api.openRouterManagementOp.mockImplementation(async (op) => (op === 'guardrails.list' ? { data: { data: [] } } : { data: { data: { id: 'g2' } } }))
    w = area({ params: { workspace_id: 'w1' } }); await flushPromises()
    expect(api.openRouterManagementOp).toHaveBeenCalledWith('guardrails.list', 'GET', { params: { workspace_id: 'w1' }, body: undefined })
    await w.find('[data-test="ora-g-create"]').trigger('click'); await flushPromises()
    await w.find('#g-f-name').setValue('Night')
    await w.find('[data-test="ora-g-form"]').trigger('submit'); await flushPromises()
    expect(api.openRouterManagementOp).toHaveBeenCalledWith('guardrails.create', 'POST', { params: {}, body: { name: 'Night', workspace_id: 'w1' } })
  })

  it('nothing is sent when the admin says no', async () => {
    api.openRouterManagementOp.mockResolvedValue({ data: { data: [{ id: 'g1', name: 'Team' }] } })
    confirmMock.mockResolvedValue(false)
    w = area(); await flushPromises()
    await w.find('.orm-remove').trigger('click'); await flushPromises()
    expect(api.openRouterManagementOp).toHaveBeenCalledTimes(1)
  })

  it('a change sends only what changed (PATCH)', async () => {
    api.openRouterManagementOp.mockResolvedValue({ data: { data: [{ id: 'g1', name: 'Team', limit_usd: 5, reset_interval: 'daily' }] } })
    w = area(); await flushPromises()
    await w.find('[data-test="ora-g-item"] .btn').trigger('click'); await flushPromises()
    await w.find('#g-f-name').setValue('Team 2')
    await w.find('[data-test="ora-g-form"]').trigger('submit'); await flushPromises()
    expect(api.openRouterManagementOp).toHaveBeenCalledWith('guardrails.update', 'PATCH', { params: { id: 'g1' }, body: { name: 'Team 2' } })
  })

  it('a rule on AADML\'s own key asks again, then is sent with the confirmation', async () => {
    const refusal = { response: { status: 409, data: { error: 'aadml_key_confirm', detail: "This puts a rule on the key AADML's chats run on." } } }
    api.openRouterManagementOp.mockImplementation(async (op, m, { params }) => {
      if (op === 'guardrails.list') return { data: { data: [] } }
      if (!params.confirm_aadml_key) throw refusal
      return { data: { data: { id: 'g9' } } }
    })
    w = area(); await flushPromises()
    await w.find('[data-test="ora-g-create"]').trigger('click'); await flushPromises()
    await w.find('#g-f-name').setValue('On AADML')
    await w.find('[data-test="ora-g-form"]').trigger('submit'); await flushPromises()
    expect(confirmMock).toHaveBeenCalledTimes(2)
    expect(confirmMock.mock.calls[1][0].message).toContain("AADML's chats")
    expect(api.openRouterManagementOp).toHaveBeenCalledWith('guardrails.create', 'POST', { params: { confirm_aadml_key: '1' }, body: { name: 'On AADML' } })
  })

  it('an organization-only area on a personal account says so instead of failing', async () => {
    api.openRouterManagementOp.mockRejectedValue({ response: { status: 404, data: { error: 'needs_organization', detail: 'This needs an OpenRouter organization account.' } } })
    w = mount(OpenRouterArea, { props: { title: 'Members', idPrefix: 'm', ops: { list: 'organization.members' } } }); await flushPromises()
    expect(w.find('[data-test="ora-m-needs-org"]').text()).toContain('organization account')
    expect(w.find('[role="alert"]').exists()).toBe(false)
  })

  it('a read-only management key hides every change button', async () => {
    api.openRouterManagementOp.mockImplementation(async (op) => {
      if (op === 'guardrails.list') return { data: { data: [{ id: 'g1', name: 'Team' }] } }
      throw { response: { status: 403, data: { error: 'read_only', detail: 'This management key is read-only.' } } }
    })
    w = area(); await flushPromises()
    await w.find('.orm-remove').trigger('click'); await flushPromises()
    expect(readOnly.value).toBe(true)
    expect(w.find('.orm-remove').exists()).toBe(false)
    expect(w.find('[data-test="ora-g-create"]').exists()).toBe(false)
  })
})

describe('usage', () => {
  it('sets OpenRouter\'s cost per day beside AADML\'s own, and lists every model', async () => {
    api.openRouterManagementOp.mockResolvedValue({ data: { data: [
      { date: '2026-11-29', model: 'a/x', provider_name: 'P', usage: 1.5, requests: 3, prompt_tokens: 10, completion_tokens: 5 },
      { date: '2026-11-29', model: 'b/y', provider_name: 'Q', usage: 0.5, requests: 1, prompt_tokens: 1, completion_tokens: 1 },
      { date: '2026-11-30', model: 'a/x', provider_name: 'P', usage: 2, requests: 2, prompt_tokens: 4, completion_tokens: 4 },
    ] } })
    api.openRouterManagementAadmlUsage.mockResolvedValue({ data: { days: [{ date: '2026-11-29', cost_usd: '1.80', requests: 4 }] } })
    w = mount(OpenRouterUsage); await flushPromises()
    const days = w.find('[data-test="oru-days"]').text()
    expect(days).toContain('$4.00')
    expect(days).toContain('$1.80')
    const rows = w.findAll('[data-test="oru-models"] tbody tr')
    expect(rows.map((r) => r.find('th').text())).toEqual(['a/x', 'b/y'])
    expect(w.find('svg[role="img"]').attributes('aria-label')).toContain('table below')
  })
})

describe('the page', () => {
  const connection = { id: 15, name: 'sajid', is_active: true }
  const added = { connection, has_key: true, added_at: '2026-11-30T10:00:00Z', expires_on: null, checked_at: '2026-11-30T10:00:00Z', account: 'personal', balance: { total_credits: '1', total_usage: '1', balance_usd: '0' } }
  it('puts every area in a tab of the same page; arrow keys move between tabs and a tab is built when first opened', async () => {
    api.openRouterManagementStatus.mockResolvedValue({ data: added })
    api.openRouterManagementKeys.mockResolvedValue({ data: { keys: [], aadml_key_known: true } })
    api.openRouterManagementOp.mockImplementation(async (op) => ({ data: { data: op === 'workspaces.list' ? [{ id: 'w1', name: 'Default' }] : [] } }))
    w = mount(AdminOpenRouterManagement, { attachTo: document.body, global: { stubs: { 'router-link': { template: '<a><slot /></a>' } } } }); await flushPromises()
    const tabs = w.findAll('[role="tab"]')
    expect(tabs.map((t) => t.text())).toEqual(['API keys', 'Rules', 'Usage', 'Workspaces', 'Provider keys', 'Logging', 'Presets', 'Organization'])
    expect(tabs[0].attributes('aria-selected')).toBe('true')
    expect(w.find('#orm-panel-rules').exists()).toBe(false)
    await tabs[0].trigger('keydown', { key: 'ArrowRight' }); await flushPromises()
    expect(w.find('[data-test="orm-tab-rules"]').attributes('aria-selected')).toBe('true')
    expect(w.find('[data-test="orm-tab-rules"]').attributes('tabindex')).toBe('0')
    expect(w.find('#orm-panel-rules').exists()).toBe(true)
    expect(window.location.hash).toBe('#tab-rules')
    expect(api.openRouterManagementOp).toHaveBeenCalledWith('guardrails.list', 'GET', { params: { workspace_id: 'w1' }, body: undefined })
    expect(api.openRouterManagementOp).toHaveBeenCalledWith('policies.budget.list', 'GET', { params: { workspace_id: 'w1' }, body: undefined })
  })
})
