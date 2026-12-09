<!--
  A Webhook or Connector trigger's signing secret (ADM-1399). Every request to the trigger's address must carry
  `X-Signature: sha256=<hex HMAC-SHA256 of the raw body>` made with this secret, or it is refused. Only the workflow's
  owner sees it: Show reveals it (audited), Copy puts it on the clipboard, Rotate makes a new one and the old one stops
  working at once. The value is held only while it is shown, and dropped when the window closes.
-->
<template>
  <div class="ts">
    <span class="ts-label" :id="`${uid}-label`">Signing secret</span>

    <p v-if="!saved" class="ts-empty">Save the workflow to get the signing secret.</p>
    <p v-else-if="!isOwner" class="ts-empty">Only the workflow's owner can see the signing secret.</p>

    <template v-else>
      <div class="ts-row">
        <code class="ts-value" translate="no" :aria-labelledby="`${uid}-label`" :class="{ 'ts-value--hidden': !secret }">
          {{ secret || '••••••••••••••••••••••••' }}
        </code>
        <button v-if="!secret" type="button" class="ts-btn" :disabled="busy" @click="reveal">
          <Icon icon="lucide:eye" aria-hidden="true" /><span>{{ busy ? 'Showing…' : 'Show' }}</span>
        </button>
        <template v-else>
          <button type="button" class="ts-btn" aria-label="Copy the signing secret" @click="copy">
            <Icon :icon="copied ? 'lucide:check' : 'lucide:copy'" aria-hidden="true" /><span>{{ copied ? 'Copied' : 'Copy' }}</span>
          </button>
          <button type="button" class="ts-btn" aria-label="Hide the signing secret" @click="hide">
            <Icon icon="lucide:eye-off" aria-hidden="true" /><span>Hide</span>
          </button>
        </template>
        <button type="button" class="ts-btn ts-btn--danger" :disabled="busy" @click="rotate">
          <Icon icon="lucide:rotate-cw" aria-hidden="true" /><span>Rotate</span>
        </button>
      </div>
      <p class="ts-status" role="status">{{ status }}</p>
      <p v-if="error" class="ts-err" role="alert">{{ error }}</p>
      <details class="ts-how">
        <summary>How to sign a request</summary>
        <p>
          Send the header <code translate="no">X-Signature: sha256=&lt;hex&gt;</code>, where the hex is the HMAC-SHA256
          of the exact request body, keyed with this secret. A request without it, or with a wrong one, is refused.
        </p>
        <pre class="ts-code" translate="no">BODY='{"hello":"world"}'
SIG=$(printf '%s' "$BODY" | openssl dgst -sha256 -hmac "$SECRET" | sed 's/^.* //')
curl -X POST "{{ address || '<the address above>' }}" \
  -H "Content-Type: application/json" -H "X-Signature: sha256=$SIG" -d "$BODY"</pre>
      </details>
    </template>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, useId } from 'vue'
import { Icon } from '@iconify/vue'
import api from '@/services/api'
import { confirm } from '@/composables/useConfirm'
import { useNodeEditor } from './nodeEditor'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const props = defineProps({
  // The trigger's stored address path (empty before the first save), the same one the address field shows.
  path: { type: String, default: '' },
})

const editor = useNodeEditor()
const uid = `ts-${useId()}`
const secret = ref('')
const busy = ref(false)
const error = ref('')
const status = ref('')
const copied = ref(false)

const saved = computed(() => !!props.path)
const isOwner = computed(() => editor.doc.meta.myRole === 'owner')
const workflowId = computed(() => editor.doc.meta.id)

