<!--
  Claim once (ADM-1520, logic.claim): the first run that claims a key goes on by "Claimed"; every other run with the
  same key, while the claim holds, goes on by "Already claimed". So two Jira events for one issue (a label added and a
  comment, a few seconds apart) never start the same work twice. The step's fields come from the server's registry
  (its key, usually {{trigger.issue.key}}, and how long the claim holds); its two outputs are drawn on the card.
-->
<template>
  <div class="cl">
    <SchemaForm :fields="fields" />
    <section class="cl-outs" :aria-labelledby="`${uid}-h`">
      <h4 :id="`${uid}-h`" class="cl-h">Outputs</h4>
      <ul class="cl-list">
        <li v-for="o in outputs" :key="o.id" class="cl-out">
          <span class="cl-name"><Icon :icon="o.icon" aria-hidden="true" />{{ o.label }}</span>
          <span class="cl-text">{{ o.text }}</span>
          <span class="cl-state" :class="{ 'is-off': !o.connected }">
            <Icon :icon="o.connected ? 'lucide:link-2' : 'lucide:unlink-2'" aria-hidden="true" />{{ o.connected ? 'Connected' : 'Not connected' }}
          </span>
        </li>
      </ul>
    </section>
  </div>
</template>

<script setup>
import { computed, useId } from 'vue'
import { Icon } from '@iconify/vue'
import SchemaForm from '../SchemaForm.vue'
import { useNodeEditor } from './nodeEditor'
import { WF_NODE_DEFS } from '@/config/wfNodeDefinitions'
import { CLAIM_TYPE, CLAIM_BRANCHES } from '../automius'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const OUT_TEXT = {
  claimed: { label: 'Claimed', icon: 'lucide:lock-keyhole', text: 'This run is the first with the key: it does the work.' },
  already_claimed: { label: 'Already claimed', icon: 'lucide:lock-keyhole-open', text: 'Another run holds the key: this one stops or reports, never repeats the work.' },
}
const editor = useNodeEditor()
const uid = `cl-${useId()}`
const fields = computed(() => WF_NODE_DEFS[CLAIM_TYPE]?.fields || [])
// The outputs the server names (its registry `branches`), else the two this step has.
const branches = computed(() => (WF_NODE_DEFS[CLAIM_TYPE]?.branches?.length ? WF_NODE_DEFS[CLAIM_TYPE].branches : CLAIM_BRANCHES))
const outputs = computed(() => {
  const id = editor.node.value?.id
  const used = new Set(editor.doc.edges.value.filter((e) => e.source === id && e.type !== 'retry').map((e) => e.sourceHandle))
  return branches.value.map((b) => ({ id: b, ...(OUT_TEXT[b] || { label: b, icon: 'lucide:split', text: '' }), connected: used.has(b) }))
})
</script>

<style scoped>
.cl { display: grid; gap: 14px; min-width: 0; }
.cl-outs { display: grid; gap: 8px; padding: 10px 12px; border: 1px solid var(--vm-line); border-radius: 8px; background: var(--vm-surface-soft); }
.cl-h { margin: 0; font-size: 12.5px; font-weight: 600; color: var(--vm-ink); }
.cl-list { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; }
.cl-out { display: grid; grid-template-columns: auto 1fr; gap: 2px 10px; align-items: baseline; }
.cl-name { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; font-weight: 600; color: var(--vm-ink); }
.cl-name :deep(svg), .cl-state :deep(svg) { width: 13px; height: 13px; }
.cl-text { min-width: 0; font-size: 12px; line-height: 1.45; color: var(--vm-ink-soft); }
.cl-state { grid-column: 2; display: inline-flex; align-items: center; gap: 4px; font-size: 11.5px; color: var(--vm-green-ink); }
.cl-state.is-off { color: var(--vm-ink-faint); }
</style>
