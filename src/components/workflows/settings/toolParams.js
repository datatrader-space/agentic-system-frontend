// A Run tool step's parameters as fields (ADM-1413 plan §4.3). The tool list (useWorkflowCatalog, `/api/tools/`)
// gives each tool's `parameters`: [{ name, type, required, default, description, choices }], with the backend's types
// (agent/tools/base.py ToolParameter: string, int, bool, path, choice, list, dict; older tools say integer, number,
// boolean, array, object).
//
// WHERE THE VALUES ARE STORED. The engine reads `data.params` (executor.py `_run_tool` and `_run_mcp_tool`). The
// builder's document keeps a step's params also as JSON text, `params_json` (wfNodeData.js hydrateNode), and on save
// serializeNode turns that text back into `params`; text that is absent leaves `params` as it is (workflowJson). So
// the fields write the object to `params` and REMOVE `params_json` in the same change: what is saved is exactly the
// object the fields show.

/** The control a parameter is edited with. */
export function paramControl(p) {
  const t = String(p?.type || 'string').toLowerCase()
  if (Array.isArray(p?.choices) && p.choices.length) return 'select'
  if (['bool', 'boolean'].includes(t)) return 'switch'
  if (['int', 'integer', 'number', 'float'].includes(t)) return 'number'
  if (['list', 'array'].includes(t)) return 'list'
  if (['dict', 'object'].includes(t)) return 'object'
  // Long text: the parameter says it is a body, a message, a description, a prompt or markdown.
  if (/\b(body|content|description|message|prompt|markdown|text)\b/i.test(`${p?.name || ''} ${p?.description || ''}`.replace(/_/g, ' '))) {
    return 'textarea'
  }
  return 'text'
}

export const isIntegerParam = (p) => ['int', 'integer'].includes(String(p?.type || '').toLowerCase())

/** The step's params object: the JSON text the document holds when it parses, else `params`. */
export function paramsOf(data) {
  const d = data || {}
  if (typeof d.params_json === 'string') {
    if (!d.params_json.trim()) return {}
    try {
      const v = JSON.parse(d.params_json)
      if (v && typeof v === 'object' && !Array.isArray(v)) return v
    } catch { /* not JSON: the stored object below */ }
  }
  return d.params && typeof d.params === 'object' && !Array.isArray(d.params) ? d.params : {}
}

/** The change that stores `params`: the object where the engine reads it, the JSON text removed. */
export const paramsPatch = (params) => ({ params, params_json: undefined })

/** The tool named `name` in the catalog's list (names compared without case, as the engine does). */
export function findTool(tools, name) {
  const n = String(name || '').trim().toUpperCase()
  if (!n) return null
  return (tools || []).find((t) => String(t?.name || '').toUpperCase() === n) || null
}

// A parameter in a wrapper (ADM-1470: a connected service's tool takes { path: {...}, query: {...}, body: {...} }) has
// `wrapper` ("path") and `field` (its own name); its value is stored NESTED, params[wrapper][field]. Any other
// parameter is params[name]. A wrapper that is not an object (a body that is a list or text) is ONE input named as the
// wrapper itself ("body"): its value is params[wrapper], as the server reads it (tool_inputs._value_at).
export const WRAPPERS = Object.freeze(['path', 'query', 'headers', 'body'])
export const WRAPPER_TITLES = Object.freeze({ path: 'Path', query: 'Query', headers: 'Headers', body: 'Body' })
const own = (o, k) => !!o && typeof o === 'object' && !Array.isArray(o) && Object.prototype.hasOwnProperty.call(o, k)

// Whether a parameter's value is stored inside its wrapper (params[wrapper][field]) rather than at params[name].
const nestedIn = (p) => (p?.wrapper && p.name !== p.wrapper ? p.wrapper : null)

/** A parameter's value as the person set it, or undefined when it is not in the params (the tool's default applies). */
export function paramValue(params, p) {
  const w = nestedIn(p)
  if (w) return own(params, w) && own(params[w], p.field) ? params[w][p.field] : undefined
  return own(params, p?.name) ? params[p.name] : undefined
}

