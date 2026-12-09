// Workflow files of other platforms (ADM-1487, agentic-docs/WORKFLOW_INTEROP_PLAN.md): the formats the Workflow Builder
// exports to and imports from, in one place for the ⋮ menu, the Import dialog and the export report.
//
//   exportWorkflowFile(api, id, format)  -> { filename, report }: asks the server for the file in `format`
//                                          (GET /api/workflow-graphs/<id>/export/?format=) and saves it.
import { saveBlob } from '@/utils/saveBlob'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

export const INTEROP_FORMATS = Object.freeze([
  Object.freeze({ id: 'aadml', label: 'AADML', file: 'AADML workflow file', icon: 'lucide:workflow',
    hint: 'Every setting, for another AADML workspace.' }),
  Object.freeze({ id: 'n8n', label: 'n8n', file: 'n8n workflow', icon: 'simple-icons:n8n',
    hint: 'n8n: Import from File, or paste on the canvas.' }),
  Object.freeze({ id: 'make', label: 'Make.com', file: 'Make.com blueprint', icon: 'simple-icons:make',
    hint: 'Make: the scenario editor’s Import blueprint.' }),
  Object.freeze({ id: 'zapier', label: 'Zapier', file: 'Zapier Zap', icon: 'simple-icons:zapier',
    hint: 'Zapier Team and Enterprise: Settings, Data management, Import.' }),
])

export function interopFormat(id) {
  return INTEROP_FORMATS.find((f) => f.id === id) || null
}

/** Ask the server for the saved workflow in `format`, save the file under its name, and answer the report. */
export async function exportWorkflowFile(api, id, format) {
  const { data } = await api.exportWorkflowGraph(id, format)
  const filename = data?.filename || `workflow.${format}.json`
  saveBlob(new Blob([JSON.stringify(data?.data ?? {}, null, 2)], { type: 'application/json' }), filename)
  return { filename, report: data?.report || null }
}

/** Whether a report has a step the person must look at (partly mapped or needing setup). */
export function reportNeedsAttention(report) {
  const c = report?.counts || {}
  return Number(c.partial || 0) + Number(c.needs_setup || 0) + Number(c.expressions_kept || 0) > 0
}
