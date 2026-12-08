// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

vi.mock('vue-router', () => ({ useRoute: () => ({ query: {} }), useRouter: () => ({ replace: vi.fn() }),
  RouterLink: { template: '<a><slot /></a>' } }))
const api = vi.hoisted(() => ({
  billingAdminSpendSummary: vi.fn(),
  billingAdminCharges: vi.fn(),
  billingAdminChargesCsv: vi.fn(),
  billingAdminSettings: vi.fn(),
  billingAdminSaveSettings: vi.fn(),
  billingAdminWallets: vi.fn(),
  billingAdminWallet: vi.fn(),
  billingAdminAdjust: vi.fn(),
  billingAdminCreditRender: vi.fn(),
  billingAdminPricingCoverage: vi.fn(),
  billingAdminRevenue: vi.fn(),
}))
vi.mock('../../services/api', () => ({ default: api }))
const notifyMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('../../composables/useNotify', () => ({ notify: notifyMock }))

import AdminBilling from './AdminBilling.vue'

const USER = '00000000-0000-4000-8000-000000000007'
const ADMIN = '00000000-0000-4000-8000-000000000002'
const AGENT = '00000000-0000-4000-8000-000000000003'
const CONV = '00000000-0000-4000-8000-000000000012'
const LOG = '00000000-0000-4000-8000-000000000099'
const ENTRY = '00000000-0000-4000-8000-000000000031'
const VIDEO_ENTRY = '00000000-0000-4000-8000-000000000041'
const VIDEO_LOG = '00000000-0000-4000-8000-000000000120'
const WALLET = '00000000-0000-4000-8000-000000000001'
const WALLET_ORG = '00000000-0000-4000-8000-000000000004'
const PROVIDER_1 = '00000000-0000-4000-8000-000000000001'
const PROVIDER_2 = '00000000-0000-4000-8000-000000000002'
const CREDIT_ENTRY = '00000000-0000-4000-8000-000000000077'
const OLD_CREDIT_ENTRY = '00000000-0000-4000-8000-000000000005'

const summary = { group_by: 'user', total_charged_usd: '0.7', total_cost_usd: '0.56', total_margin_usd: '0.14',
  groups: [{ key: { acting_user_id: USER, acting_user__username: 'ben', acting_user__email: 'ben@x.com' }, count: 1,
    charged_usd: '0.5', cost_usd: '0.4', margin_usd: '0.1', prompt_tokens: 100, completion_tokens: 50 }] }
const charge = { id: ENTRY, created_at: '2026-10-27T10:00:00Z', kind: 'charge', usage_kind: 'llm', user_id: USER, username: 'ben',
  email: 'ben@x.com', amount_usd: '-0.5', provider_cost_usd: '0.4', markup: '1.25', balance_after_usd: '0.5',
  description: 'AI model: m-a', provider: 'openrouter', model: 'm-a', agent_id: AGENT, agent_name: 'Helper',
  conversation_id: CONV, billing_run_id: 'r1', prompt_tokens: 100, completion_tokens: 50, source_type: 'llm_request_log',
  source_id: LOG, llm_request_log_id: LOG, reason: '', actor_id: null, idempotency_key: `llm:${LOG}` }

const settings = () => ({ markup: '1.25', min_topup_usd: '5', max_topup_usd: '500', preset_amounts: [10, 25],
  starting_credit_usd: '1', low_balance_usd: '2', training_photo_call_usd: '0.002',
  training_chat_input_per_1m_usd: '0.15', training_chat_output_per_1m_usd: null, training_code_read_photo_calls: '0.1' })

