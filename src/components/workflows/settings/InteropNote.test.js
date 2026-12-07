// @vitest-environment jsdom
// ADM-1487: a step imported from another platform says where it came from and why it needs setting up, shows its
// original settings, and "Mark as set up" clears needs_setup in the window's draft; a placeholder step is replaced.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { computed, defineComponent, h, ref } from 'vue'
import InteropNote from './InteropNote.vue'
import { provideNodeEditor } from './nodeEditor'

let wrapper
afterEach(() => { wrapper?.unmount(); wrapper = null })

function mountNote(type, data, { readOnly = false } = {}) {
  const state = ref(data)
  const editor = {
    data: computed(() => state.value), type: computed(() => type), readOnly: computed(() => readOnly),
    set: vi.fn((k, v) => { state.value = { ...state.value, [k]: v } }),
  }
  const Host = defineComponent({ setup() { provideNodeEditor(editor); return () => h(InteropNote) } })
  wrapper = mount(Host)
  return editor
}
const MARKER = { from: 'n8n', type: 'n8n-nodes-base.httpRequest', name: 'Classify ticket', needs_setup: true,
  message: 'add the header it needs', original: { parameters: { url: 'https://x.test' } } }

describe('InteropNote', () => {
  it('says where the step came from, why, and its original settings', () => {
    mountNote('action.http', { url: 'https://x.test', interop: MARKER })
    expect(wrapper.text()).toContain('Imported from n8n: needs setting up.')
    expect(wrapper.text()).toContain('add the header it needs')
    expect(wrapper.find('pre').text()).toContain('"url": "https://x.test"')
  })

  it('Mark as set up clears needs_setup in the draft', async () => {
    const editor = mountNote('action.http', { url: 'https://x.test', interop: MARKER })
    await wrapper.find('button').trigger('click')
    expect(editor.set).toHaveBeenCalledWith('interop', { ...MARKER, needs_setup: false })
    expect(wrapper.find('button').exists()).toBe(false)
    expect(wrapper.text()).toContain('Imported from n8n.')
  })

  it('a placeholder step is replaced, never marked; a viewer cannot mark', () => {
    mountNote('action.needs_setup', { interop: { ...MARKER, type: 'n8n-nodes-base.crypto' } })
    expect(wrapper.find('button').exists()).toBe(false)
    expect(wrapper.text()).toContain('delete this one')
    wrapper.unmount()
    mountNote('action.http', { interop: MARKER }, { readOnly: true })
    expect(wrapper.find('button').exists()).toBe(false)
  })

  it('shows nothing for a step that was not imported', () => {
    mountNote('action.http', { url: 'https://x.test' })
    expect(wrapper.html()).toBe('<!--v-if-->')
  })
})
