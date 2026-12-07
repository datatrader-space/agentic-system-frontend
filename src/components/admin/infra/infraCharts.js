// Chart settings for the Live load charts. Reuses the admin Chart.js registration (learningCharts.js) so there is
// one chart library and one set of registered pieces. The charts share one category x-axis (one label per
// sample), hover shows every series at one moment (tooltip mode 'index'), and a missing value (null) is a gap.
import { baseOptions, axisTicks } from '../learning/learningCharts'

// Mid-tone colours that stay readable on the light and the dark admin theme.
export const SERIES = {
  cpu: '#6366f1',
  mem: '#0ea5e9',
  total: '#94a3b8',
  used: '#f43f5e',
  running: '#10b981',
  queued: '#f59e0b',
  open: '#6366f1',
  idle: '#94a3b8',
  wait: '#ef4444',
  hosts: '#8b5cf6',
  limit: '#94a3b8',
  event: '#f59e0b',
}

// One colour per server part, in the order the API lists parts. `system` (Linux and Docker) is the neutral one.
const PART_COLORS = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#14b8a6', '#64748b']
export function partColor (key, index) { return key === 'system' ? '#94a3b8' : PART_COLORS[index % PART_COLORS.length] }

export const GRID = 'rgba(148, 163, 184, .18)'

// Draws each event as a dashed vertical line with a small marker on top. Items: [{ index, text }].
export const eventsPlugin = {
  id: 'infraEvents',
  afterDatasetsDraw (chart, _args, opts) {
    const items = opts?.items || []
    const x = chart.scales?.x
    if (!items.length || !x) return
    const { top, bottom } = chart.chartArea
    const ctx = chart.ctx
    ctx.save()
    ctx.strokeStyle = SERIES.event
    ctx.fillStyle = SERIES.event
    ctx.lineWidth = 1.5
    ctx.setLineDash([4, 3])
    for (const item of items) {
      const px = x.getPixelForValue(item.index)
      if (!Number.isFinite(px)) continue
      ctx.beginPath(); ctx.moveTo(px, top); ctx.lineTo(px, bottom); ctx.stroke()
      ctx.beginPath(); ctx.moveTo(px - 4, top - 1); ctx.lineTo(px + 4, top - 1); ctx.lineTo(px, top + 5); ctx.closePath(); ctx.fill()
    }
    ctx.restore()
  },
}

// Options for one time chart. `labels` are the axis labels, `titles` the full time of each sample (tooltip
// title), `events` the markers, `onPick(index)` is called when a moment is clicked.
export function timeOptions ({ titles, events = [], onPick, yTitle, y = {}, y2 = null, stacked = false, format = (v) => v }) {
  const eventsAt = new Map()
  for (const e of events) eventsAt.set(e.index, [...(eventsAt.get(e.index) || []), e.text])
  const scales = {
    x: { stacked, grid: { display: false }, ticks: { ...axisTicks, maxRotation: 0, autoSkip: true, maxTicksLimit: 7 } },
    y: { stacked, beginAtZero: true, grid: { color: GRID }, ticks: { ...axisTicks, callback: format },
      title: yTitle ? { display: true, text: yTitle, color: axisTicks.color, font: { size: 11 } } : undefined, ...y },
  }
  if (y2) scales.y2 = { position: 'right', beginAtZero: true, grid: { display: false }, ticks: { ...axisTicks }, ...y2 }
  return baseOptions({
    animation: false,
    spanGaps: false,
    normalized: true,
    elements: { point: { radius: 0, hoverRadius: 4, hitRadius: 6 }, line: { borderWidth: 2, tension: 0.25 } },
    onClick: (evt, _els, chart) => {
      const hit = chart.getElementsAtEventForMode(evt, 'index', { intersect: false }, false)
      if (hit.length && onPick) onPick(hit[0].index)
    },
    onHover: (evt, els) => { if (evt?.native?.target) evt.native.target.style.cursor = els.length ? 'pointer' : 'default' },
    plugins: {
      legend: { position: 'bottom', labels: { boxWidth: 10, boxHeight: 10, usePointStyle: true, color: axisTicks.color, font: { size: 12 } } },
      tooltip: {
        padding: 10, boxPadding: 4,
        callbacks: {
          title: (items) => (items.length ? titles[items[0].dataIndex] : ''),
          label: (c) => `${c.dataset.label}: ${c.parsed.y == null ? 'not reported' : format(c.parsed.y)}`,
          footer: (items) => (items.length ? (eventsAt.get(items[0].dataIndex) || []) : []),
        },
      },
      infraEvents: { items: events },
    },
    scales,
  })
}

// A sparkline: no axes, no tooltip, no animation.
export const sparkOptions = {
  responsive: true,
  maintainAspectRatio: false,
  animation: false,
  events: [],
  spanGaps: false,
  plugins: { legend: { display: false }, tooltip: { enabled: false } },
  elements: { point: { radius: 0 }, line: { borderWidth: 1.5, tension: 0.3 } },
  scales: { x: { display: false }, y: { display: false, beginAtZero: true } },
}

export function lineSet (label, data, color, extra = {}) {
  return { label, data, borderColor: color, backgroundColor: color, pointBackgroundColor: color, fill: false, ...extra }
}
