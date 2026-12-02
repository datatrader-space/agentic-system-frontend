<!--
  A Run tool step's settings (ADM-1413 plan §4.3): the tool, then the TOOL'S PARAMETERS as real fields (ParamFields),
  from the tool list (catalog.tools, `/api/tools/`: parameters [{ name, type, required, default, description, choices }]).
  Values are saved in `data.params`, where the engine reads them (executor.py `_run_tool`). A tool the list does not know
  (or one that declares no parameters) is edited as key and value rows.
-->
<template>
  <div class="tp">
    <FieldShell :id="`${uid}-tool`" title="Tool" required :help="toolHelp" :errors="errorsAt('data.tool')">
      <input
        :id="`${uid}-tool`" class="tp-in tp-mono" type="text" :list="`${uid}-tools`" :value="data.tool ?? ''" name="tool"
        placeholder="GITHUB_CREATE_ISSUE…" autocomplete="off" spellcheck="false" :disabled="editor.readOnly.value"
        :aria-describedby="describedBy(`${uid}-tool`, { help: toolHelp, errors: errorsAt('data.tool') })"
        @input="editor.set('tool', $event.target.value)"
      >
      <datalist :id="`${uid}-tools`">
        <option v-for="n in toolNames" :key="n" :value="n" />
      </datalist>
    </FieldShell>

    <p v-if="catalogError" class="tp-warn" role="alert">
      <Icon icon="lucide:circle-alert" aria-hidden="true" /><span>{{ catalogError }}</span>
      <button type="button" class="tp-btn" @click="editor.catalog?.reload?.()">Try again</button>
    </p>

    <ParamFields
      :parameters="declared"
      :empty-help="data.tool ? 'This tool declares no parameters the builder can list. Give them as keys and values.' : 'Choose a tool to see its parameters.'"
    />
  </div>
</template>

<script setup>
import { computed, useId } from 'vue'
import { Icon } from '@iconify/vue'
import ParamFields from './ParamFields.vue'
import FieldShell, { describedBy } from './FieldShell.vue'
import { useNodeEditor } from './nodeEditor'
import { findTool } from './toolParams'

const editor = useNodeEditor()
const uid = `tp-${useId()}`
const data = computed(() => editor.data.value)
const tools = computed(() => editor.catalog?.tools?.value || [])
const toolNames = computed(() => editor.catalog?.toolNames?.value || [])
const tool = computed(() => findTool(tools.value, data.value.tool))
const declared = computed(() => (Array.isArray(tool.value?.parameters) ? tool.value.parameters.filter((p) => p && p.name) : []))
const catalogError = computed(() => editor.catalog?.toolsError?.value || '')
const toolHelp = computed(() => {
  if (tool.value) return tool.value.description || ''
  if (data.value.tool && tools.value.length) return 'This tool is not in your tool list. Check the name.'
  return 'Read-only tools run unattended; tools that need approval are blocked in workflows.'
})
const errorsAt = (path) => (editor.issuesAt?.(path) || []).map((i) => i.message)
</script>

<style scoped>
.tp { display: grid; gap: 14px; min-width: 0; }
.tp-in {
  width: 100%; min-height: 34px; padding: 7px 9px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background-color: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px;
}
.tp-mono { font-family: var(--vm-font-mono, ui-monospace, monospace); font-size: 12px; }
.tp-in:hover:not(:disabled) { border-color: var(--vm-ink-faint); }
.tp-in:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.tp-warn { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin: 0; padding: 7px 9px; border-radius: 6px; background: var(--vm-red-soft); color: var(--vm-red-ink); font-size: 12px; }
.tp-warn :deep(svg) { width: 14px; height: 14px; }
.tp-btn { min-height: 28px; padding: 3px 9px; border: 1px solid var(--vm-line-2); border-radius: 6px; background: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 12px; cursor: pointer; }
.tp-btn:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
@media (pointer: coarse) { .tp-in { min-height: 44px; } }
</style>
