// @vitest-environment jsdom
// The organization's Guardrails tab (ADM-1557: moved here from the /dashboard/org-guardrails page).
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const api = vi.hoisted(() => ({ getOrgAgentPolicy: vi.fn(), updateOrgAgentPolicy: vi.fn() }))
const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock('../../services/api', () => ({ default: api }))
vi.mock('@/composables/useNotify', () => ({ notify }))

import OrgGuardrailsPanel from './OrgGuardrailsPanel.vue'

const ORG = '00000000-0000-4000-8000-0000000000a1'
const POLICY = {
  organization_id: ORG, organization_name: 'Acme', enabled: true, risk_ceiling: 'medium', allow_external_write: false,
  tool_call_budget: 4, on_budget_exceeded: 'ask_llm', max_tool_calls_hard: 25, forbidden_tools: ['SEND_EMAIL'],
  // An older save may hold a platform-only switch; it is never sent back (the server refuses it, ADM-1557).
  guardrails: ['Never email customers'], tool_permissions: {}, llm_policy: { max_input_tokens: 100000, prompt_cache_enabled: false },
  platform_llm_policy: { max_input_tokens: 250000 }, llm_policy_absolute: {},
  llm_policy_preview: { hard_input_limit: 100000, sources: { hard_input_limit: 'org_policy' } },
}

beforeEach(() => { vi.clearAllMocks() })

describe('OrgGuardrailsPanel', () => {
  it('a failed load is an error with Retry, never the built-in defaults shown as saved', async () => {
    api.getOrgAgentPolicy.mockRejectedValueOnce(new Error('offline'))
    const w = mount(OrgGuardrailsPanel)
    await flushPromises()
    expect(w.text()).toContain("Couldn't load the organization policy")
    expect(w.text()).not.toContain('Policy enabled')
    expect(w.find('.ag-grid').exists()).toBe(false)

    api.getOrgAgentPolicy.mockResolvedValueOnce({ data: { enabled: true, can_edit: true, organization_name: 'Acme' } })
    await w.find('.load-error__retry').trigger('click')
    await flushPromises()
    expect(w.text()).toContain('Policy enabled')
    expect(w.find('.ag-grid').exists()).toBe(true)
    w.unmount()
  })

  it('an owner or admin changes the model limits (capped by the platform) and saves for the active organization', async () => {
    api.getOrgAgentPolicy.mockResolvedValueOnce({ data: { ...POLICY, can_edit: true } })
    api.updateOrgAgentPolicy.mockResolvedValueOnce({ data: { ...POLICY, can_edit: true, llm_policy: { max_input_tokens: 90000 } } })
    const w = mount(OrgGuardrailsPanel)
    await flushPromises()
    expect(w.find('[data-test="ag-readonly"]').exists()).toBe(false)
    const input = w.find('[data-test="llm-max_input_tokens"] input')
    expect(input.attributes('max')).toBe('250000')
    expect(w.find('[data-test="preview-hard_input_limit"]').text()).toContain('org_policy')
    await input.setValue('90000')
    await w.find('[data-test="ag-save"]').trigger('click')
    await flushPromises()
    const sent = api.updateOrgAgentPolicy.mock.calls[0][0]
    expect(sent.organization_id).toBe(ORG)          // the server refuses any organization but the active one
    expect(sent.llm_policy).toEqual({ max_input_tokens: 90000 })
    expect(notify.success).toHaveBeenCalled()
  })

  it('a member reads the policy but has no Save and every control is disabled', async () => {
    api.getOrgAgentPolicy.mockResolvedValueOnce({ data: { ...POLICY, can_edit: false } })
    const w = mount(OrgGuardrailsPanel)
    await flushPromises()
    expect(w.find('[data-test="ag-readonly"]').text()).toContain('owner or admin')
    expect(w.find('[data-test="ag-save"]').exists()).toBe(false)
    expect(w.text()).toContain('SEND_EMAIL')
    expect(w.findAll('input, select').every((e) => e.element.disabled)).toBe(true)
    expect(api.updateOrgAgentPolicy).not.toHaveBeenCalled()
  })

  it('a refused save (403) says only an owner or admin can change it', async () => {
    api.getOrgAgentPolicy.mockResolvedValueOnce({ data: { ...POLICY, can_edit: true } })
    api.updateOrgAgentPolicy.mockRejectedValueOnce({ response: { status: 403, data: {} } })
    const w = mount(OrgGuardrailsPanel)
    await flushPromises()
    await w.find('[data-test="llm-max_input_tokens"] input').setValue('80000')
    await w.find('[data-test="ag-save"]').trigger('click')
    await flushPromises()
    expect(notify.error).toHaveBeenCalledWith('Only an organization owner/admin can change this policy')
  })
})
