// A Run tool step's parameters as fields (ADM-1413 plan §4.3): types to controls, and where the values are stored.
import { describe, expect, it } from 'vitest'
import { serializeNode } from '../wfNodeData'
import { findMcpTool, findTool, paramControl, paramValue, paramsFromSchema, paramsOf, paramsPatch, parseJsonParam, rowValue, withParam } from './toolParams'
import { mergeDraft } from './nodeEditor'

describe('toolParams', () => {
  it('maps the backend parameter types to controls', () => {
    expect(paramControl({ name: 'owner', type: 'string' })).toBe('text')
    expect(paramControl({ name: 'body', type: 'string' })).toBe('textarea')
    expect(paramControl({ name: 'x', type: 'string', description: 'The issue description' })).toBe('textarea')
    expect(paramControl({ name: 'n', type: 'int' })).toBe('number')
    expect(paramControl({ name: 'n', type: 'number' })).toBe('number')
    expect(paramControl({ name: 'b', type: 'bool' })).toBe('switch')
    expect(paramControl({ name: 'b', type: 'boolean' })).toBe('switch')
    expect(paramControl({ name: 's', type: 'choice', choices: ['open', 'closed'] })).toBe('select')
    expect(paramControl({ name: 'l', type: 'list' })).toBe('list')
    expect(paramControl({ name: 'l', type: 'array' })).toBe('list')
    expect(paramControl({ name: 'd', type: 'dict' })).toBe('object')
  })

  it('reads the params from the JSON text the document holds, else from params', () => {
    expect(paramsOf({ params_json: '{ "a": 1 }', params: { a: 0 } })).toEqual({ a: 1 })
    expect(paramsOf({ params_json: '{ bad', params: { a: 2 } })).toEqual({ a: 2 })
    expect(paramsOf({ params: { a: 3 } })).toEqual({ a: 3 })
    expect(paramsOf({})).toEqual({})
  })

  it('stores the object in data.params and removes params_json, so the saved step is exactly the object the engine reads', () => {
    const hydrated = { tool: 'GITHUB_CREATE_ISSUE', params: {}, params_json: '{}' }
    const next = mergeDraft(hydrated, paramsPatch({ owner: 'me', labels: ['bug'], count: 2 }))
    expect(next).toEqual({ tool: 'GITHUB_CREATE_ISSUE', params: { owner: 'me', labels: ['bug'], count: 2 } })
    expect(serializeNode('action.tool', next).params).toEqual({ owner: 'me', labels: ['bug'], count: 2 })
  })

  it('a row value that reads as a number, true/false, null or JSON is saved as that; anything else as text', () => {
    expect(rowValue('5')).toBe(5)
    expect(rowValue('true')).toBe(true)
    expect(rowValue('[1,2]')).toEqual([1, 2])
    expect(rowValue('{{item.id}}')).toBe('{{item.id}}')
    expect(rowValue('hello')).toBe('hello')
  })

  it('the JSON view says what is wrong and saves nothing then', () => {
    expect(parseJsonParam('["a"]', 'list')).toEqual({ value: ['a'] })
    expect(parseJsonParam('{"a":1}', 'list').problem).toContain('JSON list')
    expect(parseJsonParam('{ bad', 'object').problem).toBe('This is not valid JSON.')
    expect(parseJsonParam('', 'object')).toEqual({ value: undefined })
  })

  it('a wrapped input is read and written nested; a wrapper that is one input ("body", a list) at the wrapper itself', () => {
    const jql = { name: 'body.jql', wrapper: 'body', field: 'jql' }
    const params = { body: { jql: 'project = ADM', fields: ['summary'] } }
    expect(paramValue(params, jql)).toBe('project = ADM')
    expect(withParam(params, jql, 'project = X')).toEqual({ body: { jql: 'project = X', fields: ['summary'] } })
    expect(withParam({ body: { jql: 'a' } }, jql, undefined)).toEqual({})
    // The server's rule (tool_inputs._value_at): an input named as its wrapper is the whole slot, params.body.
    const whole = { name: 'body', wrapper: 'body', field: 'body' }
    expect(paramValue({ body: [1, 2] }, whole)).toEqual([1, 2])
    expect(withParam({}, whole, [3])).toEqual({ body: [3] })
    // A field that happens to share its wrapper's name is still nested.
    expect(paramValue({ body: { body: 'x' } }, { name: 'body.body', wrapper: 'body', field: 'body' })).toBe('x')
  })

  it('finds a tool by name without case', () => {
    expect(findTool([{ name: 'GITHUB_CREATE_ISSUE' }], 'github_create_issue')).toEqual({ name: 'GITHUB_CREATE_ISSUE' })
    expect(findTool([], 'X')).toBeNull()
  })
})

describe('an MCP tool input_schema', () => {
  const schema = {
    type: 'object', required: ['query'],
    properties: {
      query: { type: 'string', description: 'What to search' },
      limit: { type: ['integer', 'null'], default: 10 },
      exact: { type: 'boolean' },
      sort: { type: 'string', enum: ['new', 'top'] },
      tags: { type: 'array', items: { type: 'string' } },
      filter: { type: 'object' },
    },
  }

  it('becomes the same parameter list, so the same controls are drawn', () => {
    const ps = paramsFromSchema(schema)
    expect(ps).toEqual([
      { name: 'query', type: 'string', required: true, default: null, description: 'What to search', choices: null },
      { name: 'limit', type: 'integer', required: false, default: 10, description: '', choices: null },
      { name: 'exact', type: 'boolean', required: false, default: null, description: '', choices: null },
      { name: 'sort', type: 'string', required: false, default: null, description: '', choices: ['new', 'top'] },
      { name: 'tags', type: 'array', required: false, default: null, description: '', choices: null },
      { name: 'filter', type: 'object', required: false, default: null, description: '', choices: null },
    ])
    expect(ps.map(paramControl)).toEqual(['text', 'number', 'switch', 'select', 'list', 'object'])
    expect(paramsFromSchema(null)).toEqual([])
    expect(paramsFromSchema({ type: 'object' })).toEqual([])
  })

  it('finds the tool by server id and its raw or full MCP_<SLUG>_<RAW> name', () => {
    // The servers' ids are UUIDs, as the API names them (ADM-1452); the old number is the last digits.
    const DOCS = '00000000-0000-4000-8000-000000000007'
    const X = '00000000-0000-4000-8000-000000000008'
    const GONE = '00000000-0000-4000-8000-000000000009'
    const servers = [{ id: DOCS, slug: 'docs-search', name: 'Docs', tools: [{ name: 'search_docs', input_schema: schema }] }, { id: X, slug: 'x', tools: [{ name: 'search_docs' }] }]
    expect(findMcpTool(servers, DOCS, 'search_docs')?.input_schema).toBe(schema)
    expect(findMcpTool(servers, DOCS, 'MCP_DOCS_SEARCH_SEARCH_DOCS')?.input_schema).toBe(schema)
    expect(findMcpTool(servers, X, 'MCP_DOCS_SEARCH_SEARCH_DOCS')).toBeNull()
    expect(findMcpTool(servers, GONE, 'search_docs')).toBeNull()
    expect(findMcpTool(servers, DOCS, '')).toBeNull()
  })
})
