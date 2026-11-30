<!--
  A workspace's budgets and members (backend ADM-1396, phase 2 and 3). Budgets are per period: daily, weekly, monthly
  and lifetime, each smaller than the next (OpenRouter checks that). Members are OpenRouter user ids; a personal
  account has no other members.
-->
<template>
  <div class="orwx">
    <div class="orm-actions orm-actions-tight">
      <button class="btn orm-inline-btn" type="button" :aria-expanded="show === 'budgets'" @click="openPart('budgets')">
        <Wallet :size="14" aria-hidden="true" />Budgets
      </button>
      <button class="btn orm-inline-btn" type="button" :aria-expanded="show === 'members'" @click="openPart('members')">
        <Users :size="14" aria-hidden="true" />Members
      </button>
    </div>

    <div v-if="show === 'budgets'" class="orwx-body" data-test="orwx-budgets">
      <div v-if="loading" class="orm-skeleton orm-skeleton-sm" role="status" aria-label="Loading the budgets"></div>
      <p v-else-if="error" class="orm-state is-bad" role="alert">{{ error }}</p>
      <ul v-else class="orwx-list">
        <li v-for="p in PERIODS" :key="p" class="orwx-row">
          <label class="orm-label" :for="`orwx-${workspaceId}-${p}`">{{ PERIOD_WORDS[p] }}</label>
          <div class="orm-secret-row">
            <input :id="`orwx-${workspaceId}-${p}`" v-model="limits[p]" class="orm-input" type="number" min="0.01" step="0.01" inputmode="decimal"
                   :placeholder="current[p] == null ? 'No budget' : ''" :disabled="readOnly">
            <button v-if="!readOnly" class="btn btn-primary" type="button" :disabled="busy || !(Number(limits[p]) > 0)" @click="setBudget(p)">Save</button>
            <button v-if="!readOnly && current[p] != null" class="btn orm-remove" type="button" :disabled="busy" @click="deleteBudget(p)">Remove</button>
          </div>
        </li>
      </ul>
      <p class="orm-help">US dollars. A request is refused once the workspace has spent its budget for the period.</p>
    </div>

    <div v-if="show === 'members'" class="orwx-body" data-test="orwx-members">
      <div v-if="loading" class="orm-skeleton orm-skeleton-sm" role="status" aria-label="Loading the members"></div>
      <p v-else-if="error" class="orm-state is-bad" role="alert">{{ error }}</p>
      <template v-else>
        <p v-if="!members.length" class="orm-help">No members are listed for this workspace.</p>
        <ul v-else class="orwx-list">
          <li v-for="m in members" :key="m.id || m.user_id" class="orwx-member">
            <span><span class="orm-mono">{{ m.user_id }}</span> <span class="orm-muted">{{ m.role }}</span></span>
            <button v-if="!readOnly" class="btn orm-remove" type="button" :disabled="busy" @click="removeMember(m)">Remove</button>
          </li>
        </ul>
        <form v-if="!readOnly" class="orwx-add" @submit.prevent="addMember">
          <label class="orm-label" :for="`orwx-${workspaceId}-user`">Add a member by OpenRouter user id</label>
          <div class="orm-secret-row">
            <input :id="`orwx-${workspaceId}-user`" v-model.trim="newUser" class="orm-input orm-mono" type="text" autocomplete="off" spellcheck="false" placeholder="user_…">
            <button class="btn btn-primary" type="submit" :disabled="busy || !newUser">Add</button>
          </div>
        </form>
      </template>
    </div>
  </div>
</template>

<script setup>
import { reactive, ref } from 'vue'
import { Users, Wallet } from 'lucide-vue-next'
import { notify } from '../../composables/useNotify'
import { confirm } from '../../composables/useConfirm'
import { call, errorText, readOnly } from './openRouterOps'

const props = defineProps({
  workspaceId: { type: String, required: true },
  workspaceName: { type: String, default: '' },
})

const PERIODS = ['daily', 'weekly', 'monthly', 'lifetime']
const PERIOD_WORDS = { daily: 'Each day', weekly: 'Each week', monthly: 'Each month', lifetime: 'In total (never resets)' }

const show = ref('')
const loading = ref(false)
const error = ref('')
const busy = ref(false)
const current = reactive({})
const limits = reactive({})
const members = ref([])
const newUser = ref('')

async function loadBudgets() {
  const data = await call('workspaces.budgets', { params: { workspace_ref: props.workspaceId } })
  for (const p of PERIODS) { current[p] = null; limits[p] = '' }
  for (const b of data?.data || []) {
    current[b.reset_interval || 'lifetime'] = b.limit_usd
    limits[b.reset_interval || 'lifetime'] = String(b.limit_usd)
  }
}

async function loadMembers() {
  members.value = (await call('workspaces.members', { params: { id: props.workspaceId } }))?.data || []
}

async function openPart(part) {
  show.value = show.value === part ? '' : part
  if (!show.value) return
  loading.value = true
  error.value = ''
  try {
    await (part === 'budgets' ? loadBudgets() : loadMembers())
  } catch (e) {
    error.value = errorText(e, 'It could not be read. Try again.')
  } finally {
    loading.value = false
  }
}

async function run(opId, params, body, words) {
  busy.value = true
  try {
    const done = await call(opId, { params, body })
    if (done === null) return
    notify.success(words)
    await (show.value === 'budgets' ? loadBudgets() : loadMembers())
  } catch (e) {
    notify.error(errorText(e, 'OpenRouter did not do it. Try again.'))
  } finally {
    busy.value = false
  }
}

async function setBudget(p) {
  const limit = Number(limits[p])
  const ok = await confirm({ title: `${PERIOD_WORDS[p]}: a $${limit.toFixed(2)} budget for “${props.workspaceName}”?`,
    message: 'Requests in this workspace are refused once it has spent this much in the period. AADML runs in this workspace when its key is here.', confirmText: 'Save', danger: true })
  if (ok) await run('workspaces.set_budget', { workspace_ref: props.workspaceId, interval: p }, { limit_usd: limit }, 'Budget saved.')
}

async function deleteBudget(p) {
  const ok = await confirm({ title: `Remove the ${PERIOD_WORDS[p].toLowerCase()} budget?`, message: 'The workspace has no limit for this period afterwards.', confirmText: 'Remove' })
  if (ok) await run('workspaces.delete_budget', { workspace_ref: props.workspaceId, interval: p }, undefined, 'Budget removed.')
}

async function addMember() {
  const ok = await confirm({ title: `Add ${newUser.value} to “${props.workspaceName}”?`, message: 'They get the workspace role that matches their organization role.', confirmText: 'Add' })
  if (!ok) return
  await run('workspaces.add_members', { id: props.workspaceId }, { user_ids: [newUser.value] }, 'Member added.')
  newUser.value = ''
}

async function removeMember(m) {
  const ok = await confirm({ title: `Remove ${m.user_id}?`, message: 'They lose access to this workspace.', confirmText: 'Remove', danger: true })
  if (ok) await run('workspaces.remove_members', { id: props.workspaceId }, { user_ids: [m.user_id] }, 'Member removed.')
}
</script>

<style scoped>
.orwx-body { margin-top: 8px; padding: 10px 12px; border: 1px solid #e2e8f0; border-radius: 10px; }
.orwx-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; }
.orwx-member { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; overflow-wrap: anywhere; }
.orwx-member .btn, .orwx-row .btn { min-height: 44px; }
.orwx-add { margin-top: 10px; }
</style>
