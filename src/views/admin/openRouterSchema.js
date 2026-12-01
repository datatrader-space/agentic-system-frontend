// How the OpenRouter management page reads OpenRouter's own request schemas (backend ADM-1396, phases 2 and 3 of
// OPENROUTER_ACCOUNT_ADMIN_PLAN.md). The server pins each operation's JSON schema from OpenRouter's OpenAPI spec and
// checks every change against it; the page draws its form from the same schema with these helpers.

// The server puts this in place of every secret it sends back. It is never sent to OpenRouter as a value.
export const HIDDEN = '<hidden>'

// An object with more settings than this shows only the required ones and those already set, plus "Add a setting".
export const MANY_FIELDS = 12

const SECRET_NAMES = new Set(['key', 'apikey', 'secret', 'secretkey', 'clientsecret', 'password', 'token',
  'accesstoken', 'authtoken', 'bearertoken', 'privatekey', 'secretaccesskey', 'authorization'])
export const isSecretName = (name) => SECRET_NAMES.has(String(name).toLowerCase().replace(/[-_]/g, ''))

function mergeAllOf(s) {
  if (!Array.isArray(s.allOf)) return s
  const out = { ...s, properties: { ...(s.properties || {}) }, required: [...(s.required || [])] }
  delete out.allOf
  for (const part of s.allOf) {
    const p = mergeAllOf(part || {})
    Object.assign(out.properties, p.properties || {})
    out.required.push(...(p.required || []))
    if (!out.type && p.type) out.type = p.type
    if (!out.description && p.description) out.description = p.description
  }
  if (!Object.keys(out.properties).length) delete out.properties
  return out
}

// { schema, nullable }: the schema without its null alternative ("type": ["string", "null"], anyOf [X, null]).
export function unwrap(raw) {
  let s = mergeAllOf(raw || {})
  let nullable = false
  if (Array.isArray(s.type)) {
    nullable = s.type.includes('null')
    const rest = s.type.filter((t) => t !== 'null')
    s = { ...s, type: rest.length === 1 ? rest[0] : rest }
  }
  for (const comb of ['anyOf', 'oneOf']) {
    if (Array.isArray(s[comb])) {
      const alts = s[comb].filter((a) => a && a.type !== 'null')
      if (alts.length < s[comb].length) nullable = true
      if (alts.length === 1) {
        const { [comb]: _drop, ...rest } = s
        const inner = unwrap({ ...rest, ...alts[0], description: s.description || alts[0].description })
        return { schema: inner.schema, nullable: nullable || inner.nullable }
      }
      s = { ...s, [comb]: alts }
    }
  }
  if (Array.isArray(s.enum) && s.enum.includes(null)) {
    nullable = true
    s = { ...s, enum: s.enum.filter((v) => v !== null) }
  }
  return { schema: s, nullable }
}

// The branch choice of a oneOf whose branches are told apart by one field with a single allowed value
// (policy_type: budget | moderation | model_availability). null when the branches have no such field.
export function branchField(s) {
  const alts = s.oneOf || s.anyOf
  if (!Array.isArray(alts) || alts.length < 2) return null
  const objs = alts.map((a) => mergeAllOf(a))
  const first = objs[0].properties || {}
  for (const name of Object.keys(first)) {
    const values = objs.map((o) => {
      const p = (o.properties || {})[name] || {}
      if (p.const !== undefined) return p.const
      return Array.isArray(p.enum) && p.enum.length === 1 ? p.enum[0] : undefined
    })
    if (values.every((v) => v !== undefined) && new Set(values).size === values.length) {
      return { name, values, branches: objs }
    }
  }
  return null
}

// Which control draws a setting.
export function controlOf(name, raw, depth = 0) {
  const { schema: s } = unwrap(raw)
  if (Array.isArray(s.enum) && s.enum.length) return 'enum'
  if (s.const !== undefined) return 'const'
  const t = s.type
  if (t === 'boolean') return 'boolean'
  if (t === 'integer' || t === 'number') return 'number'
  if (t === 'string') return isSecretName(name) || s.writeOnly ? 'secret' : (s.maxLength > 300 ? 'textarea' : 'string')
  if (t === 'array') {
    const item = unwrap(s.items || {}).schema
    if (item.type === 'string' && Array.isArray(item.enum) && item.enum.length) return 'checks'
    if (item.type === 'string' || item.type === 'number' || item.type === 'integer') return 'list'
    return 'json'
  }
  if ((s.oneOf || s.anyOf) && branchField(s) && depth < 3) return 'branch'
  if ((t === 'object' || s.properties) && s.properties && depth < 3) return 'object'
  return 'json'
}