let w
beforeEach(() => {
  vi.clearAllMocks()
  api.billingAdminSpendSummary.mockResolvedValue({ data: summary })
  api.billingAdminCharges.mockResolvedValue({ data: { charges: [charge], next_before: null } })
  api.billingAdminSettings.mockResolvedValue({ data: { settings: settings() } })
  api.billingAdminSaveSettings.mockResolvedValue({ data: { settings: settings() } })
  api.billingAdminWallets.mockResolvedValue({ data: { wallets: [{ wallet_id: WALLET, organization: { id: WALLET_ORG, name: 'ben', is_personal: false }, owner_id: USER, username: 'ben', email: 'ben@example.test', balance_usd: '0.00000017', held_usd: '2' }], next_before: null } })
  api.billingAdminWallet.mockResolvedValue({ data: { wallet_id: WALLET, organization: { id: WALLET_ORG, name: 'ben', is_personal: false }, owner_id: USER, username: 'ben', email: 'ben@example.test', wallet: { balance_usd: '0.00000017' }, entries: [charge], holds: [], next_before: null } })
  api.billingAdminPricingCoverage.mockResolvedValue({ data: { total: 3, missing: 1, models: [
    { provider_id: PROVIDER_1, model_id: 'paid', name: 'Paid model', status: 'priced', price: { per_item_usd: '0.01' } },
    { provider_id: PROVIDER_1, model_id: 'missing', name: 'Unpriced model', status: 'missing' },
    { provider_id: PROVIDER_2, model_id: 'local', name: 'Local model', status: 'local_free' },
  ] } })
  api.billingAdminRevenue.mockResolvedValue({ data: { charged_usd: '0.00000017', provider_cost_usd: '0.00000014', by_usage_kind: { llm: { cost_usd: '0.00000014', charged_usd: '0.00000017' } } } })
})
afterEach(() => w?.unmount())

