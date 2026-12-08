<!--
  LcReportDialog: "Report a problem" and "Send feedback" from a Let's Code chat (ADM-1482, AADML Code's /bug and
  /feedback): the person's words, the fixed details the server reads from this chat (project, branch, chat, model, the
  error, the last tool steps as names with ok or failed, the time), and, only when "Include this conversation" is
  ticked, the conversation, which the server attaches from the person's own chat (never uploaded from this page).
  Everything that is sent is shown before Send; the conversation can be opened and read here first. One queue: the
  server files a PlatformIssue (`/api/lets-code/conversations/<id>/report/`). No native dialogs; it takes the editor's
  own light or dark (useIdeTheme), traps Tab and closes on Escape.
-->
<template>
  <Teleport to="body">
    <div v-if="open" class="rd-overlay" :data-theme="ideTheme" @pointerdown.self="close">
      <div
        ref="dialogEl" class="rd-dialog" role="dialog" aria-modal="true" :aria-labelledby="`${uid}-title`"
        :aria-describedby="`${uid}-lead`" data-test="lc-report" @keydown.esc.stop.prevent="close" @keydown.tab="trapTab"
      >
        <header class="rd-head">
          <div class="rd-head-t">
            <h2 :id="`${uid}-title`" class="rd-title">{{ kind === 'feedback' ? t('report.titleFeedback') : t('report.titleBug') }}</h2>
            <p :id="`${uid}-lead`" class="rd-lead">{{ t('report.lead') }}</p>
          </div>
          <button ref="closeEl" type="button" class="rd-ibtn" :aria-label="t('report.close')" data-test="lc-report-x" @click="close">
            <Icon icon="lucide:x" aria-hidden="true" />
          </button>
        </header>

        <div class="rd-body vm-scroll">
          <p v-if="sentNumber !== null" ref="doneEl" class="rd-done" role="status" tabindex="-1" data-test="lc-report-sent">
            <Icon icon="lucide:circle-check" aria-hidden="true" />
            {{ kind === 'feedback' ? t('report.sentFeedback', { n: sentNumber }) : t('report.sentBug', { n: sentNumber }) }}
          </p>
          <form v-else :id="`${uid}-form`" class="rd-form" novalidate @submit.prevent="send">
            <div class="rd-field">
              <label :for="`${uid}-what`" class="rd-label">{{ kind === 'feedback' ? t('report.whatFeedback') : t('report.whatBug') }}</label>
              <textarea
                :id="`${uid}-what`" ref="textEl" v-model="text" class="rd-input" name="description" rows="5" :maxlength="DESCRIPTION_MAX"
                required :disabled="busy" :aria-invalid="textError ? 'true' : 'false'" :aria-describedby="`${uid}-what-help`"
                :placeholder="kind === 'feedback' ? t('report.placeholderFeedback') : t('report.placeholderBug')"
                autocomplete="off" data-test="lc-report-text" @blur="checkText"
              />
              <p :id="`${uid}-what-help`" class="rd-help" :class="{ err: textError }">
                {{ textError || t('report.count', { n: text.length, max: DESCRIPTION_MAX }) }}
              </p>
            </div>

            <section class="rd-details" :aria-labelledby="`${uid}-details`" aria-live="polite">
              <h3 :id="`${uid}-details`" class="rd-sub">{{ t('report.details') }}</h3>
              <p v-if="loading" class="rd-help" aria-busy="true">{{ t('report.detailsLoading') }}</p>
              <div v-else-if="loadError" class="rd-err" role="alert">
                <span>{{ t('report.detailsFailed', { why: loadError }) }}</span>
                <button type="button" class="rd-btn sm" @click="load">{{ t('report.retry') }}</button>
              </div>
              <dl v-else-if="details" class="rd-dl" data-test="lc-report-details">
                <template v-for="row in detailRows" :key="row.label">
                  <dt>{{ row.label }}</dt>
                  <dd :class="{ mono: row.mono }" translate="no">{{ row.value }}</dd>
                </template>
                <dt>{{ t('report.d.steps') }}</dt>
                <dd>
                  <ul v-if="details.steps.length" class="rd-steps" data-test="lc-report-steps">
                    <li v-for="(s, i) in details.steps" :key="i" :class="s.ok ? 'ok' : 'bad'">
                      <Icon :icon="s.ok ? 'lucide:check' : 'lucide:x'" aria-hidden="true" />
                      <span translate="no">{{ s.ok ? t('report.step.ok', { tool: s.tool }) : t('report.step.failed', { tool: s.tool }) }}</span>
                    </li>
                  </ul>
                  <span v-else>{{ t('report.d.none') }}</span>
                </dd>
              </dl>
            </section>

            <label class="rd-check">
              <input v-model="includeChat" type="checkbox" :disabled="busy || !details || !details.messages" data-test="lc-report-include" />
              <span>
                {{ t('report.include') }}
                <span class="rd-help">{{ t('report.includeHelp', { n: details ? details.messages : 0 }) }}</span>
              </span>
            </label>
            <div v-if="includeChat" class="rd-chat">
              <button type="button" class="rd-link" :aria-expanded="showChat ? 'true' : 'false'" :aria-controls="`${uid}-chat`"
                      data-test="lc-report-preview" @click="toggleChat">
                <Icon :icon="showChat ? 'lucide:chevron-down' : 'lucide:chevron-right'" aria-hidden="true" />
                {{ showChat ? t('report.previewHide') : t('report.preview') }}
              </button>
              <div v-if="showChat" :id="`${uid}-chat`" class="rd-records vm-scroll" tabindex="0" :aria-label="t('report.preview')">
                <p v-if="chatLoading" class="rd-help" aria-busy="true">{{ t('report.previewLoading') }}</p>
                <p v-else-if="chatError" class="rd-err" role="alert">{{ chatError }}</p>
                <template v-else-if="transcript">
                  <p v-if="transcript.omitted" class="rd-help">{{ t('report.includeOmitted', { n: transcript.omitted }) }}</p>
                  <ol class="rd-rec-list" data-test="lc-report-records">
                    <li v-for="(r, i) in transcript.records" :key="i" class="rd-rec" :class="r.role">
                      <span class="rd-rec-who">{{ t(`report.r.${r.role}`) }}</span>
                      <span v-if="r.role === 'tool'" class="rd-rec-text mono" translate="no">{{ r.name }} · {{ r.status }}</span>
                      <span v-else class="rd-rec-text">{{ r.code ? `${r.code}: ` : '' }}{{ r.text }}</span>
                    </li>
                  </ol>
                </template>
              </div>
            </div>
            <p v-if="sendError" class="rd-err" role="alert" data-test="lc-report-error">{{ sendError }}</p>
          </form>
        </div>

        <footer class="rd-foot">
          <template v-if="sentNumber === null">
            <button type="button" class="rd-btn" data-test="lc-report-cancel" @click="close">{{ t('report.cancel') }}</button>
            <button type="submit" :form="`${uid}-form`" class="rd-btn primary" :disabled="busy || loading || !details"
                    data-test="lc-report-send">
              <Icon v-if="busy" icon="lucide:loader-2" class="spin" aria-hidden="true" />
              {{ busy ? t('report.sending') : t('report.send') }}
            </button>
          </template>
          <button v-else type="button" class="rd-btn primary" data-test="lc-report-done" @click="close">{{ t('report.close') }}</button>
        </footer>
      </div>
    </div>
  </Teleport>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { Icon } from '@iconify/vue'
