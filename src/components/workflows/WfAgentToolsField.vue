<!--
  The tools of a new agent, chosen in the Workflow Builder's "New agent" dialog (ADM-1465): a searchable multi-select
  over the agent editor's own tool catalog (utils/toolDefinitions.js: GET /api/tools/definitions/ and its search text).

    <WfAgentToolsField v-model="toolIds" :tools="tools" :loading="loading" :error="error" />

  The chosen tools are listed first; typing searches every tool. Long lists render in pieces ("Show more"), and nothing
  is cut: every tool is reachable. The catalog leaves out the tools that come with a switch (Video Studio, Training
  Data: the dialog's switches give them), by the server's own lists; the server decides what may be assigned
  (POST /api/agents/ refuses the rest).
-->
<template>
  <fieldset class="wat" :aria-describedby="`${uid}-help`">
    <legend class="wat-label">Tools</legend>
    <input
      v-model="search" class="wat-in" type="search" :placeholder="loading ? 'Loading tools…' : `Search ${tools.length} tools…`"
      :aria-label="`Search ${tools.length} tools`" autocomplete="off" :disabled="loading"
    >
    <p v-if="error" class="wat-err" role="alert">{{ error }}</p>
    <p v-else-if="loading" class="wat-help" role="status">Loading tools…</p>
    <template v-else>
      <p class="wat-help" aria-live="polite">{{ modelValue.length === 1 ? '1 tool chosen' : `${modelValue.length} tools chosen` }}</p>
      <p v-if="!shown.length" class="wat-help">{{ search.trim() ? `No tool matches "${search.trim()}".` : 'No tools to choose from.' }}</p>
      <ul v-else class="wat-list">
        <li v-for="t in visible" :key="t.id">
          <label class="wat-row">
            <input type="checkbox" :checked="chosen.has(String(t.id))" @change="toggle(t.id, $event.target.checked)">
            <span class="wat-text">
              <span class="wat-name">{{ t.display_name || t.name }}</span>
              <span v-if="t.description" class="wat-desc">{{ t.description }}</span>
            </span>
          </label>
        </li>
      </ul>
      <button v-if="visible.length < shown.length" type="button" class="wat-more" @click="limit += STEP">
        Show more ({{ shown.length - visible.length }} left)
      </button>
    </template>
    <p :id="`${uid}-help`" class="wat-help">Connectors, MCP servers, knowledge and skills are added in the agent editor.</p>
  </fieldset>
</template>

<script setup>
import { computed, ref, useId, watch } from 'vue'
import { toolSearchText } from '@/utils/toolDefinitions'

const props = defineProps({
  modelValue: { type: Array, default: () => [] },
  tools: { type: Array, default: () => [] },
  loading: { type: Boolean, default: false },
  error: { type: String, default: '' },
})
const emit = defineEmits(['update:modelValue'])

const STEP = 50
const uid = `wat-${useId()}`
const search = ref('')
const limit = ref(STEP)
watch(search, () => { limit.value = STEP })

const chosen = computed(() => new Set(props.modelValue.map(String)))
// The chosen tools first, then the rest; a search spans every tool.
const shown = computed(() => {
  const q = search.value.trim().toLowerCase()
  const list = q ? props.tools.filter((t) => toolSearchText(t).includes(q)) : props.tools
  return [...list.filter((t) => chosen.value.has(String(t.id))), ...list.filter((t) => !chosen.value.has(String(t.id)))]
})
const visible = computed(() => shown.value.slice(0, Math.max(limit.value, chosen.value.size)))

function toggle(id, on) {
  const rest = props.modelValue.filter((x) => String(x) !== String(id))
  emit('update:modelValue', on ? [...rest, id] : rest)
}
</script>

<style scoped>
.wat { display: grid; gap: 6px; min-width: 0; margin: 0; padding: 0; border: 0; }
.wat-label { padding: 0; font-size: 12px; font-weight: 600; color: var(--wf-ink-soft); }
.wat-in {
  width: 100%; min-height: 34px; padding: 6px 8px; border: 1px solid var(--wf-line-2); border-radius: 6px;
  background-color: var(--wf-surface); color: var(--wf-ink); font: inherit; font-size: 13px;
}
.wat-in:focus-visible { outline: 2px solid var(--wf-focus); outline-offset: 1px; }
.wat-list {
  display: grid; gap: 2px; margin: 0; padding: 4px; list-style: none; max-height: 200px; overflow-y: auto;
  border: 1px solid var(--wf-line); border-radius: 8px;
}
.wat-row { display: flex; align-items: flex-start; gap: 8px; min-height: 32px; padding: 4px 6px; border-radius: 6px; cursor: pointer; }
.wat-row:hover { background: var(--wf-hover); }
.wat-row input { margin-top: 3px; accent-color: var(--wf-accent); }
.wat-row input:focus-visible { outline: 2px solid var(--wf-focus); outline-offset: 1px; }
.wat-text { display: grid; gap: 1px; min-width: 0; }
.wat-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; color: var(--wf-ink); }
.wat-desc { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11.5px; color: var(--wf-muted); }
.wat-help { margin: 0; font-size: 12px; color: var(--wf-muted); }
.wat-err { margin: 0; font-size: 12px; color: var(--wf-danger-ink); }
.wat-more {
  justify-self: start; min-height: 30px; padding: 4px 10px; border: 1px solid var(--wf-line-2); border-radius: 6px;
  background: none; color: var(--wf-accent-ink); font: inherit; font-size: 12px; cursor: pointer;
}
.wat-more:focus-visible { outline: 2px solid var(--wf-focus); outline-offset: 1px; }
@media (pointer: coarse) { .wat-in, .wat-row, .wat-more { min-height: 44px; } }
</style>
