// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const api = vi.hoisted(() => ({
  billingAdminInfraCost: vi.fn(), billingAdminInfraCostRefresh: vi.fn(),
  billingAdminInfraMonitor: vi.fn(), billingAdminInfraMoment: vi.fn(),
  billingAdminInfraResources: vi.fn(), billingAdminInfraResourcesRefresh: vi.fn(),
}))
const notify = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('../../services/api', () => ({ default: api }))
vi.mock('../../composables/useNotify', () => ({ notify }))
vi.mock('vue-chartjs', () => ({
  Bar: { props: ['data', 'options'], template: '<canvas class="bar-stub" />' },
  Line: { name: 'Line', props: ['data', 'options', 'plugins'], template: '<canvas class="line-stub" />' },
}))

import AdminInfraCost from './AdminInfraCost.vue'
import InfraLiveLoad from '../../components/admin/infra/InfraLiveLoad.vue'

const figures = (extra = {}) => ({
  currency: 'USD', total_usd: '23.00', shared_usd: '1.25', account_total_usd: '32.40',
  by_service: [{ name: 'Amazon EC2', label: 'Amazon EC2', usd: '20.50' }],
  shared_by_service: [{ name: 'Amazon S3', label: 'Amazon S3', usd: '1.25' }],
  by_tag: { platform: [{ name: 'aadml', label: 'AADML', usd: '23.00' }, { name: 'kurumera', label: "Kurumera (not AADML's)", usd: '7.00' }] },
  daily: [{ date: '2026-11-08', usd: '13.00', shared_usd: '1.25' }, { date: '2026-11-09', usd: '10.00', shared_usd: '0.00' }],
  forecast: { usd: '120.00', rest_usd: '97.00', error_code: '', error: '' }, ...extra,
})
const coverage = (extra = {}) => ({
  export_status: 'ok', export_error: '', export_from: '2026-12-07', export_to: '2026-12-07',
  explorer_status: 'ok', explorer_error: '', explorer_from: '2026-11-23', explorer_to: '2026-12-06',
  covered_from: '2026-11-23', covered_to: '2026-12-07', covered_days: 15, range_days: 30, ...extra,
})
const resItems = () => [
  { resource_id: 'vol-0abc', name: '', kind: 'volume', service: 'EC2 - Other', platform: '', usd: '2.40',
    by_usage: [{ usage_type: 'USW1-EBS:VolumeUsage.gp3', usd: '2.40' }], daily: [{ date: '2026-12-05', usd: '0.20' }, { date: '2026-12-06', usd: '0.20' }] },
  { resource_id: 'i-02ae1d25b9d47d403', name: 'agentic-backend', kind: 'instance', service: 'Amazon Elastic Compute Cloud - Compute', platform: 'aadml', usd: '30.10',
    by_usage: [{ usage_type: 'USW1-BoxUsage:m7i.xlarge', usd: '28.00' }, { usage_type: 'USW1-DataTransfer-Out-Bytes', usd: '2.10' }],
    daily: [{ date: '2026-12-05', usd: '4.30' }, { date: '2026-12-06', usd: '4.30' }] },
  { resource_id: 'i-0kurumera', name: 'kurumera-shop', kind: 'instance', service: 'Amazon Elastic Compute Cloud - Compute', platform: 'kurumera', usd: '5.00', by_usage: [], daily: [] },
  { resource_id: 'eipalloc-1', name: '', kind: 'elastic_ip', service: 'Amazon Virtual Private Cloud', platform: 'unallocated', usd: '1.12', by_usage: [], daily: [] },
]
const costResources = (extra = {}) => ({ coverage: coverage(), total_usd: '38.62', items: resItems(), no_resource: [{ service: 'Tax', usd: '3.50' }], ...extra })
const PRESETS = [
  { key: 'this_month', label: 'This month', from: '2026-12-01', to: '2026-12-07' },
  { key: 'last_month', label: 'Last month', from: '2026-11-01', to: '2026-11-30' },
  { key: 'last_7', label: 'Last 7 days', from: '2026-12-01', to: '2026-12-07' },
  { key: 'last_30', label: 'Last 30 days', from: '2026-11-08', to: '2026-12-07' },
  { key: 'last_90', label: 'Last 90 days', from: '2026-09-09', to: '2026-12-07' },
]
const account = (extra = {}) => ({
  key: 'aadml', name: 'AADML account', account_id: '627073650116', region: 'us-west-1', holds: 'Production box, frontend box',
  tag_keys: ['platform'], own_tag: { key: 'platform', value: 'aadml' }, status: 'ok', error_code: '', error: '',
  fetched_at: '2026-12-07T13:00:00+00:00', requests: 4, figures: figures(), resources: costResources(), ...extra,
})
const costNote = (extra = {}) => ({
  request_price_usd: '0.01', read_requests: 3, read_usd: '0.03', fresh_hours: 6, refresh_minutes: 30, reads_per_day_max: 4,
  all_day_usd_per_day: '0.12', all_day_usd_per_month: '3.60', export_every_hours: 3,
  this_month: { month: '2026-12-01', requests: 23, usd: '0.23' }, last_month: { month: '2026-11-01', requests: 41, usd: '0.41' },
  counting_since: '2026-12-09T14:00:00+00:00', ...extra,
})
const page = (over = {}) => ({
  from: '2026-11-08', to: '2026-12-07', today: '2026-12-07', min_from: '2025-12-01', presets: PRESETS,
  fresh_seconds: 21600, request_price_usd: '0.01',
  cost_note: costNote(),
  refresh: { min_interval_seconds: 1800, wait_seconds: 0, next_allowed_at: null },
  accounts: [account()],
  ...over,
})
const withResources = (extra) => page({ accounts: [account({ resources: costResources(extra) })] })

