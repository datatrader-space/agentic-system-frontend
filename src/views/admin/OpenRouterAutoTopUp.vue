<!--
  Auto top-up of the OpenRouter credit (backend ADM-1396, agentic-docs/OPENROUTER_AUTO_TOPUP_PLAN.md). Off by default.
  The admin sets when to buy, how much and the monthly limit. No payment method is connected yet (owner, 2026-12-01),
  so the switch cannot be turned on and nothing is bought; the server refuses "on" the same way.
-->
<template>
  <section class="orm-card admin-surface" aria-labelledby="ort-title" data-test="ort">
    <div class="orm-card-head">
      <div>
        <h2 id="ort-title">Auto top-up</h2>
        <p class="orm-help">Buys OpenRouter credit when the balance runs low, within a monthly limit.</p>
      </div>
      <div class="ort-switch-wrap">
        <button id="ort-switch" class="ort-switch" type="button" role="switch" :aria-checked="s && s.enabled ? 'true' : 'false'"
                :disabled="!s || !s.can_turn_on || !!busy" :aria-describedby="s && s.why_off ? 'ort-why' : undefined"
                data-test="ort-switch" @click="toggle">
          <span class="ort-knob" aria-hidden="true"></span>
        </button>
        <label for="ort-switch" class="ort-switch-label">{{ s && s.enabled ? 'On' : 'Off' }}</label>
      </div>
    </div>

    <div v-if="loading" class="orm-skeleton orm-skeleton-sm" role="status" aria-label="Loading the auto top-up settings"></div>
    <p v-else-if="loadError" class="orm-state is-bad" role="alert"><TriangleAlert :size="15" aria-hidden="true" />{{ loadError }}</p>
    <template v-else-if="s">
      <p v-if="s.why_off" id="ort-why" class="orm-note ort-why" role="note" data-test="ort-why"><Info :size="15" aria-hidden="true" />{{ s.why_off }}</p>
      <form class="orm-form ort-form" autocomplete="off" novalidate data-test="ort-form" @submit.prevent="save">
        <div v-for="f in FIELDS" :key="f.name" class="ort-field">
          <label class="orm-label" :for="`ort-${f.name}`">{{ f.label }}</label>
          <div class="ort-money">
            <span class="ort-dollar" aria-hidden="true">$</span>
            <input :id="`ort-${f.name}`" v-model.trim="draft[f.name]" class="orm-input" type="number" inputmode="decimal"
                   :min="f.name === 'amount_usd' ? s.min_purchase_usd : 0" step="0.01" required
                   :aria-invalid="errors[f.name] ? 'true' : 'false'" :aria-describedby="`ort-${f.name}-help`" :data-test="`ort-${f.name}`"
                   @input="clearError(f.name)">
          </div>
          <p :id="`ort-${f.name}-help`" class="orm-help" :class="{ 'is-bad': errors[f.name] }">{{ errors[f.name] || f.help(s) }}</p>
        </div>
        <p v-if="errors._" class="orm-state is-bad" role="alert">{{ errors._ }}</p>
        <div class="orm-actions">
          <button class="btn btn-primary" type="submit" :disabled="!!busy || !changed" data-test="ort-save">
            <Save :size="15" aria-hidden="true" />{{ busy === 'save' ? 'Saving…' : 'Save' }}
          </button>
          <span v-if="s.updated_at" class="orm-muted">Last changed {{ new Date(s.updated_at).toLocaleString() }}</span>
        </div>
      </form>
    </template>
  </section>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { Info, Save, TriangleAlert } from 'lucide-vue-next'
import api from '../../services/api'
import { notify } from '../../composables/useNotify'
import { confirm } from '../../composables/useConfirm'

const FIELDS = [
  { name: 'below_usd', label: 'Buy when the balance is below', help: () => 'A purchase starts when the account balance drops under this.' },
  { name: 'amount_usd', label: 'Amount to buy each time', help: (s) => `At least $${s.min_purchase_usd} (OpenRouter's smallest purchase). OpenRouter adds its fee on top.` },
  { name: 'monthly_cap_usd', label: 'At most this much in a month', help: () => 'No purchase that would pass this in a calendar month.' },
]

const s = ref(null)
const draft = ref({})
const loading = ref(true)
const loadError = ref('')
const busy = ref('')
const errors = ref({})

