<!--
  The Remote Control page's own commands (ADM-1433), run on aadml.com, never sent to the PC:
    /bug, /feedback  a report to the AADML team (the same queue as AADML Code's "Report a problem"): what went wrong,
                     required; "Include this conversation" off by default, and then only what this page shows;
    /export          "Share a link to this session": a read-only copy of the messages shown here, stored on aadml.com
                     only when the person confirms; the link with Copy, and Delete link (the same revoke as every share).
-->
<template>
  <AppDialog :open="open" :title="title" :description="description" size="md" :initial-focus="focusTarget" @update:open="close">
    <!-- /bug and /feedback -->
    <template v-if="isReport">
      <p v-if="sentNumber !== null" ref="doneEl" class="rcd-done" role="status" tabindex="-1" data-test="report-sent">
        <CircleCheck :size="18" aria-hidden="true" />
        {{ kind === 'feedback' ? `Feedback ${sentNumber} sent. Thank you.` : `Report ${sentNumber} sent. The AADML team will look at it.` }}
      </p>
      <form v-else :id="formId" class="rcd-form" novalidate data-test="report-form" @submit.prevent="sendReport">
        <div class="rcd-field">
          <label :for="`${formId}-what`">{{ kind === 'feedback' ? 'What would you like to tell the AADML team?' : 'What went wrong?' }}</label>
          <textarea :id="`${formId}-what`" ref="textEl" v-model="text" rows="5" :maxlength="DESCRIPTION_MAX" required
                    :aria-invalid="textError ? 'true' : 'false'" :aria-describedby="`${formId}-what-help`"
                    :placeholder="kind === 'feedback' ? 'What you like, what is missing, or what would make AADML Code better.' : 'What you did, what you expected, and what happened instead.'"
                    :disabled="busy" data-test="report-description" @blur="checkText" />
          <p :id="`${formId}-what-help`" class="rcd-help" :class="{ 'rcd-err-text': textError }" data-test="report-description-help">
            {{ textError || 'Sent with your AADML Code version and PC type, read from its sign-in.' }}
          </p>
        </div>
        <label class="rcd-check">
          <input v-model="includeChat" type="checkbox" :disabled="busy || !transcriptCount" data-test="report-include" />
          <span>
            Include this conversation
            <span class="rcd-help">{{ transcriptCount
              ? `(the ${transcriptCount} messages and steps shown here, without tool inputs or outputs; secrets and paths are masked and only the AADML team sees it)`
              : '(there is none yet)' }}</span>
          </span>
        </label>
        <p v-if="error" class="rcd-err" role="alert" data-test="report-error">{{ error }}</p>
      </form>
    </template>

    <!-- /export -->
    <template v-else>
      <div v-if="share && !revoked" class="rcd-share" data-test="share-link">
        <p class="rcd-help">Anyone with this link can read the {{ share.message_count }} message{{ share.message_count === 1 ? '' : 's' }} it holds.{{ share.truncated ? ' The session was longer: the link holds its first part.' : '' }}</p>
        <div class="rcd-link-row">
          <label :for="`${formId}-link`" class="sr-only">Link to this session</label>
          <input :id="`${formId}-link`" ref="linkEl" class="rcd-link" :value="share.url" readonly spellcheck="false" translate="no"
                 data-test="share-url" @focus="$event.target.select()" />
          <button type="button" class="rcd-btn rcd-btn-primary" data-test="share-copy" @click="copyLink">
            <component :is="copied ? Check : Copy" :size="16" aria-hidden="true" />{{ copied ? 'Copied' : 'Copy' }}
          </button>
        </div>
        <p class="sr-only" role="status">{{ copied ? 'Link copied' : '' }}</p>
        <p class="rcd-help">Messages sent after now are not in it. Delete the link to stop it opening.</p>
        <p v-if="error" class="rcd-err" role="alert" data-test="share-error">{{ error }}</p>
      </div>
      <p v-else-if="revoked" ref="doneEl" class="rcd-done" role="status" tabindex="-1" data-test="share-revoked">
        <CircleCheck :size="18" aria-hidden="true" />The link was deleted. It no longer opens.
      </p>
      <div v-else class="rcd-share" data-test="share-confirm">
        <p class="rcd-lead">
          A read-only copy of the {{ shareCount }} message{{ shareCount === 1 ? '' : 's' }} shown here (your messages and the
          agent's answers, without its thinking or tool steps) is stored on aadml.com, and anyone with the link can read it.
        </p>
        <ul class="rcd-points">
          <li>Nothing is stored until you create the link. Remote Control keeps no copy of your chats otherwise.</li>
          <li>Secrets and your PC's paths are masked before it is stored.</li>
          <li>You can delete the link at any time.</li>
          <li v-if="partial" data-test="share-partial">Earlier messages not loaded on this page are left out. Scroll up to load them first.</li>
        </ul>
        <p v-if="!shareCount" class="rcd-help" data-test="share-empty">There is nothing to share yet.</p>
        <p v-if="error" class="rcd-err" role="alert" data-test="share-error">{{ error }}</p>
      </div>
    </template>

    <template #footer>
      <template v-if="isReport && sentNumber === null">
        <button type="button" class="rcd-btn" data-test="dialog-cancel" @click="close(false)">Cancel</button>
        <button type="submit" :form="formId" class="rcd-btn rcd-btn-primary" :disabled="busy" data-test="report-send">
          {{ busy ? 'Sending…' : 'Send' }}
        </button>
      </template>
      <template v-else-if="!isReport && !share && !revoked">
        <button type="button" class="rcd-btn" data-test="dialog-cancel" @click="close(false)">Cancel</button>
        <button type="button" class="rcd-btn rcd-btn-primary" :disabled="busy || !shareCount" data-test="share-create" @click="createShare">
          <Link2 :size="16" aria-hidden="true" />{{ busy ? 'Creating link…' : 'Create link' }}
        </button>
      </template>
      <template v-else-if="!isReport && share && !revoked">
        <button type="button" class="rcd-btn rcd-btn-danger" :disabled="busy" data-test="share-revoke" @click="revokeShare">
          {{ busy ? 'Deleting…' : 'Delete link' }}
        </button>
        <button type="button" class="rcd-btn rcd-btn-primary" data-test="dialog-done" @click="close(false)">Done</button>
      </template>
      <template v-else>
        <button type="button" class="rcd-btn rcd-btn-primary" data-test="dialog-done" @click="close(false)">Close</button>
      </template>
    </template>
  </AppDialog>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { Check, CircleCheck, Copy, Link2 } from 'lucide-vue-next'
import api from '@/services/api'
import AppDialog from '@/components/common/AppDialog.vue'
import { reportTranscript, requestErrorText, shareMessages } from './remoteCommands'

/** The server's limit on what a report says (code_api/reports.py DESCRIPTION_MAX). */
const DESCRIPTION_MAX = 5000

const props = defineProps({
  open: { type: Boolean, default: false },
  /** 'bug' | 'feedback' | 'export' */
  kind: { type: String, default: 'bug' },
  /** What was typed after the command (`/bug the diff is empty`): the report's first words. */
  args: { type: String, default: '' },
  deviceId: { type: String, required: true },
  sessionId: { type: String, required: true },
  /** The chat this page holds (chat-core state), or null. */
  chat: { type: Object, default: null },
  /** Older messages exist that this page has not loaded. */
  partial: { type: Boolean, default: false },
})
const emit = defineEmits(['update:open'])

const formId = `rcd-${Math.random().toString(36).slice(2, 8)}`
const isReport = computed(() => props.kind !== 'export')
const title = computed(() => (props.kind === 'export' ? 'Share a link to this session' : props.kind === 'feedback' ? 'Send feedback' : 'Report a problem'))
const description = computed(() => (props.kind === 'export' ? '' : 'Sent to the AADML team from aadml.com. Your PC is not asked.'))

const text = ref('')
const textError = ref('')
const includeChat = ref(false)
const busy = ref(false)
const error = ref('')
const sentNumber = ref(null)
const share = ref(null)
const revoked = ref(false)
const copied = ref(false)
const textEl = ref(null)
const linkEl = ref(null)
const doneEl = ref(null)
let copiedTimer = null

const transcriptCount = computed(() => (props.chat ? reportTranscript(props.chat).records.length : 0))
const shareCount = computed(() => shareMessages(props.chat).length)
// Where focus lands when it opens: the report's text box; for a link, the first control (Reka's default).
const focusTarget = () => (isReport.value ? textEl.value : null)

// A fresh form each time it opens; nothing is kept once it closes.
watch(() => [props.open, props.kind], ([now]) => {
  if (!now) return
  text.value = props.args || ''
  textError.value = ''
  includeChat.value = false
  busy.value = false
  error.value = ''
  sentNumber.value = null
  share.value = null
  revoked.value = false
  copied.value = false
}, { immediate: true })

function close(value = false) {
  if (!value) emit('update:open', false)
}

function checkText() {
  textError.value = text.value.trim() ? '' : (props.kind === 'feedback' ? 'Write what you would like to tell the team.' : 'Say what went wrong.')
  return !textError.value
}

async function focusDone() {
  await nextTick()
  doneEl.value?.focus()
}

async function sendReport() {
  if (busy.value) return
  if (!checkText()) {
    textEl.value?.focus()
    return
  }
  busy.value = true
  error.value = ''
  const body = { description: text.value.trim(), kind: props.kind === 'feedback' ? 'feedback' : 'bug', device_id: props.deviceId, session_id: props.sessionId }
  if (includeChat.value && props.chat) body.transcript = reportTranscript(props.chat)
  try {
    const { data } = await api.post('/code/remote/reports/', body)
    sentNumber.value = data.reference          // the report's random reference, e.g. RPT-7KQ2M9XD (ADM-1452)
    focusDone()
  } catch (e) {
    error.value = requestErrorText(e, 'The report was not sent.')
  } finally {
    busy.value = false
  }
}

async function createShare() {
  if (busy.value || !shareCount.value) return
  busy.value = true
  error.value = ''
  try {
    const { data } = await api.post('/code-sessions/share/', { device_id: props.deviceId, session_id: props.sessionId, messages: shareMessages(props.chat) })
    share.value = data
    await nextTick()
    linkEl.value?.focus()
  } catch (e) {
    error.value = requestErrorText(e, 'The link was not created.')
  } finally {
    busy.value = false
  }
}

async function revokeShare() {
  if (busy.value || !share.value) return
  busy.value = true
  error.value = ''
  try {
    await api.revokeShare(share.value.token)
    revoked.value = true
    focusDone()
  } catch (e) {
    error.value = requestErrorText(e, 'The link was not deleted.')
  } finally {
    busy.value = false
  }
}

async function copyLink() {
  if (!share.value) return
  try {
    await navigator.clipboard.writeText(share.value.url)
    copied.value = true
    clearTimeout(copiedTimer)
    copiedTimer = setTimeout(() => { copied.value = false }, 2000)
  } catch {
    // The browser refused the clipboard: the link is selected so it can be copied by hand.
    linkEl.value?.focus()
    linkEl.value?.select()
  }
}
onBeforeUnmount(() => clearTimeout(copiedTimer))
</script>

<style scoped>
.rcd-form, .rcd-share { display: grid; gap: 12px; }
.rcd-field { display: grid; gap: 6px; }
.rcd-field label { font-size: 13.5px; font-weight: 600; color: var(--vm-ink); }
.rcd-field textarea { min-height: 110px; padding: 8px 11px; border: 1px solid var(--vm-line-2); border-radius: var(--vm-r); background: var(--vm-surface);
  color: var(--vm-ink); font: 14px/1.5 var(--vm-font-sans); resize: vertical; }
.rcd-field textarea:focus-visible, .rcd-link:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; border-color: var(--vm-focus); }
.rcd-field textarea[aria-invalid="true"] { border-color: var(--vm-red-ink); }
.rcd-help { margin: 0; font-size: 12.5px; line-height: 1.45; color: var(--vm-ink-faint); font-weight: 400; }
.rcd-err-text { color: var(--vm-red-ink); }
.rcd-check { display: flex; align-items: flex-start; gap: 8px; font-size: 13.5px; line-height: 1.45; color: var(--vm-ink); cursor: pointer; }
.rcd-check input { flex: 0 0 auto; width: 18px; height: 18px; margin: 1px 0 0; accent-color: var(--vm-primary); }
.rcd-err { margin: 0; padding: 9px 12px; border-radius: var(--vm-r); background: var(--vm-red-soft); color: var(--vm-red-ink); font-size: 13.5px; line-height: 1.45; }
.rcd-done { display: flex; align-items: flex-start; gap: 8px; margin: 0; font-size: 14px; line-height: 1.5; color: var(--vm-ink); outline: none; }
.rcd-done svg { flex: 0 0 auto; margin-top: 2px; color: var(--vm-green-ink); }
.rcd-lead { margin: 0; font-size: 14px; line-height: 1.5; color: var(--vm-ink); }
.rcd-points { margin: 0; padding-left: 18px; display: grid; gap: 4px; font-size: 13.5px; line-height: 1.45; color: var(--vm-ink-soft); }
.rcd-link-row { display: flex; gap: 8px; min-width: 0; }
.rcd-link { flex: 1 1 auto; min-width: 0; min-height: 42px; padding: 8px 11px; border: 1px solid var(--vm-line-2); border-radius: var(--vm-r);
  background: var(--vm-surface-soft); color: var(--vm-ink); font: 13px/1.4 var(--vm-font-mono, ui-monospace, monospace); }
.rcd-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 40px; padding: 8px 14px; border: 1px solid var(--vm-line-2);
  border-radius: 9px; background: var(--vm-surface); color: var(--vm-ink); font: 600 13.5px/1 var(--vm-font-sans); cursor: pointer; }
.rcd-btn:hover:not(:disabled) { background: var(--vm-surface-soft); }
.rcd-btn:disabled { opacity: .6; cursor: not-allowed; }
.rcd-btn:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
.rcd-btn-primary { background: var(--vm-primary); border-color: var(--vm-primary); color: #fff; }
.rcd-btn-primary:hover:not(:disabled) { background: var(--vm-primary-d); }
.rcd-btn-danger { color: var(--vm-red-ink); margin-right: auto; }
.rcd-btn-danger:hover:not(:disabled) { background: var(--vm-red-soft); }
@media (max-width: 640px) {
  .rcd-field textarea { font-size: 16px; }
  .rcd-link-row { flex-direction: column; }
  .rcd-btn { min-height: 44px; flex: 1 1 auto; }
  .rcd-btn-danger { margin-right: 0; }
}
</style>
