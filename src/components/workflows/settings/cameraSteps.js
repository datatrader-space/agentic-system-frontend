// The pure rules of a camera workflow's step windows (ADM-1448, CAMERA_WORKFLOWS_ON_THE_CANVAS_PLAN.md §10.3, §10.4):
// each reads a step's data in the exact shape the engine reads and writes it back in that shape. No Vue, so the editors
// and their tests share one copy.
import { isPublicId } from '@/utils/publicId'

// ── Stays / absent (logic.stays): condition { match, filters: [{ left, op, right }] }, as a Router's route has ──
export function staysCondition(condition) {
  const c = condition && typeof condition === 'object' ? condition : {}
  return {
    match: c.match === 'any' ? 'any' : 'all',
    filters: (Array.isArray(c.filters) ? c.filters : []).filter((f) => f && typeof f === 'object')
      .map((f) => ({ left: f.left ?? '', op: f.op || 'eq', right: f.right ?? '' })),
  }
}

// ── Schedule window (logic.schedule_window): days [0..6] with Monday 0, start and end "HH:MM", tz ──
export const WINDOW_DAYS = Object.freeze([
  { value: 0, short: 'Mon', long: 'Monday' }, { value: 1, short: 'Tue', long: 'Tuesday' },
  { value: 2, short: 'Wed', long: 'Wednesday' }, { value: 3, short: 'Thu', long: 'Thursday' },
  { value: 4, short: 'Fri', long: 'Friday' }, { value: 5, short: 'Sat', long: 'Saturday' },
  { value: 6, short: 'Sun', long: 'Sunday' },
])
const HHMM = /^([01][0-9]|2[0-3]):[0-5][0-9]$/

/** The days as saved: whole numbers 0..6, each once, in order. */
export function windowDays(days) {
  return [...new Set((Array.isArray(days) ? days : []).map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort((a, b) => a - b)
}
/** The days with `day` turned on or off. */
export function toggleWindowDay(days, day) {
  const now = windowDays(days)
  return now.includes(day) ? now.filter((d) => d !== day) : windowDays([...now, day])
}
/** What is wrong with a window before it is saved (the server checks again), or ''. */
export function windowProblem({ days, start, end } = {}) {
  if (!windowDays(days).length) return 'Choose at least one day.'
  if (!HHMM.test(String(start || '')) || !HHMM.test(String(end || ''))) return 'The start and the end are times like 09:00.'
  if (start === end) return 'The start and the end are different times.'
  return ''
}
/** A window that ends before it starts runs over midnight: "22:00 to 06:00" is the night. */
export function overMidnight({ start, end } = {}) {
  return HHMM.test(String(start || '')) && HHMM.test(String(end || '')) && end < start
}

// ── Alert people (action.alert), the engine's shape (steps.py): who is 'managers' | 'everyone' | 'me' | 'members';
// with 'members', `members` is the people's user ids, comma separated ("5, 9") ──
export const ALERT_GROUPS = Object.freeze([
  { value: 'managers', label: 'The camera managers' },
  { value: 'everyone', label: 'Everyone who sees the cameras' },
  { value: 'me', label: 'Only me' },
])
const ALERT_WHO = new Set([...ALERT_GROUPS.map((g) => g.value), 'members'])
/** The choice the window shows: a group's value, or 'members' for named people. */
export function alertChoice(who) {
  return ALERT_WHO.has(who) ? who : 'managers'
}
/** The named members' ids (user UUIDs, ADM-1452), from the step's `members` text. A number names nobody: left out. */
export function alertMembers(members) {
  return [...new Set(String(members ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(isPublicId))]
}

/** The `members` text with `id` ticked or not, in the order they were ticked. */
export function toggleMember(members, id, on) {
  const now = alertMembers(members).filter((x) => x !== id)
  return (on ? [...now, id] : now).join(', ')
}
