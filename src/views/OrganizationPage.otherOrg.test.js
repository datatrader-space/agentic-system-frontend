// @vitest-environment jsdom
// ADM-1534: a saved link to ANOTHER organization's old settings page lands on the active organization's overview with
// `other_org` (config/legacyOrgRoutes.js): the page says so once and drops the marker from the address.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
const notifyFn = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }))
const nav = vi.hoisted(() => ({ query: {}, replace: vi.fn() }))
vi.mock('../services/tenancyApi', () => ({ default: {} }))
vi.mock('../services/api', () => ({ default: {} }))
vi.mock('../composables/useNotify', () => ({ notify: notifyFn }))
vi.mock('vue-router', () => ({
  RouterLink: { props: ['to'], template: '<a><slot /></a>' },
  useRoute: () => ({ query: nav.query }),
  useRouter: () => ({ replace: nav.replace }),
}))
import OrganizationPage from './OrganizationPage.vue'
import { useOrganizationStore } from '../stores/useOrganizationStore'

let wrapper
async function render(query) {
  nav.query = query
  const pinia = createPinia(); setActivePinia(pinia)
  useOrganizationStore().$patch({ loaded: true, orgSlug: 'acme', org: { slug: 'acme', name: 'Acme', role: 'owner' }, workspaces: [], members: [] })
  wrapper = mount(OrganizationPage, { global: { plugins: [pinia], stubs: { Icon: { template: '<span />' } } } })
  await flushPromises()
}
afterEach(() => { wrapper?.unmount(); vi.clearAllMocks() })

describe('OrganizationPage and a link to another organization', () => {
  it('names the linked organization once and removes the marker, keeping the rest of the address', async () => {
    await render({ other_org: 'bravo', tab: 'x' })
    expect(notifyFn.info).toHaveBeenCalledTimes(1)
    expect(notifyFn.info.mock.calls[0][0]).toContain('another organization (bravo)')
    expect(nav.replace).toHaveBeenCalledWith({ query: { tab: 'x' } })
  })

  it('says nothing on a plain visit', async () => {
    await render({})
    expect(notifyFn.info).not.toHaveBeenCalled()
    expect(nav.replace).not.toHaveBeenCalled()
  })
})
