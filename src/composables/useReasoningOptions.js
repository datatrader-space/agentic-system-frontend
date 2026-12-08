// What the chat Effort control may offer for one agent, as the signed-in user runs it.
//
//   { enabled, supported, levels, canTurnOff, default }   from GET /agents/:id/reasoning-options/
//   enabled    — the agent's configuration has reasoning on
//   supported  — the model this user runs the agent on can reason at all
//   levels     — the efforts that model accepts, cheapest first (e.g. ['low','medium','high','xhigh','max'])
//   canTurnOff — Off really stops this model reasoning (some models always reason)
//   default    — what Auto runs at for this agent on this model ('high' for the Coding Agent)
//
// `null` while unknown (not loaded yet, or the request failed): the control then shows its full legacy range
// rather than hiding a setting the backend may well accept — the runtime applies the same rule regardless.
import { ref, watch } from 'vue'
import api from '../services/api'

export function useReasoningOptions(agentIdGetter) {
  const options = ref(null)
  let seq = 0

  async function reload() {
    const id = agentIdGetter()
    const mine = ++seq
    if (!id) { options.value = null; return }
    try {
      const { data } = await api.getAgentReasoningOptions(id)
      if (mine !== seq) return
      options.value = data && typeof data === 'object'
        ? {
            enabled: !!data.enabled,
            supported: !!data.supported,
            levels: Array.isArray(data.levels) ? data.levels : [],
            canTurnOff: !!data.can_turn_off,
            default: typeof data.default === 'string' ? data.default : '',
          }
        : null
    } catch {
      if (mine === seq) options.value = null
    }
  }

  watch(agentIdGetter, () => { reload() }, { immediate: true })
  return { options, reload }
}
