// @vitest-environment jsdom
// The node picker's shell (ADM-1413, plan §2, §3): a popover anchored to the + that opened it (or a bottom sheet on
// a narrow screen), titled by where it was opened, loading the catalog on open and passing the chosen item on. The
// content is tested in picker/WfPickerPanel.test.js.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ref, shallowRef } from 'vue'
import { mount, flushPromises } from '@vue/test-utils'
import { RAW_APPS } from '@/test/wfAppsFixture'

vi.mock('@/services/api', () => ({ default: {} }))
// Reka's popover places itself with real layout; here it only renders its content and reports its anchor.
const anchors = []
vi.mock('reka-ui', async (orig) => {
  const real = await orig()
  return {
    ...real,
    PopoverRoot: { props: ['open', 'modal'], template: '<div class="pop-root" :data-modal="String(modal)"><slot v-if="open" /></div>' },
    PopoverAnchor: { props: ['reference'], setup(p) { anchors.push(p.reference); return () => null } },
    PopoverPortal: { template: '<div><slot /></div>' },
    PopoverContent: { props: ['side', 'align', 'avoidCollisions', 'collisionPadding', 'sideOffset'], template: '<div role="dialog" class="pop" :data-side="side" :data-avoid="String(avoidCollisions)"><slot /></div>' },
  }
})
const AppSheetStub = { name: 'AppSheet', props: ['open', 'title', 'side', 'size', 'initialFocus'], template: '<div v-if="open" class="sheet" :data-title="title" :data-side="side"><slot /></div>' }
const { default: WfNodePicker } = await import('./WfNodePicker.vue')


function catalog() {
  return {
    apps: shallowRef(RAW_APPS), starred: shallowRef({ apps: [], actions: [] }), tools: shallowRef([]), mcp: shallowRef({ enabled: false, servers: [] }),
    error: ref(''), loading: ref(false), load: vi.fn().mockResolvedValue(true), reload: vi.fn(), setStar: vi.fn(),
  }
}
function setWidth(narrow) {
  window.matchMedia = vi.fn().mockImplementation((q) => ({ matches: narrow, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
}
function picker(props = {}) {
  const cat = props.catalog || catalog()
  const w = mount(WfNodePicker, {
    attachTo: document.body,
    props: { open: false, ctx: { mode: 'free' }, catalog: cat, agents: [], ...props },
    global: { stubs: { Icon: true, AppSheet: AppSheetStub, RouterLink: true } },
  })
  return { w, cat }
}

beforeEach(() => { anchors.length = 0; setWidth(false); try { localStorage.clear() } catch { /* none */ } })

describe('WfNodePicker', () => {
  it('is a modal popover that flips to stay on screen; it loads the catalog when it opens and passes the choice on', async () => {
    const { w, cat } = picker()
    expect(w.find('.pop').exists()).toBe(false)
    await w.setProps({ open: true })
    await flushPromises()
    expect(cat.load).toHaveBeenCalled()
    expect(w.find('.pop-root').attributes('data-modal')).toBe('true')
    expect(w.find('.pop').attributes('data-side')).toBe('right')
    expect(w.find('.pop').attributes('data-avoid')).toBe('true')
    await w.findAll('.wfp-quick__btn').find((b) => b.attributes('data-tip') === 'Delay').trigger('click')
    expect(w.emitted('choose')[0][0].item).toMatchObject({ kind: 'node', nodeType: 'logic.delay' })
    w.unmount()
  })

  it('opens beside the anchor it was given (a dropped connection), else beside the focused +', async () => {
    const { w } = picker({ ctx: { mode: 'from', source: { nodeId: 'a', handle: null }, anchor: { left: 300, top: 200, width: 0, height: 0 } } })
    await w.setProps({ open: true })
    expect(anchors.at(-1).getBoundingClientRect()).toMatchObject({ left: 300, top: 200, right: 300, bottom: 200 })
    w.unmount()

    const plus = document.createElement('button')
    plus.getBoundingClientRect = () => ({ left: 40, top: 60, width: 32, height: 32 })
    document.body.appendChild(plus)
    plus.focus()
    const second = picker()
    await second.w.setProps({ open: true })
    expect(second.w.vm.anchorRect()).toEqual({ left: 40, top: 60, width: 32, height: 32 })
    second.w.unmount()
    plus.remove()
  })

  it('is titled by where it was opened: the first step asks for a trigger', async () => {
    const cases = [
      [{ mode: 'free', firstStep: true }, 'Add a trigger'], [{ mode: 'free' }, 'Add a step'],
      [{ mode: 'from', source: { nodeId: 'a', handle: null } }, 'Add a connected step'], [{ mode: 'insert', edgeId: 'e' }, 'Insert a step'],
    ]
    for (const [ctx, title] of cases) {
      const { w } = picker({ ctx })
      await w.setProps({ open: true })
      expect(w.find('.pop h2').text()).toBe(title)
      w.unmount()
    }
  })

  it('a connected step offers no triggers', async () => {
    const { w } = picker({ ctx: { mode: 'from', source: { nodeId: 'a', handle: null } } })
    await w.setProps({ open: true })
    // All lists the built-in steps after the apps: a step that gets a connection into it is never a trigger.
    await w.findAll('[role="tab"]').find((t) => t.text() === 'All').trigger('click')
    expect(w.findAll('.wfp-group').map((g) => g.text())).not.toContain('Triggers')
    expect(w.findAll('.wfp-group').map((g) => g.text())).toContain('Logic')
    w.unmount()
  })

  it('is a bottom sheet on a narrow screen', async () => {
    setWidth(true)
    const { w } = picker({ ctx: { mode: 'free', firstStep: true } })
    await w.setProps({ open: true })
    await flushPromises()
    const sheet = w.find('.sheet')
    expect(sheet.attributes('data-side')).toBe('bottom')
    expect(sheet.attributes('data-title')).toBe('Add a trigger')
    expect(sheet.find('.wfp.is-compact').exists()).toBe(true)
    expect(w.find('.pop').exists()).toBe(false)
    w.unmount()
  })
})

describe('WfNodePicker on an AI Agent\'s Skills + (ADM-1549)', () => {
  it('opens on the skill picker, not the apps, and passes the chosen skill on', async () => {
    const skill = { id: '00000000-0000-4000-8000-0000000000c1', name: 'Release notes', description: '', source: 'builtin' }
    const api = { getWorkflowAiSkills: vi.fn().mockResolvedValue({ data: { skills: [skill] } }) }
    const { w, cat } = picker({ api, ctx: { mode: 'attach', target: { nodeId: 'agent', port: 'ai_skill' }, skillIds: new Set() } })
    await w.setProps({ open: true })
    await flushPromises()
    expect(cat.load).not.toHaveBeenCalled()
    expect(w.find('h2.wf-sr').text()).toBe('Add a skill for the agent')
    expect(w.find('.wfp-nav').exists()).toBe(false)
    await w.find('.wfp-row__main').trigger('click')
    expect(w.emitted('choose')[0][0]).toEqual({ skill })
    w.unmount()
  })
})