describe('Admin billing: every cent traced', () => {
  it('drops a late usage response after a newer filter request has completed', async () => {
    let resolveOld
    api.billingAdminSpendSummary.mockReturnValueOnce(new Promise(resolve => { resolveOld = resolve }))
    w = mount(AdminBilling); await flushPromises()
    api.billingAdminSpendSummary.mockResolvedValueOnce({ data: { ...summary, total_charged_usd: '9' } })
    await w.find('input[placeholder="Anyone"]').setValue('new person')
    await w.find('form.usage-filters').trigger('submit'); await flushPromises()
    expect(w.find('.usage-kpis').text()).toContain('$9.00')
    resolveOld({ data: summary }); await flushPromises()
    expect(w.find('.usage-kpis').text()).toContain('$9.00')
    expect(w.find('.usage-kpis').text()).not.toContain('$0.70')
  })

  it('offers an inline retry for failed usage without showing a false empty state', async () => {
    api.billingAdminCharges.mockRejectedValueOnce(new Error('unavailable'))
    w = mount(AdminBilling); await flushPromises()
    expect(w.get('.billing-load-error').text()).toContain('Could not load usage')
    expect(w.find('[aria-label="Loading usage totals"]').exists()).toBe(false)
    expect(w.text()).not.toContain('No entries.')
    await w.get('.billing-load-error button').trigger('click'); await flushPromises()
    expect(w.find('.billing-load-error').exists()).toBe(false)
    expect(w.find('.usage-kpis').text()).toContain('$0.70')
  })

  it('blocks duplicate adjustments and respects leaving the wallet while a save completes', async () => {
    let finish
    api.billingAdminAdjust.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    w = mount(AdminBilling); await flushPromises()
    await w.find('#tab-wallets').trigger('click'); await flushPromises()
    await w.find('button[aria-label="Open wallet of ben"]').trigger('click'); await flushPromises()
    await w.findAll('.adjust input')[0].setValue('5')
    await w.findAll('.adjust input')[1].setValue('Customer service credit')
    await w.find('.adjust').trigger('submit')
    await w.find('.adjust').trigger('submit')
    expect(api.billingAdminAdjust).toHaveBeenCalledExactlyOnceWith(WALLET, '5', 'Customer service credit')   // the wallet id
    await w.find('.back').trigger('click')
    finish({ data: {} }); await flushPromises()
    expect(w.find('.wallet-toolbar').exists()).toBe(true)
    expect(w.find('.who').exists()).toBe(false)
  })
  it('keeps advanced filters in the query and clears them together', async () => {
    w = mount(AdminBilling); await flushPromises()
    await w.find('input[placeholder="e.g. openrouter"]').setValue('openrouter')
    await w.find('input[placeholder="exact model id"]').setValue('model-a')
    await w.find('form.usage-filters').trigger('submit'); await flushPromises()
    expect(api.billingAdminCharges).toHaveBeenLastCalledWith({ kind: 'charge', provider: 'openrouter', model: 'model-a' })
    await w.findAll('button').find(b => b.text() === 'Clear').trigger('click'); await flushPromises()
    expect(api.billingAdminCharges).toHaveBeenLastCalledWith({ kind: 'charge' })
  })

  it('supports keyboard navigation and activates the corresponding panel', async () => {
    w = mount(AdminBilling, { attachTo: document.body }); await flushPromises()
    await w.find('#tab-usage').trigger('keydown', { key: 'End' }); await flushPromises()
    expect(w.find('#tab-revenue').attributes('aria-selected')).toBe('true')
    expect(document.activeElement.id).toBe('tab-revenue')
    expect(w.find('#panel-revenue').exists()).toBe(true)
    await w.find('#tab-revenue').trigger('keydown', { key: 'ArrowRight' }); await flushPromises()
    expect(w.find('#tab-usage').attributes('tabindex')).toBe('0')
    expect(w.find('#tab-settings').attributes('tabindex')).toBe('-1')
  })

  it('opens wallet details without changing a balance and returns to the list', async () => {
    w = mount(AdminBilling); await flushPromises()
    await w.find('#tab-wallets').trigger('click'); await flushPromises()
    await w.find('button[aria-label="Open wallet of ben"]').trigger('click'); await flushPromises()
    expect(w.find('.big').text()).toBe('$0.00000017')
    expect(w.find('.adjust button[type="submit"]').attributes('disabled')).toBeDefined()
    expect(api.billingAdminAdjust).not.toHaveBeenCalled()
    await w.find('.back').trigger('click')
    expect(w.find('.wallet-toolbar').exists()).toBe(true)
  })

  it('separates missing prices from priced and free local models', async () => {
    w = mount(AdminBilling); await flushPromises()
    await w.find('#tab-pricing').trigger('click'); await flushPromises()
    expect(w.findAll('.coverage-kpis strong').map(e => e.text())).toEqual(['3', '1', '1'])
    expect(w.find('#panel-pricing tbody').text()).toContain('Unpriced model')
    expect(w.find('#panel-pricing tbody').text()).not.toContain('Local model')
    await w.findAll('#panel-pricing .chip')[1].trigger('click')
    expect(w.find('#panel-pricing tbody').text()).toContain('Free (local)')
  })

  it('preserves sub-cent revenue and scales comparison bars without invalid widths', async () => {
    w = mount(AdminBilling); await flushPromises()
    await w.find('#tab-revenue').trigger('click'); await flushPromises()
    expect(w.find('.revenue-kpis').text()).toContain('$0.00000017')
    expect(w.find('.revenue-kpis').text()).toContain('$0.00000003')
    expect(w.find('.chart-bar.charged').attributes('style')).toContain('width: 100%')
    api.billingAdminRevenue.mockResolvedValue({ data: { by_usage_kind: {} } })
    await w.find('.days select').setValue(7); await flushPromises()
    expect(api.billingAdminRevenue).toHaveBeenLastCalledWith(7)
    expect(w.find('.usage-chart').exists()).toBe(false)
    expect(w.text()).toContain('No usage in this period.')
  })
  it('opens on Usage & charges with totals, groups and every entry', async () => {
    w = mount(AdminBilling); await flushPromises()
    expect(api.billingAdminSpendSummary).toHaveBeenCalledWith({ kind: 'charge', group_by: 'user' })
    expect(api.billingAdminCharges).toHaveBeenCalledWith({ kind: 'charge' })
    expect(w.text()).toContain('$0.70')                  // charged
    expect(w.text()).toContain('ben (ben@x.com)')
    expect(w.text()).toContain('m-a')
  })

  it('a group narrows the entries to it, and an entry opens its full trace', async () => {
    w = mount(AdminBilling); await flushPromises()
    await w.findAll('tr.clickable')[0].trigger('click')    // the person 'ben'
    await flushPromises()
    expect(api.billingAdminCharges).toHaveBeenLastCalledWith({ kind: 'charge', user: USER })
    const entry = w.findAll('tr.clickable').find(r => r.text().includes('AI model: m-a'))
    await entry.trigger('click')
    const trace = w.find('.trace').text()
    expect(trace).toContain(`request log #${LOG}`)
    expect(trace).toContain('cost $0.4 × markup 1.25 = -0.5')
    expect(trace).toContain('Helper')
  })

  it('names an agent group by its name or "Unnamed agent", never "Agent <id>"; a chat group still shows its id (ADM-1452)', async () => {
    const group = (key) => ({ key, count: 1, charged_usd: '0.5', cost_usd: '0.4', margin_usd: '0.1', prompt_tokens: 1, completion_tokens: 1 })
    w = mount(AdminBilling); await flushPromises()
    api.billingAdminSpendSummary.mockResolvedValueOnce({ data: { ...summary, group_by: 'agent', groups: [
      group({ agent_id: AGENT, agent_name: 'Helper' }), group({ agent_id: ADMIN, agent_name: '' }), group({ agent_id: null })] } })
    await w.findAll('.chip').find(b => b.text() === 'Agent').trigger('click'); await flushPromises()
    const agents = w.findAll('tr.clickable').map(r => r.find('td').text())
    expect(agents.slice(0, 3)).toEqual(['Helper', 'Unnamed agent', 'No agent'])
    expect(w.text()).not.toContain(`Agent ${ADMIN}`)
    api.billingAdminSpendSummary.mockResolvedValueOnce({ data: { ...summary, group_by: 'conversation', groups: [group({ conversation_id: CONV })] } })
    await w.findAll('.chip').find(b => b.text() === 'Chat').trigger('click'); await flushPromises()
    expect(w.findAll('tr.clickable')[0].find('td').text()).toBe(`Chat ${CONV}`)
  })
})

