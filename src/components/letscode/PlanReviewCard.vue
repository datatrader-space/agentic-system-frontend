<template>
  <section class="prc" :class="`is-${status}`" role="group" :aria-labelledby="`${uid}-t`" data-test="plan-review-card"
           :data-status="status">
    <!-- What the plan's state is, said to a screen reader when it changes (sending, then what was recorded). -->
    <div class="prc-state" aria-live="polite" aria-atomic="true">
      <header class="prc-head">
        <Icon :icon="headIcon" class="prc-ic" :class="{ spin: status === 'sending' }" aria-hidden="true" />
        <h3 :id="`${uid}-t`" class="prc-title" data-test="plan-review-title">{{ title }}</h3>
      </header>
      <p v-if="detail" class="prc-detail" data-test="plan-review-detail">{{ detail }}</p>
    </div>
    <FileCard :path="planFile.path" :subtitle="subtitle" icon="plan" data-test="plan-file-card" @open="emit('open')" />
    <template v-if="status === 'waiting'">
      <fieldset class="prc-mode" :disabled="busy">
        <legend>{{ t('plan.modeLegend') }}</legend>
        <label class="prc-opt">
          <input v-model="mode" type="radio" value="manual" :name="`${uid}-m`" data-test="plan-mode-manual" />
          <span class="prc-opt-name">{{ t('plan.modeManual') }}</span>
          <span class="prc-opt-hint">{{ t('plan.modeManualHint') }}</span>
        </label>
        <label class="prc-opt">
          <input v-model="mode" type="radio" value="autonomous" :name="`${uid}-m`" data-test="plan-mode-autonomous" />
          <span class="prc-opt-name">{{ t('plan.modeAutonomous') }}</span>
          <span class="prc-opt-hint">{{ t('plan.modeAutonomousHint') }}</span>
        </label>
      </fieldset>
      <div v-if="!revising" class="prc-actions">
        <button type="button" class="prc-btn primary" :disabled="busy" data-test="plan-approve" @click="approve">
          <Icon icon="lucide:check" aria-hidden="true" />{{ t('plan.approve') }}
        </button>
        <button type="button" class="prc-btn" :disabled="busy" data-test="plan-revise" @click="startRevise">
          <Icon icon="lucide:pencil" aria-hidden="true" />{{ t('plan.revise') }}
        </button>
        <button type="button" class="prc-btn" :disabled="busy" data-test="plan-cancel" @click="emit('respond', { decision: 'cancel' })">
          <Icon icon="lucide:x" aria-hidden="true" />{{ t('plan.cancel') }}
        </button>
      </div>
      <div v-else class="prc-revise">
        <label :for="`${uid}-f`" class="prc-revise-label">{{ t('plan.reviseLabel') }}</label>
        <textarea :id="`${uid}-f`" ref="noteEl" v-model="note" class="prc-note" rows="3" :disabled="busy"
                  :name="`${uid}-note`" autocomplete="off"
                  :placeholder="t('plan.revisePlaceholder')" data-test="plan-note"
                  @keydown.enter.exact.prevent="sendChanges" @keydown.esc.prevent="revising = false" />
        <div class="prc-actions">
          <button type="button" class="prc-btn primary" :disabled="busy || !note.trim()" data-test="plan-send-changes"
                  @click="sendChanges">{{ t('plan.sendChanges') }}</button>
          <button type="button" class="prc-btn" data-test="plan-back" @click="revising = false">{{ t('plan.back') }}</button>
        </div>
      </div>
      <p v-if="busy" class="prc-busy" role="status">{{ t('plan.busy') }}</p>
    </template>
  </section>
</template>

<script setup>
// The plan the agent gave in plan mode (ADM-1481), as AADML Code's plan card: the plan file (opened beside the chat),
// then Approve with the mode to continue in, Ask for changes with a note, or Cancel. The buttons are the same answer
// as a typed one (the store's answerPlan); after an answer the card says what was chosen and its buttons are gone.
// What it shows comes from the plan's own record (planFile.state), never from this page's guess.
import { computed, nextTick, ref } from 'vue'
import { Icon } from '@iconify/vue'
import { FileCard } from '@aadml/chat-ui'
import { t } from './messages'

const props = defineProps({
  // The message's plan file: { path, plan_version_id, state? } (backend plan_mode.plan_message / with_plan_state).
  planFile: { type: Object, required: true },
  // 'waiting' | 'sending' | 'approved' | 'changes_requested' | 'cancelled' | 'closed' (utils/planAnswers).
  status: { type: String, default: 'waiting' },
  subtitle: { type: String, default: '' },
  // A turn runs: nothing can be answered until it ends.
  busy: { type: Boolean, default: false },
})
// `respond`: { decision: 'approve', mode } | { decision: 'change', note } | { decision: 'cancel' }. `open`: the plan file.
const emit = defineEmits(['respond', 'open'])

const uid = `prc-${Math.random().toString(36).slice(2, 8)}`
const mode = ref('manual')
const revising = ref(false)
const note = ref('')
const noteEl = ref(null)

function approve() {
  if (!props.busy) emit('respond', { decision: 'approve', mode: mode.value })
}
function startRevise() {
  revising.value = true
  nextTick(() => noteEl.value?.focus())
}
function sendChanges() {
  const text = note.value.trim()
  if (!props.busy && text) emit('respond', { decision: 'change', note: text })
}

