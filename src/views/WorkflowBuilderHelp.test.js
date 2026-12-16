// @vitest-environment jsdom
// The Workflow Builder's Help (ADM-1570): the shared GuideHelp page reading the "workflow-builder" guides of the docs
// backend, a guide at /dashboard/workflow-builder/help#guide/<slug>, an AADML page opening inside the app. The guides'
// own words are tested where they live (agent/tests/test_workflow_builder_help.py).
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const { push } = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock('vue-router', () => ({ useRouter: () => ({ push }) }))
const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('../services/api', () => ({ default: api }))

import WorkflowBuilderHelp from './WorkflowBuilderHelp.vue'

const PAGES = [
  { slug: 'wf-get-started', title: 'The Workflow Builder at a glance', category: 'Get started', sort_order: 1001, excerpt: 'The bar.', tags: ['start-here'], parent_slug: 'workflow-builder' },
  { slug: 'wf-vision-line-counter', title: 'Line counter', category: 'Vision: track, count and measure', sort_order: 3001, excerpt: 'Count the objects crossing a line, in and out.', tags: ['node', 'vision.line_counter'], parent_slug: 'workflow-builder' },
]
const GUIDE = { ...PAGES[1], content_html: '<h2 id="what-it-does">What it does</h2><p>See <a href="/dashboard/workflow-builder/help#guide/wf-get-started">the builder</a> and <a href="/dashboard/workflow-runs">Runs</a>.</p><h2 id="settings">Settings</h2><p>x</p>' }

function answer(path) {
  if (path === '/content/pages/?type=doc&parent=workflow-builder') return Promise.resolve({ data: { pages: PAGES } })
  if (path === '/content/pages/wf-vision-line-counter/') return Promise.resolve({ data: { page: GUIDE } })
  return Promise.resolve({ data: {} })
}

let mounted = []
const open = (opts) => { const w = mount(WorkflowBuilderHelp, opts); mounted.push(w); return w }
const settle = async () => { await flushPromises(); await flushPromises() }
afterEach(() => { mounted.forEach(w => w.unmount()); mounted = [] })

beforeEach(() => {
  vi.clearAllMocks()
  api.get.mockImplementation(answer)
  window.location.hash = ''
})

describe('WorkflowBuilderHelp', () => {
  it('lists the builder guides by topic, with the Start here path', async () => {
    const w = open()
    await settle()
    expect(api.get).toHaveBeenCalledWith('/content/pages/?type=doc&parent=workflow-builder')
    expect(w.text()).toContain('WORKFLOW BUILDER · HELP')
    expect(w.findAll('.category-card').map(c => c.find('h3').text())).toEqual(['Get started', 'Vision: track, count and measure'])
    expect(w.find('a[href="#guide/wf-vision-line-counter"]').exists()).toBe(true)
  })

  it('opens a node guide from its address, and an AADML page inside the app', async () => {
    window.location.hash = '#guide/wf-vision-line-counter'
    const w = open({ attachTo: document.body })
    await settle()
    expect(w.get('.guide-title').text()).toBe('Line counter')
    expect(w.findAll('.guide-toc li')).toHaveLength(2)
    await w.get('.guide-body a[href="/dashboard/workflow-runs"]').trigger('click')
    expect(push).toHaveBeenCalledWith('/dashboard/workflow-runs')
  })
})
