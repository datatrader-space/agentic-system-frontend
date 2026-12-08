// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const query = vi.hoisted(() => ({ value: {} }))
const replace = vi.fn()
vi.mock('vue-router', () => ({ useRoute: () => ({ query: query.value }), useRouter: () => ({ replace }) }))
const api = vi.hoisted(() => ({
  billingWallet: vi.fn(),
  billingEntries: vi.fn(() => Promise.resolve({ data: { entries: [], next_before: null } })),
  billingTopUp: vi.fn(),
  billingTopUpStatus: vi.fn(),
  billingAutoTopUp: vi.fn(),
  billingAutoTopUpSetup: vi.fn(),
  billingAutoTopUpSave: vi.fn(),
  billingAutoTopUpOff: vi.fn(),
  billingAutoTopUpRemoveCard: vi.fn(),
  billingAutoTopUpOffLink: vi.fn(),
  billingUsage: vi.fn(() => Promise.resolve({ data: { groups: [], total_charged_usd: '0.00' } })),
  billingSetOrgLimit: vi.fn(),
  billingSetWorkspaceLimit: vi.fn(),
  billingMemberSpend: vi.fn(() => Promise.resolve({ data: { can_manage: true, members: [
    { user: { id: 5, name: 'Ben', email: 'ben@x.com' }, role: 'member', spent_usd: '2.00', held_usd: '0.00',
      monthly_limit_usd: null, paused: false }] } })),
  billingSetMemberLimit: vi.fn(),
}))
vi.mock('../services/api', () => ({ default: api }))
vi.mock('../composables/useNotify', () => ({ notify: { error: vi.fn(), success: vi.fn() } }))
const confirm = vi.hoisted(() => vi.fn())
vi.mock('../composables/useConfirm', () => ({ confirm }))

import Billing from './Billing.vue'

const OWNER = { id: 3, name: 'Acme', is_personal: false, role: 'owner', can_top_up: true, can_read_org: true,
  can_read_workspace: true, can_manage_limits: true }
const LIMITS = {
  month: '2026-12',
  organization: { monthly_limit_usd: '100.00', used_usd: '12.00', can_manage: true },
  workspace: { monthly_limit_usd: null, paused: false, used_usd: '4.00', can_manage: true },
  member: { monthly_limit_usd: '10.00', paused: false, used_usd: '1.50' },
}
const wallet = (balance, extra = {}) => ({ data: {
  wallet: { balance_usd: balance, balance_exact_usd: balance, held_usd: '0.00', available_usd: balance },
  settings: { min_topup_usd: '5.00', max_topup_usd: '500.00', preset_amounts: [5, 10, 25, 50], low_balance_usd: '1.00' },
  organization: OWNER, workspace: { id: 9, name: 'Design' }, limits: LIMITS,
  payments_configured: true, topups: [], ...extra } })

// GET /api/billing/auto-topup/ (ADM-1436): off and never set up unless a test says otherwise.
const autoState = (over = {}, extra = {}) => ({
  auto_topup: { enabled: false, threshold_usd: null, amount_usd: null, monthly_cap_usd: null, max_per_day: 3,
    card: null, last_failure: null, spent_this_month_usd: '0.00', pending_usd: '0.00', updated_at: null, ...over },
  can_manage: true,
  limits: { min_threshold_usd: '5.00', max_threshold_usd: '1000.00', min_amount_usd: '10.00', max_amount_usd: '500.00',
    max_monthly_cap_usd: '10000.00', default_max_per_day: 3, max_per_day_max: 10 },
  payments_configured: true, available: true, ...extra })
const ON = { enabled: true, threshold_usd: '10.00', amount_usd: '25.00', monthly_cap_usd: '100.00', max_per_day: 3,
  card: { brand: 'visa', last4: '4242' }, spent_this_month_usd: '25.00', updated_at: '2026-12-03T10:00:00Z' }
const autoSection = () => w.find('#auto-topup')
const button = (text) => autoSection().findAll('button').find((b) => b.text().includes(text))

