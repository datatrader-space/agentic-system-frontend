// @vitest-environment jsdom
// The legacy AppHeader no longer carries the old "Connect GitHub" (it sent the browser to /api/auth/github/login, a
// sign-in that could not store the credential in a workspace since ADM-1418, and was removed) nor a status dot keyed
// off the account's `github_username`. app.vue renders this header only when NOBODY is signed in (showLegacyHeader),
// so a signed-in account menu here was never seen; GitHub is connected from the Connectors page, Let's Code and
// Settings > Security > Connected accounts, all through the GitHub service's own sign-in.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

vi.mock('vue-router', async () => {
  const { reactive } = await import('vue')
  return { useRoute: () => reactive({ path: '/' }) }
})
vi.mock('../../composables/useWorkspace', async () => {
  const { ref } = await import('vue')
  return { useWorkspace: () => ({ activeOrg: ref(null) }) }
})

import AppHeader from './AppHeader.vue'

const stubs = {
  RouterLink: { props: ['to'], template: '<a :href="String(to)"><slot /></a>' },
  WorkspaceSwitcher: { template: '<div class="ws-stub" />' },
  BrandMark: { template: '<span />' },
  Transition: false,
}
let w
afterEach(() => { w?.unmount(); document.body.innerHTML = '' })

describe('AppHeader: no old GitHub sign-in', () => {
  it('signed out: offers Sign In, and nothing about GitHub', () => {
    w = mount(AppHeader, { props: { currentUser: null }, global: { stubs } })
    expect(w.text()).toContain('Sign In')
    expect(w.text()).not.toMatch(/GitHub/i)
  })

  it('the account menu has no "Connect GitHub" and no GitHub status dot, whatever the old account field says', async () => {
    for (const user of [{ username: 'alice' }, { username: 'alice', github_username: 'octo' }]) {
      w = mount(AppHeader, { props: { currentUser: user }, attachTo: document.body, global: { stubs } })
      await w.find('.user-menu-trigger').trigger('click')
      await flushPromises()
      expect(w.find('.user-dropdown').exists()).toBe(true)
      expect(w.text()).not.toContain('Connect GitHub')
      expect(w.find('.avatar-status').exists()).toBe(false)
      w.unmount()
      w = null
    }
  })

  it('declares no connect-github event any more: only logout', () => {
    expect(AppHeader.emits).toEqual(['logout'])
  })
})
