<!--
  Workflow settings (ADM-1413 plan §10.1 and §10.2), in the step window's style: a panel docked right with its title,
  Help and Close, the settings, and Cancel / OK with "Show advanced settings".

    Process in order          one run at a time; the next run waits for the one before it
    Keep data confidential    a run stores no step inputs or outputs, only statuses and errors
    Keep failed runs to retry a failed run is parked as "needs attention" with Retry
    advanced: Concurrency limit (runs at the same time) and Spend limit (USD per run)

  The values are the workflow's own (`process_in_order`, `confidential`, `keep_failed_runs`, `max_concurrent_runs`,
  `spend_cap_usd`). OK sends only the changed ones (PATCH, useWorkflowDoc.updateSettings); Cancel drops them. They are
  not part of the draft, so they need no Save of the workflow. A viewer or runner sees them, disabled.
-->
<template>
  <AppSheet :open="open" title="Workflow settings" description="How every run of this workflow behaves." side="right" size="md" @update:open="(v) => !v && cancel()">
    <template #header-actions>
      <button type="button" class="wfs-icon" :aria-expanded="helpOpen ? 'true' : 'false'" :aria-controls="`${uid}-help`" aria-label="Help for the workflow settings" title="Help" @click="helpOpen = !helpOpen">
        <Icon icon="lucide:circle-help" aria-hidden="true" />
      </button>
    </template>
    <div class="wfs wf-tokens">
      <p v-if="helpOpen" :id="`${uid}-help`" class="wfs-help-box" role="note">
        These settings apply to every run, by hand, on a schedule or from a trigger. They take effect when you press OK;
        they do not change the steps, so the workflow needs no new publish.
      </p>
      <p v-if="readOnly" class="wfs-note"><Icon icon="lucide:eye" aria-hidden="true" />Your role on this workflow lets you see these settings, not change them.</p>
      <fieldset class="wfs-set" :disabled="readOnly || saving">
        <fieldset v-for="q in QUESTIONS" :key="q.key" class="wfs-q" :aria-describedby="`${uid}-${q.key}-help`">
          <legend class="wfs-label">{{ q.title }}</legend>
          <div class="wfs-radios">
            <label class="wfs-radio"><input type="radio" :name="`${uid}-${q.key}`" :checked="form[q.key] === true" @change="form[q.key] = true"> Yes</label>
            <label class="wfs-radio"><input type="radio" :name="`${uid}-${q.key}`" :checked="form[q.key] !== true" @change="form[q.key] = false"> No</label>
          </div>
          <p :id="`${uid}-${q.key}-help`" class="wfs-help">{{ q.help }}</p>
        </fieldset>

        <section v-if="advanced" class="wfs-adv" aria-label="Advanced settings">
          <div class="wfs-field">
            <label class="wfs-label" :for="`${uid}-conc`">Concurrency limit</label>
            <NumberField
              :id="`${uid}-conc`" label="Concurrency limit" :model-value="form.max_concurrent_runs" :min="1" :max="100" integer optional
              placeholder="No limit" :describedby="`${uid}-conc-help`" @update:model-value="(v) => (form.max_concurrent_runs = v)"
            />
            <p :id="`${uid}-conc-help`" class="wfs-help">{{ form.process_in_order ? 'Process in order runs one at a time, whatever this says.' : 'How many runs may go at the same time. Empty: no limit of its own.' }}</p>
          </div>
          <div class="wfs-field">
            <label class="wfs-label" :for="`${uid}-cap`">Spend limit (USD per run)</label>
            <NumberField
              :id="`${uid}-cap`" label="Spend limit" :model-value="form.spend_cap_usd" :min="0" min-exclusive optional
              placeholder="No limit" :describedby="`${uid}-cap-help`" @update:model-value="(v) => (form.spend_cap_usd = v)"
            />
            <p :id="`${uid}-cap-help`" class="wfs-help">A run that would spend more than this stops with the reason. Empty: your balance and budgets still apply.</p>
          </div>
        </section>
      </fieldset>
    </div>
    <template #footer>
      <label class="wfs-adv-sw">
        <input v-model="advanced" type="checkbox" role="switch"> Show advanced settings
      </label>
      <template v-if="readOnly">
        <button type="button" class="wfs-btn" @click="close">Close</button>
      </template>
      <template v-else>
        <button type="button" class="wfs-btn" :disabled="saving" @click="cancel">Cancel</button>
        <button type="button" class="wfs-btn wfs-btn--primary" :disabled="saving" @click="ok">{{ saving ? 'Saving…' : 'OK' }}</button>
      </template>
    </template>
  </AppSheet>
</template>

<script setup>
import { reactive, ref, useId, watch } from 'vue'
import { Icon } from '@iconify/vue'
import AppSheet from '@/components/common/AppSheet.vue'
import NumberField from './settings/NumberField.vue'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const props = defineProps({
  open: { type: Boolean, default: false },
  doc: { type: Object, required: true },
  readOnly: { type: Boolean, default: false },
})
const emit = defineEmits(['update:open'])

