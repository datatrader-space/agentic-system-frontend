// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createRouter, createMemoryHistory } from 'vue-router'
import NotFound from './NotFound.vue'

// An address no route matches showed a blank page (2026-11-30, ADM-1395).
async function at(path) {
  const router = createRouter({ history: createMemoryHistory(), routes: [
    { path: '/dashboard', component: { template: '<div />' } },
    { path: '/dashboard/:pathMatch(.*)*', component: NotFound },
    { path: '/:pathMatch(.*)*', component: NotFound },
  ] })
  router.push(path)
  await router.isReady()
  const w = mount({ template: '<router-view />' }, { global: { plugins: [router], stubs: { Icon: true } } })
  await flushPromises()
  return w
}

describe('NotFound', () => {
  it('says the page is not found inside the app and links back to the dashboard', async () => {
    const w = await at('/dashboard/video')
    expect(w.text()).toContain('Page not found')
    expect(w.text()).toContain('/dashboard/video')
    expect(w.find('a').attributes('href')).toBe('/dashboard')
  })
  it('links to the home page outside the app', async () => {
    const w = await at('/no-such-page')
    expect(w.find('a').attributes('href')).toBe('/')
  })
})
