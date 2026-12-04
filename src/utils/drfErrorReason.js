// Why the server refused a save, in its own words, from a Django REST Framework error body: a duplicate agent name
// answers 400 {"name": ["An agent with this name already exists."]}, and "Failed to save" told the person nothing.
// Order: the `name` field, then `detail`, then `error`, then the first field with a message ("field: message", or the
// bare message for non_field_errors). '' when the body carries no text.
export function drfErrorReason(e) {
  const d = e?.response?.data
  if (!d || typeof d !== 'object') return ''
  const first = (v) => (Array.isArray(v) ? v[0] : v)
  if (typeof first(d.name) === 'string') return first(d.name)
  if (typeof d.detail === 'string') return d.detail
  if (typeof d.error === 'string') return d.error
  for (const [field, v] of Object.entries(d)) {
    const msg = first(v)
    if (typeof msg === 'string' && msg) return field === 'non_field_errors' ? msg : `${field}: ${msg}`
  }
  return ''
}