let w
beforeEach(() => {
  vi.clearAllMocks(); vi.useRealTimers(); query.value = {}
  api.billingWallet.mockResolvedValue(wallet('3.00'))
  api.billingAutoTopUp.mockResolvedValue({ data: autoState() })
})
afterEach(() => { w?.unmount(); vi.useRealTimers() })

describe('Billing', () => {
  it('shows the balance and says when it is empty', async () => {
    api.billingWallet.mockResolvedValue(wallet('0.00'))
    w = mount(Billing); await flushPromises()
    expect(w.find('.balance').text()).toBe('$0.00')
    expect(w.text()).toContain('Your balance is empty')
  })

  it('a charge too small for four places reads as less than $0.0001, never as $0.0000', async () => {
    api.billingWallet.mockResolvedValue(wallet('12.01'))
    const entry = (id, amount) => ({ id, kind: 'charge', usage_kind: 'embedding', amount_usd: amount,
      balance_after_usd: '12.01', description: 'Embeddings: text-embedding-3-small', created_at: '2026-11-20T08:49:00Z' })
    api.billingEntries.mockResolvedValueOnce({ data: {
      entries: [entry(1, '-0.0000030'), entry(2, '-0.0012'), entry(3, '-0.18')], next_before: null } })
    w = mount(Billing); await flushPromises()
    expect(w.findAll('.amt').map((a) => a.text().split(' ')[0])).toEqual(['−<$0.0001', '−$0.0012', '−$0.18'])
  })

  it('tops up a preset amount through Stripe, and never credits by itself', async () => {
    api.billingWallet.mockResolvedValue(wallet('3.00'))
    api.billingTopUp.mockReturnValue(new Promise(() => {}))
    w = mount(Billing); await flushPromises()
    await w.findAll('.preset')[2].trigger('click')                  // $25
    expect(w.find('button[type="submit"]').text()).toContain('Add $25')
    await w.find('form.topup').trigger('submit')
    expect(api.billingTopUp).toHaveBeenCalledWith('25')
    expect(w.find('.balance').text()).toBe('$3.00')
  })

  it('refuses a custom amount outside the limits before asking the server', async () => {
    api.billingWallet.mockResolvedValue(wallet('3.00'))
    w = mount(Billing); await flushPromises()
    const input = w.find('#topup-amount')
    await input.trigger('focus'); await input.setValue('2'); await input.trigger('blur')
    expect(w.text()).toContain('The smallest top-up is $5.00.')
    expect(w.find('button[type="submit"]').attributes('disabled')).toBeDefined()
    await input.setValue('12.345'); await input.trigger('blur')
    expect(w.text()).toContain('Enter dollars')
  })

  it('has no top-up form when payments are not configured', async () => {
    api.billingWallet.mockResolvedValue(wallet('1.00', { payments_configured: false }))
    w = mount(Billing); await flushPromises()
    expect(w.find('form.topup').exists()).toBe(false)
    expect(w.text()).toContain('Payments are not configured yet')
  })

  it('back from Stripe, it waits for the confirmation before saying the money arrived', async () => {
    query.value = { status: 'success', topup: '7' }
    api.billingWallet.mockResolvedValue(wallet('1.00'))
    api.billingTopUpStatus.mockResolvedValue({ data: { topup: { status: 'paid', amount_usd: '10.00' },
      wallet: { balance_usd: '11.00', balance_exact_usd: '11', held_usd: '0.00', available_usd: '11.00' } } })
    w = mount(Billing); await flushPromises()
    expect(api.billingTopUpStatus).toHaveBeenCalledWith('7')
    expect(w.text()).toContain('$10.00 was added to your balance.')
    expect(w.find('.balance').text()).toBe('$11.00')
  })

  it('names the organization that pays and the active workspace', async () => {
    api.billingWallet.mockResolvedValue(wallet('3.00'))
    w = mount(Billing); await flushPromises()
    expect(w.find('[data-test="scope-line"]').text()).toContain('Acme')
    expect(w.find('[data-test="scope-line"]').text()).toContain('Design')
  })

  // ADM-1418: "your personal organization" only for its owner; a member of another person's personal org sees its name.
  it("names another person's personal org to a member, and says 'your personal organization' to its owner", async () => {
    const theirs = { ...OWNER, name: "owner@example.test's Organization", is_personal: true, role: 'member' }
    api.billingWallet.mockResolvedValue(wallet('3.00', { organization: theirs }))
    w = mount(Billing); await flushPromises()
    expect(w.find('[data-test="scope-line"]').text()).toContain("owner@example.test's Organization")
    expect(w.find('[data-test="scope-line"]').text()).not.toContain('your personal organization')
    w.unmount()
    api.billingWallet.mockResolvedValue(wallet('3.00', { organization: { ...theirs, role: 'owner' } }))
    w = mount(Billing); await flushPromises()
    expect(w.find('[data-test="scope-line"]').text()).toContain('your personal organization')
  })

  it('a member sees no top-up form and only their own spend', async () => {
    const member = { ...OWNER, role: 'member', can_top_up: false, can_read_org: false, can_read_workspace: false,
      can_manage_limits: false }
    api.billingWallet.mockResolvedValue(wallet('3.00', { organization: member, limits: {
      ...LIMITS, organization: { monthly_limit_usd: null, used_usd: null, can_manage: false },
      workspace: { ...LIMITS.workspace, can_manage: false } } }))
    w = mount(Billing); await flushPromises()
    expect(w.find('form.topup').exists()).toBe(false)
    expect(w.find('[data-test="no-topup"]').text()).toContain('Ask one of them')
    expect(api.billingEntries).toHaveBeenCalledWith(expect.objectContaining({ scope: 'mine' }))
    expect(api.billingUsage).toHaveBeenCalledWith(expect.objectContaining({ scope: 'mine' }))
    expect(w.find('#org-limit').exists()).toBe(false)
    expect(w.find('#ws-limit').exists()).toBe(false)
  })

  it('an owner reads the whole organization and switches to this workspace', async () => {
    api.billingWallet.mockResolvedValue(wallet('3.00'))
    w = mount(Billing); await flushPromises()
    expect(api.billingEntries).toHaveBeenCalledWith(expect.objectContaining({ scope: 'org' }))
    const chip = w.findAll('[data-test="usage"] .chip').find(c => c.text() === 'This workspace')
    await chip.trigger('click'); await flushPromises()
    expect(api.billingUsage).toHaveBeenLastCalledWith(expect.objectContaining({ scope: 'workspace' }))
    expect(api.billingEntries).toHaveBeenLastCalledWith(expect.objectContaining({ scope: 'workspace' }))
  })

  it('an owner saves the workspace limit and is told when the server refuses it', async () => {
    api.billingWallet.mockResolvedValue(wallet('3.00'))
    api.billingSetWorkspaceLimit.mockRejectedValueOnce({ response: { data: {
      detail: "A workspace's limit cannot be above its organization's ($100.00)." } } })
    w = mount(Billing); await flushPromises()
    await w.find('#ws-limit').setValue('150')
    await w.findAll('.limit-edit')[1].trigger('submit'); await flushPromises()
    expect(api.billingSetWorkspaceLimit).toHaveBeenCalledWith('150', false)
    expect(w.text()).toContain('cannot be above its organization')
    api.billingSetWorkspaceLimit.mockResolvedValueOnce({ data: { limits: {
      ...LIMITS, workspace: { ...LIMITS.workspace, monthly_limit_usd: '50.00' } } } })
    await w.find('#ws-limit').setValue('50')
    await w.findAll('.limit-edit')[1].trigger('submit'); await flushPromises()
    expect(w.find('[data-test="limits"]').text()).toContain('$50.00 a month')
  })

  it('an owner sets the limit of a member in the active workspace', async () => {
    api.billingWallet.mockResolvedValue(wallet('3.00'))
    api.billingSetMemberLimit.mockResolvedValue({ data: { user: { id: 5, name: 'Ben', email: 'ben@x.com' },
      spent_usd: '2.00', held_usd: '0.00', monthly_limit_usd: '20.00', paused: true } })
    w = mount(Billing); await flushPromises()
    expect(api.billingMemberSpend).toHaveBeenCalledWith(9)
    await w.find('#member-limit-5').setValue('20')
    await w.find('[data-test="members"] input[type="checkbox"]').setValue(true)
    await w.find('[data-test="members"] form').trigger('submit'); await flushPromises()
    expect(api.billingSetMemberLimit).toHaveBeenCalledWith(9, 5, '20', true)
    expect(w.find('[data-test="members"]').text()).toContain('$20.00 a month')
  })

  it('a member never asks for the spend of the other members', async () => {
    api.billingWallet.mockResolvedValue(wallet('3.00', { organization: { ...OWNER, role: 'member', can_top_up: false,
      can_read_org: false, can_read_workspace: false, can_manage_limits: false } }))
    w = mount(Billing); await flushPromises()
    expect(api.billingMemberSpend).not.toHaveBeenCalled()
    expect(w.find('[data-test="members"]').exists()).toBe(false)
  })
})