const PARTS = [{ key: 'database', label: 'Database (Postgres)' }, { key: 'web', label: 'Web servers' }, { key: 'system', label: 'Linux system and Docker' }]
const moment = (over = {}) => ({
  at: '2026-12-04T10:00:00Z', age_s: 7,
  host: { state: 'ok', cpu_pct: 12.5, cpus: 4, mem_total_mb: 15701, mem_used_mb: 8276, mem_available_mb: 7425, swap_used_mb: 136, swap_total_mb: 4095, load1: 0.4, load5: 0.5, disk_total_gb: 200, disk_used_gb: 120.3 },
  parts: [
    { key: 'database', label: 'Database (Postgres)', cpu_pct: 1.5, mem_mb: 2160, containers: [{ name: 'db', cpu_pct: 1.5, mem_mb: 2160, mem_limit_mb: null }] },
    { key: 'system', label: 'Linux system and Docker', cpu_pct: null, mem_mb: 1200, containers: [] },
  ],
  run_hosts: [{ service: 'run_host_b', hostname: '147aa13e9af6', running: 2, limit: 16, queued: 1, oldest_queued_s: 4, trouble: '', cordoned: false, fresh: false }],
  chats: { running: 2, queued: 1, oldest_wait_s: 51, open: 3, idle_open: 1 },
  people: [{ user_id: '00000000-0000-4000-8000-000000000005', name: 'Ann', email: 'ann@example.com', workspace_id: '00000000-0000-4000-8000-000000000009', workspace: 'Acme', running: 1, queued: 0, oldest_wait_s: 0, hosts: ['run_host_b'] }],
  ...over,
})
const point = (at, over = {}) => ({ at, cpu_pct: 12.5, mem_used_mb: 8276, mem_available_mb: 7425, running: 2, queued: 1, oldest_wait_s: 51,
  open: 3, idle_open: 1, hosts: 1, limit_total: 16, people: 1, parts_mem: { database: 2160, system: 1200 }, parts_cpu: { database: 1.5 }, ...over })
const monitor = (over = {}) => ({
  retention_hours: 72, sample_seconds: 15, hours: 6, parts: PARTS, now: moment(),
  series: { step_s: 30, points: [point('2026-12-04T09:59:00Z', { cpu_pct: null }), point('2026-12-04T09:59:30Z'), point('2026-12-04T10:00:00Z')] },
  events: [{ at: '2026-12-04T09:59:30Z', kind: 'start', service: 'run_host', detail: 'a chat has waited 51 s' }],
  ...over,
})
const resources = (over = {}) => ({
  status: 'ok', error_code: '', error: '', fetched_at: '2026-12-04T09:00:00Z', refresh: { wait_seconds: 0, min_interval_seconds: 300 },
  account: { name: 'AADML account', account_id: '627073650116', region: 'us-west-1' },
  data: {
    region: 'us-west-1',
    instances: [
      { id: 'i-1', name: 'aadml-prod', type: 'm5.xlarge', state: 'running', vcpus: 4, memory_mib: 16384, az: 'us-west-1a', launched_at: '2026-10-01T00:00:00Z', private_ip: '10.0.0.1', public_ip: '54.1.2.3', platform: 'aadml', volumes: [{ id: 'vol-1', size_gb: 200, type: 'gp3', iops: 3000, throughput: 125, device: '/dev/xvda' }] },
      { id: 'i-2', name: 'kurumera-shop', type: 't3.small', state: 'running', vcpus: 2, memory_mib: 2048, az: 'us-west-1b', launched_at: '2026-10-01T00:00:00Z', private_ip: '10.0.0.2', public_ip: '', platform: 'kurumera', volumes: [] },
      { id: 'i-3', name: 'old-box', type: 't3.micro', state: 'stopped', vcpus: 2, memory_mib: 1024, az: 'us-west-1a', launched_at: '2026-01-01T00:00:00Z', private_ip: '10.0.0.3', public_ip: '', platform: '', volumes: [] },
    ],
    volumes_unattached: [{ id: 'vol-2', name: 'old-data', size_gb: 50, type: 'gp3', created_at: '2026-11-01T00:00:00Z', platform: '' }],
    snapshots: { count: 3, total_gb: 300, items: [{ id: 'snap-1', size_gb: 100, created_at: '2026-11-01T00:00:00Z', description: 'nightly', platform: 'aadml' }, { id: 'snap-k', size_gb: 200, created_at: '2026-11-01T00:00:00Z', description: 'shop', platform: 'kurumera' }] },
    elastic_ips: [{ ip: '54.1.2.3', attached_to: 'i-1', platform: 'aadml' }, { ip: '54.9.9.9', attached_to: '', platform: 'shared' }],
    buckets: [{ name: 'aadml-media', region: 'us-west-1', size_bytes: 123456789, objects: 1000, platform: 'aadml', measured_on: '2026-12-03', created_at: '2026-01-10T12:00:00Z' },
      { name: 'kurumera-assets', region: 'us-west-1', size_bytes: 5000, objects: 3, platform: 'kurumera', measured_on: '2026-12-03' }],
    billed_not_listed: [{ service: 'Amazon Route 53', usd: '0.50' }],
  },
  ...over,
})

