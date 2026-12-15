// @vitest-environment jsdom
// Settings -> General -> Chat: "Suggest my next message" (ADM-1565). On unless the person turned it off; the switch saves
// `suggest_next_message` on their account, and goes back with the reason when the save fails.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { ref } from 'vue'

const api = vi.hoisted(() => ({
  getTrainingUse: vi.fn(),
  updateMyPreferences: vi.fn(),
  updateMyName: vi.fn(),
  setTrainingUse: vi.fn(),
  setOrganizationTrainingUse: vi.fn(),
}))
vi.mock('../../services/api', () => ({ default: api }))
vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('../../composables/useOnboarding', () => ({ useOnboarding: () => ({ resetTour: vi.fn() }) }))
vi.mock('../../composables/useTheme', () => ({ useTheme: () => ({ isDark: ref(false), setTheme: vi.fn() }) }))

import GeneralSettings from './GeneralSettings.vue'

let currentUser
async function mountPage(user = { username: 'pat', email: 'pat@example.test', full_name: 'Pat' }) {
  currentUser = ref(user)
  const w = mount(GeneralSettings, { global: { provide: { currentUser, closeSettings: () => {} } } })
  await flushPromises()
  return w
}

beforeEach(() => {
  vi.clearAllMocks()
  api.getTrainingUse.mockResolvedValue({ data: { allowed: false, organizations: [] } })
})

describe('Suggest my next message', () => {
  it('is on by default, with what it does and that it costs a little', async () => {
    const w = await mountPage()
    const box = w.get('[data-test="suggest-next-message"]')
    expect(box.element.checked).toBe(true)
    expect(w.text()).toContain('Suggest my next message')
    expect(w.text()).toContain('Press Tab to put it in the box')
    expect(w.text()).toContain('costs a small amount per reply')
  })

  it('shows off when the account has it off', async () => {
    const w = await mountPage({ username: 'pat', suggest_next_message: false })
    expect(w.get('[data-test="suggest-next-message"]').element.checked).toBe(false)
  })

  it('saves the field on the account when switched', async () => {
    api.updateMyPreferences.mockResolvedValue({ data: { user: { username: 'pat', suggest_next_message: false } } })
    const w = await mountPage()
    await w.get('[data-test="suggest-next-message"]').setValue(false)
    await flushPromises()
    expect(api.updateMyPreferences).toHaveBeenCalledWith({ suggest_next_message: false })
    expect(w.get('[data-test="suggest-next-message"]').element.checked).toBe(false)
    expect(currentUser.value.suggest_next_message).toBe(false)
  })

  it('goes back and says why when the save fails', async () => {
    api.updateMyPreferences.mockRejectedValue({ response: { data: { error: 'Try again later.' } } })
    const w = await mountPage()
    await w.get('[data-test="suggest-next-message"]').setValue(false)
    await flushPromises()
    expect(w.get('[data-test="suggest-next-message"]').element.checked).toBe(true)
    expect(w.text()).toContain('Try again later.')
  })
})
