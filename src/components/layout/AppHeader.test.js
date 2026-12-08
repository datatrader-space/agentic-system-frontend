// @vitest-environment jsdom
// The legacy AppHeader is the public top bar of signed-out, non-marketing pages: app.vue renders it only when NOBODY is
// signed in (showLegacyHeader). Its signed-in half (account menu, workspace switcher, signed-in links, the old
// "Connect GitHub" that sent the browser to the removed /api/auth/github/login) was never seen and was removed
// (2026-12-08). GitHub is connected from the Connectors page, Let's Code and Settings > Security > Connected accounts.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'

vi.mock('vue-router', async () => {
  const { reactive } = await import('vue')
  return { useRoute: () => reactive({ path: '/' }) }
})

import AppHeader from './AppHeader.vue'

const stubs = {
  RouterLink: { props: ['to'], template: '<a :href="String(to)"><slot /></a>' },
  BrandMark: { template: '<span />' },
}
let w
afterEach(() => { w?.unmount(); document.body.innerHTML = '' })

describe('AppHeader: the signed-out public bar only', () => {
  it('offers the public links, Sign In and Get Started, and nothing about GitHub', () => {
    w = mount(AppHeader, { global: { stubs } })
    for (const label of ['Home', 'Features', 'Docs', 'Pricing', 'Blog', 'Sign In', 'Get Started']) {
      expect(w.text()).toContain(label)
    }
    expect(w.text()).not.toMatch(/GitHub/i)
    expect(w.find('a[href="/login"]').exists()).toBe(true)
  })

  it('has no signed-in parts: no account menu, no workspace switcher, no props or events', () => {
    w = mount(AppHeader, { global: { stubs } })
    expect(w.find('.user-menu-trigger').exists()).toBe(false)
    expect(w.find('.user-section').exists()).toBe(false)
    expect(AppHeader.props).toBeUndefined()
    expect(AppHeader.emits).toBeUndefined()
  })

  it('the mobile menu opens with the same public links and closes on Escape', async () => {
    w = mount(AppHeader, { attachTo: document.body, global: { stubs } })
    await w.find('.mobile-toggle').trigger('click')
    expect(w.find('.mobile-drawer').exists()).toBe(true)
    expect(w.find('.mobile-drawer').text()).toContain('Get Started Free')
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await w.vm.$nextTick()
    expect(w.find('.mobile-drawer').exists()).toBe(false)
  })
})
