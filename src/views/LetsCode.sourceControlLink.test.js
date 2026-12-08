// @vitest-environment jsdom
// A workflow step's Source control link (ADM-1466): `/dashboard/lets-code?project=<id>&panel=scm` opens the project on
// its Source control list, where the person reviews what the step changed; the address then drops `panel`.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { reactive } from 'vue'
import { mount, flushPromises } from '@vue/test-utils'

const route = reactive({ query: {}, params: {} })
const replace = vi.fn((to) => { route.query = to.query || {} })
vi.mock('vue-router', () => ({
  useRoute: () => route,
  useRouter: () => ({ replace, push: vi.fn() }),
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

import LetsCode from './LetsCode.vue'
import { setActivePinia, createPinia } from 'pinia'
const REPO = '00000000-0000-4000-8000-000000000014'
const SYSTEM = '00000000-0000-4000-8000-000000000005'

const showSourceControl = vi.fn()
beforeEach(() => {
  setActivePinia(createPinia())
  replace.mockClear()
  showSourceControl.mockClear()
  try { localStorage.clear() } catch { /* */ }
})

function mountPage() {
  return mount(LetsCode, { global: { stubs: {
    Icon: true, LetsCodeLight: true, BottomPanel: true,
    CodeBrowser: { name: 'CodeBrowser', setup(_p, { expose }) { expose({ showSourceControl, showSide: vi.fn(), showEditor: vi.fn() }) }, template: '<div class="cb-stub" />' },
    UnifiedAgentChat: true, DeployButton: true,
    ProjectCommands: true, ProjectEnv: true, ProjectTasks: true, PipelineStepper: true, StatusPill: true, 'router-link': true,
  } } })
}

describe("a workflow step's Source control link", () => {
  it('opens the project on its Source control list, then drops panel from the address', async () => {
    route.query = { project: REPO, panel: 'scm', view: 'editor' }
    const w = mountPage()
    await flushPromises()
    expect(showSourceControl).toHaveBeenCalledTimes(1)
    expect(route.query.project).toBe(REPO)
    expect('panel' in route.query).toBe(false)
    w.unmount()
  })

  it('a project link without panel opens the project as before', async () => {
    route.query = { project: REPO, view: 'editor' }
    const w = mountPage()
    await flushPromises()
    expect(w.find('.cb-stub').exists()).toBe(true)
    expect(showSourceControl).not.toHaveBeenCalled()
    w.unmount()
  })
})