async function openTab (w, key) {
  await w.find(`[role="tab"][data-tab="${key}"]`).trigger('click')
  await flushPromises()
}

beforeEach(() => {
  vi.clearAllMocks()
  window.history.replaceState(null, '', '/admin-dashboard/infra-cost')
  api.billingAdminInfraCost.mockResolvedValue({ data: page() })
  api.billingAdminInfraMonitor.mockResolvedValue({ data: monitor() })
  api.billingAdminInfraMoment.mockResolvedValue({ data: moment({ at: '2026-12-04T09:59:30Z' }) })
  api.billingAdminInfraResources.mockResolvedValue({ data: resources() })
})

async function openCost () {
  const w = mount(AdminInfraCost)
  await flushPromises()
  await openTab(w, 'cost')
  return w
}
const resRows = (w) => w.findAll('[data-testid="resource-table"] tbody tr[data-resource]').map((r) => r.attributes('data-resource'))

describe('Cost', () => {
  it('reads the server default range, then shows the account line, the tiles, the day chart and the tables', async () => {
    const w = await openCost()
    expect(api.billingAdminInfraCost).toHaveBeenCalledTimes(1)
    expect(api.billingAdminInfraCost).toHaveBeenLastCalledWith(undefined)
    const line = w.find('[data-testid="cost-account"]').text()
    expect(line).toContain('AADML account')
    expect(line).toContain('627073650116')
    expect(line).toContain('Holds production box, frontend box')
    expect(w.find('[data-tile="own"]').text()).toContain("AADML's own")
    expect(w.find('[data-tile="own"] .tile-value').text()).toBe('$23.00')
    expect(w.find('[data-tile="shared"] .tile-value').text()).toBe('$1.25')
    expect(w.find('[data-tile="account"] .tile-value').text()).toBe('$32.40')
    expect(w.find('[data-tile="forecast"] .tile-value').text()).toBe('$120.00')
    expect(w.find('[data-tile="forecast"]').text()).toContain('$97.00 still to come')
    expect(w.find('[data-testid="range-from"]').element.value).toBe('2026-11-08')
    expect(w.find('[data-testid="range-to"]').element.value).toBe('2026-12-07')
    expect(w.find('[data-testid="range-from"]').attributes('min')).toBe('2025-12-01')
    expect(w.find('[data-testid="range-to"]').attributes('max')).toBe('2026-12-07')
    expect(w.find('[data-testid="cost-note"]').text()).toContain('AWS charges $0.01 for every Cost Explorer request')
    expect(w.find('[data-testid="cost-note"]').text()).toContain('after 6 hours')
    expect(w.find('[data-testid="read-at"]').text()).toContain('Read from AWS')
    expect(w.findAll('.chart-box[role="img"] .bar-stub')).toHaveLength(1)
    expect(w.find('.chart-box[role="img"]').attributes('aria-label')).toContain("AADML's own $23.00")
    expect(w.find('[data-testid="by-service"]').text()).toContain('Amazon EC2')
    expect(w.find('[data-testid="shared-by-service"]').text()).toContain('Amazon S3')
    expect(w.find('[data-testid="by-tag-platform"]').text()).toContain("Kurumera (not AADML's)")
    expect(w.find('[data-testid="account-error"]').exists()).toBe(false)
  })

  it('says what the page costs us: the line shows the real spend, and it opens to each cost', async () => {
    const w = await openCost()
    const note = w.find('[data-testid="cost-note"]')
    expect(note.element.tagName).toBe('DETAILS')
    expect(note.find('summary').text()).toContain('What this page costs us')
    expect(w.find('[data-testid="spend-summary"]').text()).toBe('This month 23 requests = $0.23 · last month $0.41')
    const row = (k) => note.find(`[data-row="${k}"]`).text()
    expect(row('read')).toContain('About 3 Cost Explorer requests = $0.03')
    expect(row('read')).toContain('within 6 hours of the last read shows the stored figures and costs nothing')
    expect(row('refresh')).toContain('about $0.03 each press, at most once every 30 minutes')
    expect(row('all-day')).toContain('At most 4 automatic reads a day (one every 6 hours) = $0.12 a day, about $3.60 a month')
    expect(row('export')).toContain('every 3 hours')
    expect(row('resources')).toContain('free')
    expect(row('live')).toContain('free')
    expect(row('spent')).toContain('This month 23 requests = $0.23; last month 41 requests = $0.41')
    expect(row('spent')).toContain('failed ones too, since')
  })

  it('without the cost figures from the server the line still says what a request costs, and nothing opens', async () => {
    api.billingAdminInfraCost.mockResolvedValue({ data: page({ cost_note: undefined }) })
    const w = await openCost()
    const note = w.find('[data-testid="cost-note"]')
    expect(note.text()).toContain('AWS charges $0.01 for every Cost Explorer request')
    expect(note.find('dl').exists()).toBe(false)
    expect(w.find('[data-testid="spend-summary"]').exists()).toBe(false)
  })

  it('shows "—" for a figure AWS did not report and leaves out the forecast when there is none', async () => {
    api.billingAdminInfraCost.mockResolvedValue({ data: page({ accounts: [account({ figures: figures({ shared_usd: null, forecast: null }) })] }) })
    const w = await openCost()
    expect(w.find('[data-tile="shared"] .tile-value').text()).toBe('—')
    expect(w.find('[data-tile="forecast"]').exists()).toBe(false)
    expect(w.findAll('.cost-tiles .tile')).toHaveLength(3)
  })

  it('renders the presets from the API and a preset asks for its days', async () => {
    const w = await openCost()
    const buttons = w.findAll('[data-testid="range-presets"] button')
    expect(buttons.map((b) => b.text())).toEqual(['This month', 'Last month', 'Last 7 days', 'Last 30 days', 'Last 90 days'])
    expect(w.find('[data-preset="last_30"]').attributes('aria-pressed')).toBe('true')
    api.billingAdminInfraCost.mockResolvedValue({ data: page({ from: '2026-11-01', to: '2026-11-30' }) })
    await w.find('[data-preset="last_month"]').trigger('click')
    await flushPromises()
    expect(api.billingAdminInfraCost).toHaveBeenLastCalledWith({ from: '2026-11-01', to: '2026-11-30' })
    expect(w.find('[data-preset="last_month"]').attributes('aria-pressed')).toBe('true')
    expect(w.find('[data-preset="last_30"]').attributes('aria-pressed')).toBe('false')
  })

  it('keeps the clicked preset highlighted when another names the same days', async () => {
    const w = await openCost()
    api.billingAdminInfraCost.mockResolvedValue({ data: page({ from: '2026-12-01', to: '2026-12-07' }) })
    await w.find('[data-preset="last_7"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-preset="last_7"]').attributes('aria-pressed')).toBe('true')
    expect(w.find('[data-preset="this_month"]').attributes('aria-pressed')).toBe('false')
  })

  it('custom From and To days are asked for and kept in the address', async () => {
    const w = await openCost()
    api.billingAdminInfraCost.mockResolvedValue({ data: page({ from: '2026-10-03', to: '2026-11-20' }) })
    await w.find('[data-testid="range-from"]').setValue('2026-10-03')
    await flushPromises()
    expect(api.billingAdminInfraCost).toHaveBeenLastCalledWith({ from: '2026-10-03', to: '2026-12-07' })
    await w.find('[data-testid="range-to"]').setValue('2026-11-20')
    await flushPromises()
    expect(api.billingAdminInfraCost).toHaveBeenLastCalledWith({ from: '2026-10-03', to: '2026-11-20' })
    const q = new URLSearchParams(window.location.search)
    expect(q.get('tab')).toBe('cost')
    expect(q.get('from')).toBe('2026-10-03')
    expect(q.get('to')).toBe('2026-11-20')
    expect(w.findAll('[data-testid="range-presets"] [aria-pressed="true"]')).toHaveLength(0)
  })

  it('a reload with the range in the address asks for those days', async () => {
    window.history.replaceState(null, '', '/admin-dashboard/infra-cost?tab=cost&from=2026-09-01&to=2026-09-30')
    api.billingAdminInfraCost.mockResolvedValue({ data: page({ from: '2026-09-01', to: '2026-09-30' }) })
    const w = mount(AdminInfraCost)
    await flushPromises()
    expect(api.billingAdminInfraCost).toHaveBeenCalledWith({ from: '2026-09-01', to: '2026-09-30' })
    expect(w.find('[data-testid="range-from"]').element.value).toBe('2026-09-01')
  })

  it('a From day after the To day is not sent', async () => {
    const w = await openCost()
    await w.find('[data-testid="range-from"]').setValue('2026-12-10')
    await flushPromises()
    expect(api.billingAdminInfraCost).toHaveBeenCalledTimes(1)
    expect(w.find('[data-testid="range-error"]').text()).toContain('on or before the To day')
  })

  it("shows the server's reason when it refuses the days, and keeps the days it showed", async () => {
    const w = await openCost()
    api.billingAdminInfraCost.mockRejectedValue({ response: { status: 400, data: { error: 'invalid_range', detail: 'The range can be at most 400 days.' } } })
    await w.find('[data-testid="range-to"]').setValue('2026-12-06')
    await flushPromises()
    expect(w.find('[data-testid="range-error"]').text()).toBe('The range can be at most 400 days.')
    expect(w.find('[data-testid="range-to"]').element.value).toBe('2026-12-07')
    expect(w.find('[data-tile="own"] .tile-value').text()).toBe('$23.00')
  })

  it('lists each resource by cost, highest first, and hides other products until the filter is off', async () => {
    const w = await openCost()
    expect(resRows(w)).toEqual(['i-02ae1d25b9d47d403', 'vol-0abc', 'eipalloc-1'])
    const table = w.find('[data-testid="resource-table"]')
    const first = table.find('tr[data-resource="i-02ae1d25b9d47d403"]').text()
    expect(first).toContain('agentic-backend')
    expect(first).toContain('Instance')
    expect(first).toContain('AADML')
    expect(first).toContain('$30.10')
    expect(first).toContain('78%')
    expect(table.find('tr[data-resource="vol-0abc"]').text()).toContain('No tag')
    expect(table.find('tr[data-resource="eipalloc-1"]').text()).toContain('Elastic IP')
    expect(table.find('tr[data-resource="eipalloc-1"]').text()).toContain('Unallocated')
    expect(table.find('tfoot').text()).toContain('3 resources shown, 1 from other products hidden')
    expect(table.find('tfoot').text()).toContain('of $38.62')
    const sw = w.find('[data-testid="resources-filter"]')
    expect(sw.attributes('aria-checked')).toBe('true')
    await sw.trigger('click')
    expect(sw.attributes('aria-checked')).toBe('false')
    expect(resRows(w)).toEqual(['i-02ae1d25b9d47d403', 'i-0kurumera', 'vol-0abc', 'eipalloc-1'])
    expect(w.find('tr[data-resource="i-0kurumera"]').text()).toContain('Kurumera')
  })

  it('a resource opens to its usage lines and a daily sparkline', async () => {
    const w = await openCost()
    expect(w.find('[data-testid="resource-detail"]').exists()).toBe(false)
    const toggle = w.find('tr[data-resource="i-02ae1d25b9d47d403"] button.row-toggle')
    expect(toggle.attributes('aria-expanded')).toBe('false')
    await toggle.trigger('click')
    expect(toggle.attributes('aria-expanded')).toBe('true')
    const detail = w.find('[data-testid="resource-detail"]')
    expect(detail.attributes('id')).toBe(toggle.attributes('aria-controls'))
    expect(detail.text()).toContain('USW1-BoxUsage:m7i.xlarge')
    expect(detail.text()).toContain('$28.00')
    expect(detail.text()).toContain('USW1-DataTransfer-Out-Bytes')
    expect(detail.find('.res-spark[role="img"] .line-stub').exists()).toBe(true)
    expect(detail.find('.res-spark').attributes('aria-label')).toContain('Daily cost of agentic-backend')
    await toggle.trigger('click')
    expect(w.find('[data-testid="resource-detail"]').exists()).toBe(false)
  })

  it('names the days without per-resource costs and lists what is not tied to one resource', async () => {
    const w = await openCost()
    const note = w.find('[data-testid="coverage-note"]').text()
    expect(note).toContain("AWS's Data Export")
    expect(note).toContain("Cost Explorer's 14-day resource data")
    expect(note).toContain('15 of the 30 days in this range have them')
    expect(note).toMatch(/Per-resource costs start on .*23.*; days before that show totals by service only\./)
    expect(w.find('[data-testid="coverage-warning"]').exists()).toBe(false)
    const nr = w.find('[data-testid="no-resource"]').text()
    expect(nr).toContain('Not tied to one resource')
    expect(nr).toContain('Tax')
    expect(nr).toContain('$3.50')
  })

  it('warns when the Data Export has not delivered and when resource-level data is off in Cost Explorer', async () => {
    api.billingAdminInfraCost.mockResolvedValue({ data: withResources({ coverage: coverage({
      export_status: 'waiting', export_from: null, export_to: null,
      explorer_status: 'not_enabled', explorer_error: 'Resource-level data is not enabled for this account.', explorer_from: null, explorer_to: null,
      covered_from: null, covered_to: null, covered_days: 0 }), items: [], total_usd: null, no_resource: [] }) })
    const w = await openCost()
    const warnings = w.findAll('[data-testid="coverage-warning"]')
    expect(warnings.map((x) => x.attributes('data-source'))).toEqual(['export', 'explorer'])
    expect(warnings[0].text()).toContain('has not delivered its first file yet')
    expect(warnings[0].text()).toContain('within 24 hours')
    expect(warnings[1].text()).toContain('Resource-level data is not turned on in Cost Explorer')
    expect(warnings[1].text()).toContain('Cost Explorer preferences')
    expect(warnings[1].text()).toContain('within 48 hours')
    expect(warnings[1].text()).toContain('AWS said: Resource-level data is not enabled for this account.')
    const empty = w.find('[data-testid="resources-empty"]').text()
    expect(empty).toContain('No per-resource costs for these days yet')
    expect(empty).toContain('once the sources named above report')
    expect(w.find('[data-testid="resource-table"]').exists()).toBe(false)
    expect(w.find('[data-testid="no-resource"]').exists()).toBe(false)
    expect(w.find('[data-testid="coverage-note"]').text()).toContain('No day in this range has per-resource costs')
  })

  it('with every source read and no resource cost, the empty table says the days are outside the resource data', async () => {
    api.billingAdminInfraCost.mockResolvedValue({ data: withResources({ coverage: coverage({ covered_from: null, covered_to: null, covered_days: 0 }), items: [], total_usd: null }) })
    const w = await openCost()
    expect(w.find('[data-testid="coverage-warning"]').exists()).toBe(false)
    expect(w.find('[data-testid="resources-empty"]').text()).toContain('Cost Explorer keeps only the last 14 days')
  })

  it('an error from a source shows its text', async () => {
    api.billingAdminInfraCost.mockResolvedValue({ data: withResources({ coverage: coverage({ export_status: 'error', export_error: 'AccessDenied on s3://aadml-cur' }) }) })
    const w = await openCost()
    const warn = w.find('[data-testid="coverage-warning"][data-source="export"]').text()
    expect(warn).toContain('The Data Export could not be read.')
    expect(warn).toContain('AccessDenied on s3://aadml-cur')
    expect(resRows(w)).toHaveLength(3)
  })

  it('a refused refresh turns the button off with a countdown, and sends the days shown', async () => {
    vi.useFakeTimers()
    try {
      api.billingAdminInfraCostRefresh.mockRejectedValue({ response: { status: 429, data: {
        error: 'refresh_too_soon', retry_after_seconds: 600, detail: 'Try again in 10 minutes.' } } })
      const w = await openCost()
      await w.find('[data-testid="cost-refresh"]').trigger('click')
      await flushPromises()
      expect(api.billingAdminInfraCostRefresh).toHaveBeenCalledWith({ from: '2026-11-08', to: '2026-12-07' })
      expect(w.find('[data-testid="cost-refresh"]').attributes('disabled')).toBeDefined()
      expect(w.find('[data-testid="refresh-wait"]').text()).toBe('Refresh is available again in 10 minutes.')
      vi.advanceTimersByTime(61000)
      await flushPromises()
      expect(w.find('[data-testid="refresh-wait"]').text()).toBe('Refresh is available again in 9 minutes.')
      vi.advanceTimersByTime(540000)
      await flushPromises()
      expect(w.find('[data-testid="refresh-wait"]').exists()).toBe(false)
      expect(w.find('[data-testid="cost-refresh"]').attributes('disabled')).toBeUndefined()
      w.unmount()
    } finally {
      vi.useRealTimers()
    }
  })

  it('a refresh shows the new read', async () => {
    api.billingAdminInfraCostRefresh.mockResolvedValue({ data: page({ accounts: [account({ figures: figures({ total_usd: '25.00' }) })] }) })
    const w = await openCost()
    await w.find('[data-testid="cost-refresh"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-tile="own"] .tile-value').text()).toBe('$25.00')
    expect(notify.success).toHaveBeenCalledWith('Read again from AWS.')
  })

  it('an account AWS could not read shows the reason, and the last good figures when there are some', async () => {
    api.billingAdminInfraCost.mockResolvedValue({ data: page({ accounts: [account({ status: 'error', error_code: 'permission_missing',
      error: 'The role aadml-control is not allowed to read Cost Explorer: it needs ce:GetCostAndUsage.' })] }) })
    const w = await openCost()
    const err = w.find('[data-testid="account-error"]')
    expect(err.attributes('role')).toBe('alert')
    expect(err.text()).toContain('needs ce:GetCostAndUsage')
    expect(err.text()).toContain('The figures below are from the last good read.')
    expect(w.find('[data-tile="own"]').exists()).toBe(true)
  })

  it('an account never read says so', async () => {
    api.billingAdminInfraCost.mockResolvedValue({ data: page({ accounts: [account({ status: 'never', fetched_at: null, figures: null, resources: null })] }) })
    const w = await openCost()
    expect(w.find('[data-testid="account-not-read"]').text()).toContain('Not read yet')
    expect(w.find('[data-testid="read-at"]').text()).toBe('Not read from AWS yet')
    expect(w.find('.cost-tiles').exists()).toBe(false)
  })

  it('leaving the tab drops the range from the address', async () => {
    const w = await openCost()
    await w.find('[data-preset="last_month"]').trigger('click')
    await flushPromises()
    expect(new URLSearchParams(window.location.search).get('from')).toBe('2026-11-01')
    await openTab(w, 'aws')
    expect(window.location.search).toBe('?tab=aws')
  })
})

