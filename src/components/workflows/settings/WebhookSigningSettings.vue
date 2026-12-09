<!--
  Who signs a Webhook trigger's deliveries (ADM-1520, backend AUTOMIUS_WORKFLOW_GAPS_PLAN.md §7): AADML (the trigger's
  own signing secret, as before) or Sentry. With Sentry, the trigger checks `Sentry-Hook-Signature` with the Sentry
  integration's Client Secret, kept as one of the workflow's SECRET variables (`secret_var`); with none chosen every
  delivery is refused. Steps say how to point a Sentry internal integration at the address.

  Data, exactly: signing: 'aadml' | 'sentry', secret_var: '<a secret variable's name>' (Sentry only).
  The recipe "Sentry error opens a linked Jira bug" is one of the server's ready-made examples (Templates).
-->
<template>
  <div class="ws">
    <FieldShell :id="`${uid}-sign`" title="Signed by" :errors="errorsAt('data.signing')">
      <select :id="`${uid}-sign`" class="ws-in" :value="signing" @change="pick($event.target.value)">
        <option value="aadml">AADML (this trigger's signing secret)</option>
        <option value="sentry">Sentry (its integration's Client Secret)</option>
      </select>
    </FieldShell>
    <template v-if="signing === 'sentry'">
      <ChannelSecretField help="The Sentry integration's Client Secret, saved as a secret variable of this workflow. Without it every delivery is refused." />
      <section class="ws-steps" :aria-labelledby="`${uid}-se`">
        <h4 :id="`${uid}-se`" class="ws-h"><Icon icon="lucide:webhook" aria-hidden="true" />Connect Sentry to this trigger</h4>
        <ol class="ws-list">
          <li>In Sentry, open <strong>Settings</strong>, then <strong>Custom Integrations</strong>, then <strong>Create New Integration</strong>, and choose <strong>Internal Integration</strong>.</li>
          <li><strong>Webhook URL</strong>: the endpoint address below.</li>
          <li>Turn on <strong>Alert Rule Action</strong>, and under <strong>Webhooks</strong> tick the resources to send (for example <strong>issue</strong>).</li>
          <li>Save, copy the <strong>Client Secret</strong> into a secret variable of this workflow, and choose it above.</li>
          <li>In an alert rule, add the action that sends a notification via this integration.</li>
        </ol>
      </section>
    </template>
  </div>
</template>

<script setup>
import { computed, useId } from 'vue'
import { Icon } from '@iconify/vue'
import FieldShell from './FieldShell.vue'
import ChannelSecretField from './ChannelSecretField.vue'
import { useNodeEditor } from './nodeEditor'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const editor = useNodeEditor()
const uid = `ws-${useId()}`
const signing = computed(() => (editor.data.value.signing === 'sentry' ? 'sentry' : 'aadml'))
const errorsAt = (path) => (editor.issuesAt?.(path) || []).map((i) => i.message)
// Back to AADML signing, the Sentry secret variable goes with it: it would sign nothing.
function pick(v) { editor.patch(v === 'sentry' ? { signing: 'sentry' } : { signing: 'aadml', secret_var: undefined }) }
</script>

<style scoped>
.ws { display: grid; gap: 12px; min-width: 0; }
.ws-in {
  width: 100%; min-height: 34px; padding: 7px 9px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background-color: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px;
}
.ws-in:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.ws-steps { display: grid; gap: 8px; padding: 10px 12px; border: 1px solid var(--vm-line); border-radius: 8px; background: var(--vm-surface-soft); }
.ws-h { display: flex; align-items: center; gap: 6px; margin: 0; font-size: 12.5px; font-weight: 600; color: var(--vm-ink); }
.ws-h :deep(svg) { width: 14px; height: 14px; }
.ws-list { display: grid; gap: 6px; margin: 0; padding-left: 20px; font-size: 12.5px; line-height: 1.5; color: var(--vm-ink-soft); }
@media (pointer: coarse) { .ws-in { min-height: 44px; } }
</style>