describe('Billing: automatic top-up (ADM-1436)', () => {
  const realLocation = window.location
  const assign = vi.fn()
  beforeEach(() => {
    Object.defineProperty(window, 'location', { configurable: true, value: { ...realLocation, assign } })
  })
  afterEach(() => { Object.defineProperty(window, 'location', { configurable: true, value: realLocation }) })

  it('off: explains it, asks for consent and requires a monthly cap before going to Stripe', async () => {
    w = mount(Billing); await flushPromises()
    expect(autoSection().text()).toContain('When your balance falls below an amount you choose')
    expect(autoSection().text()).toContain('By turning this on you allow AADML to charge your saved card')
    expect(w.find('#at-monthly_cap_usd').element.value).toBe('')
    expect(w.find('#at-threshold_usd').element.value).toBe('5.00')
    expect(w.find('label[for="at-monthly_cap_usd"]').text()).toBe('Monthly cap')
    await w.find('form.auto-form').trigger('submit')
    expect(api.billingAutoTopUpSetup).not.toHaveBeenCalled()
    expect(autoSection().text()).toContain('Enter a monthly cap. It is required.')
    expect(w.find('#at-monthly_cap_usd').attributes('aria-invalid')).toBe('true')
    await w.find('#at-monthly_cap_usd').setValue('5')                // below the $10.00 amount
    expect(autoSection().text()).toContain('at least the amount added each time')
  })

  it('setup sends the numbers and goes to the Stripe url it gets back', async () => {
    api.billingAutoTopUpSetup.mockResolvedValue({ data: { url: 'https://checkout.stripe.com/c/setup_123' } })
    w = mount(Billing); await flushPromises()
    await w.find('#at-amount_usd').setValue('25')
    await w.find('#at-monthly_cap_usd').setValue('100')
    await w.find('form.auto-form').trigger('submit'); await flushPromises()
    expect(api.billingAutoTopUpSetup).toHaveBeenCalledWith(
      { threshold_usd: '5.00', amount_usd: '25', monthly_cap_usd: '100', max_per_day: 3 })
    expect(assign).toHaveBeenCalledWith('https://checkout.stripe.com/c/setup_123')
  })

  it("shows the server's message next to the field it names", async () => {
    api.billingAutoTopUpSetup.mockRejectedValue({ response: { status: 400,
      data: { error: 'invalid_value', field: 'threshold_usd', detail: 'The threshold has to be below your cap.' } } })
    w = mount(Billing); await flushPromises()
    await w.find('#at-monthly_cap_usd').setValue('100')
    await w.find('form.auto-form').trigger('submit'); await flushPromises()
    expect(w.find('#at-threshold_usd-help').text()).toBe('The threshold has to be below your cap.')
    expect(assign).not.toHaveBeenCalled()
  })

  it('on: says what it does with the card and this month\'s spend', async () => {
    api.billingAutoTopUp.mockResolvedValue({ data: autoState({ ...ON, pending_usd: '0.00' }) })
    w = mount(Billing); await flushPromises()
    const text = autoSection().text()
    expect(text).toContain('On: when your balance falls below $10.00, $25.00 is added from Visa ending 4242.')
    expect(text).toContain('This month: $25.00 of your $100.00 cap.')
    expect(button('Save changes')).toBeTruthy()
    expect(button('Turn off')).toBeTruthy()
    expect(button('Remove card')).toBeTruthy()
  })

  it('Save changes PUTs the new limits and shows the saved state', async () => {
    api.billingAutoTopUp.mockResolvedValue({ data: autoState(ON) })
    api.billingAutoTopUpSave.mockResolvedValue({ data: autoState({ ...ON, amount_usd: '30.00' }) })
    w = mount(Billing); await flushPromises()
    await w.find('#at-amount_usd').setValue('30')
    expect(button('Save changes').attributes('type')).toBe('submit')
    await w.find('form.auto-form').trigger('submit'); await flushPromises()
    expect(api.billingAutoTopUpSave).toHaveBeenCalledWith(
      { threshold_usd: '10.00', amount_usd: '30', monthly_cap_usd: '100.00', max_per_day: 3 })
    expect(api.billingAutoTopUpSave).toHaveBeenCalledTimes(1)
    expect(autoSection().text()).toContain('$30.00 is added from Visa ending 4242.')
    expect(autoSection().find('[role="status"]').text()).toContain('Saved.')
  })

  it('Turn off POSTs at once, without a question, and the view shows it off', async () => {
    api.billingAutoTopUp.mockResolvedValue({ data: autoState(ON) })
    api.billingAutoTopUpOff.mockResolvedValue({ data: autoState({ ...ON, enabled: false }) })
    w = mount(Billing); await flushPromises()
    await button('Turn off').trigger('click'); await flushPromises()
    expect(api.billingAutoTopUpOff).toHaveBeenCalledTimes(1)
    expect(confirm).not.toHaveBeenCalled()
    expect(autoSection().find('.pill').text()).toBe('Off')
    expect(button('Save a card and turn on')).toBeTruthy()
    expect(autoSection().text()).toContain('Saved card: Visa ending 4242.')
    expect(autoSection().text()).toContain('Automatic top-up is off.')
  })

  it('Remove card asks in the app popup, never window.confirm, and removes only on yes', async () => {
    const nativeConfirm = vi.spyOn(window, 'confirm').mockImplementation(() => true)
    api.billingAutoTopUp.mockResolvedValue({ data: autoState(ON) })
    api.billingAutoTopUpRemoveCard.mockResolvedValue({ data: autoState({ ...ON, enabled: false, card: null }) })
    w = mount(Billing); await flushPromises()
    confirm.mockResolvedValueOnce(false)
    await button('Remove card').trigger('click'); await flushPromises()
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ confirmText: 'Remove card', danger: true }))
    expect(api.billingAutoTopUpRemoveCard).not.toHaveBeenCalled()
    confirm.mockResolvedValueOnce(true)
    await button('Remove card').trigger('click'); await flushPromises()
    expect(api.billingAutoTopUpRemoveCard).toHaveBeenCalledTimes(1)
    expect(button('Remove card')).toBeUndefined()
    expect(autoSection().text()).toContain('The card was removed and automatic top-up is off.')
    expect(nativeConfirm).not.toHaveBeenCalled()
    nativeConfirm.mockRestore()
  })

  it('the e-mail off link POSTs its token once, says it is off, removes the param and reads the state again', async () => {
    query.value = { auto_topup_off: 'tok_abc' }
    api.billingAutoTopUpOffLink.mockResolvedValue({ data: { enabled: false } })
    w = mount(Billing); await flushPromises()
    expect(api.billingAutoTopUpOffLink).toHaveBeenCalledTimes(1)
    expect(api.billingAutoTopUpOffLink).toHaveBeenCalledWith('tok_abc')
    expect(w.find('.banner').text()).toContain('Automatic top-up is off.')
    expect(replace).toHaveBeenCalledWith(expect.objectContaining({ query: {} }))
    expect(api.billingAutoTopUpOffLink.mock.invocationCallOrder[0])
      .toBeLessThan(api.billingAutoTopUp.mock.invocationCallOrder[0])
  })

  it('an invalid off link shows the reason', async () => {
    query.value = { auto_topup_off: 'expired' }
    api.billingAutoTopUpOffLink.mockRejectedValue({ response: { status: 400,
      data: { error: 'invalid_link', detail: 'This link has expired. Turn automatic top-up off on this page.' } } })
    w = mount(Billing); await flushPromises()
    expect(w.find('.banner').text()).toContain('This link has expired. Turn automatic top-up off on this page.')
    expect(replace).toHaveBeenCalledWith(expect.objectContaining({ query: {} }))
  })

  it('someone who cannot manage the balance sees the state but no controls', async () => {
    api.billingAutoTopUp.mockResolvedValue({ data: autoState(ON, { can_manage: false }) })
    w = mount(Billing); await flushPromises()
    expect(autoSection().text()).toContain('On: when your balance falls below $10.00')
    expect(autoSection().text()).toContain('Only the person who manages this balance can change automatic top-up.')
    expect(autoSection().find('form').exists()).toBe(false)
    expect(autoSection().findAll('button')).toHaveLength(0)
  })

  it('not offered on this server (production for now): no card at all, unless it is on, to turn it off', async () => {
    api.billingAutoTopUp.mockResolvedValue({ data: autoState({}, { available: false }) })
    w = mount(Billing); await flushPromises()
    expect(autoSection().exists()).toBe(false)
    w.unmount()
    api.billingAutoTopUp.mockResolvedValue({ data: autoState(ON, { available: false }) })
    w = mount(Billing); await flushPromises()
    expect(autoSection().exists()).toBe(true)
    expect(button('Turn off')).toBeTruthy()
  })

  it('payments not configured: the form is there but disabled', async () => {
    api.billingAutoTopUp.mockResolvedValue({ data: autoState({}, { payments_configured: false }) })
    w = mount(Billing); await flushPromises()
    expect(autoSection().text()).toContain('Payments are not configured yet')
    expect(autoSection().find('fieldset').attributes('disabled')).toBeDefined()
    expect(button('Save a card and turn on').attributes('disabled')).toBeDefined()
  })

  it('shows why it turned itself off', async () => {
    api.billingAutoTopUp.mockResolvedValue({ data: autoState({ ...ON, enabled: false, last_failure: {
      code: 'authentication_required', message: 'Your bank asked you to confirm the payment.', at: '2026-12-03T09:00:00Z' } }) })
    w = mount(Billing); await flushPromises()
    const alert = autoSection().find('[role="alert"]')
    expect(alert.text()).toContain('Automatic top-up turned itself off: Your bank asked you to confirm the payment.')
    expect(alert.text()).toContain('Your balance was not topped up; add to it by hand above.')
    expect(button('Save a card and turn on')).toBeTruthy()
  })

  it('back from Stripe it waits for the confirmation, and stops asking once it is on', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    query.value = { auto_topup: 'setup', status: 'success' }
    api.billingAutoTopUp
      .mockResolvedValueOnce({ data: autoState() })
      .mockResolvedValueOnce({ data: autoState() })
      .mockResolvedValue({ data: autoState(ON) })
    w = mount(Billing); await flushPromises()
    expect(w.find('.banner').text()).toContain('Saving your card. Automatic top-up turns on as soon as Stripe confirms it.')
    expect(replace).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(2000); await flushPromises()
    expect(api.billingAutoTopUp).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(2000); await flushPromises()
    expect(api.billingAutoTopUp).toHaveBeenCalledTimes(3)
    expect(w.find('.banner').text()).toContain('Automatic top-up is on: when your balance falls below $10.00')
    expect(replace).toHaveBeenCalledWith(expect.objectContaining({ query: {} }))
    await vi.advanceTimersByTimeAsync(20000); await flushPromises()
    expect(api.billingAutoTopUp).toHaveBeenCalledTimes(3)
    expect(w.text()).not.toContain('Payment cancelled')
  })

  it('back from a cancelled card setup it says nothing was saved, not that a payment was cancelled', async () => {
    query.value = { auto_topup: 'setup', status: 'cancel' }
    w = mount(Billing); await flushPromises()
    expect(w.find('.banner').text()).toContain('Card setup cancelled. Nothing was saved')
    expect(w.text()).not.toContain('Payment cancelled')
    expect(replace).toHaveBeenCalledWith(expect.objectContaining({ query: {} }))
  })
})
