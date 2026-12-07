// @vitest-environment jsdom
// ADM-1487: the export formats, the export download, and an imported step's mark on the canvas.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { INTEROP_FORMATS, exportWorkflowFile, interopFormat, reportNeedsAttention } from './wfInterop'
import { nodeBadge } from './wfNodeData'

vi.mock('@/utils/saveBlob', () => ({ saveBlob: vi.fn() }))

afterEach(() => vi.clearAllMocks())

describe('wfInterop', () => {
  it('offers AADML, n8n, Make.com and Zapier', () => {
    expect(INTEROP_FORMATS.map((f) => f.id)).toEqual(['aadml', 'n8n', 'make', 'zapier'])
    expect(interopFormat('make').file).toBe('Make.com blueprint')
    expect(interopFormat('excel')).toBeNull()
  })

  it("saves the server's file under the server's name and answers the report", async () => {
    const { saveBlob } = await import('@/utils/saveBlob')
    const report = { counts: { mapped: 1, partial: 1 } }
    const api = { exportWorkflowGraph: vi.fn(async () => ({ data: { filename: 'Orders.blueprint.json', data: { flow: [] }, report } })) }
    const out = await exportWorkflowFile(api, 7, 'make')
    expect(api.exportWorkflowGraph).toHaveBeenCalledWith(7, 'make')
    expect(out).toEqual({ filename: 'Orders.blueprint.json', report })
    const [blob, name] = saveBlob.mock.calls[0]
    expect(name).toBe('Orders.blueprint.json')
    expect(JSON.parse(await blob.text())).toEqual({ flow: [] })
  })

  it('a report needs attention when a step is partly mapped, needs setup, or an expression was kept', () => {
    expect(reportNeedsAttention({ counts: { mapped: 3 } })).toBe(false)
    expect(reportNeedsAttention({ counts: { mapped: 3, needs_setup: 1 } })).toBe(true)
    expect(reportNeedsAttention({ counts: { expressions_kept: 2 } })).toBe(true)
  })

  it('an imported step that needs setting up is marked on its card', () => {
    expect(nodeBadge('action.http', { url: 'https://x.test', interop: { from: 'n8n', needs_setup: true } }))
      .toEqual({ text: 'Imported from n8n · needs setup', needsSetup: true })
    expect(nodeBadge('action.needs_setup', { interop: { from: 'zapier', needs_setup: true } }).text).toBe('Imported from Zapier · needs setup')
    expect(nodeBadge('action.http', { url: 'https://x.test', interop: { from: 'make', needs_setup: false } }).needsSetup).toBe(false)
  })
})
