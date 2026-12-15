// @vitest-environment jsdom
// ADM-1557: the overview's "Organization Guardrails" card shows the organization's REAL policy, read from the server.
// It used to list five fixed claims ("Credential reveal disabled", "Model allowlist enforced"...) with switches that
// did nothing, whatever the organization had set.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
const api = vi.hoisted(() => ({ getOrgAgentPolicy: vi.fn() }))
vi.mock('../services/tenancyApi', () => ({ default: {} }))
vi.mock('../services/api', () => ({ default: api }))
vi.mock('../composables/useNotify', () => ({ notify: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))
vi.mock('vue-router', () => ({
  RouterLink: { props: ['to'], template: '<a :href="to"><slot /></a>' },
  useRoute: () => ({ query: {} }),
  useRouter: () => ({ replace: vi.fn() }),
}))
import OrganizationPage from './OrganizationPage.vue'
import { useOrganizationStore } from '../stores/useOrganizationStore'

let wrapper
async function render(props = {}) {
  const pinia = createPinia(); setActivePinia(pinia)
  useOrganizationStore().$patch({ loaded: true, orgSlug: 'acme', org: { slug: 'acme', name: 'Acme', role: 'member' }, workspaces: [], members: [] })
  wrapper = mount(OrganizationPage, { props, global: { plugins: [pinia], stubs: { Icon: { template: '<span />' } } } })
  await flushPromises()
  return wrapper
}
afterEach(() => { wrapper?.unmount(); vi.clearAllMocks() })

describe("the overview's guardrails card", () => {
  it("lists the organization's own settings, with no switch, and links to the Guardrails tab", async () => {
    api.getOrgAgentPolicy.mockResolvedValueOnce({ data: { enabled: true, risk_ceiling: 'medium', allow_external_write: false,
      forbidden_tools: ['SEND_EMAIL', 'DELETE_FILE'], tool_permissions: { RUN_SQL: 'ask' }, guardrails: ['Be polite'], can_edit: false } })
    const w = await render()
    const card = w.get('[data-test="org-guardrail-summary"]')
    const rows = card.findAll('[data-test="org-guardrail-row"]').map((r) => r.text())
    expect(rows).toEqual([
      'Organization policyOn', 'Approval requiredAbove medium impact', 'External writesBlocked',
      'Blocked tools2 tools', 'Tool rules and guardrails1 rule, 1 guardrail',
    ])
    expect(card.text()).not.toContain('Credential reveal disabled')
    expect(card.text()).not.toContain('Model allowlist enforced')
    expect(card.find('button').exists()).toBe(false)
    expect(card.get('a').attributes('href')).toBe('/dashboard/organization/guardrails')
    expect(card.get('a').text()).toBe('View guardrails & approvals')      // a member reads; an admin edits
  })

  it("says so when the policy can't be loaded, instead of showing anything as set", async () => {
    api.getOrgAgentPolicy.mockRejectedValueOnce(new Error('offline'))
    const w = await render()
    const card = w.get('[data-test="org-guardrail-summary"]')
    expect(card.text()).toContain("The organization's guardrails couldn't be loaded.")
    expect(card.findAll('[data-test="org-guardrail-row"]')).toHaveLength(0)
  })

  it('the compact copy (in Settings) does not read the policy', async () => {
    await render({ compact: true })
    expect(api.getOrgAgentPolicy).not.toHaveBeenCalled()
  })
})
