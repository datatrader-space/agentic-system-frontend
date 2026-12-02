// @vitest-environment jsdom
// ADM-1354: the schedule step's picker. Each mode shows only its own fields; a change goes into the window's draft (one history entry on Save); the
// next runs and the problems come from the server's preview, and a failed preview says so instead of guessing.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { h } from 'vue'
import ScheduleSettings from './ScheduleSettings.vue'
import { editorHarness } from '../wfNodeModal.testHarness'
import api from '@/services/api'

vi.mock('@/services/api', () => ({ default: { get: vi.fn(), previewWorkflowSchedule: vi.fn() } }))

let wrapper
beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { wrapper?.unmount(); wrapper = null; vi.useRealTimers(); vi.clearAllMocks() })

const answer = (over = {}) => ({ data: { ok: true, summary: 'Every 3 days at 02:00, from 2026-11-29, UTC',
  next: ['2026-11-29T02:00:00+00:00', '2026-12-02T02:00:00+00:00', '2026-12-05T02:00:00+00:00'], problems: [], ...over } })

async function mountSchedule(data) {
  const ctx = editorHarness({ nodeId: 's1', nodes: [{ id: 's1', type: 'trigger.schedule', data }], edges: [], render: () => h(ScheduleSettings) })
  wrapper = mount(ctx.Host, { attachTo: document.body })
  await vi.advanceTimersByTimeAsync(350)
  await flushPromises()
  return ctx
}
const data = (ctx) => ctx.editor.data.value

