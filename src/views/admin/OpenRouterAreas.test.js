// @vitest-environment jsdom
// Admin -> OpenRouter management, phases 2 and 3 (backend ADM-1396): every other area of the OpenRouter account on the
// same page, through the operations the server pins from OpenRouter's own API spec. The forms are drawn from
// OpenRouter's request schemas; every change asks first; a rule on AADML's own key asks again.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

const api = vi.hoisted(() => ({
  openRouterManagementStatus: vi.fn(), openRouterManagementKeys: vi.fn(), openRouterManagementOps: vi.fn(),
  openRouterManagementOpSchema: vi.fn(), openRouterManagementOp: vi.fn(), openRouterManagementUsageReport: vi.fn(),
  billingAdminCharges: vi.fn(), billingAdminSpendSummary: vi.fn(), billingAdminChargesCsv: vi.fn(),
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
import { HIDDEN, changedFields, cleanBody, controlOf, draftFrom, titleOf, unwrap, withRequiredOff } from './openRouterSchema'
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

  it('a required on/off setting left unticked is sent as false, only inside an object the body holds', () => {
    const POLICY = { type: 'object', required: ['name', 'config'], properties: {
      name: { type: 'string' },
      config: { type: 'object', required: ['limit_usd', 'include_byok_in_budgets'],
        properties: { limit_usd: { type: 'number' }, include_byok_in_budgets: { type: 'boolean' } } },
      extra: { type: 'object', required: ['on'], properties: { on: { type: 'boolean' } } },
      maybe: { type: ['boolean', 'null'] },
    } }
    expect(withRequiredOff({ name: 'Cap', config: { limit_usd: 1 } }, POLICY))
      .toEqual({ name: 'Cap', config: { limit_usd: 1, include_byok_in_budgets: false } })
    expect(withRequiredOff({ name: 'Cap', config: { limit_usd: 1, include_byok_in_budgets: true } }, POLICY).config.include_byok_in_budgets).toBe(true)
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

  it('a new policy gets its type; a change (PUT) never sends it, as the update schema of OpenRouter refuses it', async () => {
    const POLICY = { type: 'object', additionalProperties: false, required: ['name'],
      properties: { name: { type: 'string' }, limit_usd: { type: ['number', 'null'] } } }
    api.openRouterManagementOpSchema.mockResolvedValue({ data: { body: POLICY } })
    api.openRouterManagementOp.mockImplementation(async (op) => (op === 'guardrails.list'
      ? { data: { data: [{ id: 'p1', name: 'Cap', limit_usd: 5, policy_type: 'budget' }] } } : { data: { data: { id: 'p1' } } }))
    w = area({ defaults: { policy_type: 'budget' }, updateMode: 'put' }); await flushPromises()
    await w.find('[data-test="ora-g-item"] .btn').trigger('click'); await flushPromises()
    await w.find('#g-f-name').setValue('Cap 2')
    await w.find('[data-test="ora-g-form"]').trigger('submit'); await flushPromises()
    expect(api.openRouterManagementOp).toHaveBeenCalledWith('guardrails.update', 'PATCH', { params: { id: 'p1' }, body: { name: 'Cap 2', limit_usd: 5 } })
    await w.find('[data-test="ora-g-create"]').trigger('click'); await flushPromises()
    await w.find('#g-f-name').setValue('New')
    await w.find('[data-test="ora-g-form"]').trigger('submit'); await flushPromises()
    expect(api.openRouterManagementOp).toHaveBeenCalledWith('guardrails.create', 'POST', { params: {}, body: { name: 'New', policy_type: 'budget' } })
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

const day = (date, over = {}) => ({ date, openrouter_usd: '0', openrouter_aadml_key_usd: '0', openrouter_other_keys_usd: '0', recorded_usd: '0',
  billed_cost_usd: '0', charged_usd: '0', earned_usd: '0', charges: 0, unaccounted_usd: '0', ...over })
const REPORT = {
  first_day: '2026-11-01', last_day: '2026-11-30', days: 30, aadml_key_known: true, countries_truncated: false, countries_error: '',
  totals: { openrouter_account_usd: '178.550000', openrouter_aadml_key_usd: '178.550000', openrouter_other_keys_usd: '0',
    recorded_usd: '136.000000', billed_cost_usd: '120.000000', charged_usd: '144.000000', earned_usd: '24.000000', margin_pct: '20.0',
    recorded_not_billed_usd: '16.000000', unaccounted_usd: '42.550000', people_charged: 3, charges: 2 },
  daily: [day('2026-11-29', { openrouter_aadml_key_usd: '16.40', recorded_usd: '0.91', charged_usd: '1.10', earned_usd: '0.19', unaccounted_usd: '15.49' }),
    day('2026-11-30', { earned_usd: '-0.05' })],
  keys: [{ hash: 'h1', name: 'sajid-key', label: 'sk-or-v1-50e...c8e', disabled: false, in_use_by_aadml: true, cost_usd: '178.55', requests: 19372,
    countries: [{ country: 'US', cost_usd: '135.85', requests: 17667 }, { country: 'PK', cost_usd: '42.48', requests: 1688 }] },
  { hash: 'h2', name: 'local-dev-sajid-pc', label: 'sk-or-v1-625...c93', disabled: false, in_use_by_aadml: false, cost_usd: '0', requests: 0, countries: [] }],
  models: [{ model: 'anthropic/claude-sonnet-4.6', openrouter_usd: '19.80', openrouter_requests: 434, recorded_usd: '0', recorded_calls: 0,
    billed_cost_usd: '0', charged_usd: '0', earned_usd: '0', charges: 0, unaccounted_usd: '19.80' }],
}
// A ledger entry is named by its UUID (ADM-1452); the older page is read from the last one shown.
const ENTRY = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const USER = '00000000-0000-4000-8000-000000000007'
const CHARGE = (n) => ({ id: ENTRY(n), created_at: '2026-11-30T10:00:00Z', email: 'person@x.test', username: 'p', description: 'AI model: openai/gpt-x',
  model: 'openai/gpt-x', provider: 'openrouter', provider_cost_usd: '1.000000', amount_usd: '-1.200000' })

describe('usage: every OpenRouter usage traced', () => {
  beforeEach(() => {
    api.openRouterManagementUsageReport.mockResolvedValue({ data: REPORT })
    api.billingAdminSpendSummary.mockResolvedValue({ data: { groups: [{ key: { wallet__user_id: USER, wallet__user__email: 'person@x.test' }, count: 2, cost_usd: '1.0', charged_usd: '1.2', margin_usd: '0.2' }] } })
    api.billingAdminCharges.mockImplementation(async (params) => ({ data: params.before ? { charges: [CHARGE(1)], next_before: null } : { charges: [CHARGE(2)], next_before: ENTRY(2) } }))
  })

  it('shows the cards: OpenRouter charged, recorded, charged to people, earned and what is not accounted for', async () => {
    w = mount(OpenRouterUsage); await flushPromises()
    expect(w.find('[data-test="oru-kpi-openrouter"]').text()).toContain('$179')
    expect(w.find('[data-test="oru-kpi-charged"]').text()).toContain('3 people')
    expect(w.find('[data-test="oru-kpi-earned"]').text()).toContain('20.0% on cost')
    const gap = w.find('[data-test="oru-kpi-unaccounted"]')
    expect(gap.classes()).toContain('is-warn')
    expect(gap.text()).toContain('$42.55')
    expect(w.findAll('svg[role="img"]').length).toBe(2)
  })

  it('says where: each key with the countries its requests came from', async () => {
    w = mount(OpenRouterUsage); await flushPromises()
    const rows = w.findAll('[data-test="oru-keys"] tbody tr')
    expect(rows[0].text()).toContain("AADML's key")
    expect(rows[0].text()).toContain('US $135.85 (17,667) · PK $42.48 (1,688)')
    expect(rows[1].text()).toContain('Not used')
    expect(w.find('[data-test="oru-models"]').text()).toContain('anthropic/claude-sonnet-4.6')
  })

  it('asks the billing API for OpenRouter charges only, by person and every charge, in the same days', async () => {
    w = mount(OpenRouterUsage); await flushPromises()
    expect(api.billingAdminSpendSummary).toHaveBeenCalledWith({ provider_family: 'openrouter', date_from: '2026-11-01', date_to: '2026-11-30', group_by: 'user' })
    expect(api.billingAdminCharges).toHaveBeenCalledWith({ provider_family: 'openrouter', date_from: '2026-11-01', date_to: '2026-11-30' })
    expect(w.find('[data-test="oru-people"]').text()).toContain('person@x.test')
    expect(w.findAll('[data-test="oru-charge-rows"] tbody tr').length).toBe(1)
    await w.find('[data-test="oru-more"]').trigger('click'); await flushPromises()
    expect(api.billingAdminCharges).toHaveBeenLastCalledWith({ provider_family: 'openrouter', date_from: '2026-11-01', date_to: '2026-11-30', before: ENTRY(2) })
    expect(w.findAll('[data-test="oru-charge-rows"] tbody tr').length).toBe(2)
    expect(w.find('[data-test="oru-more"]').exists()).toBe(false)
    expect(w.find('[data-test="oru-charge-rows"]').text()).toContain('$0.20')
  })

  it('shows the days chosen: a quick choice or From and To, the same days for the report and the charges', async () => {
    w = mount(OpenRouterUsage); await flushPromises()
    const first = api.openRouterManagementUsageReport.mock.calls[0][0]
    expect(first.to).toBe(new Date().toISOString().slice(0, 10))
    expect((Date.parse(first.to) - Date.parse(first.from)) / 86400000 + 1).toBe(30)
    await w.find('[data-test="oru-preset-7"]').trigger('click'); await flushPromises()
    const seven = api.openRouterManagementUsageReport.mock.calls.at(-1)[0]
    expect((Date.parse(seven.to) - Date.parse(seven.from)) / 86400000 + 1).toBe(7)
    expect(w.find('[data-test="oru-preset-7"]').attributes('aria-pressed')).toBe('true')
    await w.find('[data-test="oru-from-day"]').setValue('2026-10-01')
    await w.find('[data-test="oru-to-day"]').setValue('2026-10-31')
    await w.find('[data-test="oru-range"]').trigger('submit'); await flushPromises()
    expect(api.openRouterManagementUsageReport).toHaveBeenLastCalledWith({ from: '2026-10-01', to: '2026-10-31' })
  })

  it('a range that cannot be shown says why and asks nothing', async () => {
    w = mount(OpenRouterUsage); await flushPromises()
    const calls = api.openRouterManagementUsageReport.mock.calls.length
    await w.find('[data-test="oru-from-day"]').setValue('2026-11-20')
    await w.find('[data-test="oru-to-day"]').setValue('2026-11-10')
    expect(w.find('[data-test="oru-range-problem"]').text()).toContain('on or before')
    expect(w.find('[data-test="oru-show"]').attributes('disabled')).toBeDefined()
    await w.find('[data-test="oru-from-day"]').setValue('2024-01-01')
    await w.find('[data-test="oru-to-day"]').setValue('2026-11-10')
    expect(w.find('[data-test="oru-range-problem"]').text()).toContain('366')
    await w.find('[data-test="oru-range"]').trigger('submit'); await flushPromises()
    expect(api.openRouterManagementUsageReport.mock.calls.length).toBe(calls)
  })

  it('exports the same OpenRouter charges as CSV', async () => {
    api.billingAdminChargesCsv.mockResolvedValue({ data: new Blob(['id,amount_usd'], { type: 'text/csv' }) })
    URL.createObjectURL = vi.fn(() => 'blob:x')
    URL.revokeObjectURL = vi.fn()
    w = mount(OpenRouterUsage); await flushPromises()
    await w.find('[data-test="oru-csv"]').trigger('click'); await flushPromises()
    expect(api.billingAdminChargesCsv).toHaveBeenCalledWith({ provider_family: 'openrouter', date_from: '2026-11-01', date_to: '2026-11-30' })
  })
})

describe('the page', () => {
  const connection = { id: '00000000-0000-4000-8000-000000000015', name: 'sajid', is_active: true }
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
