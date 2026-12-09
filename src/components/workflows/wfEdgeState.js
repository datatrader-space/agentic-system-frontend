// A wire's kind and its part in a run (owner 2026-12-09: dotted, colour-coded wires with an n8n-style light while data
// passes). Read by WfCanvas's edgeViews, drawn by WfEdge (`kind-*`, `run-*`) and workflow-builder.css.
import { isAttachEdge } from './aiAttach'
import { isRetryEdge } from './automius'

//: The outputs whose wire is a success branch, and those whose wire is an error or fallback branch.
export const SUCCESS_HANDLES = new Set(['true', 'claimed', 'exists', 'passed', 'success', 'yes'])
export const ERROR_HANDLES = new Set(['error', 'fallback', 'false', 'already_claimed', 'missing', 'failed_check', 'changed', 'no'])
const WORKING = new Set(['running', 'waiting', 'queued', 'retrying'])

/** The wire's colour: `sub` (an AI Agent's Model/Memory/Tool), `retry`, `error`, `success` or `standard`. */
export function edgeKind(e) {
  if (isAttachEdge(e)) return 'sub'
  if (isRetryEdge(e)) return 'retry'
  const h = String(e?.sourceHandle || '').toLowerCase()
  if (ERROR_HANDLES.has(h)) return 'error'
  if (SUCCESS_HANDLES.has(h)) return 'success'
  return 'standard'
}

/** The wire in the run shown (`states`: node id -> {status}): `running` while data passes along it (its source finished
 * and its target works; a Model/Memory/Tool wire while its agent works), then `succeeded` / `failed` / `skipped` by its
 * target, else `idle`. */
export function edgeRun(states, e, attach = false) {
  const src = states?.[e.source]?.status
  const tgt = states?.[e.target]?.status
  if (attach) return WORKING.has(tgt) ? 'running' : tgt === 'succeeded' ? 'succeeded' : tgt === 'failed' ? 'failed' : 'idle'
  if (src === 'skipped' || tgt === 'skipped' || tgt === 'cancelled') return 'skipped'
  if (src !== 'succeeded') return src === 'failed' ? 'failed' : 'idle'
  if (WORKING.has(tgt)) return 'running'
  if (tgt === 'failed') return 'failed'
  return tgt ? 'succeeded' : 'idle'
}
