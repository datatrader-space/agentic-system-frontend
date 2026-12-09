<!--
  A Connector event trigger's settings (ADM-1413): the registry's fields (provider, connection, event type, resource
  filters), the inbound address, the signing secret, and how to point the provider at them.

  - Event type is a select of the provider's events when the apps catalog has them (apps API `events`:
    [{ event_type, label, description, provider }], gathered from every app of that provider), with "Another event…"
    for a value typed by hand. A saved value the list does not have shows as typed. Without catalog events it is a
    text field, as before.
  - For GitHub, numbered steps under the address and the secret say how to add the repository webhook. Content type
    must be application/json: GitHub's default form type arrives with an empty body here, so no filter ever matches.
  - For Jira (ADM-1520), JiraTriggerSettings draws the Jira keys (the events, grouped and ticked, the filters, the
    comment command, the Needs Info resume and the webhook at Jira) in place of the registry's fields for them; the
    inbound address and the signing secret stay shown for an admin webhook.
-->
<template>
  <div class="ct">
    <SchemaForm :fields="fields" :exclude="isJiraProvider ? JIRA_KEYS : []">
      <template #field-event_type="{ id }">
        <template v-if="events.length">
          <select
            :id="id" class="ct-in" :value="typing ? OTHER : (eventType || '')" :disabled="ro"
            :aria-describedby="eventHelp ? `${id}-ehelp` : undefined" @change="pickEvent($event.target.value)"
          >
            <option value="" disabled>Choose an event…</option>
            <option v-for="e in events" :key="e.event_type" :value="e.event_type">{{ e.label || e.event_type }} ({{ e.event_type }})</option>
            <option :value="OTHER">Another event…</option>
          </select>
          <input
            v-if="typing" class="ct-in ct-mono" type="text" :value="eventType" :disabled="ro" name="event-type"
            placeholder="the provider's own name, e.g. push…" autocomplete="off" spellcheck="false" aria-label="Event type, typed"
            @input="editor.set('event_type', $event.target.value)"
          >
          <p v-if="eventHelp" :id="`${id}-ehelp`" class="ct-help">{{ eventHelp }}</p>
        </template>
        <input
          v-else :id="id" class="ct-in ct-mono" type="text" :value="eventType" :disabled="ro" name="event-type"
          placeholder="the provider's own name, e.g. push…" autocomplete="off" spellcheck="false"
          @input="editor.set('event_type', $event.target.value)"
        >
      </template>
    </SchemaForm>

    <JiraTriggerSettings v-if="isJiraProvider" :events="events" :catalog-loading="!!editor.catalog?.loading?.value" />
    <InboundUrl :path="path" label="Inbound address" method="POST" v-bind="addressNote" />
    <TriggerSecretField :path="path" />

    <section v-if="isGithub" class="ct-steps" :aria-labelledby="`${uid}-gh`">
      <h4 :id="`${uid}-gh`" class="ct-steps-h"><Icon icon="lucide:webhook" aria-hidden="true" />Connect GitHub to this trigger</h4>
      <ol class="ct-list">
        <li>In the repository, open <strong>Settings</strong>, then <strong>Webhooks</strong>, then <strong>Add webhook</strong>.</li>
        <li>
          <span><strong>Payload URL</strong>: this address.</span>
          <InboundUrl :path="path" label="Payload URL" v-bind="addressNote" />
        </li>
        <li><strong>Content type</strong>: <code translate="no">application/json</code>. The default form type arrives empty here, so no filter would ever match.</li>
        <li><strong>Secret</strong>: the signing secret above.</li>
        <li>
          Under the events to send, choose the same event as <strong>Event type</strong>
          <template v-if="eventType"> (<code translate="no">{{ eventType }}</code>)</template>.
        </li>
      </ol>
    </section>
    <p v-else-if="!isJiraProvider" class="ct-help">
      Register this address with the provider and give it the signing secret. The event type is read from
      <code translate="no">X-GitHub-Event</code> or <code translate="no">X-Event-Type</code>.
    </p>
  </div>
</template>

