// @vitest-environment jsdom
// A canvas note (ADM-1413 plan §10.1): its text is written when the field loses focus, a colour and Delete go through
// the canvas, and a viewer cannot change it.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import WfNote from './WfNote.vue'
import { WF_CANVAS } from './wfCanvasContext'

let wrapper
afterEach(() => { wrapper?.unmount(); wrapper = null })
function mountNote(data) {
  const ctx = { noteChange: vi.fn(), noteRemove: vi.fn() }
  const Host = defineComponent({
    provide: { [WF_CANVAS]: ctx },
    setup: () => () => h(WfNote, { id: `note:${data.noteId}`, data }),
  })
  wrapper = mount(Host, { attachTo: document.body })
  return ctx
}

describe('WfNote', () => {
  it('writes its text once, when the field loses focus, and only when it changed', async () => {
    const ctx = mountNote({ noteId: 'n1', text: 'Hello', color: 'yellow' })
    const ta = wrapper.get('textarea')
    await ta.trigger('blur')
    expect(ctx.noteChange).not.toHaveBeenCalled()
    await ta.setValue('Hello there')
    await ta.trigger('blur')
    expect(ctx.noteChange).toHaveBeenCalledWith('n1', { text: 'Hello there' }, 'Edit note')
  })

  it('picks a colour and deletes through the canvas', async () => {
    const ctx = mountNote({ noteId: 'n1', text: '', color: 'yellow' })
    expect(wrapper.get('[role="radio"][aria-checked="true"]').attributes('aria-label')).toBe('yellow')
    await wrapper.get('[role="radio"][aria-label="blue"]').trigger('click')
    expect(ctx.noteChange).toHaveBeenCalledWith('n1', { color: 'blue' }, 'Note colour')
    await wrapper.get('[aria-label="Delete this note"]').trigger('click')
    expect(ctx.noteRemove).toHaveBeenCalledWith('n1')
  })

  it('a viewer sees the note and cannot change it', async () => {
    const ctx = mountNote({ noteId: 'n1', text: 'Read me', color: 'green', readOnly: true })
    expect(wrapper.get('textarea').attributes('readonly')).toBeDefined()
    expect(wrapper.find('[aria-label="Delete this note"]').exists()).toBe(false)
    await wrapper.get('textarea').setValue('changed')
    await wrapper.get('textarea').trigger('blur')
    expect(ctx.noteChange).not.toHaveBeenCalled()
  })
})
