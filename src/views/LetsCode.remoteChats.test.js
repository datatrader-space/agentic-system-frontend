// @vitest-environment jsdom
// Let's Code's "Remote chats" link (AADML Code Remote Control, RC5; plan RC-D5): the person's AADML Code chats running
// on their PCs, on the Code page (/dashboard/code) in a new tab, without the editor. It is a plain link, so middle-click
// and the keyboard work: on the landing page's header, in the editor's bar, and on a phone in the header row's More menu
// (the editor's bar is hidden at 640 px and less).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { reactive, nextTick } from 'vue'
import { mount, flushPromises } from '@vue/test-utils'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const route = reactive({ query: {}, params: {} })
vi.mock('vue-router', () => ({
  useRoute: () => route,
  useRouter: () => ({ replace: vi.fn((to) => { route.query = to.query || {} }), push: vi.fn() }),
  onBeforeRouteLeave: vi.fn(),
}))
vi.mock('../services/api', () => {
  const calls = {}
  const api = new Proxy(calls, {
    get(t, k) {
      if (k === 'listProjects') {
        return (t[k] ||= vi.fn(() => Promise.resolve({ data: { projects: [{ repo_id: REPO, system_id: SYSTEM, name: 'shop', phase: 'ready', clone_ready: true }] } })))
      }
      return (t[k] ||= vi.fn(() => Promise.resolve({ data: {} })))
    },
  })
  return { default: api }
})
vi.mock('@iconify/vue', () => ({ Icon: { props: ['icon'], template: '<i class="ic" :data-icon="icon" />' } }))

import LetsCode from './LetsCode.vue'
import LetsCodePhoneBar from '../components/letscode/LetsCodePhoneBar.vue'
import { REMOTE_CHATS_HREF } from '../components/letscode/remoteChats'
import { CODING_CHAT_TABS } from '@/stores/useCodingChatTabs'
import { setActivePinia, createPinia } from 'pinia'
const REPO = '00000000-0000-4000-8000-000000000014'
const SYSTEM = '00000000-0000-4000-8000-000000000005'

beforeEach(() => {
  setActivePinia(createPinia())
  route.query = {}
  try { localStorage.clear() } catch { /* */ }
  window.matchMedia = vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
})
afterEach(() => { delete window.matchMedia; document.body.innerHTML = '' })

function mountPage() {
  return mount(LetsCode, { global: { stubs: {
    LetsCodeLight: true, LetsCodePhoneBar: true, BottomPanel: true,
    CodeBrowser: { name: 'CodeBrowser', template: '<div class="cb-stub" />' },
    UnifiedAgentChat: true, DeployButton: true,
    ProjectCommands: true, ProjectEnv: true, ProjectTasks: true, PipelineStepper: true, StatusPill: true, 'router-link': true,
  } } })
}

// One check for every copy of the link: where it goes, that it opens a new tab safely, and its name.
function expectRemoteLink(a, label = 'Remote chats') {
  expect(a.tagName).toBe('A')
  expect(a.getAttribute('href')).toBe('/dashboard/code')
  expect(a.getAttribute('target')).toBe('_blank')
  expect(a.getAttribute('rel')).toBe('noopener')
  // The accessible name holds the visible words (WCAG 2.5.3) and says it opens a new tab.
  expect(a.getAttribute('aria-label')).toBe(`${label} (opens in a new tab)`)
  expect(a.textContent.replace(/\s+/g, ' ').trim()).toBe(label)
  expect(a.querySelector('[data-icon="lucide:laptop-minimal"]')).not.toBeNull()
}

describe('Remote chats in Let\'s Code', () => {
  it('goes to the Code page', () => {
    expect(REMOTE_CHATS_HREF).toBe('/dashboard/code')
  })

  it('is a link on the landing page\'s header', async () => {
    const w = mountPage()
    await flushPromises()
    const a = w.find('header.lc-head [data-test="lc-remote-chats"]')
    expect(a.exists()).toBe(true)
    expectRemoteLink(a.element)
    expect(a.attributes('title')).toBe('Your AADML Code chats on your PCs, in a new tab without the editor')
    w.unmount()
  })

  it('is a link in the editor\'s bar, beside the editor theme, when a project is open', async () => {
    route.query = { project: REPO, view: 'editor' }
    const w = mountPage()
    await flushPromises()
    const bar = w.find('.ide-bar')
    expect(bar.exists()).toBe(true)
    const a = bar.find('[data-test="ide-remote-chats"]')
    expect(a.exists()).toBe(true)
    expectRemoteLink(a.element)
    // In the bar's order, after the theme switch: it is reached with Tab like the bar's other controls.
    const items = [...bar.element.children]
    expect(items.indexOf(a.element)).toBe(items.indexOf(bar.find('.ide-theme').element) + 1)
    expect(a.attributes('tabindex')).toBeUndefined()
    w.unmount()
  })

  it('on a phone: an item of the header row\'s More menu, a link with the same address', async () => {
    const tabs = reactive({ tabs: [], active: null })
    Object.assign(tabs, { isActive: () => false, title: () => 'New chat', state: () => 'idle', stateLabel: () => '' })
    const w = mount(LetsCodePhoneBar, {
      attachTo: document.body,
      props: { project: { repo_id: REPO, name: 'shop', phase: 'ready', clone_ready: true, branch: 'main' }, ready: true },
      global: { provide: { [CODING_CHAT_TABS]: tabs } },
    })
    await w.find('[data-test="lpb-more"]').trigger('keydown', { key: 'Enter' })
    await flushPromises(); await nextTick()
    const menu = document.body.querySelector('[role="menu"]')
    expect(menu).not.toBeNull()
    const a = menu.querySelector('[data-test="lpb-remote-chats"]')
    expect(a).not.toBeNull()
    expect(a.getAttribute('role')).toBe('menuitem')                  // reached with the arrow keys like the others
    expectRemoteLink(a)
    w.unmount()
  })

  it('on a phone, the landing page\'s link stays shown and is a 44 px target; the editor\'s bar gives way to the More menu', () => {
    const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'LetsCode.vue'), 'utf8')
    const phone = css.slice(css.indexOf('@media (max-width: 640px)'))
    expect(phone).toMatch(/\.lc-btn, \.ide-back, \.ide-gh, \.ide-branch, \.lc-remote \{ min-height: 44px; \}/)
    expect(phone).not.toMatch(/\.lc-remote[^{]*\{[^}]*display:\s*none/)
    expect(phone).toMatch(/\.ide-bar \{ display: none; \}/)
  })
})
