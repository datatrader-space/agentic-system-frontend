// @vitest-environment jsdom
// The builder's bottom bar (ADM-1413 plan §10.1): Run and Save split buttons, the edit tools, Collapse, and roles.
import { afterEach, describe, expect, it } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import WfBottomBar from './WfBottomBar.vue'

let wrapper
afterEach(() => { wrapper?.unmount(); wrapper = null; document.body.innerHTML = '' })
async function mountBar(props = {}) {
  wrapper = mount(WfBottomBar, { attachTo: document.body, props: { role: 'owner', dirty: true, canUndo: true, canRedo: true, ...props } })
  await nextTick()
}
const labels = () => wrapper.findAll('button').map((b) => b.attributes('aria-label') || b.text().trim())
async function openMenu(label) {
  await wrapper.get(`[aria-label="${label}"]`).trigger('keydown', { key: 'Enter' })
  await flushPromises()
  return [...document.body.querySelectorAll('[role="menuitem"]')]
}

describe('WfBottomBar', () => {
  it('has Run, Save and every tool, each emitting its action', async () => {
    await mountBar()
    expect(labels()).toEqual(expect.arrayContaining(['Run', 'More ways to run', 'Save', 'More ways to save', 'Undo', 'Redo', 'Tidy up',
      'Explain the workflow', 'Workflow settings', 'Versions', 'Add a note', 'Add a step', 'Help', 'Collapse the bar']))
    for (const [label, event] of [['Undo', 'undo'], ['Redo', 'redo'], ['Tidy up', 'tidy'], ['Explain the workflow', 'explain'], ['Workflow settings', 'settings'],
      ['Versions', 'versions'], ['Add a note', 'note'], ['Add a step', 'add'], ['Help', 'help']]) {
      await wrapper.get(`[aria-label="${label}"]`).trigger('click')
      expect(wrapper.emitted(event), event).toHaveLength(1)
    }
    await wrapper.findAll('button').find((b) => b.text().trim() === 'Run').trigger('click')
    expect(wrapper.emitted('run')).toHaveLength(1)
  })

  it('the Run menu tests the draft or runs the published version; the Save menu saves, publishes or discards', async () => {
    await mountBar()
    let items = await openMenu('More ways to run')
    expect(items.map((i) => i.textContent.replace(/(Ctrl|⌘)\+Enter/, '').trim())).toEqual(['Test the draft', 'Run published'])
    items[0].click()
    await flushPromises()
    expect(wrapper.emitted('test')).toHaveLength(1)
    document.body.querySelectorAll('[role="menu"]').forEach((m) => m.remove())
    items = await openMenu('More ways to save')
    expect(items.map((i) => i.textContent.replace(/(Ctrl|⌘)\+S/, '').trim())).toEqual(['Save', 'Save and publish', 'Discard changes'])
    items[1].click()
    await flushPromises()
    expect(wrapper.emitted('save-publish')).toHaveLength(1)
  })

  it('collapses to Run and Save, and opens again', async () => {
    await mountBar({ collapsed: true })
    expect(labels()).toEqual(expect.arrayContaining(['Run', 'Save', 'Show all the tools']))
    expect(labels()).not.toContain('Undo')
    await wrapper.get('[aria-label="Show all the tools"]').trigger('click')
    expect(wrapper.emitted('update:collapsed')).toEqual([[false]])
  })

  it('a viewer has no Run, Save or edit tool; a runner has Run', async () => {
    await mountBar({ role: 'viewer' })
    expect(labels()).not.toContain('Run')
    expect(labels()).not.toContain('Save')
    expect(labels()).not.toContain('Undo')
    expect(labels()).toContain('Explain the workflow')
    expect(labels()).toContain('Help')
    wrapper.unmount()
    await mountBar({ role: 'runner' })
    expect(labels()).toContain('Run')
    expect(labels()).not.toContain('Save')
  })

  it('a frame workflow keeps Run focusable, aria-disabled and described by the page note; a running one shows Stop', async () => {
    await mountBar({ runBlocked: 'A stream runs it.', runBlockedBy: 'note' })
    const run = wrapper.findAll('button').find((b) => b.text().trim() === 'Run')
    expect(run.attributes('aria-disabled')).toBe('true')
    expect(run.attributes('aria-describedby')).toBe('note')
    await wrapper.setProps({ running: true, runBlocked: '' })
    await wrapper.findAll('button').find((b) => b.text().trim() === 'Stop').trigger('click')
    expect(wrapper.emitted('stop')).toHaveLength(1)
  })
})