describe('ScheduleSettings (ADM-1354)', () => {
  it('shows the next three runs and the summary from the server, without writing anything', async () => {
    api.previewWorkflowSchedule.mockResolvedValue(answer())
    const start = { mode: 'days', every: 3, at: '02:00', start_date: '2026-11-29', timezone: 'UTC' }
    const ctx = await mountSchedule({ ...start })
    expect(api.previewWorkflowSchedule).toHaveBeenCalledWith(start)
    expect(wrapper.get('.sc-summary').text()).toBe('Every 3 days at 02:00, from 2026-11-29, UTC')
    expect(wrapper.findAll('.sc-next li')).toHaveLength(3)
    expect(ctx.history.past.value).toHaveLength(0)
  })

  it('each mode shows only its own fields', async () => {
    api.previewWorkflowSchedule.mockResolvedValue(answer())
    await mountSchedule({ mode: 'minutes', every: 5, timezone: 'UTC' })
    expect(wrapper.find('input[type="time"]').exists()).toBe(false)
    expect(wrapper.find('input[type="date"]').exists()).toBe(false)
    const every = wrapper.get('select')
    expect(every.findAll('option').map((o) => o.text())).toEqual(['1', '2', '3', '4', '5', '6', '10', '12', '15', '20', '30'])
  })

  it('switching mode fills what the mode needs, and Save is ONE history entry', async () => {
    api.previewWorkflowSchedule.mockResolvedValue(answer())
    const ctx = await mountSchedule({ mode: 'daily', at: '02:00', timezone: 'Asia/Karachi' })
    const days = wrapper.findAll('input[type="radio"]').find((r) => r.element.value === 'days')
    await days.setValue(true)
    expect(data(ctx)).toMatchObject({ mode: 'days', every: 3, at: '02:00', timezone: 'Asia/Karachi' })
    expect(data(ctx).start_date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(wrapper.find('input[type="date"]').exists()).toBe(true)
    ctx.save()
    expect(ctx.history.past.value).toHaveLength(1)
  })

  // ADM-1413: Once is stored as the engine reads it (agent/services/cron.py): `date` + `at`, shown as one field.
  it('a Once schedule shows its date and time in one field and saves them as date and at', async () => {
    api.previewWorkflowSchedule.mockResolvedValue(answer())
    const ctx = await mountSchedule({ mode: 'once', date: '2026-12-24', at: '09:30', timezone: 'UTC' })
    const field = wrapper.get('input[placeholder="2026-12-24 09:30"]')
    expect(field.element.value).toBe('2026-12-24 09:30')
    await field.setValue('2027-01-02 18:05')
    expect(data(ctx)).toMatchObject({ mode: 'once', date: '2027-01-02', at: '18:05' })
    expect(data(ctx).dates).toBeUndefined()
    await field.setValue('2027-01-0')
    expect(wrapper.find('.sc-err').exists()).toBe(true)
    expect(data(ctx)).toMatchObject({ date: '2027-01-02', at: '18:05' })
  })

  it('weekday buttons toggle the days and say whether they are on; Save is one entry', async () => {
    api.previewWorkflowSchedule.mockResolvedValue(answer())
    const ctx = await mountSchedule({ mode: 'weekly', at: '09:00', weekdays: [1], timezone: 'UTC' })
    const monday = wrapper.get('button[aria-label="Monday"]')
    const friday = wrapper.get('button[aria-label="Friday"]')
    expect(monday.attributes('aria-pressed')).toBe('true')
    await friday.trigger('click')
    expect(data(ctx).weekdays).toEqual([1, 5])
    await monday.trigger('click')
    expect(data(ctx).weekdays).toEqual([5])
    ctx.save()
    expect(ctx.history.past.value).toHaveLength(1)
    expect(ctx.doc.nodes.value[0].data.weekdays).toEqual([5])
  })

  it("shows the server's problem under its field and no next runs", async () => {
    api.previewWorkflowSchedule.mockResolvedValue(answer({ ok: false, next: [], summary: 'Schedule not set',
      problems: [{ message: '"every 5 minutes" is not a cron schedule.', path: 'data.cron' }] }))
    await mountSchedule({ mode: 'cron', cron: 'every 5 minutes', timezone: 'UTC' })
    const err = wrapper.get('.sc-err')
    expect(err.text()).toContain('is not a cron schedule')
    expect(wrapper.get('input[type="text"]').attributes('aria-describedby')).toContain(err.attributes('id'))
    expect(wrapper.find('.sc-next').exists()).toBe(false)
    expect(wrapper.text()).toContain('Fix the settings above to see when it runs.')
  })

  it('a preview that fails says so and offers a retry; it never shows guessed times', async () => {
    api.previewWorkflowSchedule.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(answer())
    await mountSchedule({ mode: 'daily', at: '02:00', timezone: 'UTC' })
    expect(wrapper.get('.sc-fail').text()).toContain('could not be read')
    expect(wrapper.find('.sc-next').exists()).toBe(false)
    await wrapper.get('.sc-retry').trigger('click')
    await flushPromises()
    expect(wrapper.findAll('.sc-next li')).toHaveLength(3)
  })

  it('typing a cron is one change for the whole edit, and the preview waits for a pause', async () => {
    api.previewWorkflowSchedule.mockResolvedValue(answer())
    const ctx = await mountSchedule({ mode: 'cron', cron: '', timezone: 'UTC' })
    api.previewWorkflowSchedule.mockClear()
    const box = wrapper.get('input[type="text"]')
    await box.trigger('focus')
    for (const v of ['0', '0 8', '0 8 * * *']) { box.element.value = v; await box.trigger('input') }
    await box.trigger('blur')
    expect(data(ctx).cron).toBe('0 8 * * *')
    ctx.save()
    expect(ctx.history.past.value).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(350)
    expect(api.previewWorkflowSchedule).toHaveBeenCalledTimes(1)
  })
})

describe('ScheduleSettings: the run types of ADM-1413 (plan §10.1)', () => {
  const modeRadio = (value) => wrapper.findAll('input[type="radio"]').find((r) => r.element.value === value)

  it('offers Once, every weekday, every month, on dates and On demand besides the earlier modes', async () => {
    api.previewWorkflowSchedule.mockResolvedValue(answer())
    await mountSchedule({ mode: 'daily', at: '08:00', timezone: 'UTC' })
    expect(wrapper.findAll('.sc-mode').map((m) => m.text())).toEqual(['Once', 'Every few minutes', 'Every few hours', 'Every day', 'Every weekday',
      'Every week', 'Every month', 'Every few days', 'On dates', 'Custom (cron)', 'On demand'])
    await modeRadio('on_demand').setValue(true)
    expect(wrapper.get('.sc-note').text()).toContain('add a Manual trigger instead')
  })

  it('monthly: the days of the month are toggles saved as days_of_month', async () => {
    api.previewWorkflowSchedule.mockResolvedValue(answer())
    const ctx = await mountSchedule({ mode: 'monthly', at: '06:00', days_of_month: [1], timezone: 'UTC' })
    await wrapper.get('button[aria-label="Day 15"]').trigger('click')
    await wrapper.get('button[aria-label="Day 1"]').trigger('click')
    expect(data(ctx).days_of_month).toEqual([15])
    expect(wrapper.get('button[aria-label="Day 15"]').attributes('aria-pressed')).toBe('true')
  })

  it('on dates: rows of "YYYY-MM-DD HH:mm", checked as typed; Save waits for a bad one', async () => {
    api.previewWorkflowSchedule.mockResolvedValue(answer())
    const ctx = await mountSchedule({ mode: 'dates', dates: ['2026-12-24 09:30'], timezone: 'UTC' })
    await wrapper.findAll('button').find((b) => b.text() === 'Add a date').trigger('click')
    const second = wrapper.get('input[aria-label="Date 2"]')
    second.element.value = '31/12'
    await second.trigger('input')
    expect(wrapper.text()).toContain('Write it as YYYY-MM-DD HH:mm')
    expect(ctx.editor.hasProblems.value).toBe(true)
    expect(ctx.save()).toBe(false)
    second.element.value = '2026-12-31 23:00'
    await second.trigger('input')
    expect(ctx.save()).toBe(true)
    expect(ctx.doc.nodes.value[0].data.dates).toEqual(['2026-12-24 09:30', '2026-12-31 23:00'])
  })

  it('start, end and time windows are saved in the exact shape; an end before the start is said', async () => {
    api.previewWorkflowSchedule.mockResolvedValue(answer())
    const ctx = await mountSchedule({ mode: 'weekdays', at: '08:00', timezone: 'UTC' })
    const start = wrapper.get('input[id$="-from"]')
    start.element.value = '2026-12-01 00:00'
    await start.trigger('input')
    const end = wrapper.get('input[id$="-to"]')
    end.element.value = '2026-11-01 00:00'
    await end.trigger('input')
    expect(wrapper.text()).toContain('The end must be after the start.')
    end.element.value = '2027-01-01 00:00'
    await end.trigger('input')
    expect(wrapper.text()).not.toContain('The end must be after the start.')
    await wrapper.get('.sc-adv-btn').trigger('click')
    await wrapper.findAll('button').find((b) => b.text() === 'Add a time window').trigger('click')
    await wrapper.get('button[aria-label="Sunday, window 1"]').trigger('click')
    await wrapper.get('button[aria-label="December, window 1"]').trigger('click')
    const from = wrapper.get('input[id$="-w0-from"]')
    from.element.value = '07:30'
    await from.trigger('change')
    expect(ctx.save()).toBe(true)
    expect(ctx.doc.nodes.value[0].data).toMatchObject({
      mode: 'weekdays', at: '08:00', start: '2026-12-01 00:00', end: '2027-01-01 00:00',
      windows: [{ from: '07:30', to: '17:00', days: [1, 2, 3, 4, 5, 6], months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] }],
    })
    await vi.advanceTimersByTimeAsync(350)
    expect(api.previewWorkflowSchedule.mock.calls.at(-1)[0]).toMatchObject({ windows: expect.any(Array), start: '2026-12-01 00:00' })
  })
})
