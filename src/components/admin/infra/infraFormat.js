// Number, time and label helpers for the Infrastructure page. A value the server did not report is null and is
// shown as "—" (and drawn as a gap on charts), never as 0.

export const DASH = '—'

export const isNum = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v))
export const num = (v) => (isNum(v) ? Number(v) : null)

export function pct (v, digits = 1) { return isNum(v) ? `${Number(v).toFixed(digits)}%` : DASH }

export function mb (v) {
  if (!isNum(v)) return DASH
  const n = Number(v)
  return n >= 1024 ? `${(n / 1024).toFixed(1)} GB` : `${Math.round(n)} MB`
}

export function bytes (v) {
  if (!isNum(v)) return DASH
  let n = Number(v)
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB']
  let i = 0
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i += 1 }
  return `${n >= 100 || i === 0 ? Math.round(n) : n.toFixed(1)} ${units[i]}`
}

export function seconds (v) {
  if (!isNum(v)) return DASH
  const s = Number(v)
  if (s < 60) return `${Math.round(s)} s`
  if (s < 3600) return `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`
  return `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`
}

export function count (v) { return isNum(v) ? Number(v).toLocaleString() : DASH }

export function clock (iso, withSeconds = true) {
  if (!iso) return DASH
  return new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', ...(withSeconds ? { second: '2-digit' } : {}) })
}

export function dateTime (iso) {
  if (!iso) return DASH
  return new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export function day (iso) {
  if (!iso) return DASH
  return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

// Axis label for a sample: the time alone up to a day, the weekday too for the 72 hour range.
export function axisLabel (iso, hours) {
  const d = new Date(iso)
  const time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
  return hours > 24 ? `${d.toLocaleDateString(undefined, { weekday: 'short' })} ${time}` : time
}

export function minutesText (s) { const m = Math.max(1, Math.ceil(Number(s || 0) / 60)); return `${m} minute${m === 1 ? '' : 's'}` }

// The `platform` tag value AWS resources carry. Untagged ('') stays visible under the default filter, and so does
// 'unallocated' (a cost AWS could not put under any tag value): hiding it could hide AADML's own cost.
const PLATFORM_LABELS = { aadml: 'AADML', shared: 'Shared', kurumera: 'Kurumera', unallocated: 'Unallocated', '': 'No tag' }
export function platformLabel (p) { return PLATFORM_LABELS[p ?? ''] ?? p }
export function isOurs (p) { return ['aadml', 'shared', 'unallocated', ''].includes(p ?? '') }

// Dollars with cents; a value AWS did not report is "—", never $0.00.
export function money (v) {
  return isNum(v) ? `$${Number(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : DASH
}

// A calendar day from the API (YYYY-MM-DD). Read as UTC so the day never shifts with the browser's time zone.
const asDay = (d) => new Date(`${d}T00:00:00Z`)
export const isDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '') && !Number.isNaN(asDay(d).getTime())
export function calendarDay (d) {
  return isDay(d) ? asDay(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : DASH
}
export function shortDay (d) {
  return isDay(d) ? asDay(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' }) : DASH
}

export function plural (n, word, many = `${word}s`) { return `${n} ${n === 1 ? word : many}` }
