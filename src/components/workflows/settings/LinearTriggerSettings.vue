<!--
  A Linear trigger's own part (ADM-1553), drawn by ConnectorTriggerSettings when the provider is Linear. The step's
  filters (types, actions, teams, labels, states, the comment command, one run per issue) are the registry's fields,
  drawn by the schema form above this. This part holds what Linear needs from the person:

  - Linear's SIGNING SECRET, which Linear makes for each webhook: kept as one of the workflow's secret variables and
    chosen here (`data.secret_var`). AADML has no secret of its own for this trigger, so there is nothing to reveal or
    rotate; with no variable chosen every delivery is refused (403 signature_not_configured).
  - the steps to add the webhook in Linear, with this trigger's address.

  The backend contract is agentic-system-backend agent/services/workflow_graph/linear_events.py.
-->
<template>
  <div class="lt">
    <ChannelSecretField help="Linear's signing secret for this webhook, saved as a secret variable of this workflow. Without it every delivery is refused." />
    <section class="lt-box" :aria-labelledby="`${uid}-w`">
      <h4 :id="`${uid}-w`" class="lt-h"><Icon icon="lucide:webhook" aria-hidden="true" />Webhook in Linear</h4>
      <ol class="lt-steps">
        <li>In Linear, open <strong>Settings</strong>, then <strong>API</strong>, then <strong>Webhooks</strong>, and choose <strong>New webhook</strong>. Only a Linear admin can.</li>
        <li>
          <span><strong>URL</strong>: this trigger's address.</span>
          <InboundUrl :path="path" label="URL" v-bind="addressNote" />
        </li>
        <li>
          <strong>Data change events</strong>: tick
          <template v-if="chosen.length">the same types (<code translate="no">{{ chosen.join(', ') }}</code>)</template>
          <template v-else>the types you want (Issues, Comments…)</template>, and choose the team or all public teams.
        </li>
        <li>Save, copy the <strong>signing secret</strong> Linear shows into a secret variable of this workflow, and choose it above.</li>
      </ol>
      <p class="lt-help">Linear signs each delivery (<code translate="no">Linear-Signature</code>). A delivery more than a minute old is refused, and a retry of the same change starts no second run.</p>
    </section>
  </div>
</template>

<script setup>
import { computed, useId } from 'vue'
import { Icon } from '@iconify/vue'
import ChannelSecretField from './ChannelSecretField.vue'
import InboundUrl from './InboundUrl.vue'
import { useNodeEditor } from './nodeEditor'
import { listOf } from '../githubTrigger'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

defineProps({
  path: { type: String, default: '' },
  addressNote: { type: Object, default: () => ({}) },
})
const editor = useNodeEditor()
const uid = `lt-${useId()}`
const chosen = computed(() => listOf(editor.data.value.event_types))
</script>

<style scoped>
.lt { display: grid; gap: 12px; min-width: 0; }
.lt-box { display: grid; gap: 8px; padding: 10px 12px; border: 1px solid var(--vm-line); border-radius: 8px; background: var(--vm-surface-soft); }
.lt-h { display: flex; align-items: center; gap: 6px; margin: 0; font-size: 12.5px; font-weight: 600; color: var(--vm-ink); }
.lt-h :deep(svg) { width: 14px; height: 14px; }
.lt-steps { display: grid; gap: 6px; margin: 0; padding-left: 20px; font-size: 12.5px; line-height: 1.5; color: var(--vm-ink-soft); }
.lt-steps code, .lt-help code { font-family: var(--vm-font-mono, ui-monospace, monospace); color: var(--vm-ink-soft); }
.lt-help { margin: 0; font-size: 12px; line-height: 1.5; color: var(--vm-ink-faint); }
</style>