const nodeId = computed(() => editor.node.value?.id)
const address = computed(() => {
  const p = props.path || ''
  if (!p || /^https?:\/\//i.test(p)) return p
  return typeof window !== 'undefined' ? `${window.location.origin}${p.startsWith('/') ? '' : '/'}${p}` : p
})

function said(e, fallback) {
  const body = e?.response?.data
  return (body && (body.error || body.detail)) || fallback
}

async function reveal() {
  busy.value = true
  error.value = ''
  try {
    const { data } = await api.getWorkflowTriggerSecret(workflowId.value, nodeId.value)
    secret.value = data.secret || ''
    status.value = 'Shown. Keep it private: anyone with it can start this workflow.'
  } catch (e) {
    error.value = said(e, 'The secret could not be shown. Try again.')
  } finally {
    busy.value = false
  }
}

function hide() {
  secret.value = ''
  copied.value = false
  status.value = ''
}

let copiedTimer = null
async function copy() {
  error.value = ''
  try {
    await navigator.clipboard.writeText(secret.value)
    copied.value = true
    status.value = 'The secret is on your clipboard.'
    clearTimeout(copiedTimer)
    copiedTimer = setTimeout(() => { copied.value = false }, 2000)
  } catch {
    error.value = 'The secret could not be copied. Select it and copy it yourself.'
  }
}

async function rotate() {
  const ok = await confirm({
    title: 'Rotate the signing secret?',
    message: 'A new secret is made now. Requests signed with the old one are refused from now on, so update every sender.',
    confirmText: 'Rotate', danger: true,
  })
  if (!ok) return
  busy.value = true
  error.value = ''
  try {
    const { data } = await api.rotateWorkflowTriggerSecret(workflowId.value, nodeId.value)
    secret.value = data.secret || ''
    status.value = 'Rotated. The old secret no longer works.'
  } catch (e) {
    error.value = said(e, 'The secret could not be rotated. Try again.')
  } finally {
    busy.value = false
  }
}

onBeforeUnmount(() => { clearTimeout(copiedTimer); secret.value = '' })
</script>

<style scoped>
.ts { display: grid; gap: 5px; min-width: 0; }
.ts-label { font-size: 12px; font-weight: 600; color: var(--vm-ink-soft); }
.ts-row { display: flex; gap: 6px; align-items: stretch; min-width: 0; flex-wrap: wrap; }
.ts-value {
  flex: 1 1 220px; min-width: 0; padding: 7px 9px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background: var(--vm-surface-soft); font-family: var(--vm-font-mono, ui-monospace, monospace); font-size: 12px;
  color: var(--vm-ink); overflow-wrap: anywhere;
}
.ts-value--hidden { color: var(--vm-ink-faint); letter-spacing: 1px; }
.ts-btn {
  display: inline-flex; align-items: center; gap: 6px; flex-shrink: 0; min-height: 34px; padding: 6px 10px;
  border: 1px solid var(--vm-line-2); border-radius: 6px; background: var(--vm-surface); color: var(--vm-ink-soft);
  font: inherit; font-size: 12px; cursor: pointer;
}
.ts-btn:hover:not(:disabled) { background: var(--vm-surface-soft); color: var(--vm-ink); }
.ts-btn--danger:hover:not(:disabled) { background: var(--vm-red-soft); color: var(--vm-red-ink); }
.ts-btn:disabled { opacity: 0.6; cursor: default; }
.ts-btn:focus-visible, .ts-how summary:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.ts-btn :deep(svg) { width: 14px; height: 14px; }
.ts-status { margin: 0; font-size: 12px; color: var(--vm-green-ink); }
.ts-err { margin: 0; padding: 6px 9px; border-radius: 6px; background: var(--vm-red-soft); color: var(--vm-red-ink); font-size: 12px; }
.ts-empty { margin: 0; font-size: 12px; color: var(--vm-ink-faint); }
.ts-how { font-size: 12px; color: var(--vm-ink-soft); }
.ts-how summary { cursor: pointer; width: fit-content; color: var(--vm-link); }
.ts-how p { margin: 6px 0; }
.ts-how code, .ts-code { font-family: var(--vm-font-mono, ui-monospace, monospace); }
.ts-code {
  margin: 0; padding: 8px 10px; border-radius: 6px; background: var(--vm-surface-soft); border: 1px solid var(--vm-line);
  font-size: 11.5px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; color: var(--vm-ink);
}
@media (pointer: coarse) { .ts-btn { min-height: 44px; } }
</style>
