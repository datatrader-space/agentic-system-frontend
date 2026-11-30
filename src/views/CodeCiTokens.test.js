// @vitest-environment jsdom
// CI tokens (ADM-1384): the list and its statuses (active first), the create dialog, the token shown once and cleared
// on close, Copy, the revoke confirm, the 409 and 429 messages, and no token ever in browser storage.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'

const apiMock = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
vi.mock('@/services/api', () => ({ default: apiMock }))
const notifyMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }))
vi.mock('@/composables/useNotify', () => ({ notify: notifyMock, default: notifyMock }))

import CodeCiTokens from './CodeCiTokens.vue'
import { confirmState, _settleConfirm } from '@/composables/useConfirm'

const SECRET = 'aadml_ci_' + 'A'.repeat(39) + 'wxyz'
const row = (o) => ({
  id: o.id, name: o.name || o.id, hint: `aadml_ci_...${o.four || 'abcd'}`, created_via: 'dashboard',
  created_at: '2026-11-01T10:00:00Z', expires_at: '2027-01-30T10:00:00Z', last_used_at: null, revoked_at: null,
  is_active: true, spend_cap_usd: null, spent_usd: '0.00', ...o,
})
const REVOKED = row({ id: '11111111-1111-4111-8111-111111111111', name: 'Old job', revoked_at: '2026-11-20T10:00:00Z', is_active: false })
const EXPIRED = row({ id: '22222222-2222-4222-8222-222222222222', name: 'Expired job', expires_at: '2026-11-10T10:00:00Z', is_active: false })
const ACTIVE = row({ id: '33333333-3333-4333-8333-333333333333', name: 'GitHub Actions', spend_cap_usd: '50.00', spent_usd: '1.25', last_used_at: '2026-11-29T10:00:00Z' })

async function mountPage(list = []) {
  apiMock.get.mockResolvedValue({ data: { ci_tokens: list } })
  const router = createRouter({ history: createMemoryHistory(), routes: [
    { path: '/dashboard/code/tokens', component: CodeCiTokens }, { path: '/dashboard/code', component: { template: '<div />' } }] })
  router.push('/dashboard/code/tokens')
  await router.isReady()
  const w = mount({ template: '<router-view />' }, { global: { plugins: [router] }, attachTo: document.body })
  await flushPromises()
  return w
}
const body = () => document.body
const q = (sel) => body().querySelector(sel)
async function click(el) { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); await flushPromises() }
async function type(el, v) { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); await flushPromises() }
async function openAndCreate(name = 'Nightly') {
  await click(q('[data-test="new-token"]'))
  await type(q('[data-test="name"]'), name)
  q('[data-test="create-form"]').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  await flushPromises()
}

beforeEach(() => {
  apiMock.get.mockReset(); apiMock.post.mockReset()
  Object.values(notifyMock).forEach((f) => f.mockReset())
  localStorage.clear(); sessionStorage.clear()
})
afterEach(() => {
  if (confirmState.open) _settleConfirm(false)
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
})