import api from '@/services/api'
import { useIdeTheme } from '@/composables/useIdeTheme'
import { confirm } from '@/composables/useConfirm'
import { t } from './messages'

/** The server's limit on what a report says (code_api/reports.py DESCRIPTION_MAX). */
const DESCRIPTION_MAX = 5000

const props = defineProps({
  open: { type: Boolean, default: false },
  /** 'bug' | 'feedback' */
  kind: { type: String, default: 'bug' },
  /** What was typed after the command (`/bug the diff is empty`): the report's first words. */
  args: { type: String, default: '' },
  conversationId: { type: [String, Number], default: null },
  /** The error card it was opened from: { code, message, requestId }, or null. */
  error: { type: Object, default: null },
  /** The model the picker shows, or ''. */
  model: { type: String, default: '' },
  /** The chat's title, shown with its id. */
  title: { type: String, default: '' },
})
const emit = defineEmits(['update:open'])
const { theme: ideTheme } = useIdeTheme()
const uid = `lcr-${Math.random().toString(36).slice(2, 8)}`

const text = ref('')
const textError = ref('')
const includeChat = ref(false)
const showChat = ref(false)
const details = ref(null)
const loading = ref(false)
const loadError = ref('')
const transcript = ref(null)
const chatLoading = ref(false)
const chatError = ref('')
const busy = ref(false)
const sendError = ref('')
const sentNumber = ref(null)
const dialogEl = ref(null)
const textEl = ref(null)
const closeEl = ref(null)
const doneEl = ref(null)
let opener = null
let seq = 0

