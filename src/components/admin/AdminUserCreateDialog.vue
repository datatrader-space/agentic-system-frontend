<!-- Create an account as a platform admin (ADM-1451). POST /api/admin/users/create/. -->
<template>
  <AppDialog :open="open" title="Create user" description="The account can sign in at once unless you leave it unverified." size="md" @update:open="emit('update:open', $event)">
    <form id="admin-create-user" class="uf" novalidate @submit.prevent="submit">
      <label class="uf-field"><span>Name</span><input v-model.trim="form.name" name="name" autocomplete="off" required /></label>
      <label class="uf-field"><span>Username</span><input v-model.trim="form.username" name="username" autocomplete="off" required /></label>
      <label class="uf-field"><span>Email</span><input v-model.trim="form.email" name="email" type="email" autocomplete="off" required /></label>
      <label class="uf-field"><span>Password</span><input v-model="form.password" name="password" type="password" autocomplete="new-password" required /></label>
      <label class="uf-check"><input v-model="form.email_verified" type="checkbox" name="email_verified" /> Email already verified (uncheck to send a verification email)</label>
      <label class="uf-check"><input v-model="form.is_staff" type="checkbox" name="is_staff" /> Platform staff (superusers only)</label>
      <p v-if="error" class="uf-error" role="alert">{{ error }}</p>
    </form>
    <template #footer>
      <button type="button" class="btn" @click="emit('update:open', false)">Cancel</button>
      <button type="submit" form="admin-create-user" class="btn btn-primary" :disabled="saving">{{ saving ? 'Creating…' : 'Create user' }}</button>
    </template>
  </AppDialog>
</template>

<script setup>
import { reactive, ref, watch } from 'vue'
import AppDialog from '../common/AppDialog.vue'
import api from '../../services/api'

const props = defineProps({ open: { type: Boolean, default: false } })
const emit = defineEmits(['update:open', 'created'])
const blank = () => ({ name: '', username: '', email: '', password: '', email_verified: true, is_staff: false })
const form = reactive(blank())
const error = ref('')
const saving = ref(false)
watch(() => props.open, (now) => { if (now) { Object.assign(form, blank()); error.value = '' } })

async function submit() {
  error.value = ''
  if (!form.name || !form.username || !form.email || !form.password) { error.value = 'Fill in the name, username, email and password.'; return }
  saving.value = true
  try {
    const { data } = await api.post('/admin/users/create/', { ...form })
    emit('created', data)
    emit('update:open', false)
  } catch (e) {
    error.value = e?.response?.data?.error || 'The account could not be created. Try again.'
  } finally { saving.value = false }
}
</script>

<style scoped>
.uf { display: grid; gap: 12px; }
.uf-field { display: flex; flex-direction: column; gap: 6px; font-size: 12px; color: var(--vm-ink-2, var(--text-muted)); }
.uf-field input { height: 34px; padding: 0 10px; border: 1px solid var(--vm-line-2, var(--border)); border-radius: 7px; background: var(--vm-surface); color: var(--vm-ink); font-size: 13px; }
.uf-check { display: flex; gap: 8px; align-items: center; font-size: 12px; color: var(--vm-ink); }
.uf-error { color: var(--vm-red-ink); font-size: 12px; margin: 0; }
</style>
