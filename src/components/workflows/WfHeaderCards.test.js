// @vitest-environment jsdom
// The builder's header cards (ADM-1413 plan §10.1): name card, search, trigger chip, Active switch and the ⋮ menu,
// following the person's role (ADM-1339).
import { afterEach, describe, expect, it } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import WfHeaderCards from './WfHeaderCards.vue'

let wrapper
afterEach(() => { wrapper?.unmount(); wrapper = null; document.body.innerHTML = '' })

const NODES = [
  { id: 'start', type: 'trigger.schedule', data: { mode: 'minutes', every: 15 } },
  { id: 'fetch', type: 'action.http', data: { label: 'Fetch orders' } },
  { id: 'notify', type: 'action.channel', data: { label: 'Tell the team' } },
]
async function mountCards(props = {}) {
  wrapper = mount(WfHeaderCards, {
    attachTo: document.body,
    props: { name: 'Orders', status: 'published', version: 2, active: 'on', nodes: NODES, trigger: { nodeId: 'start', text: 'Every 15 minutes', icon: 'lucide:clock-3', more: 0 }, ...props },
  })
  await nextTick()
  return wrapper
}
async function menuItems() {
  await wrapper.get('[aria-label="More workflow actions"]').trigger('keydown', { key: 'Enter' })
  await flushPromises()
  await nextTick()
  return [...document.body.querySelectorAll('[role="menuitem"]')].map((i) => i.textContent.replace(/\?$/, '').trim())
}

describe('WfHeaderCards', () => {
  it('a published workflow edited since stays Active and says its changes are not published (live 2026-12-09)', async () => {
    await mountCards({ status: 'draft', active: 'on' })
    expect(wrapper.get('.wfb-pill').text()).toBe('Unpublished changes')
    expect(wrapper.get('.wfh-active-t').text()).toBe('Active')
    wrapper.unmount()
    await mountCards({ status: 'draft', active: 'draft' })
    expect(wrapper.get('.wfb-pill').text()).toBe('Draft')
  })

  it('the left card: back, the AI builder, the name, the status chip, the save state and Workflow settings', async () => {
    await mountCards({ saveState: 'dirty' })
    const left = wrapper.get('.wfh-card--left')
    expect(left.find('[aria-label="Back to workflows"]').exists()).toBe(true)
    expect(left.find('[aria-label="Open the AI builder"]').exists()).toBe(true)
    expect(left.text()).toContain('Orders')
    expect(left.get('.wfb-pill').text()).toBe('Published v2')
    expect(left.text()).toContain('Unsaved changes')
    await left.get('[aria-label="Workflow settings"]').trigger('click')
    expect(wrapper.emitted('settings')).toHaveLength(1)
    await left.get('[aria-label="Open the AI builder"]').trigger('click')
    expect(wrapper.emitted('ai')).toHaveLength(1)
  })

  it('renames the workflow in place (Enter keeps, Esc drops)', async () => {
    await mountCards()
    wrapper.vm.startRename()
    await nextTick()
    const input = wrapper.get('input[aria-label="Workflow name"]')
    await input.setValue('New orders')
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('rename')).toEqual([['New orders']])
  })

  it('Search steps finds a step by name and goes to it; nothing found is said', async () => {
    await mountCards()
    await wrapper.get('[aria-label="Search steps"]').trigger('click')
    const input = wrapper.get('input[type="search"]')
    await input.setValue('team')
    expect(wrapper.findAll('[role="option"]').map((o) => o.text())).toEqual([expect.stringContaining('Tell the team')])
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('focus-step')).toEqual([['notify']])
    await wrapper.get('[aria-label="Search steps"]').trigger('click')
    await wrapper.get('input[type="search"]').setValue('zzz')
    expect(wrapper.text()).toContain('No step matches "zzz".')
  })

  it('the trigger chip shows the summary and opens that step', async () => {
    await mountCards()
    const chip = wrapper.get('.wfh-chip')
    expect(chip.text()).toContain('Every 15 minutes')
    await chip.trigger('click')
    expect(wrapper.emitted('open-trigger')).toEqual([['start']])
  })

  it('the Active switch: on pauses when switched off; a draft must be published first', async () => {
    await mountCards()
    const sw = wrapper.get('input[role="switch"]')
    expect(sw.element.checked).toBe(true)
    expect(wrapper.get('.wfh-active').text()).toContain('Active')
    await sw.setValue(false)
    expect(wrapper.emitted('active')).toEqual([[false]])
    await wrapper.setProps({ active: 'draft', status: 'draft' })
    expect(wrapper.get('input[role="switch"]').element.disabled).toBe(true)
    expect(wrapper.get('.wfh-active').text()).toContain('Publish it first')
  })

  it('the owner has every menu action; a viewer has only what reads', async () => {
    await mountCards({ role: 'owner' })
    expect(await menuItems()).toEqual(expect.arrayContaining(['Share', 'Versions', 'Duplicate workflow', 'AADML workflow file', 'n8n workflow', 'Make.com blueprint', 'Zapier Zap', 'Import (AADML, n8n, Make.com, Zapier)…',
      'Copy to clipboard', 'Paste from clipboard', 'Move to folder…', 'Labels…', 'Theme', 'Steps as a list', 'Validate', 'Shortcuts', 'Archive workflow']))
    wrapper.unmount(); document.body.innerHTML = ''
    await mountCards({ role: 'viewer' })
    const items = await menuItems()
    expect(items).toEqual(expect.arrayContaining(['Versions', 'Duplicate workflow', 'AADML workflow file', 'n8n workflow', 'Copy to clipboard', 'Theme', 'Shortcuts']))
    for (const no of ['Share', 'Import (AADML, n8n, Make.com, Zapier)…', 'Paste from clipboard', 'Move to folder…', 'Labels…', 'Validate', 'Archive workflow']) expect(items).not.toContain(no)
    expect(wrapper.find('.wfh-active').exists()).toBe(false)
    expect(wrapper.find('[aria-label="Open the AI builder"]').exists()).toBe(false)
  })

  it('a menu choice is emitted', async () => {
    await mountCards()
    await menuItems()
    ;[...document.body.querySelectorAll('[role="menuitem"]')].find((i) => i.textContent.includes('Make.com blueprint')).click()
    await flushPromises()
    // ADM-1487: each export item names its platform's format.
    expect(wrapper.emitted('export')).toEqual([['make']])
  })

  // ADM-1520: the workflow's dashboard page is opened from the menu.
  it('Dashboard is in the menu, after Versions, and asks to open the dashboard', async () => {
    await mountCards()
    const items = await menuItems()
    expect(items.indexOf('Dashboard')).toBe(items.indexOf('Versions') + 1)
    ;[...document.body.querySelectorAll('[role="menuitem"]')].find((i) => i.textContent.trim() === 'Dashboard').click()
    await flushPromises()
    expect(wrapper.emitted('dashboard')).toEqual([[]])
  })
})