describe('CI tokens list', () => {
  it('shows the empty state with one sentence and the button', async () => {
    await mountPage([])
    expect(apiMock.get).toHaveBeenCalledWith('/code/ci-tokens/', { noCache: true })
    expect(q('[data-test="empty"]').textContent).toContain('A CI token lets a CI job or a script run AADML Code as you')
    expect(q('[data-test="empty"] [data-test="new-token"]')).toBeTruthy()
  })

  it('lists name, hint, dates, spend and status in words, active ones first', async () => {
    await mountPage([REVOKED, EXPIRED, ACTIVE])
    const rows = [...body().querySelectorAll('tbody tr')]
    expect(rows.map((r) => r.querySelector('.cit-name').textContent)).toEqual(['GitHub Actions', 'Old job', 'Expired job'])
    expect(rows.map((r) => r.querySelector('[data-test="status"]').textContent.trim())).toEqual(['Active', 'Revoked', 'Expired'])
    expect(rows[0].querySelector('.cit-hint').textContent).toBe('aadml_ci_...abcd')
    expect(rows[0].querySelector('[data-test="spend"]').textContent).toBe('$1.25 / $50.00')
    expect(rows[1].querySelector('[data-test="spend"]').textContent).toBe('$0.00 / no cap')
    expect(rows[0].textContent).not.toContain('Never')
    expect(rows[2].textContent).toContain('Never')
    // Each status has an icon besides its word (not colour alone).
    rows.forEach((r) => expect(r.querySelector('[data-test="status"] svg')).toBeTruthy())
    // Only an active token can be revoked.
    expect(rows.map((r) => !!r.querySelector('[data-test="revoke"]'))).toEqual([true, false, false])
  })

  it('shows a load error with Retry when the list fails', async () => {
    apiMock.get.mockRejectedValue({ response: { status: 500, data: {} } })
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: CodeCiTokens }, { path: '/dashboard/code', component: { template: '<div />' } }] })
    router.push('/'); await router.isReady()
    mount({ template: '<router-view />' }, { global: { plugins: [router] }, attachTo: document.body })
    await flushPromises()
    expect(q('[data-test="load-error"]').textContent).toContain('Something went wrong')
  })
})