describe('AdminInfraCost tabs', () => {
  it('opens on Live load and offers AWS resources and Cost', async () => {
    const w = mount(AdminInfraCost)
    await flushPromises()
    const tabs = w.findAll('[role="tab"]')
    expect(tabs.map((t) => t.text())).toEqual(['Live load', 'AWS resources', 'Cost'])
    expect(tabs[0].attributes('aria-selected')).toBe('true')
    expect(w.find('[data-testid="live-load"]').exists()).toBe(true)
    expect(api.billingAdminInfraCost).not.toHaveBeenCalled()
    await tabs[0].trigger('keydown', { key: 'ArrowRight' })
    await flushPromises()
    expect(w.find('[data-testid="aws-resources"]').exists()).toBe(true)
    expect(window.location.search).toBe('?tab=aws')
  })

  it('opens the tab named in the address', async () => {
    window.history.replaceState(null, '', '/admin-dashboard/infra-cost?tab=cost')
    const w = mount(AdminInfraCost)
    await flushPromises()
    expect(w.find('[data-testid="cost-tab"]').exists()).toBe(true)
    expect(api.billingAdminInfraMonitor).not.toHaveBeenCalled()
  })
})

describe('Live load', () => {
  it('shows the tiles from the latest sample, the charts and the run hosts', async () => {
    const w = mount(AdminInfraCost)
    await flushPromises()
    expect(api.billingAdminInfraMonitor).toHaveBeenCalledWith(6)
    const tile = (k) => w.find(`[data-tile="${k}"]`).text()
    expect(tile('cpu')).toContain('12.5%')
    expect(tile('mem')).toContain('8.1 GB / 15.3 GB')
    expect(tile('mem')).toContain('7.3 GB available')
    expect(tile('running')).toContain('2')
    expect(tile('queued')).toContain('oldest 51 s')
    expect(tile('open')).toContain('1 idle')
    expect(tile('hosts')).toContain('2 of 16 answer slots in use')
    expect(w.findAll('.chart-box .line-stub')).toHaveLength(4)
    expect(w.find('[data-testid="infra-run-hosts"]').text()).toContain('No report')
    expect(w.find('[data-testid="infra-parts"]').text()).toContain('Linux system and Docker')
    expect(w.text()).toContain('Kept for 72 hours, then deleted. One sample every 15 seconds.')
    expect(w.find('[data-testid="host-warning"]').exists()).toBe(false)
  })

  it('draws a missing value as a gap, never 0', async () => {
    const w = mount(AdminInfraCost)
    await flushPromises()
    const cpu = w.findAllComponents({ name: 'Line' }).find((c) => c.props('data').datasets[0]?.label === 'Server CPU')
    expect(cpu.props('data').datasets[0].data).toEqual([null, 12.5, 12.5])
    expect(cpu.props('options').plugins.infraEvents.items).toEqual([{ index: 1, text: 'start run_host: a chat has waited 51 s' }])
  })

  it('each range button asks for that many hours', async () => {
    const w = mount(AdminInfraCost)
    await flushPromises()
    for (const h of [1, 24, 72, 6]) {
      await w.find(`[data-hours="${h}"]`).trigger('click')
      await flushPromises()
      expect(api.billingAdminInfraMonitor).toHaveBeenLastCalledWith(h)
    }
    expect(w.find('[data-hours="6"]').attributes('aria-pressed')).toBe('true')
  })

  it('says no samples yet when the monitor has none', async () => {
    api.billingAdminInfraMonitor.mockResolvedValue({ data: monitor({ now: null, series: { step_s: 30, points: [] }, events: [] }) })
    const w = mount(AdminInfraCost)
    await flushPromises()
    expect(w.find('[data-testid="live-empty"]').text()).toContain('No samples yet: the monitor records one every 15 seconds')
    expect(w.findAll('.line-stub')).toHaveLength(0)
  })

  it('warns when the host sampler is down and still shows the chat numbers', async () => {
    api.billingAdminInfraMonitor.mockResolvedValue({ data: monitor({ now: moment({ host: { state: 'missing', cpu_pct: null, mem_used_mb: null, mem_total_mb: null, mem_available_mb: null } }) }) })
    const w = mount(AdminInfraCost)
    await flushPromises()
    expect(w.find('[data-testid="host-warning"]').text()).toContain('Server CPU and memory are not being reported')
    expect(w.find('[data-tile="cpu"]').text()).toContain('Not reported')
    expect(w.find('[data-tile="running"] .tile-value').text()).toBe('2')
  })

  it('clicking a chart point loads that moment and shows who was there', async () => {
    const w = mount(AdminInfraCost)
    await flushPromises()
    const live = w.findComponent(InfraLiveLoad)
    // The chart's onClick passes the clicked sample's index to this handler.
    const cpu = w.findAllComponents({ name: 'Line' }).find((c) => c.props('data').datasets[0]?.label === 'Server CPU')
    expect(typeof cpu.props('options').onClick).toBe('function')
    live.vm.openAt(1)
    await flushPromises()
    expect(api.billingAdminInfraMoment).toHaveBeenCalledWith('2026-12-04T09:59:30Z')
    const drawer = w.find('[data-testid="moment-drawer"]')
    expect(drawer.exists()).toBe(true)
    expect(drawer.find('[data-testid="infra-people"]').text()).toContain('Ann')
    expect(drawer.find('[data-testid="infra-people"]').text()).toContain('ann@example.com')
    expect(drawer.find('[data-testid="infra-people"]').text()).toContain('Acme')
    await drawer.find('button[aria-label="Close"]').trigger('click')
    expect(w.find('[data-testid="moment-drawer"]').exists()).toBe(false)
  })

  it('a moment with no sample says so instead of failing', async () => {
    api.billingAdminInfraMoment.mockRejectedValue({ response: { status: 404, data: { error: 'no_sample' } } })
    const w = mount(AdminInfraCost)
    await flushPromises()
    w.findComponent(InfraLiveLoad).vm.openMoment('2026-12-01T00:00:00Z')
    await flushPromises()
    expect(w.find('[data-testid="moment-drawer"]').text()).toContain('No sample was recorded near this moment.')
  })

  it('does not read again while the browser tab is hidden', async () => {
    vi.useFakeTimers()
    try {
      const w = mount(AdminInfraCost)
      await flushPromises()
      expect(api.billingAdminInfraMonitor).toHaveBeenCalledTimes(1)
      vi.advanceTimersByTime(15000)
      await flushPromises()
      expect(api.billingAdminInfraMonitor).toHaveBeenCalledTimes(2)
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
      vi.advanceTimersByTime(30000)
      await flushPromises()
      expect(api.billingAdminInfraMonitor).toHaveBeenCalledTimes(2)
      w.unmount()
    } finally {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false })
      vi.useRealTimers()
    }
  })
})