export const isEmpty = (v) => v === undefined || v === '' || (Array.isArray(v) && !v.length)

// A required on/off setting the admin left unticked is sent as false: the form shows it as "off", and OpenRouter
// refuses a body without it ("'include_byok_in_budgets' is a required property", owner's live check 2026-12-01).
// Only inside an object the body holds, so an optional object the admin never filled is never invented.
export function withRequiredOff(body, schema) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return body
  let s = unwrap(schema || {}).schema
  const branch = branchField(s)
  if (branch) s = branch.branches[branch.values.indexOf(body[branch.name])] || s
  const props = s.properties || {}
  const required = new Set(s.required || [])
  const out = { ...body }
  for (const [name, raw] of Object.entries(props)) {
    const u = unwrap(raw)
    if (out[name] === undefined && required.has(name) && !u.nullable && u.schema.type === 'boolean') out[name] = false
    else if (out[name] && typeof out[name] === 'object' && !Array.isArray(out[name])) out[name] = withRequiredOff(out[name], raw)
  }
  return out
}

// The body to send: no empty settings, and never the page's own <hidden> mark.
export function cleanBody(value) {
  if (Array.isArray(value)) return value.map(cleanBody)
  if (value && typeof value === 'object') {
    const out = {}
    for (const [k, v] of Object.entries(value)) {
      if (v === HIDDEN || isEmpty(v)) continue
      const c = cleanBody(v)
      if (c && typeof c === 'object' && !Array.isArray(c) && !Object.keys(c).length && v !== null) continue
      out[k] = c
    }
    return out
  }
  return value
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// A change to an existing item (PATCH): only what changed. A setting that had a value and was emptied is sent as
// null when OpenRouter allows null (that is how it is cleared); otherwise it is left as it was.
export function changedFields(original, draft, schema) {
  const props = unwrap(schema).schema.properties || {}
  const before = original || {}
  const after = cleanBody(draft || {})
  const out = {}
  for (const name of Object.keys(props)) {
    const had = before[name]
    if (name in after) {
      if (!same(after[name], had)) out[name] = after[name]
    } else if (had !== undefined && had !== null && !(Array.isArray(had) && !had.length) && had !== HIDDEN
               && unwrap(props[name]).nullable) {
      out[name] = null
    }
  }
  return out
}

// The settings of an existing item that its form can show: only names the schema has, never a <hidden> secret.
export function draftFrom(item, schema) {
  const props = unwrap(schema).schema.properties || {}
  const out = {}
  for (const name of Object.keys(props)) {
    const v = item?.[name]
    if (v === undefined || v === null || v === HIDDEN) continue
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const inner = draftFrom(v, props[name])
      const kept = Object.keys(unwrap(props[name]).schema.properties || {}).length ? inner
        : Object.fromEntries(Object.entries(v).filter(([, x]) => x !== HIDDEN))
      if (Object.keys(kept).length) out[name] = kept
      continue
    }
    out[name] = v
  }
  return out
}

// "Settings like this" in words: the schema's own description, cut at a sentence when it is long.
export function helpOf(raw) {
  const d = String(unwrap(raw).schema.description || '').replace(/\s+/g, ' ').trim()
  if (d.length <= 260) return d
  const cut = d.slice(0, 260)
  const end = cut.lastIndexOf('. ')
  return `${end > 80 ? cut.slice(0, end + 1) : cut}…`
}

// A field name in words: allowed_data_regions -> "Allowed data regions".
export function titleOf(name, raw) {
  const t = unwrap(raw || {}).schema.title
  if (t) return t
  const words = String(name).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase()
    .replace(/\b(usd|zdr|byok|api|url|id|ids|eu|pii|ttl)\b/g, (w) => w.toUpperCase())
  return words.charAt(0).toUpperCase() + words.slice(1)
}