describe('Admin billing settings: Training API prices', () => {
  async function openSettings() {
    w = mount(AdminBilling, { attachTo: document.body }); await flushPromises()
    await w.find('#tab-settings').trigger('click'); await flushPromises()
  }

  it('shows the three prices as loaded, each with its label and help', async () => {
    await openSettings()
    expect(w.find('fieldset legend').text()).toBe('Training API prices')
    const photo = w.find('#f-training_photo_call_usd')
    expect(photo.element.value).toBe('0.002')
    expect(w.find('#f-training_chat_input_per_1m_usd').element.value).toBe('0.15')
    expect(w.find('#f-training_chat_output_per_1m_usd').element.value).toBe('')    // null: not set
    expect(w.find('label[for="f-training_photo_call_usd"]').text()).toContain('Cost of one photo call')
    expect(photo.attributes('aria-describedby')).toBe('h-training_photo_call_usd')
    expect(w.find('#h-training_photo_call_usd').text()).toContain('Empty: photo calls are refused.')
    expect(w.find('#h-training_chat_output_per_1m_usd').text()).toContain('Empty: chat calls are refused.')
  })

  it('an emptied price is sent as null, never 0; a set one as its number string', async () => {
    await openSettings()
    await w.find('#f-training_photo_call_usd').setValue('   ')
    await w.find('#f-training_chat_output_per_1m_usd').setValue('0.6')
    await w.find('form.grid-form').trigger('submit'); await flushPromises()
    const sent = api.billingAdminSaveSettings.mock.calls[0][0]
    expect(sent.training_photo_call_usd).toBeNull()
    expect(sent.training_chat_input_per_1m_usd).toBe('0.15')
    expect(sent.training_chat_output_per_1m_usd).toBe('0.6')
    expect(sent.markup).toBe('1.25')                       // the other settings still go with it
  })

  it('shows and sends the barcode read price in photo calls, a required number', async () => {
    await openSettings()
    const field = w.find('#f-training_code_read_photo_calls')
    expect(field.element.value).toBe('0.1')
    expect(w.find('label[for="f-training_code_read_photo_calls"]').text()).toContain('Barcode read (photo calls)')
    expect(w.find('#h-training_code_read_photo_calls').text()).toContain('0.1 is a tenth of the photo call price')
    await field.setValue(' 0.05 ')
    await w.find('form.grid-form').trigger('submit'); await flushPromises()
    expect(api.billingAdminSaveSettings.mock.calls[0][0].training_code_read_photo_calls).toBe('0.05')
  })

  it('a 400 field error is shown next to that field and tied to it', async () => {
    api.billingAdminSaveSettings.mockRejectedValue({ response: { status: 400,
      data: { error: 'invalid', fields: { training_chat_input_per_1m_usd: 'At most 1000.' } } } })
    await openSettings()
    await w.find('#f-training_chat_input_per_1m_usd').setValue('5000')
    await w.find('form.grid-form').trigger('submit'); await flushPromises()
    const err = w.find('#e-training_chat_input_per_1m_usd')
    expect(err.exists()).toBe(true)
    expect(err.text()).toBe('At most 1000.')
    expect(err.attributes('role')).toBe('alert')
    expect(err.element.closest('label').getAttribute('for')).toBe('f-training_chat_input_per_1m_usd')
    const input = w.find('#f-training_chat_input_per_1m_usd')
    expect(input.attributes('aria-invalid')).toBe('true')
    expect(input.attributes('aria-describedby')).toBe('h-training_chat_input_per_1m_usd e-training_chat_input_per_1m_usd')
    expect(w.find('#e-training_photo_call_usd').exists()).toBe(false)
  })
})

