<!-- Manage one account as a platform admin (ADM-1451): enable/disable, verify, resend verification, sign out
     everywhere, set a password, staff access, delete. Every action is checked and audited on the server. -->
<template>
  <AppDialog :open="open" :title="user ? `Manage ${user.username}` : 'Manage user'" :description="user?.email || ''" size="md" @update:open="emit('update:open', $event)">
    <div v-if="user" class="um">
      <dl class="um-facts">
        <div><dt>Name</dt><dd>{{ user.name || '—' }}</dd></div>
        <div><dt>Status</dt><dd><span class="um-pill" :class="user.is_active ? 'ok' : 'bad'">{{ user.is_active ? 'Active' : 'Disabled' }}</span></dd></div>
        <div><dt>Email</dt><dd><span class="um-pill" :class="user.email_verified ? 'ok' : 'warn'">{{ user.email_verified ? 'Verified' : 'Not verified' }}</span></dd></div>
        <div><dt>Role</dt><dd>{{ user.is_superuser ? 'Superuser' : user.is_staff ? 'Staff' : 'User' }}</dd></div>
        <div><dt>Joined</dt><dd>{{ fmt(user.date_joined) }}</dd></div>
        <div><dt>Last sign-in</dt><dd>{{ user.last_login ? fmt(user.last_login) : 'Never' }}</dd></div>
      </dl>

      <div class="um-actions">
        <button type="button" class="btn" :disabled="busy" data-act="active" @click="patch({ is_active: !user.is_active })">{{ user.is_active ? 'Disable account' : 'Enable account' }}</button>
        <button type="button" class="btn" :disabled="busy" data-act="verified" @click="patch({ email_verified: !user.email_verified })">{{ user.email_verified ? 'Mark not verified' : 'Mark verified' }}</button>
        <button v-if="!user.email_verified" type="button" class="btn" :disabled="busy" data-act="resend" @click="post('resend-verification', 'Verification email sent.')">Resend verification email</button>
        <button type="button" class="btn" :disabled="busy" data-act="signout" @click="post('sign-out', 'Signed out of every session.')">Sign out everywhere</button>
        <button type="button" class="btn" :disabled="busy" data-act="staff" @click="patch({ is_staff: !user.is_staff })">{{ user.is_staff ? 'Remove staff access' : 'Make staff' }}</button>
        <button type="button" class="btn" :disabled="busy" data-act="signins" @click="emit('show-signins', user.username)">View sign-ins</button>
      </div>

      <form class="um-row" @submit.prevent="setPassword">
        <label><span>New password</span><input v-model="password" type="password" autocomplete="new-password" name="new-password" /></label>
        <button type="submit" class="btn" :disabled="busy || !password">Set password</button>
      </form>

      <form class="um-row um-danger" @submit.prevent="remove">
        <label><span>Delete account: type <strong>{{ user.username }}</strong> to confirm</span><input v-model="confirmName" name="confirm-delete" autocomplete="off" /></label>
        <button type="submit" class="btn btn-danger" :disabled="busy || confirmName !== user.username">Delete user</button>
      </form>

      <p v-if="message" class="um-msg" role="status">{{ message }}</p>
      <p v-if="error" class="um-error" role="alert">{{ error }}</p>
    </div>
  </AppDialog>
</template>

<script setup>
import { ref, watch } from 'vue'
import AppDialog from '../common/AppDialog.vue'
import api from '../../services/api'

const props = defineProps({ open: { type: Boolean, default: false }, user: { type: Object, default: null } })
const emit = defineEmits(['update:open', 'changed', 'deleted', 'show-signins'])
const busy = ref(false), error = ref(''), message = ref(''), password = ref(''), confirmName = ref('')
watch(() => [props.open, props.user?.id], () => { error.value = ''; message.value = ''; password.value = ''; confirmName.value = '' })

function fmt(d) { return d ? new Date(d).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '' }
function fail(e, fallback) { error.value = e?.response?.data?.error || fallback }

async function run(fn) {
  busy.value = true; error.value = ''; message.value = ''
  try { await fn() } finally { busy.value = false }
}
function patch(body) {
  return run(async () => {
    try {
      const { data } = await api.patch(`/admin/users/${props.user.id}/account/`, body)
      emit('changed', { ...props.user, ...data.user })
      message.value = 'Saved.'
    } catch (e) { fail(e, 'The change was not saved. Try again.') }
  })
}
function post(path, done) {
  return run(async () => {
    try { await api.post(`/admin/users/${props.user.id}/${path}/`); message.value = done }
    catch (e) { fail(e, 'That did not work. Try again.') }
  })
}
function setPassword() {
  return run(async () => {
    try { await api.post(`/admin/users/${props.user.id}/password/`, { password: password.value }); password.value = ''; message.value = 'Password set. The account was signed out everywhere.' }
    catch (e) { fail(e, 'The password was not set. Try again.') }
  })
}
function remove() {
  return run(async () => {
    try {
      await api.post(`/admin/users/${props.user.id}/delete/`, { confirm: confirmName.value })
      emit('deleted', props.user)
      emit('update:open', false)
    } catch (e) { fail(e, 'The account was not deleted. Try again.') }
  })
}
</script>

<style scoped>
.um { display: grid; gap: 16px; }
.um-facts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 16px; margin: 0; }
.um-facts dt { font-size: 11px; color: var(--vm-ink-2, var(--text-muted)); }
.um-facts dd { margin: 2px 0 0; font-size: 13px; overflow-wrap: anywhere; }
.um-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.um-row { display: flex; align-items: flex-end; gap: 8px; flex-wrap: wrap; }
.um-row label { flex: 1 1 220px; display: flex; flex-direction: column; gap: 6px; font-size: 12px; color: var(--vm-ink-2, var(--text-muted)); }
.um-row input { height: 34px; padding: 0 10px; border: 1px solid var(--vm-line-2, var(--border)); border-radius: 7px; background: var(--vm-surface); color: var(--vm-ink); font-size: 13px; }
.um-danger { padding-top: 12px; border-top: 1px solid var(--vm-line-2, var(--border)); }
.btn-danger { color: var(--vm-red-ink); border-color: color-mix(in srgb, var(--vm-red-ink) 40%, transparent); }
.um-pill { display: inline-block; padding: 1px 8px; border-radius: 999px; font-size: 11px; font-weight: 600; }
.um-pill.ok { color: var(--vm-green-ink); background: color-mix(in srgb, var(--vm-green-ink) 12%, transparent); }
.um-pill.bad { color: var(--vm-red-ink); background: color-mix(in srgb, var(--vm-red-ink) 12%, transparent); }
.um-pill.warn { color: var(--vm-amber-ink, #b45309); background: color-mix(in srgb, var(--vm-amber-ink, #b45309) 12%, transparent); }
.um-msg { margin: 0; font-size: 12px; color: var(--vm-green-ink); }
.um-error { margin: 0; font-size: 12px; color: var(--vm-red-ink); }
</style>
