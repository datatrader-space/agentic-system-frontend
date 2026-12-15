// @vitest-environment jsdom
// ADM-1557: the organization's guardrails are a tab of the organization page (Guardrails), the old addresses lead
// there, and "Workspaces" anywhere opens the organization's workspaces (it opened Connectors).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
const tenancy = vi.hoisted(() => ({ getOrgOverview: vi.fn(), getOrgActivity: vi.fn() }))
const api = vi.hoisted(() => ({ getBudgetsSummary: vi.fn() }))
vi.mock('../utils/lazyComponent', async () => { const { defineAsyncComponent } = await import('vue'); return { lazyComponent: (loader) => defineAsyncComponent(() => loader().then((m) => m.default)) } })
vi.mock('../services/tenancyApi', () => ({ default: tenancy }))
vi.mock('../services/api', () => ({ default: api }))
vi.mock('../composables/useNotify', () => ({ notify: { success: vi.fn(), error: vi.fn() } }))
vi.mock('../components/org/OrgGuardrailsPanel.vue', () => ({ default: { template: '<div data-test="guardrails-stub" />' } }))
import OrganizationModulePage from './OrganizationModulePage.vue'
import { useOrganizationStore } from '../stores/useOrganizationStore'

const read = (file) => readFileSync(join(process.cwd(), file), 'utf8')

let wrapper
async function render(path) {
  const pinia = createPinia(); setActivePinia(pinia)
  const store = useOrganizationStore()
  store.$patch({ loaded: true, orgSlug: 'test-team', org: { slug: 'test-team', name: 'Test team', role: 'member' } })
  vi.spyOn(store, 'resolveOrgSlug').mockResolvedValue('test-team')
  const router = createRouter({ history: createMemoryHistory(), routes: [
    { path: '/dashboard/organization', component: { template: '<div />' } },
    { path: '/dashboard/organization/policies-controls', redirect: '/dashboard/organization/guardrails' },
    { path: '/dashboard/organization/:module', name: 'dashboard-organization-module', component: OrganizationModulePage },
  ] })
  router.push(path); await router.isReady()
  wrapper = mount(OrganizationModulePage, { global: { plugins: [pinia, router], stubs: { Icon: { template: '<span />' } } } })
  await flushPromises()
  return { w: wrapper, router }
}
afterEach(() => { wrapper?.unmount(); vi.clearAllMocks() })

describe('the Guardrails tab of the organization page', () => {
  it('shows the guardrails panel under its own tab, with no placeholder and no button that does nothing', async () => {
    const { w } = await render('/dashboard/organization/guardrails')
    expect(w.get('h1').text()).toBe('Guardrails & approvals')
    expect(w.find('[data-test="guardrails-stub"]').exists()).toBe(true)
    expect(w.find('.placeholder-card').exists()).toBe(false)
    expect(w.find('.module-actions button.primary').exists()).toBe(false)
    const tab = w.findAll('.module-tabs a').find((a) => a.text() === 'Guardrails')
    expect(tab.attributes('href')).toBe('/dashboard/organization/guardrails')
    expect(w.findAll('.module-tabs a').some((a) => a.text() === 'Policies & Controls')).toBe(false)
    expect(tenancy.getOrgOverview).not.toHaveBeenCalled()
  })

  it('the old Policies & Controls address opens the Guardrails tab', async () => {
    const { router } = await render('/dashboard/organization/policies-controls')
    expect(router.currentRoute.value.fullPath).toBe('/dashboard/organization/guardrails')
  })
})

describe('the addresses and links (main.js, the palette, the overview, Getting started)', () => {
  const main = read('src/main.js')
  it('the old guardrails page and both Workspaces addresses redirect to the organization page', () => {
    expect(main).toContain("{ path: 'org-guardrails', name: 'dashboard-org-guardrails', redirect: '/dashboard/organization/guardrails' }")
    expect(main).toContain("{ path: 'organization/policies-controls', redirect: '/dashboard/organization/guardrails' }")
    expect(main).toContain("{ path: 'workspaces', name: 'dashboard-workspaces', redirect: '/dashboard/organization/workspaces' }")
    expect(main).toContain("{ path: '/workspaces', name: 'workspace-hub', redirect: '/dashboard/organization/workspaces' }")
    expect(main).not.toContain('OrgGuardrails.vue')
  })

  it('no link anywhere still points at the old guardrails page or sends Workspaces to Connectors', () => {
    expect(read('src/components/app-shell/CommandPalette.vue')).toContain("run: () => go('/dashboard/organization/workspaces') }")
    for (const file of ['src/views/OrganizationPage.vue', 'src/views/GettingStarted.vue', 'src/components/app-shell/CommandPalette.vue']) {
      const text = read(file)
      expect(text).not.toContain("'/dashboard/org-guardrails'")
      expect(text).not.toContain('to="/dashboard/org-guardrails"')
      expect(text).not.toContain('policies-controls')
    }
  })
})
