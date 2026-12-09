<!--
  A Webhook response step's settings (ADM-1413 plan §5.6, data §9.1):
    { status: 200, body: "", content_type: "application/json", headers: [{ name, value }] }
  The answer the Webhook trigger's caller gets, when that trigger is set to respond "From a Webhook response step".
  A header the server refuses (Set-Cookie, the hop-by-hop headers, Proxy-*, Host, Content-Length) is warned about under
  its row; the server drops it. The body is at most 1 MB.
-->
<template>
  <div class="wr">
    <p v-if="!respondsHere" class="wr-warn" role="note">
      <Icon icon="lucide:triangle-alert" aria-hidden="true" />
      <span>{{ triggerNote }}</span>
    </p>
    <FieldShell :id="`${uid}-status`" title="Status" required help="The HTTP status code, 100 to 599." :errors="errorsAt('data.status')">
      <NumberField :id="`${uid}-status`" label="Status" :model-value="data.status ?? 200" :min="100" :max="599" integer :optional="false" placeholder="200"
        :describedby="`${uid}-status-help`" @update:model-value="(v) => editor.set('status', v)" />
    </FieldShell>
    <FieldShell :id="`${uid}-ct`" title="Content type" :errors="errorsAt('data.content_type')">
      <input :id="`${uid}-ct`" class="wr-in wr-mono" type="text" :list="`${uid}-cts`" :value="data.content_type ?? 'application/json'" :disabled="ro"
        name="content_type" autocomplete="off" spellcheck="false" @input="editor.set('content_type', $event.target.value)">
      <datalist :id="`${uid}-cts`"><option v-for="c in CONTENT_TYPES" :key="c" :value="c" /></datalist>
    </FieldShell>
    <FieldShell :id="`${uid}-body`" title="Body" :help="bodyHelp" :errors="bodyErrors">
      <WfVarField :id="`${uid}-body`" label="Body" multiline mono :rows="5" placeholder='{ "ok": true, "id": "{{nodes.<id>.output.id}}" }'
        :disabled="ro" :describedby="`${uid}-body-help`" v-bind="editor.bindText('body')" />
    </FieldShell>
    <FieldShell :id="`${uid}-headers`" title="Headers" group :errors="errorsAt('data.headers')">
      <div v-for="(h, i) in headers" :key="i" class="wr-hrow">
        <div class="wr-row">
          <input class="wr-in wr-mono wr-name" type="text" :value="h.name" :disabled="ro" placeholder="X-Request-Id" autocomplete="off" spellcheck="false"
            :aria-label="`Header ${i + 1} name`" :aria-describedby="headerDenied(h.name) ? `${uid}-h${i}-warn` : undefined"
            @input="setHeader(i, { name: $event.target.value })">
          <WfVarField :id="`${uid}-hv${i}`" class="wr-val" :label="`Header ${i + 1} value`" placeholder="value" :disabled="ro"
            :model-value="h.value" @update:model-value="(v) => setHeader(i, { value: v })" />
          <button type="button" class="wr-icon" :disabled="ro" :aria-label="`Remove header ${i + 1}`" @click="writeHeaders(headers.filter((_, j) => j !== i))">
            <Icon icon="lucide:x" aria-hidden="true" />
          </button>
        </div>
        <p v-if="headerDenied(h.name)" :id="`${uid}-h${i}-warn`" class="wr-hwarn" role="alert">
          <Icon icon="lucide:triangle-alert" aria-hidden="true" />{{ h.name }} cannot be set by a workflow: the server drops it.
        </p>
      </div>
      <button type="button" class="wr-add" :disabled="ro" @click="writeHeaders([...headers, { name: '', value: '' }])"><Icon icon="lucide:plus" aria-hidden="true" />Add header</button>
    </FieldShell>
    <p class="wr-help">A run sends at most one response; a second Webhook response step fails.</p>
  </div>
</template>

