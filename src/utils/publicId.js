// Every object the API names (agent, chat, workspace, repository, workflow, ...) is named by its UUID string (ADM-1452):
// an id is opaque, never a number, never converted, compared as a string. A value kept in the browser before that
// release (a number) names nothing now, so a stored id is read through `storedPublicId` and dropped when it is not one.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isPublicId(value) {
  return typeof value === 'string' && UUID_RE.test(value)
}

// A stored id, or null when what was stored is not a UUID (an old number, junk): the caller never sends it.
export function storedPublicId(value) {
  return isPublicId(value) ? value : null
}

// Two ids name the same object: compared as strings, so a route param and an API answer agree.
export function samePublicId(a, b) {
  return a != null && b != null && a !== '' && String(a) === String(b)
}