// ADM-1260: a staff refund of a poor render, from the charge's trace, in the admin popup (never a native dialog).
describe('Admin billing: refund a poor render', () => {
  const videoCharge = { ...charge, id: VIDEO_ENTRY, usage_kind: 'video', description: 'Video job 6f1c', amount_usd: '-0.5',
    source_type: 'llm_request_log', source_id: VIDEO_LOG, video_job_id: '6f1c0000-0000-4000-8000-000000000001', render_credit: null }

  async function openTrace() {
    api.billingAdminCharges.mockResolvedValue({ data: { charges: [videoCharge, charge], next_before: null } })
    w = mount(AdminBilling, { attachTo: document.body }); await flushPromises()
    await w.findAll('tr.clickable').find(r => r.text().includes('Video job 6f1c')).trigger('click')
  }

  it('offers the refund only on a video job charge, and opens the popup with what it charged', async () => {
    const nativePrompt = vi.spyOn(window, 'prompt').mockImplementation(() => null)
    await openTrace()
    expect(w.findAll('[data-test="render-refund-open"]')).toHaveLength(1)
    await w.get('[data-test="render-refund-open"]').trigger('click')
    const dialog = w.get('[data-test="render-refund-dialog"]')
    expect(dialog.attributes('role')).toBe('dialog')
    expect(dialog.attributes('aria-modal')).toBe('true')
    expect(dialog.classes()).toContain('admin-dialog')
    expect(dialog.text()).toContain('ben was charged $0.5')
    expect(w.get('[data-test="render-refund-amount"]').element.value).toBe('0.5')
    expect(nativePrompt).not.toHaveBeenCalled()
    nativePrompt.mockRestore()
    await w.findAll('.refund-actions button').find(b => b.text() === 'Cancel').trigger('click')
    expect(w.find('[data-test="render-refund-dialog"]').exists()).toBe(false)
  })

  it('offers no refund on a charge that is not a video job', async () => {
    w = mount(AdminBilling); await flushPromises()
    await w.findAll('tr.clickable').find(r => r.text().includes('AI model: m-a')).trigger('click')
    expect(w.find('[data-test="render-refund"]').exists()).toBe(false)
  })

  it('needs a written reason and refuses more than the charge before sending anything', async () => {
    await openTrace()
    await w.get('[data-test="render-refund-open"]').trigger('click')
    await w.get('[data-test="render-refund-dialog"]').trigger('submit'); await flushPromises()
    expect(w.text()).toContain('Write at least 10 characters.')
    await w.get('[data-test="render-refund-amount"]').setValue('0.6')
    await w.get('[data-test="render-refund-reason"]').setValue('The face melts at 0:03.')
    await w.get('[data-test="render-refund-dialog"]').trigger('submit'); await flushPromises()
    expect(w.text()).toContain('At most $0.5, what this render charged.')
    expect(w.get('[data-test="render-refund-amount"]').attributes('aria-invalid')).toBe('true')
    expect(api.billingAdminCreditRender).not.toHaveBeenCalled()
  })

  it('sends the job, amount and reason once, then shows the refund on the charge', async () => {
    let resolve
    api.billingAdminCreditRender.mockReturnValue(new Promise(r => { resolve = r }))
    await openTrace()
    await w.get('[data-test="render-refund-open"]').trigger('click')
    await w.get('[data-test="render-refund-amount"]').setValue('0.25')
    await w.get('[data-test="render-refund-reason"]').setValue('  The face melts at 0:03.  ')
    await w.get('[data-test="render-refund-dialog"]').trigger('submit')
    await w.get('[data-test="render-refund-dialog"]').trigger('submit')          // a double click sends once
    expect(api.billingAdminCreditRender).toHaveBeenCalledTimes(1)
    expect(api.billingAdminCreditRender).toHaveBeenCalledWith(videoCharge.video_job_id, '0.25', 'The face melts at 0:03.')
    expect(w.get('[data-test="render-refund-submit"]').attributes('disabled')).toBeDefined()
    resolve({ data: { credited_usd: '0.25', entry: { id: CREDIT_ENTRY, reason: 'The face melts at 0:03.', actor_id: ADMIN, created_at: '2026-11-17T10:00:00Z' } } })
    await flushPromises()
    expect(w.find('[data-test="render-refund-dialog"]').exists()).toBe(false)
    expect(notifyMock.success).toHaveBeenCalledWith('Refunded $0.25 to the balance')
    const trace = w.get('[data-test="render-refund"]').text()
    expect(trace).toContain(`$0.25 refunded to the balance by user ${ADMIN}`)
    expect(trace).toContain('The face melts at 0:03.')
    expect(w.find('[data-test="render-refund-open"]').exists()).toBe(false)
  })

  it('keeps the popup open with the server\'s reason when the refund is refused', async () => {
    api.billingAdminCreditRender.mockRejectedValue({ response: { status: 409, data: { error: 'already_credited',
      detail: 'This job was already credited. A job is credited once.' } } })
    await openTrace()
    await w.get('[data-test="render-refund-open"]').trigger('click')
    await w.get('[data-test="render-refund-reason"]').setValue('The face melts at 0:03.')
    await w.get('[data-test="render-refund-dialog"]').trigger('submit'); await flushPromises()
    expect(w.get('[data-test="render-refund-error"]').text()).toContain('already credited')
    expect(w.get('[data-test="render-refund-submit"]').attributes('disabled')).toBeUndefined()
  })

  it('shows a refund already made instead of the button', async () => {
    api.billingAdminCharges.mockResolvedValue({ data: { charges: [{ ...videoCharge, render_credit: { entry_id: OLD_CREDIT_ENTRY,
      amount_usd: '0.5', reason: 'Cut-off frame at the end.', actor_id: ADMIN, created_at: '2026-11-17T10:00:00Z' } }], next_before: null } })
    w = mount(AdminBilling); await flushPromises()
    await w.findAll('tr.clickable').find(r => r.text().includes('Video job 6f1c')).trigger('click')
    expect(w.get('[data-test="render-refund"]').text()).toContain(`$0.5 refunded to the balance by user ${ADMIN}`)
    expect(w.find('[data-test="render-refund-open"]').exists()).toBe(false)
  })
})