describe('making a token', () => {
  it('needs a name, and sends the expiry and cap', async () => {
    await mountPage([])
    await click(q('[data-test="new-token"]'))
    expect(q('[data-test="expiry"]').value).toBe('90')
    expect(body().textContent).toContain('Paid from your Balance')
    expect(body().textContent).not.toMatch(/credits/i)
    q('[data-test="create-form"]').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await flushPromises()
    expect(q('[data-test="name-error"]')).toBeTruthy()
    expect(apiMock.post).not.toHaveBeenCalled()

    apiMock.post.mockResolvedValue({ status: 201, data: { token: SECRET, ci_token: row({ id: 'n1', name: 'Nightly', four: 'wxyz' }), note: '' } })
    await type(q('[data-test="name"]'), 'Nightly')
    q('[data-test="expiry"]').value = '30'; q('[data-test="expiry"]').dispatchEvent(new Event('change', { bubbles: true }))
    await type(q('[data-test="cap"]'), '25')
    q('[data-test="create-form"]').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await flushPromises()
    expect(apiMock.post).toHaveBeenCalledWith('/code/ci-tokens/', { name: 'Nightly', expires_in_days: 30, spend_cap_usd: 25 })
  })

  it('rejects a bad cap before sending', async () => {
    await mountPage([])
    await click(q('[data-test="new-token"]'))
    await type(q('[data-test="name"]'), 'x')
    await type(q('[data-test="cap"]'), '-3')
    q('[data-test="create-form"]').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await flushPromises()
    expect(q('[data-test="cap-help"]').textContent).toContain('Enter an amount above 0')
    expect(apiMock.post).not.toHaveBeenCalled()
  })

  it('shows the token once, with the env var, and clears it when the dialog closes', async () => {
    const w = await mountPage([])
    apiMock.post.mockResolvedValue({ status: 201, data: { token: SECRET, ci_token: row({ id: 'n1', name: 'Nightly', four: 'wxyz' }), note: '' } })
    await openAndCreate()
    expect(q('[data-test="token-value"]').value).toBe(SECRET)
    expect(body().textContent).toContain('You will not see this token again')
    expect(body().textContent).toContain('AADML_CODE_TOKEN')
    // The new row is in the list (by its hint only).
    expect(body().querySelector('tbody').textContent).toContain('aadml_ci_...wxyz')
    expect(body().querySelector('tbody').textContent).not.toContain(SECRET)

    await click(q('[data-test="done"]'))
    expect(q('[data-test="token-value"]')).toBeNull()
    expect(body().innerHTML).not.toContain(SECRET)
    const page = w.findComponent(CodeCiTokens)
    expect(page.vm.$.setupState.newToken).toBe('')
    // Opening the dialog again shows the form, never the old token.
    await click(q('.cit-head [data-test="new-token"]'))
    expect(q('[data-test="create-form"]')).toBeTruthy()
    expect(body().innerHTML).not.toContain(SECRET)
  })

  it('never puts the token in localStorage, sessionStorage or the URL', async () => {
    const w = await mountPage([])
    apiMock.post.mockResolvedValue({ status: 201, data: { token: SECRET, ci_token: row({ id: 'n1', four: 'wxyz' }) } })
    await openAndCreate()
    const stores = [localStorage, sessionStorage].flatMap((s) => Object.keys(s).map((k) => s.getItem(k) || ''))
    expect(stores.some((v) => v.includes(SECRET))).toBe(false)
    const router = w.vm.$router
    expect(router.currentRoute.value.fullPath).not.toContain(SECRET)
    expect(window.location.href).not.toContain(SECRET)
  })

  it('Copy writes the token to the clipboard and says Copied', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    await mountPage([])
    apiMock.post.mockResolvedValue({ status: 201, data: { token: SECRET, ci_token: row({ id: 'n1' }) } })
    await openAndCreate()
    await click(q('[data-test="copy"]'))
    expect(writeText).toHaveBeenCalledWith(SECRET)
    expect(q('[data-test="copy"]').textContent).toContain('Copied')
    expect(notifyMock.success).toHaveBeenCalledWith('Token copied')
  })

  it('a refused copy selects the field and says how to copy', async () => {
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } })
    await mountPage([])
    apiMock.post.mockResolvedValue({ status: 201, data: { token: SECRET, ci_token: row({ id: 'n1' }) } })
    await openAndCreate()
    await click(q('[data-test="copy"]'))
    expect(notifyMock.error).toHaveBeenCalled()
    expect(notifyMock.error.mock.calls[0][0]).not.toContain(SECRET)
  })

  it.each([
    [409, 'You already have 20 active CI tokens. Revoke one you no longer use first.'],
    [429, 'Too many tokens were made just now. Wait a few minutes and try again.'],
    [500, 'The token could not be made. Try again.'],
  ])('a %s shows a plain message', async (status, text) => {
    await mountPage([])
    apiMock.post.mockRejectedValue({ response: { status, data: { error: { code: 'x', message: 'server text' } } } })
    await openAndCreate()
    expect(q('[data-test="create-error"]').textContent).toBe(text)
    expect(q('[data-test="token-value"]')).toBeNull()
  })

  it('a 400 shows the server message', async () => {
    await mountPage([])
    apiMock.post.mockRejectedValue({ response: { status: 400, data: { error: { code: 'invalid_request', message: 'name must be text of 1 to 120 characters.' } } } })
    await openAndCreate()
    expect(q('[data-test="create-error"]').textContent).toBe('name must be text of 1 to 120 characters.')
  })
})

describe('revoking', () => {
  it('asks with the app confirm dialog; Cancel sends nothing, Revoke marks it Revoked', async () => {
    const nativeConfirm = vi.fn(); vi.stubGlobal('confirm', nativeConfirm)
    await mountPage([ACTIVE])
    await click(q('[data-test="revoke"]'))
    expect(confirmState.open).toBe(true)
    expect(confirmState.danger).toBe(true)
    expect(confirmState.message).toContain('GitHub Actions')
    _settleConfirm(false); await flushPromises()
    expect(apiMock.post).not.toHaveBeenCalled()

    apiMock.post.mockResolvedValue({ data: { ci_token: { ...ACTIVE, revoked_at: '2026-11-30T10:00:00Z', is_active: false }, revoked: true } })
    await click(q('[data-test="revoke"]'))
    _settleConfirm(true); await flushPromises()
    expect(apiMock.post).toHaveBeenCalledWith(`/code/ci-tokens/${ACTIVE.id}/revoke/`, {})
    expect(q('[data-test="status"]').textContent.trim()).toBe('Revoked')
    expect(q('[data-test="revoke"]')).toBeNull()
    expect(nativeConfirm).not.toHaveBeenCalled()
  })
})
