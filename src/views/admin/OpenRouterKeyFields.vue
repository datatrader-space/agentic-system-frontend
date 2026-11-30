<template>
  <div class="okf">
    <label class="okf-label" :for="`${idPrefix}-name`">Name</label>
    <input :id="`${idPrefix}-name`" class="okf-input" type="text" maxlength="256" required :value="modelValue.name"
           :data-test="`${idPrefix}-name`" @input="set('name', $event.target.value)">

    <div class="okf-row">
      <div>
        <label class="okf-label" :for="`${idPrefix}-limit`">Spending limit (US dollars) <span class="okf-muted">(empty = no limit)</span></label>
        <input :id="`${idPrefix}-limit`" class="okf-input" type="number" min="0" max="999999.99" step="0.01" inputmode="decimal"
               :value="modelValue.limit" :data-test="`${idPrefix}-limit`" @input="set('limit', $event.target.value)">
      </div>
      <div>
        <label class="okf-label" :for="`${idPrefix}-reset`">The limit starts again</label>
        <select :id="`${idPrefix}-reset`" class="okf-input" :value="modelValue.limit_reset" :data-test="`${idPrefix}-reset`"
                @change="set('limit_reset', $event.target.value)">
          <option value="">Never</option>
          <option value="daily">Every day</option>
          <option value="weekly">Every week (Monday)</option>
          <option value="monthly">Every month</option>
        </select>
      </div>
    </div>
    <p class="okf-help">OpenRouter resets a limit at midnight UTC.</p>

    <label class="okf-check">
      <input type="checkbox" :checked="modelValue.include_byok_in_limit" :data-test="`${idPrefix}-byok`"
             @change="set('include_byok_in_limit', $event.target.checked)">
      <span>Count requests made with our own provider keys (BYOK) in the limit</span>
    </label>

    <template v-if="withExpiry">
      <label class="okf-label" :for="`${idPrefix}-expires`">Expires on <span class="okf-muted">(optional; cannot be changed later)</span></label>
      <input :id="`${idPrefix}-expires`" class="okf-input okf-date" type="date" :min="today" :value="modelValue.expires_on"
             :data-test="`${idPrefix}-expires`" @input="set('expires_on', $event.target.value)">
    </template>
  </div>
</template>

<script setup>
// The fields of an OpenRouter API key, as OpenRouter documents them (backend ADM-1396): name, spending limit and its
// reset, BYOK in the limit, and on create only an expiry. Used by Admin -> OpenRouter management to create and change.
const props = defineProps({
  modelValue: { type: Object, required: true },
  idPrefix: { type: String, required: true },
  today: { type: String, default: '' },
  withExpiry: { type: Boolean, default: false },
})
const emit = defineEmits(['update:modelValue'])
const set = (field, value) => emit('update:modelValue', { ...props.modelValue, [field]: value })
</script>

<style scoped>
.okf { display: grid; gap: 4px; max-width: 560px; }
.okf-label { font-weight: 600; font-size: 13px; margin-top: 8px; display: block; }
.okf-muted { color: #64748b; font-weight: 400; }
.okf-input { width: 100%; min-height: 44px; padding: 8px 12px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; color: #0f172a; font: inherit; font-size: 16px; }
.okf-input:focus-visible { outline: 2px solid #2563eb; outline-offset: 1px; border-color: #2563eb; }
.okf-row { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.okf-help { color: #475569; font-size: 13px; margin: 4px 0; }
.okf-check { display: flex; gap: 10px; align-items: center; min-height: 44px; font-size: 14px; color: #334155; cursor: pointer; margin-top: 4px; }
.okf-check input { width: 18px; height: 18px; flex: none; }
.okf-check input:focus-visible { outline: 2px solid #2563eb; outline-offset: 2px; }
.okf-date { max-width: 220px; }
@media (max-width: 640px) {
  .okf-row { grid-template-columns: 1fr; }
  .okf-date { max-width: none; }
}
</style>
