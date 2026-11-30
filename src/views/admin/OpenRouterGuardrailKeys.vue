<!--
  The API keys a guardrail applies to (backend ADM-1396, phase 2): read, put on and taken off. Putting a guardrail on
  AADML's own key asks again (the server refuses it until confirmed), because a budget or a model limit there can stop
  every chat.
-->
<template>
  <div class="orgk">
    <button class="btn orm-inline-btn" type="button" :aria-expanded="open" :aria-controls="`orgk-${guardrailId}`" @click="toggle">
      <KeyRound :size="14" aria-hidden="true" />{{ open ? 'Hide its keys' : 'Its keys' }}
    </button>
    <div v-if="open" :id="`orgk-${guardrailId}`" class="orgk-body" data-test="orgk-body">
      <div v-if="loading" class="orm-skeleton orm-skeleton-sm" role="status" aria-label="Loading the guardrail's keys"></div>
      <p v-else-if="error" class="orm-state is-bad" role="alert">{{ error }}</p>
      <template v-else>
        <p v-if="!assigned.length" class="orm-help">This guardrail is on no key.</p>
        <ul v-else class="orgk-list">
          <li v-for="a in assigned" :key="a.key_hash" class="orgk-row">
            <span><strong>{{ a.key_name || keyName(a.key_hash) }}</strong> <span class="orm-muted orm-mono">{{ a.key_label }}</span>
              <span v-if="a.key_hash === aadmlHash" class="orm-badge is-info">AADML's key</span></span>
            <button v-if="!readOnly" class="btn orm-remove" type="button" :disabled="busy" @click="takeOff(a)">Take off</button>
          </li>
        </ul>
        <form v-if="!readOnly && free.length" class="orgk-add" @submit.prevent="putOn">
          <label class="orm-label" :for="`orgk-pick-${guardrailId}`">Put on a key</label>
          <div class="orm-secret-row">
            <select :id="`orgk-pick-${guardrailId}`" v-model="pick" class="orm-input">
              <option value="" disabled>Choose a key…</option>
              <option v-for="k in free" :key="k.hash" :value="k.hash">{{ k.name }}{{ k.in_use_by_aadml ? " (AADML's key)" : '' }}</option>
            </select>
            <button class="btn btn-primary" type="submit" :disabled="!pick || busy">Put on</button>
          </div>
        </form>
      </template>
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import { KeyRound } from 'lucide-vue-next'
import { notify } from '../../composables/useNotify'
import { confirm } from '../../composables/useConfirm'
import { call, errorText, readOnly } from './openRouterOps'

const props = defineProps({
  guardrailId: { type: String, required: true },
  guardrailName: { type: String, default: '' },
  keys: { type: Array, default: () => [] },   // the account's keys (the Keys tab's list)
})

const open = ref(false)
const loading = ref(false)
const error = ref('')
const assigned = ref([])
const pick = ref('')
const busy = ref(false)

const aadmlHash = computed(() => props.keys.find((k) => k.in_use_by_aadml)?.hash || '')
const free = computed(() => props.keys.filter((k) => !assigned.value.some((a) => a.key_hash === k.hash)))
const keyName = (hash) => props.keys.find((k) => k.hash === hash)?.name || hash

async function load() {
  loading.value = true
  error.value = ''
  try {
    assigned.value = (await call('guardrails.keys', { params: { id: props.guardrailId } }))?.data || []
  } catch (e) {
    error.value = errorText(e, "The guardrail's keys could not be read. Try again.")
  } finally {
    loading.value = false
  }
}

function toggle() {
  open.value = !open.value
  if (open.value) load()
}

async function change(opId, hash, words) {
  busy.value = true
  try {
    const done = await call(opId, { params: { id: props.guardrailId }, body: { key_hashes: [hash] } })
    if (done === null) return
    notify.success(words)
    pick.value = ''
    await load()
  } catch (e) {
    notify.error(errorText(e, 'OpenRouter did not do it. Try again.'))
  } finally {
    busy.value = false
  }
}

async function putOn() {
  const ok = await confirm({ title: `Put “${props.guardrailName}” on “${keyName(pick.value)}”?`,
    message: "Requests made with that key follow this guardrail's rules from now on.", confirmText: 'Put on' })
  if (ok) await change('guardrails.assign_keys', pick.value, 'The guardrail is on the key.')
}

async function takeOff(a) {
  const ok = await confirm({ title: `Take “${props.guardrailName}” off “${a.key_name || keyName(a.key_hash)}”?`,
    message: "That key no longer follows this guardrail's rules.", confirmText: 'Take off' })
  if (ok) await change('guardrails.unassign_keys', a.key_hash, 'The guardrail is off the key.')
}
</script>

<style scoped>
.orgk { margin-top: 10px; }
.orgk-body { margin-top: 8px; padding: 10px 12px; border: 1px solid #e2e8f0; border-radius: 10px; }
.orgk-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
.orgk-row { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; overflow-wrap: anywhere; }
.orgk-row .btn { min-height: 44px; }
.orgk-add { margin-top: 8px; }
</style>