const toolMode = computed(() => props.planFile?.state?.tool_mode || null)
const title = computed(() => ({
  waiting: t('plan.ready'),
  sending: t('plan.sending'),
  approved: t('plan.approved'),
  changes_requested: t('plan.changes'),
  cancelled: t('plan.cancelled'),
}[props.status] || t('plan.closed')))
const detail = computed(() => {
  if (props.status === 'waiting') return t('plan.readyHint')
  if (props.status === 'approved') {
    if (toolMode.value === 'autonomous') return t('plan.approvedAutonomous')
    return toolMode.value === 'manual' ? t('plan.approvedManual') : ''
  }
  if (props.status === 'changes_requested') return t('plan.changesHint')
  if (props.status === 'cancelled') return t('plan.cancelledHint')
  if (props.status === 'closed') return t('plan.closedHint')
  return ''
})
const headIcon = computed(() => ({
  waiting: 'lucide:clipboard-list',
  sending: 'lucide:loader-2',
  approved: 'lucide:circle-check',
  changes_requested: 'lucide:pencil',
  cancelled: 'lucide:circle-x',
}[props.status] || 'lucide:clipboard-list'))
</script>

<style scoped>
.prc {
  --prc-on-solid: white;
  display: flex; flex-direction: column; gap: 8px;
  margin: 4px 12px 6px 30px; padding: 10px 12px 12px; border-radius: 12px; font-size: 13.5px;
  border: 1px solid color-mix(in srgb, var(--vm-violet) 40%, var(--vm-line-2));
  background: color-mix(in srgb, var(--vm-violet) 6%, var(--vm-surface));
  color: var(--vm-ink);
}
.prc:not(.is-waiting) { border-color: var(--vm-line-2); background: var(--vm-surface-soft); }
.prc-state { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.prc-head { display: flex; align-items: center; gap: 8px; }
.prc-ic { width: 16px; height: 16px; flex: 0 0 auto; color: var(--vm-violet); }
.prc.is-approved .prc-ic { color: var(--vm-green-ink, var(--vm-green)); }
.prc.is-cancelled .prc-ic, .prc.is-closed .prc-ic, .prc.is-changes_requested .prc-ic { color: var(--vm-ink-soft); }
.prc-title { margin: 0; font: 700 13.5px var(--vm-font-sans); color: var(--vm-ink); overflow-wrap: anywhere; }
.prc-detail, .prc-busy { margin: 0; font-size: 12.5px; line-height: 1.45; color: var(--vm-ink-soft); }
.prc-mode { display: flex; flex-wrap: wrap; gap: 4px 16px; margin: 0; padding: 0; border: 0; min-width: 0; }
.prc-mode legend { width: 100%; margin-bottom: 4px; padding: 0; font-size: 12.5px; color: var(--vm-ink-soft); }
.prc-opt { display: inline-flex; align-items: center; gap: 6px; cursor: pointer; touch-action: manipulation; }
.prc-opt input { accent-color: var(--vm-violet); margin: 0; }
.prc-opt-name { font-weight: 600; }
.prc-opt-hint { color: var(--vm-ink-soft); font-size: 12.5px; }
.prc-mode:disabled .prc-opt { cursor: not-allowed; opacity: .6; }
.prc-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.prc-btn {
  display: inline-flex; align-items: center; gap: 6px; min-height: 32px; padding: 0 12px; border-radius: 8px;
  font: 600 12.5px var(--vm-font-sans); cursor: pointer; touch-action: manipulation;
  transition: background-color .15s, border-color .15s, color .15s;
  border: 1px solid var(--vm-line-2); background: var(--vm-surface); color: var(--vm-ink-soft);
}
.prc-btn :deep(svg) { width: 14px; height: 14px; }
.prc-btn:hover:not(:disabled) { background: var(--vm-surface-soft); color: var(--vm-ink); }
.prc-btn.primary { border-color: var(--vm-violet); background: var(--vm-violet); color: var(--prc-on-solid); }
.prc-btn.primary:hover:not(:disabled) { background: var(--vm-violet-d); border-color: var(--vm-violet-d); color: var(--prc-on-solid); }
.prc-btn:disabled { cursor: not-allowed; opacity: .55; }
.prc-btn:focus-visible, .prc-note:focus-visible, .prc-opt input:focus-visible { outline: 2px solid var(--vm-focus, var(--vm-violet)); outline-offset: 2px; }
.prc-revise { display: flex; flex-direction: column; gap: 6px; }
.prc-revise-label { font-size: 12.5px; font-weight: 600; color: var(--vm-ink); }
.prc-note {
  width: 100%; box-sizing: border-box; padding: 6px 8px; border-radius: 8px; resize: vertical;
  border: 1px solid var(--vm-line-2); background: var(--vm-surface); color: var(--vm-ink);
  font: 13px/1.45 var(--vm-font-sans);
}
.spin { animation: prc-spin 1s linear infinite; }
@keyframes prc-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .spin { animation: none; } .prc-btn { transition: none; } }
@media (max-width: 640px) {
  .prc { margin-left: 12px; }
  .prc-btn { min-height: 44px; }
  .prc-opt { min-height: 44px; }
  .prc-note { font-size: 16px; }
}
</style>