<script setup>
import { computed, ref, useId, watch } from 'vue'
import { Icon } from '@iconify/vue'
import SchemaForm from '../SchemaForm.vue'
import InboundUrl from './InboundUrl.vue'
import TriggerSecretField from './TriggerSecretField.vue'
import JiraTriggerSettings from './JiraTriggerSettings.vue'
import { isJira } from '../automius'
import { useNodeEditor } from './nodeEditor'
import { WF_NODE_DEFS } from '@/config/wfNodeDefinitions'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const OTHER = '__other__'
const editor = useNodeEditor()
const uid = `ct-${useId()}`
const ro = computed(() => editor.readOnly.value)
const data = computed(() => editor.data.value)
const fields = computed(() => WF_NODE_DEFS['trigger.connector']?.fields || [])
const provider = computed(() => String(data.value.provider || '').trim().toLowerCase())
const eventType = computed(() => data.value.event_type || '')
const isGithub = computed(() => provider.value === 'github')
const isJiraProvider = computed(() => isJira(provider.value))


// Every event of this provider in the apps catalog, once per event type, in the catalog's order.
const events = computed(() => {
  if (!provider.value) return []
  const seen = new Set()
  const out = []
  for (const app of editor.catalog?.apps?.value || []) {
    for (const e of Array.isArray(app?.events) ? app.events : []) {
      if (!e?.event_type || String(e.provider || '').toLowerCase() !== provider.value || seen.has(e.event_type)) continue
      seen.add(e.event_type)
      out.push(e)
    }
  }
  return out
})
// The Jira trigger's own keys (backend plan §9), drawn by JiraTriggerSettings, never twice by the schema form.
const JIRA_KEYS = ['event_type', 'event_types', 'registration', 'projects', 'issue_types', 'labels', 'statuses', 'jql',
  'command_prefix', 'commands_only', 'resume_statuses']
// "Another event…": a value typed by hand, also a saved value the list does not have.
const typing = ref(false)
watch([events, eventType], () => {
  if (eventType.value && events.value.length && !events.value.some((e) => e.event_type === eventType.value)) typing.value = true
}, { immediate: true })
function pickEvent(value) {
  if (value === OTHER) { typing.value = true; return }
  typing.value = false
  editor.set('event_type', value)
}
const eventHelp = computed(() => (typing.value ? '' : events.value.find((e) => e.event_type === eventType.value)?.description || ''))

const path = computed(() => {
  const id = editor.node.value?.id
  return (editor.doc.meta.triggers || []).find((x) => x.node_id === id && x.kind === 'connector')?.connector_path || ''
})
const addressNote = computed(() => (ro.value ? { emptyText: 'Only the owner and editors of this workflow see this address.' } : {}))
</script>

<style scoped>
.ct { display: grid; gap: 14px; min-width: 0; }
.ct-in {
  width: 100%; min-height: 34px; padding: 7px 9px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background-color: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px;
}
.ct-mono { font-family: var(--vm-font-mono, ui-monospace, monospace); font-size: 12px; }
.ct-in + .ct-in { margin-top: 6px; }
.ct-in:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.ct-help { margin: 0; font-size: 12px; line-height: 1.5; color: var(--vm-ink-faint); }
.ct-help code, .ct-list code { font-family: var(--vm-font-mono, ui-monospace, monospace); color: var(--vm-ink-soft); }
.ct-steps { display: grid; gap: 8px; padding: 10px 12px; border: 1px solid var(--vm-line); border-radius: 8px; background: var(--vm-surface-soft); }
.ct-steps-h { display: flex; align-items: center; gap: 6px; margin: 0; font-size: 12.5px; font-weight: 600; color: var(--vm-ink); }
.ct-steps-h :deep(svg) { width: 14px; height: 14px; }
.ct-list { display: grid; gap: 8px; margin: 0; padding-left: 20px; font-size: 12.5px; line-height: 1.5; color: var(--vm-ink-soft); }
.ct-list li { display: list-item; }
.ct-list li > span { display: block; margin-bottom: 4px; }
</style>