/** New params with the parameter set to `value` (undefined removes it; a wrapper left empty is removed). */
export function withParam(params, p, value) {
  const next = { ...(params || {}) }
  const w = nestedIn(p)
  if (!w) {
    if (value === undefined) delete next[p.name]
    else next[p.name] = value
    return next
  }
  const inner = { ...(own(next, w) && next[w] && typeof next[w] === 'object' ? next[w] : {}) }
  if (value === undefined) delete inner[p.field]
  else inner[p.field] = value
  if (Object.keys(inner).length) next[w] = inner
  else delete next[w]
  return next
}

/** The top-level keys of the params a parameter list declares: a wrapped parameter declares its wrapper. */
export const declaredKeys = (parameters) => new Set((parameters || []).map((p) => p.wrapper || p.name))

/** Whether a value is a template the mapping panel made (or anything holding {{ }}). */
export const isTemplate = (v) => typeof v === 'string' && v.includes('{{')

/** Rows of a list parameter (each item), or of an object parameter ([key, value] pairs). */
export function rowsOf(value, kind) {
  if (kind === 'list') return Array.isArray(value) ? value : []
  return value && typeof value === 'object' && !Array.isArray(value) ? Object.entries(value) : []
}

/** A row's value as the row field shows it: text as it is, anything else as its JSON. */
export const rowText = (v) => (typeof v === 'string' ? v : v === undefined ? '' : JSON.stringify(v))

/** What a row field's text is saved as: a number, true/false, null or a JSON array/object when it reads as one. */
export function rowValue(text) {
  const t = String(text ?? '')
  if (/^\s*(-?\d+(\.\d+)?|true|false|null|\[.*\]|\{.*\})\s*$/s.test(t)) {
    try { return JSON.parse(t) } catch { return t }
  }
  return t
}

/** The JSON view of a list or object parameter; parse(text) gives { value } or { problem }. */
export function parseJsonParam(text, kind) {
  if (!String(text || '').trim()) return { value: undefined }
  let v
  try { v = JSON.parse(text) } catch { return { problem: 'This is not valid JSON.' } }
  if (kind === 'list' && !Array.isArray(v)) return { problem: 'Enter a JSON list, as in ["a", "b"].' }
  if (kind === 'object' && (!v || typeof v !== 'object' || Array.isArray(v))) return { problem: 'Enter a JSON object, as in { "key": "value" }.' }
  return { value: v }
}

// ── An MCP tool's input_schema (JSON Schema) as the same parameter list ──────────────────────────────────────

const JSON_TYPES = { string: 'string', integer: 'integer', number: 'number', boolean: 'boolean', array: 'array', object: 'object' }

/**
 * The parameters of a JSON Schema object (an MCP tool's `input_schema`): each property becomes
 * { name, type, required, default, description, choices } (type from `type`, the first non-null one of a type list;
 * choices from `enum`; required from the schema's `required`). [] when the schema has no properties.
 */
export function paramsFromSchema(schema) {
  const props = schema && typeof schema === 'object' && schema.properties && typeof schema.properties === 'object' ? schema.properties : null
  if (!props) return []
  const required = new Set(Array.isArray(schema.required) ? schema.required : [])
  return Object.entries(props).map(([name, s]) => {
    const p = s && typeof s === 'object' ? s : {}
    const t = Array.isArray(p.type) ? p.type.find((x) => x !== 'null') : p.type
    return {
      name,
      type: JSON_TYPES[t] || (p.enum ? 'string' : p.properties ? 'object' : p.items ? 'array' : 'string'),
      required: required.has(name),
      default: p.default ?? null,
      description: p.description || p.title || '',
      choices: Array.isArray(p.enum) && p.enum.length ? p.enum : null,
    }
  })
}

const normName = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '')

/**
 * The MCP catalog's tool for a step (catalog.mcp.servers: [{ id, slug, name, tools: [{ name, description, input_schema }] }]):
 * the server by `serverId`, the tool by its raw name or the full MCP_<SLUG>_<RAW> name the step may hold. Null when
 * either is not listed.
 */
export function findMcpTool(servers, serverId, toolName) {
  const server = (servers || []).find((s) => s && String(s.id) === String(serverId))
  const want = String(toolName || '')
  if (!server || !want) return null
  const tools = Array.isArray(server.tools) ? server.tools : []
  const full = (t) => `MCP_${normName(server.slug || server.name)}_${normName(t.name)}`
  return tools.find((t) => t?.name === want)
    || tools.find((t) => t?.name && full(t) === normName(want))
    || tools.find((t) => t?.name && normName(t.name) === normName(want))
    || null
}