const asDraft = (data) => Object.fromEntries(FIELDS.map((f) => [f.name, data[f.name]]))
const same = (a, b) => Number(a) === Number(b) && String(a).trim() !== ''
const changed = computed(() => !!s.value && FIELDS.some((f) => !same(draft.value[f.name], s.value[f.name])))

// A field's error goes as soon as the admin edits it: the old reason no longer applies to the new value.
function clearError(name) {
  if (errors.value[name] || errors.value._) {
    const { [name]: _gone, _: _general, ...rest } = errors.value
    errors.value = rest
  }
}

function errorsOf(e) {
  const d = e?.response?.data || {}
  if (d.errors && typeof d.errors === 'object') return d.errors
  return { _: d.detail || 'The settings could not be saved. Try again.' }
}

async function load() {
  loading.value = true
  loadError.value = ''
  try {
    s.value = (await api.openRouterManagementAutoTopUp()).data
    draft.value = asDraft(s.value)
  } catch (e) {
    loadError.value = e?.response?.data?.detail || 'The auto top-up settings could not be read. Try again.'
  } finally {
    loading.value = false
  }
}

async function save() {
  errors.value = {}
  const body = Object.fromEntries(FIELDS.filter((f) => !same(draft.value[f.name], s.value[f.name])).map((f) => [f.name, String(draft.value[f.name] ?? '')]))
  const ok = await confirm({ title: 'Save the auto top-up settings?', message: s.value.enabled ? 'They apply to the next purchase.' : 'Auto top-up stays off; the amounts are kept for when it is turned on.', confirmText: 'Save' })
  if (!ok) return
  busy.value = 'save'
  try {
    s.value = (await api.openRouterManagementSaveAutoTopUp(body)).data
    draft.value = asDraft(s.value)
    notify.success('Auto top-up settings saved.')
  } catch (e) {
    errors.value = errorsOf(e)
  } finally {
    busy.value = ''
  }
}

async function toggle() {
  if (!s.value?.can_turn_on) return
  const on = !s.value.enabled
  const ok = await confirm({ title: on ? 'Turn auto top-up on?' : 'Turn auto top-up off?', message: on ? `AADML buys $${s.value.amount_usd} of credit whenever the balance is below $${s.value.below_usd}, at most $${s.value.monthly_cap_usd} a month.` : 'Nothing is bought until it is turned on again.', confirmText: on ? 'Turn on' : 'Turn off', danger: !on })
  if (!ok) return
  busy.value = 'toggle'
  errors.value = {}
  try {
    s.value = (await api.openRouterManagementSaveAutoTopUp({ enabled: on })).data
  } catch (e) {
    errors.value = errorsOf(e)
  } finally {
    busy.value = ''
  }
}

onMounted(load)
defineExpose({ load })
</script>

<style scoped>
.ort-why { display: flex; align-items: flex-start; gap: 6px; margin-bottom: 12px; }
.ort-why svg { flex-shrink: 0; margin-top: 2px; }
.ort-form { max-width: none; }
.ort-form > .ort-field { max-width: 360px; }
.ort-money { position: relative; }
.ort-dollar { position: absolute; left: 10px; top: 50%; transform: translateY(-50%); color: var(--vm-ink-soft); font-size: 13px; }
.ort-money .orm-input { padding-left: 22px; }
.orm-help.is-bad { color: var(--vm-red-ink, #b42318); }
.ort-switch-wrap { display: flex; align-items: center; gap: 8px; }
.ort-switch-label { font-size: 13px; font-weight: 600; color: var(--vm-ink); cursor: pointer; }
.ort-switch {
  position: relative; width: 44px; height: 26px; flex-shrink: 0; border: 1px solid var(--vm-line-2); border-radius: 999px;
  background: var(--vm-surface-soft); cursor: pointer; transition: background-color .15s, border-color .15s;
}
.ort-switch[aria-checked='true'] { background: var(--vm-primary); border-color: var(--vm-primary); }
.ort-switch:disabled { cursor: not-allowed; opacity: .6; }
.ort-switch:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
.ort-knob { position: absolute; top: 2px; left: 2px; width: 20px; height: 20px; border-radius: 50%; background: var(--vm-surface); box-shadow: 0 1px 2px rgba(0, 0, 0, .2); transition: transform .15s; }
.ort-switch[aria-checked='true'] .ort-knob { transform: translateX(18px); }
@media (pointer: coarse) { .ort-switch { min-width: 44px; min-height: 26px; } }
@media (prefers-reduced-motion: reduce) { .ort-switch, .ort-knob { transition: none; } }
</style>
