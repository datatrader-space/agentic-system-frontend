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
  daily: [{ date: '2026-11-01', usd: '13.00', shared_usd: '1.25' }, { date: '2026-11-02', usd: '10.00', shared_usd: '0.00' }],
  forecast: { usd: '120.00', error: '' }, ...extra,
})
const page = (over = {}) => ({
  month: '2026-11', current_month: true, months: ['2026-11', '2026-10'], fresh_seconds: 21600,
  refresh: { min_interval_seconds: 1800, wait_seconds: 0, next_allowed_at: null },
  accounts: [
    { key: 'aadml', name: 'AADML account', account_id: '627073650116', region: 'us-west-1', holds: 'Production box, frontend box',
      tag_keys: ['platform'], own_tag: { key: 'platform', value: 'aadml' }, status: 'ok', error_code: '', error: '',
      fetched_at: '2026-11-03T10:00:00Z', final: false, requests: 2, figures: figures() },
    { key: 'ml', name: 'AADML ML account', account_id: '392894085225', region: 'us-west-2', holds: 'SageMaker',
      tag_keys: ['aadml-kind', 'project'], own_tag: null, status: 'error', error_code: 'permission_missing',
      error: 'The role aadml-control is not allowed to read Cost Explorer: it needs ce:GetCostAndUsage.',
      fetched_at: null, final: false, requests: 1, figures: null },
  ],
  ...over,
})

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
  people: [{ user_id: 5, name: 'Ann', email: 'ann@example.com', workspace_id: 9, workspace: 'Acme', running: 1, queued: 0, oldest_wait_s: 0, hosts: ['run_host_b'] }],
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

describe('AdminInfraCost', () => {
  it('shows both accounts side by side, AADML’s own share with shared apart, and a missing permission in words', async () => {
    const w = mount(AdminInfraCost)
    await flushPromises()
    await openTab(w, 'cost')
    expect(api.billingAdminInfraCost).toHaveBeenCalledTimes(1)
    expect(w.find('[data-testid="cost-tab"]').exists()).toBe(true)
    const text = w.text()
    expect(text).toContain('AADML account')
    expect(text).toContain('AADML ML account')
    expect(text).toContain("AADML's own")
    expect(text).toContain('$23.00')
    expect(text).toContain('$1.25')
    expect(text).toContain("Kurumera (not AADML's)")
    expect(text).toContain('needs ce:GetCostAndUsage')
    expect(text).toContain('Not read yet')
    expect(w.findAll('.bar-stub')).toHaveLength(1)
    expect(w.find('[role="alert"]').exists()).toBe(true)
  })

  it('shows no customer panel: the accounts carry no customers figures', async () => {
    const w = mount(AdminInfraCost)
    await flushPromises()
    await openTab(w, 'cost')
    const text = w.text()
    expect(text).toContain('627073650116 · us-west-1 · Production box, frontend box')
    expect(text).not.toContain('AWS cost and what customers paid')
    expect(text).not.toContain('Charged to customers')
    expect(text).not.toContain('Compute ledger')
    expect(w.find('.customers').exists()).toBe(false)
  })

  it('picks another month and asks the server for it', async () => {
    const w = mount(AdminInfraCost)
    await flushPromises()
    await openTab(w, 'cost')
    await w.find('select').setValue('2026-10')
    await flushPromises()
    expect(api.billingAdminInfraCost).toHaveBeenLastCalledWith('2026-10')
  })

  it('a refused refresh says when it may run again and turns the button off', async () => {
    api.billingAdminInfraCostRefresh.mockRejectedValue({ response: { status: 429, data: {
      error: 'refresh_too_soon', retry_after_seconds: 600, detail: 'Try again in 10 minutes.' } } })
    const w = mount(AdminInfraCost)
    await flushPromises()
    await openTab(w, 'cost')
    const button = w.find('button.btn.primary')
    await button.trigger('click')
    await flushPromises()
    expect(api.billingAdminInfraCostRefresh).toHaveBeenCalledWith('2026-11')
    expect(notify.error).toHaveBeenCalledWith('Try again in 10 minutes.')
    expect(w.find('button.btn.primary').attributes('disabled')).toBeDefined()
    expect(w.text()).toContain('Refresh is available again in 10 minutes')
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
