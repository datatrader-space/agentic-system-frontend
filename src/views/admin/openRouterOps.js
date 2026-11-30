// Calling the OpenRouter management operations the server pins (backend ADM-1396, phases 2 and 3). One place for the
// list of operations, their schemas, the confirmation a rule on AADML's own key needs, and OpenRouter's refusals.
import { ref } from 'vue'
import api from '../../services/api'
import { confirm } from '../../composables/useConfirm'

let catalogPromise = null
const schemas = new Map()

// Shared by every section of the page: a read-only management key hides every change button.
export const readOnly = ref(false)

export function loadCatalog() {
  if (!catalogPromise) {
    catalogPromise = api.openRouterManagementOps().then((r) => r.data).catch((e) => {
      catalogPromise = null
      throw e
    })
  }
  return catalogPromise
}

export async function schemaOf(opId) {
  if (!schemas.has(opId)) {
    const { data } = await api.openRouterManagementOpSchema(opId)
    schemas.set(opId, data.body || { type: 'object', properties: {} })
  }
  return schemas.get(opId)
}

// For tests: forget what was loaded.
export function resetOps() {
  catalogPromise = null
  schemas.clear()
  readOnly.value = false
}

export const errorKind = (e) => e?.response?.data?.error || ''
export const errorText = (e, fallback) => e?.response?.data?.detail || fallback

// One call. A change that puts a rule on AADML's own key is refused by the server until the admin confirms it here.
// Returns the answer's data, or throws the request's error (null when the admin chose not to confirm).
export async function call(opId, { params = {}, body } = {}) {
  const { ops } = await loadCatalog()
  const op = ops[opId]
  if (!op) throw new Error(`Unknown action ${opId}`)
  try {
    return (await api.openRouterManagementOp(opId, op.method, { params, body })).data
  } catch (e) {
    if (errorKind(e) === 'read_only') readOnly.value = true
    if (errorKind(e) !== 'aadml_key_confirm') throw e
    const ok = await confirm({ title: "This changes AADML's own key", message: errorText(e, ''),
      confirmText: 'Go ahead', danger: true })
    if (!ok) return null
    return (await api.openRouterManagementOp(opId, op.method, { params: { ...params, confirm_aadml_key: '1' }, body })).data
  }
}