describe('AWS resources', () => {
  it('lists instances, buckets and what is billed but not listed', async () => {
    const w = mount(AdminInfraCost)
    await flushPromises()
    await openTab(w, 'aws')
    expect(api.billingAdminInfraResources).toHaveBeenCalledTimes(1)
    const inst = w.find('[data-testid="instances"]').text()
    expect(inst).toContain('aadml-prod')
    expect(inst).toContain('m5.xlarge')
    expect(inst).toContain('16 GiB')
    expect(inst).toContain('200 GB gp3')
    expect(inst).toContain('old-box')
    expect(inst).toContain('No tag')
    expect(w.find('[data-testid="buckets"]').text()).toContain('aadml-media')
    expect(w.find('[data-testid="buckets"]').text()).toContain('118 MB')
    expect(w.find('[data-testid="elastic-ips"]').text()).toContain('Billed while unattached')
    expect(w.find('[data-testid="billed-not-listed"]').text()).toContain('Amazon Route 53')
    expect(w.find('[data-testid="billed-not-listed"]').text()).toContain('$0.50')
    expect(w.findAll('.bucket-chart .bar-stub')).toHaveLength(1)
    expect(w.find('[data-testid="aws-account"]').text()).toContain('627073650116')
    expect(inst).toContain('/dev/xvda')
    expect(w.find('[data-testid="volumes"]').text()).toContain('old-data')
    expect(w.find('[data-testid="resources-error"]').exists()).toBe(false)
  })

  it('a refused section says it is not available while the others are listed', async () => {
    const r = resources({ error_code: 'permission_missing', error: 'S3 was refused: the role needs s3:ListAllMyBuckets.' })
    r.data.buckets = null
    api.billingAdminInfraResources.mockResolvedValue({ data: r })
    const w = mount(AdminInfraCost)
    await flushPromises()
    await openTab(w, 'aws')
    expect(w.find('[data-testid="resources-error"]').text()).toContain('s3:ListAllMyBuckets')
    expect(w.find('[data-testid="buckets"]').exists()).toBe(false)
    expect(w.find('section[aria-labelledby="r-s3"]').text()).toContain('Not available: see the message above.')
    expect(w.find('[data-testid="instances"]').text()).toContain('aadml-prod')
  })

  it('hides other products until the filter shows the whole account', async () => {
    const w = mount(AdminInfraCost)
    await flushPromises()
    await openTab(w, 'aws')
    expect(w.text()).not.toContain('kurumera-shop')
    expect(w.text()).not.toContain('kurumera-assets')
    const sw = w.find('[role="switch"]')
    expect(sw.attributes('aria-checked')).toBe('true')
    await sw.trigger('click')
    expect(sw.attributes('aria-checked')).toBe('false')
    expect(w.text()).toContain('kurumera-shop')
    expect(w.text()).toContain('kurumera-assets')
    expect(w.text()).toContain('All in the account')
  })

  it('names the missing permission when AWS could not be read', async () => {
    api.billingAdminInfraResources.mockResolvedValue({ data: resources({ status: 'error', error_code: 'permission_missing',
      error: 'The role aadml-control is not allowed to call ec2:DescribeInstances.', data: null }) })
    const w = mount(AdminInfraCost)
    await flushPromises()
    await openTab(w, 'aws')
    expect(w.find('[data-testid="resources-error"]').text()).toContain('ec2:DescribeInstances')
    expect(w.text()).toContain('Not read yet')
  })

  it('a refused refresh says when to try again, with no browser dialog', async () => {
    api.billingAdminInfraResources.mockResolvedValue({ data: resources({ status: 'never', fetched_at: null, data: null }) })
    api.billingAdminInfraResourcesRefresh.mockRejectedValue({ response: { status: 429, data: { error: 'refresh_too_soon', retry_after_seconds: 120, detail: 'Too soon.' } } })
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => {})
    const w = mount(AdminInfraCost)
    await flushPromises()
    await openTab(w, 'aws')
    expect(w.text()).toContain('Not read yet')
    await w.find('[data-testid="aws-resources"] button.btn.primary').trigger('click')
    await flushPromises()
    expect(api.billingAdminInfraResourcesRefresh).toHaveBeenCalledTimes(1)
    expect(w.find('[data-testid="refresh-wait"]').text()).toBe('Try again in 2 minutes.')
    expect(w.find('[data-testid="aws-resources"] button.btn.primary').attributes('disabled')).toBeDefined()
    expect(alert).not.toHaveBeenCalled()
    alert.mockRestore()
  })
})