const SETTINGS_KEYS = ['process_in_order', 'confidential', 'keep_failed_runs', 'max_concurrent_runs', 'spend_cap_usd']
const QUESTIONS = [
  { key: 'process_in_order', title: 'Process in order', help: 'One run at a time: a run that starts while another is going waits for it, so runs finish in the order they started.' },
  { key: 'confidential', title: 'Keep data confidential', help: 'A run stores no step inputs or outputs, only each step\'s status and errors. Run history and the Output tab then show no values.' },
  { key: 'keep_failed_runs', title: 'Keep failed runs to retry', help: 'A run that fails is kept as "needs attention" with Retry, instead of ending as failed.' },
]
const uid = `wfs-${useId()}`
const helpOpen = ref(false)
const advanced = ref(false)
const saving = ref(false)
const form = reactive({})
function reset() {
  const s = props.doc.meta.settings || {}
  for (const k of SETTINGS_KEYS) form[k] = s[k] ?? (k.endsWith('_runs') || k.endsWith('_usd') ? null : false)
  advanced.value = s.max_concurrent_runs != null || s.spend_cap_usd != null
}
watch(() => props.open, (now) => { if (now) reset() }, { immediate: true })

function close() { emit('update:open', false) }
function cancel() { if (!saving.value) close() }
async function ok() {
  const s = props.doc.meta.settings || {}
  const changed = Object.fromEntries(SETTINGS_KEYS.filter((k) => (form[k] ?? null) !== (s[k] ?? null)).map((k) => [k, form[k] ?? null]))
  if (!Object.keys(changed).length) { close(); return }
  saving.value = true
  try {
    if (await props.doc.updateSettings(changed)) close()
  } finally {
    saving.value = false
  }
}
</script>

<style scoped>
.wfs { display: grid; gap: 14px; padding: 14px 16px 18px; }
.wfs-set, .wfs-q { min-width: 0; margin: 0; padding: 0; border: 0; display: grid; gap: 14px; }
.wfs-q { gap: 6px; padding-bottom: 12px; border-bottom: 1px solid var(--vm-line); }
.wfs-label { padding: 0; font-size: 13px; font-weight: 600; color: var(--vm-ink); }
.wfs-radios { display: flex; gap: 16px; }
.wfs-radio { display: inline-flex; align-items: center; gap: 6px; min-height: 32px; font-size: 13px; color: var(--vm-ink); cursor: pointer; }
.wfs-radio input { accent-color: var(--vm-primary); }
.wfs-help { margin: 0; font-size: 12px; line-height: 1.5; color: var(--vm-ink-faint); }
.wfs-help-box { margin: 0; padding: 8px 10px; border-radius: 6px; background: var(--vm-surface-soft); font-size: 12.5px; line-height: 1.5; color: var(--vm-ink-soft); }
.wfs-note { display: flex; gap: 6px; align-items: center; margin: 0; padding: 7px 9px; border-radius: 6px; background: var(--vm-surface-soft); font-size: 12px; color: var(--vm-ink-soft); }
.wfs-note :deep(svg) { width: 14px; height: 14px; }
.wfs-adv { display: grid; gap: 14px; }
.wfs-field { display: grid; gap: 5px; }
.wfs-adv-sw { display: inline-flex; align-items: center; gap: 8px; margin-right: auto; font-size: 12.5px; color: var(--vm-ink-soft); cursor: pointer; }
.wfs-adv-sw input { accent-color: var(--vm-primary); }
.wfs-icon { display: grid; place-items: center; min-width: 32px; min-height: 32px; border: 0; border-radius: 6px; background: none; color: var(--vm-ink-faint); cursor: pointer; }
.wfs-icon[aria-expanded='true'] { background: var(--vm-primary-soft); color: var(--vm-link); }
.wfs-icon :deep(svg) { width: 16px; height: 16px; }
.wfs-btn {
  min-height: 34px; padding: 6px 14px; border: 1px solid var(--vm-line-2); border-radius: 6px; background: var(--vm-surface);
  color: var(--vm-ink); font: inherit; font-size: 13px; cursor: pointer;
}
.wfs-btn:hover:not(:disabled) { background: var(--vm-surface-soft); }
.wfs-btn--primary { min-width: 72px; border-color: var(--vm-primary); background: var(--vm-primary); color: var(--wf-on-accent, #fff); font-weight: 600; }
.wfs-btn--primary:hover:not(:disabled) { background: var(--vm-primary-d); }
.wfs-btn:disabled { opacity: .55; cursor: not-allowed; }
.wfs-btn:focus-visible, .wfs-icon:focus-visible, .wfs-radio input:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
@media (pointer: coarse) { .wfs-btn, .wfs-icon, .wfs-radio { min-height: 44px; } }
</style>