const url = () => `/lets-code/conversations/${props.conversationId}/report/`
function why(e) {
  const r = e && e.response
  if (!r) return ''
  const d = r.data || {}
  return String((typeof d.error === 'string' ? d.error : d.error?.message) || d.detail || r.statusText || r.status)
}

// The error this report is about: the card's, else the one the server found on the chat's last answer.
const shownError = computed(() => {
  const e = props.error
  if (e && (e.code || e.message)) return { code: e.code || '', message: e.message || '', requestId: e.requestId || '' }
  const d = details.value
  return d && (d.error_code || d.error_message) ? { code: d.error_code || '', message: d.error_message || '', requestId: d.request_id || '' } : null
})
const detailRows = computed(() => {
  const d = details.value
  if (!d) return []
  const none = t('report.d.none')
  const err = shownError.value
  const rows = [
    { label: t('report.d.project'), value: d.project },
    { label: t('report.d.branch'), value: `${d.branch || none} (${d.working_copy === 'shared' ? t('report.d.copy.shared') : t('report.d.copy.own')})`, mono: true },
    { label: t('report.d.chat'), value: props.title ? `${props.title} (${d.chat_id})` : String(d.chat_id) },
    { label: t('report.d.model'), value: props.model || d.model_id || none, mono: true },
    { label: t('report.d.error'), value: err ? [err.code, err.message].filter(Boolean).join(': ') : none },
  ]
  if (err && err.requestId) rows.push({ label: t('report.d.request'), value: err.requestId, mono: true })
  rows.push({ label: t('report.d.time'), value: t('report.d.timeNow') })
  return rows
})

async function load() {
  const mine = ++seq
  loading.value = true
  loadError.value = ''
  try {
    const { data } = await api.get(url())
    if (mine === seq) details.value = data.details
  } catch (e) {
    if (mine === seq) loadError.value = why(e) || t('report.offline')
  } finally {
    if (mine === seq) loading.value = false
  }
}
async function toggleChat() {
  showChat.value = !showChat.value
  if (!showChat.value || transcript.value || chatLoading.value) return
  chatLoading.value = true
  chatError.value = ''
  try {
    const { data } = await api.get(url(), { params: { conversation: 1 } })
    transcript.value = data.transcript
  } catch (e) {
    chatError.value = t('report.detailsFailed', { why: why(e) || t('report.offline') })
  } finally {
    chatLoading.value = false
  }
}

watch(() => props.open, async (now) => {
  if (!now) return
  opener = document.activeElement
  text.value = props.args || ''
  textError.value = ''
  includeChat.value = false
  showChat.value = false
  details.value = null
  transcript.value = null
  chatError.value = ''
  sendError.value = ''
  sentNumber.value = null
  busy.value = false
  load()
  document.documentElement.style.overflow = 'hidden'
  await nextTick()
  textEl.value?.focus()
}, { immediate: true })

function checkText() {
  textError.value = text.value.trim() ? '' : (props.kind === 'feedback' ? t('report.needWordsFeedback') : t('report.needWords'))
  return !textError.value
}

async function send() {
  if (busy.value || !details.value) return
  if (!checkText()) { textEl.value?.focus(); return }
  busy.value = true
  sendError.value = ''
  const body = { description: text.value.trim(), kind: props.kind === 'feedback' ? 'feedback' : 'bug',
                 include_conversation: !!includeChat.value }
  const e = props.error
  if (e && (e.code || e.message)) {
    body.error = { ...(e.code ? { code: String(e.code).slice(0, 80) } : {}),
                   ...(e.message ? { message: String(e.message).slice(0, 2000) } : {}),
                   ...(e.requestId ? { request_id: String(e.requestId) } : {}) }
  }
  if (props.model) body.model = String(props.model).slice(0, 200)
  try {
    const { data } = await api.post(url(), body)
    sentNumber.value = data.reference          // the report's random reference, e.g. RPT-7KQ2M9XD (ADM-1452)
    await nextTick()
    doneEl.value?.focus()
  } catch (err) {
    sendError.value = err && err.response ? t('report.failed', { why: why(err) }) : t('report.offline')
  } finally {
    busy.value = false
  }
}

