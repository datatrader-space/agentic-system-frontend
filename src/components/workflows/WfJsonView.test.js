// @vitest-environment jsdom
// The Run panel's frame JSON (WfJsonView.vue, ADM-1517): the whole frame or one step's output, as a tree or raw, with
// Copy and Download; an inline picture is shortened.
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import WfJsonView from './WfJsonView.vue'

const FRAME = { type: 'frame', frame: 131, t: 26.4, objects: [{ class: 'player', box: [0.1, 0.1, 0.2, 0.2] }], steps: { find: { count: 1, picture: { kind: 'image', picture: `data:image/jpeg;base64,${'A'.repeat(200)}` } } } }

describe('WfJsonView', () => {
  it('names the frame and shows it as a tree, folded open two levels', () => {
    const w = mount(WfJsonView, { props: { frame: FRAME, titleOf: (id) => (id === 'find' ? 'Find players' : id) } })
    expect(w.get('h3').text()).toContain('Frame 132')
    expect(w.get('[data-test="wjv-tree"]').text()).toContain('objects')
    expect(w.findAll('option').map((o) => o.text())).toEqual(['The whole frame', 'Find players'])
  })

  it('shows raw JSON without the message type and with pictures shortened, and one step\'s output', async () => {
    const w = mount(WfJsonView, { props: { frame: FRAME } })
    await w.findAll('[role="radio"]')[1].trigger('click')
    const raw = w.get('[data-test="wjv-raw"]').text()
    expect(raw).not.toContain('"type": "frame"')
    expect(raw).toContain('(a picture)')
    expect(raw).not.toContain('A'.repeat(50))
    await w.get('select').setValue('find')
    expect(JSON.parse(w.get('[data-test="wjv-raw"]').text())).toEqual(FRAME.steps.find)
  })

  it('copies and downloads the JSON', async () => {
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    URL.createObjectURL = vi.fn(() => 'blob:json')
    URL.revokeObjectURL = vi.fn()
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const w = mount(WfJsonView, { props: { frame: FRAME, name: 'Soccer test' } })
    await w.get('[data-test="wjv-copy"]').trigger('click')
    expect(writeText.mock.calls[0][0]).toContain('"frame": 131')
    await w.get('[data-test="wjv-download"]').trigger('click')
    expect(click).toHaveBeenCalled()
    expect(click.mock.contexts[0].download).toBe('soccer-test-frame-132.json')
    click.mockRestore()
  })

  it('says what shows when there is no frame yet', () => {
    const w = mount(WfJsonView, { props: { frame: null } })
    expect(w.text()).toContain('No frame yet')
    expect(w.get('[data-test="wjv-copy"]').attributes('disabled')).toBeDefined()
  })
})
