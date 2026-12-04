// @vitest-environment jsdom
// ADM-1465: the New agent dialog's tool choice: chosen tools first, a search over every tool, and every tool reachable
// ("Show more", nothing cut).
import { afterEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import WfAgentToolsField from './WfAgentToolsField.vue'

const TOOLS = Array.from({ length: 120 }, (_, i) => ({ id: i + 1, name: `TOOL_${i + 1}`, display_name: `Tool ${i + 1}`, description: i === 99 ? 'Sends a fax.' : '' }))

let wrapper
afterEach(() => { wrapper?.unmount(); wrapper = null })
const names = () => wrapper.findAll('.wat-name').map((n) => n.text())

describe('WfAgentToolsField', () => {
  it('lists the chosen tools first and shows the rest in pieces, none cut', async () => {
    wrapper = mount(WfAgentToolsField, { props: { modelValue: [90], tools: TOOLS } })
    expect(names()[0]).toBe('Tool 90')
    expect(names()).toHaveLength(50)
    await wrapper.find('.wat-more').trigger('click')
    await wrapper.find('.wat-more').trigger('click')
    expect(names()).toHaveLength(120)
    expect(wrapper.find('.wat-more').exists()).toBe(false)
  })

  it('searches names and descriptions, and a tick emits the new list', async () => {
    wrapper = mount(WfAgentToolsField, { props: { modelValue: [], tools: TOOLS } })
    await wrapper.find('input[type="search"]').setValue('fax')
    expect(names()).toEqual(['Tool 100'])
    await wrapper.find('.wat-row input').setValue(true)
    expect(wrapper.emitted('update:modelValue')).toEqual([[[100]]])
    await wrapper.find('input[type="search"]').setValue('nothing like this')
    expect(wrapper.text()).toContain('No tool matches "nothing like this".')
  })

  it('says when the tools are loading or could not be read', () => {
    wrapper = mount(WfAgentToolsField, { props: { modelValue: [], tools: [], loading: true } })
    expect(wrapper.text()).toContain('Loading tools…')
    wrapper.unmount()
    wrapper = mount(WfAgentToolsField, { props: { modelValue: [], tools: [], error: 'Could not load the tools.' } })
    expect(wrapper.find('[role="alert"]').text()).toBe('Could not load the tools.')
  })
})