// Words typed and not sent are asked about before they are thrown away (a custom confirm, never a native one).
async function close() {
  if (busy.value) return
  const typed = text.value.trim()
  if (sentNumber.value === null && typed && typed !== String(props.args || '').trim()) {
    const discard = await confirm({ title: t('report.discardTitle'), message: t('report.discardMessage'),
                                    confirmText: t('report.discard'), danger: true })
    if (!discard) return
  }
  document.documentElement.style.overflow = ''
  emit('update:open', false)
  const back = opener
  opener = null
  nextTick(() => { if (back && typeof back.focus === 'function' && document.contains(back)) back.focus() })
}
function trapTab(e) {
  const items = [...(dialogEl.value?.querySelectorAll('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), [tabindex="0"]') || [])]
    .filter((el) => el.offsetParent !== null)
  if (!items.length) return
  const first = items[0]
  const last = items[items.length - 1]
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
}
onBeforeUnmount(() => { if (props.open) document.documentElement.style.overflow = '' })
</script>

<style scoped>
.rd-overlay { position: fixed; inset: 0; z-index: 60; display: grid; place-items: center; padding: 24px; background: color-mix(in srgb, #000 55%, transparent); backdrop-filter: blur(2px); overscroll-behavior: contain; }
.rd-dialog { --rd-on: #fff; width: min(620px, 100%); max-height: min(820px, calc(100vh - 48px)); display: flex; flex-direction: column; border: 1px solid var(--vm-line-2); border-radius: 16px; background: var(--vm-surface); color: var(--vm-ink); box-shadow: 0 30px 80px rgba(0, 0, 0, .35); overflow: hidden; font-family: var(--vm-font-sans); }
.rd-head { display: flex; align-items: flex-start; gap: 12px; padding: 18px 20px 14px; border-bottom: 1px solid var(--vm-line); }
.rd-head-t { flex: 1; min-width: 0; }
.rd-title { margin: 0; font: 800 18px/1.25 var(--vm-font-display); text-wrap: balance; }
.rd-lead { margin: 6px 0 0; max-width: 64ch; font-size: 13px; line-height: 1.5; color: var(--vm-ink-soft); }
.rd-body { flex: 1; min-height: 0; overflow-y: auto; padding: 14px 20px 16px; overscroll-behavior: contain; }
.rd-form { display: grid; gap: 14px; }
.rd-field { display: grid; gap: 6px; }
.rd-label { font-size: 13.5px; font-weight: 600; }
.rd-input { width: 100%; min-height: 110px; padding: 8px 11px; border: 1px solid var(--vm-line-2); border-radius: 8px; background: var(--vm-surface); color: var(--vm-ink); font: 14px/1.5 var(--vm-font-sans); resize: vertical; transition: border-color .15s, box-shadow .15s; }
.rd-input::placeholder { color: var(--vm-ink-faint); opacity: .8; }
.rd-input:focus { outline: none; border-color: var(--vm-focus); box-shadow: 0 0 0 3px color-mix(in srgb, var(--vm-focus) 18%, transparent); }
.rd-input[aria-invalid="true"] { border-color: var(--vm-danger); }
.rd-help { margin: 0; font-size: 12.5px; line-height: 1.45; color: var(--vm-ink-faint); font-weight: 400; }
.rd-help.err { color: var(--vm-red-ink); }
.rd-sub { margin: 0 0 6px; font-size: 13px; font-weight: 700; }
.rd-details { padding: 10px 12px; border: 1px solid var(--vm-line-2); border-radius: 10px; background: var(--vm-surface-soft); }
.rd-dl { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 4px 14px; margin: 0; font-size: 12.5px; line-height: 1.5; }
.rd-dl dt { color: var(--vm-ink-soft); }
.rd-dl dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }
.mono { font-family: var(--vm-font-mono); }
.rd-steps { display: flex; flex-wrap: wrap; gap: 4px 6px; margin: 0; padding: 0; list-style: none; }
.rd-steps li { display: inline-flex; align-items: center; gap: 4px; padding: 1px 7px; border-radius: 999px; border: 1px solid var(--vm-line-2); font: 12px var(--vm-font-mono); }
.rd-steps li.ok :deep(svg) { color: var(--vm-green-ink); }
.rd-steps li.bad { border-color: color-mix(in srgb, var(--vm-danger) 40%, transparent); }
.rd-steps li.bad :deep(svg) { color: var(--vm-red-ink); }
.rd-steps :deep(svg) { width: 12px; height: 12px; }
.rd-check { display: flex; align-items: flex-start; gap: 8px; font-size: 13.5px; line-height: 1.45; cursor: pointer; }
.rd-check input { flex: 0 0 auto; width: 18px; height: 18px; margin: 1px 0 0; accent-color: var(--vm-violet); }
.rd-chat { display: grid; gap: 6px; margin-top: -6px; padding-left: 26px; }
.rd-link { display: inline-flex; align-items: center; gap: 4px; width: fit-content; min-height: 30px; padding: 0 4px; border: none; background: none; color: var(--vm-link, var(--vm-violet)); font: 600 13px var(--vm-font-sans); cursor: pointer; border-radius: 6px; }
.rd-link:hover { text-decoration: underline; }
.rd-link :deep(svg) { width: 14px; height: 14px; }
.rd-records { max-height: 260px; overflow-y: auto; padding: 8px 10px; border: 1px solid var(--vm-line-2); border-radius: 8px; background: var(--vm-surface-soft); overscroll-behavior: contain; }
.rd-rec-list { display: grid; gap: 6px; margin: 0; padding: 0; list-style: none; }
.rd-rec { display: grid; grid-template-columns: 92px minmax(0, 1fr); gap: 8px; font-size: 12.5px; line-height: 1.45; }
.rd-rec-who { color: var(--vm-ink-soft); font-weight: 600; }
.rd-rec-text { white-space: pre-wrap; overflow-wrap: anywhere; }
.rd-rec.error .rd-rec-text { color: var(--vm-red-ink); }
.rd-err { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin: 0; padding: 9px 12px; border-radius: 8px; background: color-mix(in srgb, var(--vm-danger) 8%, transparent); color: var(--vm-red-ink); font-size: 13px; line-height: 1.45; }
.rd-done { display: flex; align-items: flex-start; gap: 8px; margin: 8px 0; font-size: 14px; line-height: 1.5; outline: none; }
.rd-done :deep(svg) { flex: 0 0 auto; width: 18px; height: 18px; margin-top: 2px; color: var(--vm-green-ink); }
.rd-foot { display: flex; align-items: center; justify-content: flex-end; gap: 8px; padding: 12px 20px; border-top: 1px solid var(--vm-line); background: var(--vm-surface-soft); }
.rd-btn { display: inline-flex; align-items: center; justify-content: center; gap: 7px; min-height: 38px; padding: 0 15px; border: 1px solid var(--vm-line-2); border-radius: 8px; background: var(--vm-surface); color: var(--vm-ink); font: 600 13px var(--vm-font-sans); cursor: pointer; transition: border-color .15s, background-color .15s; touch-action: manipulation; white-space: nowrap; }
.rd-btn:hover:not(:disabled) { border-color: var(--vm-violet); background: var(--vm-violet-soft); }
.rd-btn.sm { min-height: 30px; padding: 0 10px; font-size: 12.5px; }
.rd-btn.primary { background: var(--vm-violet); border-color: var(--vm-violet); color: var(--rd-on); }
.rd-btn.primary:hover:not(:disabled) { background: var(--vm-violet-d); border-color: var(--vm-violet-d); }
.rd-btn:disabled { opacity: .55; cursor: not-allowed; }
.rd-btn :deep(svg) { width: 15px; height: 15px; }
.rd-ibtn { display: grid; place-items: center; width: 36px; height: 36px; flex: 0 0 auto; border: none; border-radius: 8px; background: transparent; color: var(--vm-ink-soft); cursor: pointer; touch-action: manipulation; }
.rd-ibtn:hover { background: var(--vm-surface-soft); color: var(--vm-ink); }
.rd-ibtn :deep(svg) { width: 17px; height: 17px; }
.rd-btn:focus-visible, .rd-ibtn:focus-visible, .rd-link:focus-visible, .rd-records:focus-visible, .rd-check input:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
.spin { animation: rd-spin 1s linear infinite; }
@keyframes rd-spin { to { transform: rotate(360deg); } }
@media (max-width: 640px) {
  .rd-overlay { padding: 0; }
  .rd-dialog { width: 100%; max-height: none; height: 100%; border-radius: 0; border: none; }
  .rd-input { font-size: 16px; }
  .rd-btn, .rd-ibtn { min-height: 44px; }
  .rd-ibtn { width: 44px; height: 44px; }
  .rd-foot .rd-btn { flex: 1 1 auto; }
  .rd-rec { grid-template-columns: 1fr; gap: 0; }
}
@media (prefers-reduced-motion: reduce) { .spin { animation: none; } .rd-input, .rd-btn { transition: none; } }
</style>
