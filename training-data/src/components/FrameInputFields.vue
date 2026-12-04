<script setup>
// The Inputs of a frame workflow's trigger "Each camera frame" (ADM-1448 Phase 4), as fields of a start dialog: a
// stream's (StreamingTab.vue) and a batch's (BatchTab.vue). Each input is shown with its default; text and list are
// text fields (a list comma separated), a number a number field, yes or no a checkbox. The rules are the shared ones
// (src/utils/frameInputs.js): `errors` is inputsPayload(...).errors, said next to its field as it is typed. `serverError`
// is the server's refusal of the inputs (field `inputs`), said under them.
import { INPUT_TYPE_LABELS } from '../../../src/utils/frameInputs.js';

const props = defineProps({
  inputs: { type: Array, default: () => [] },          // cleaned rows: [{ name, type, default }]
  modelValue: { type: Object, default: () => ({}) },    // { name: the field's value }
  errors: { type: Object, default: () => ({}) },
  serverError: { type: String, default: '' },
  idPrefix: { type: String, required: true },
});
const emit = defineEmits(['update:modelValue']);
const fieldId = name => `${props.idPrefix}-${name}`;
const errorId = name => `${props.idPrefix}-${name}-error`;
function set(name, value) { emit('update:modelValue', { ...props.modelValue, [name]: value }); }
</script>

<template>
  <fieldset v-if="inputs.length" class="fi" :aria-describedby="`${idPrefix}-help ${idPrefix}-server`" data-test="frame-inputs">
    <legend>Inputs</legend>
    <p :id="`${idPrefix}-help`" class="fi-help">The workflow's steps read these values on each frame. Each starts at the workflow's default.</p>
    <div class="fi-grid">
      <div v-for="input in inputs" :key="input.name" class="fi-field" :class="{ 'fi-bool': input.type === 'boolean' }">
        <label v-if="input.type === 'boolean'" class="fi-check" :for="fieldId(input.name)">
          <input :id="fieldId(input.name)" type="checkbox" :name="input.name" :checked="modelValue[input.name] === true"
                 :aria-invalid="!!errors[input.name]" :aria-describedby="errorId(input.name)" :data-test="`fi-${input.name}`"
                 @change="set(input.name, $event.target.checked)">
          <span><strong>{{ input.name }}</strong> <small>{{ INPUT_TYPE_LABELS[input.type] }}</small></span>
        </label>
        <template v-else>
          <label :for="fieldId(input.name)">{{ input.name }} <small>{{ input.type === 'list' ? 'List, comma separated' : INPUT_TYPE_LABELS[input.type] }}</small></label>
          <input :id="fieldId(input.name)" class="text-input" :name="input.name" autocomplete="off"
                 :type="input.type === 'number' ? 'number' : 'text'" :inputmode="input.type === 'number' ? 'decimal' : undefined"
                 :step="input.type === 'number' ? 'any' : undefined" :spellcheck="input.type === 'text' ? undefined : 'false'"
                 :placeholder="input.type === 'list' ? 'person, car…' : undefined"
                 :value="modelValue[input.name] ?? ''" :aria-invalid="!!errors[input.name]" :aria-describedby="errorId(input.name)"
                 :data-test="`fi-${input.name}`" @input="set(input.name, $event.target.value)">
        </template>
        <p :id="errorId(input.name)" class="field-error" aria-live="polite">{{ errors[input.name] || '' }}</p>
      </div>
    </div>
    <p :id="`${idPrefix}-server`" class="field-error" aria-live="polite" data-test="fi-server-error">{{ serverError }}</p>
  </fieldset>
</template>

<style scoped>
.fi{display:block;margin:18px 0 0;min-width:0;border:0;padding:0}
.fi > legend{display:block;font-size:13px;font-weight:600;color:#1d2a42;margin:0 0 4px;padding:0}
.fi-help{margin:0 0 8px!important;font-size:12px!important;line-height:1.5!important;color:#5f6d82!important}
.fi-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 14px}
.fi-field{min-width:0}
.fi-field > label{display:block;margin:0 0 6px;font-size:13px;font-weight:600;color:#1d2a42;overflow-wrap:anywhere}
.fi-field small{font-weight:400;font-size:12px;color:#5f6d82}
.fi-field .text-input{display:block;width:100%;min-height:44px;margin:0;padding:10px 12px;font-size:14px}
.fi-field .text-input:focus-visible{outline:2px solid var(--aadml-focus);outline-offset:2px}
.fi-field .text-input[aria-invalid="true"]{border-color:#c0394c}
.fi-bool{display:flex;flex-direction:column;justify-content:flex-end}
.fi-check{display:flex;align-items:center;gap:10px;width:100%;min-height:44px;padding:10px 14px;border:1px solid #dce0e8;border-radius:9px;background:#fff;cursor:pointer;font-size:13px;color:#33415a;transition:border-color .15s}
.fi-check:hover{border-color:var(--aadml-focus)}
.fi-check:focus-within{outline:2px solid var(--aadml-focus);outline-offset:2px}
.fi-check input{width:16px;height:16px;margin:0}
.fi-check strong{color:#162139;overflow-wrap:anywhere}
.fi .field-error{margin:6px 0 0}
.fi .field-error:empty{margin:0}
@media(max-width:640px){.fi-grid{grid-template-columns:1fr}}
@media(prefers-reduced-motion:reduce){.fi-check{transition:none}}
</style>