<script setup>
import { computed, useId } from 'vue'
import { Icon } from '@iconify/vue'
import WfVarField from '../WfVarField.vue'
import NumberField from './NumberField.vue'
import FieldShell from './FieldShell.vue'
import { useNodeEditor } from './nodeEditor'
import { WEBHOOK_BODY_LIMIT, headerDenied } from './flowSteps'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const CONTENT_TYPES = ['application/json', 'text/plain', 'text/html', 'application/xml']
const editor = useNodeEditor()
const uid = `wr-${useId()}`
const ro = computed(() => editor.readOnly.value)
const data = computed(() => editor.data.value)
const errorsAt = (path) => (editor.issuesAt?.(path) || []).map((i) => i.message)
const headers = computed(() => (Array.isArray(data.value.headers) ? data.value.headers : []).map((h) => ({ name: h?.name ?? '', value: h?.value ?? '' })))
const writeHeaders = (next) => editor.set('headers', next)
function setHeader(i, values) { writeHeaders(headers.value.map((h, j) => (j === i ? { ...h, ...values } : h))) }

const bodyBytes = computed(() => new TextEncoder().encode(String(data.value.body ?? '')).length)
const bodyHelp = 'Text or JSON. Values from earlier steps are filled in when the step runs. At most 1 MB.'
const bodyErrors = computed(() => {
  const out = errorsAt('data.body')
  if (bodyBytes.value > WEBHOOK_BODY_LIMIT) out.push(`The body is ${new Intl.NumberFormat().format(bodyBytes.value)} bytes; at most 1 MB (1,048,576 bytes) is sent.`)
  return out
})

// The Webhook trigger upstream must wait for this step, or the caller already had its 202.
const webhookTriggers = computed(() => (editor.doc.nodes.value || []).filter((n) => n.type === 'trigger.webhook'))
const respondsHere = computed(() => webhookTriggers.value.some((n) => n.data?.respond === 'webhook_response'))
const triggerNote = computed(() => (webhookTriggers.value.length
  ? 'The Webhook trigger answers at once. Set its Respond to "From a Webhook response step" for the caller to get this answer.'
  : 'This workflow has no Webhook trigger, so there is no caller to answer.'))
</script>

<style scoped>
.wr { display: grid; gap: 14px; min-width: 0; }
.wr-hrow { display: grid; gap: 4px; }
.wr-row { display: flex; gap: 6px; align-items: flex-start; min-width: 0; }
.wr-name { flex: 0 0 36%; }
.wr-val { flex: 1; min-width: 0; }
.wr-in {
  width: 100%; min-height: 34px; padding: 7px 9px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background-color: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px;
}
.wr-mono { font-family: var(--vm-font-mono, ui-monospace, monospace); font-size: 12px; }
.wr-in:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.wr-warn, .wr-hwarn { display: flex; gap: 6px; align-items: flex-start; margin: 0; font-size: 12px; line-height: 1.45; color: var(--vm-amber-ink); }
.wr-warn { padding: 7px 9px; border-radius: 6px; background: var(--vm-amber-soft); }
.wr-warn :deep(svg), .wr-hwarn :deep(svg) { width: 14px; height: 14px; flex-shrink: 0; margin-top: 2px; }
.wr-help { margin: 0; font-size: 12px; line-height: 1.5; color: var(--vm-ink-faint); }
.wr-icon {
  display: grid; place-items: center; flex-shrink: 0; width: 34px; height: 34px; border: 1px solid transparent; border-radius: 6px;
  background: none; color: var(--vm-ink-faint); cursor: pointer;
}
.wr-icon:hover:not(:disabled) { color: var(--vm-red-ink); background: var(--vm-red-soft); }
.wr-icon:focus-visible, .wr-add:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.wr-icon :deep(svg), .wr-add :deep(svg) { width: 14px; height: 14px; }
.wr-add {
  justify-self: start; display: inline-flex; align-items: center; gap: 6px; min-height: 32px; padding: 5px 10px;
  border: 1px dashed var(--vm-line-2); border-radius: 6px; background: none; color: var(--vm-link); font: inherit; font-size: 12px; cursor: pointer;
}
.wr-add:hover:not(:disabled) { background: var(--vm-primary-soft); border-color: var(--vm-primary-line); }
@media (pointer: coarse) { .wr-icon, .wr-add { min-width: 44px; min-height: 44px; } }
</style>
