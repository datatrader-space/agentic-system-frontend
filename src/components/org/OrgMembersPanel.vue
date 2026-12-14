<template>
  <div class="oa-stack" data-test="org-members-panel">
    <article class="oa-panel">
      <header class="oa-head">
        <h2 id="org-members-title">Members <span class="oa-count">{{ members.length }}</span></h2>
        <button v-if="canManage" type="button" class="oa-btn primary" :aria-expanded="inviteOpen" aria-controls="org-invite-form"
                data-test="invite-toggle" @click="inviteOpen = !inviteOpen">
          <Icon icon="lucide:user-plus" aria-hidden="true" /> Invite member
        </button>
      </header>
      <p v-if="!canManage && role" class="oa-note" role="note" data-test="members-readonly">
        You are a {{ role }} of this organization. Only its owner or an admin can invite people or change roles.
      </p>

      <form v-if="canManage && inviteOpen" id="org-invite-form" class="oa-inline-form" data-test="invite-form" @submit.prevent="sendInvite">
        <div class="oa-row">
          <label for="org-invite-name">Name</label>
          <input id="org-invite-name" v-model="invite.name" name="name" class="oa-input" type="text" maxlength="150" autocomplete="off" placeholder="Their name…" />
        </div>
        <div class="oa-row">
          <label for="org-invite-email">Email</label>
          <input id="org-invite-email" v-model="invite.email" name="email" spellcheck="false" class="oa-input" type="email" autocomplete="off" placeholder="colleague@company.com" />
        </div>
        <div class="oa-row">
          <label for="org-invite-role">Role</label>
          <select id="org-invite-role" v-model="invite.role" name="role" class="oa-select">
            <option v-for="r in ROLES" :key="r.value" :value="r.value">{{ r.label }}</option>
          </select>
        </div>
        <InviteWorkspacePicker v-model:ids="invite.workspaceIds" v-model:role="invite.workspaceRole"
                               :workspaces="workspaces" id-prefix="org-invite" />
        <button type="submit" class="oa-btn primary" :disabled="invite.busy || !invite.name.trim() || !invite.email.trim()">
          {{ invite.busy ? 'Sending…' : 'Send invite' }}
        </button>
      </form>

      <p v-if="membersError" class="oa-error" role="alert">{{ membersError }}</p>
      <div v-else class="oa-table-wrap">
        <table class="oa-table" aria-labelledby="org-members-title">
          <thead>
            <tr><th scope="col">Member</th><th scope="col">Role</th><th scope="col">Joined</th><th v-if="canManage" scope="col" class="oa-right">Actions</th></tr>
          </thead>
          <tbody>
            <tr v-for="m in members" :key="m.id || m.user" data-test="member-row">
              <td class="oa-strong">{{ m.username || m.email }}<small v-if="m.username && m.email">{{ m.email }}</small></td>
              <td>
                <select v-if="canManage && m.role !== 'owner'" class="oa-select small" :value="m.role"
                        :aria-label="`Role of ${m.username || m.email}`" data-test="member-role"
                        @change="changeRole(m, $event.target.value)">
                  <option v-for="r in ROLES" :key="r.value" :value="r.value">{{ r.label }}</option>
                </select>
                <span v-else class="oa-chip" :class="{ info: m.role === 'owner' }">{{ m.role }}</span>
              </td>
              <td>{{ date(m.created_at) }}</td>
              <td v-if="canManage" class="oa-right">
                <button v-if="m.role !== 'owner'" type="button" class="oa-btn small danger" data-test="member-remove"
                        :aria-label="`Remove ${m.username || m.email}`" @click="removeMember(m)">Remove</button>
              </td>
            </tr>
            <tr v-if="!members.length"><td :colspan="canManage ? 4 : 3" class="oa-empty">{{ loading ? 'Loading members…' : 'No members yet.' }}</td></tr>
          </tbody>
        </table>
      </div>
    </article>

    <article v-if="canManage" class="oa-panel" data-test="pending-invites">
      <header class="oa-head"><h2 id="org-invites-title">Pending invitations <span class="oa-count">{{ invites.length }}</span></h2></header>
      <p v-if="invitesError" class="oa-error" role="alert">{{ invitesError }}</p>
      <div v-else class="oa-table-wrap">
        <table class="oa-table" aria-labelledby="org-invites-title">
          <thead>
            <tr><th scope="col">Invited</th><th scope="col">Role</th><th scope="col">Sent</th><th scope="col">Expires</th><th scope="col" class="oa-right">Actions</th></tr>
          </thead>
          <tbody>
            <tr v-for="inv in invites" :key="inv.id" data-test="invite-row">
              <td class="oa-strong">{{ inv.name || inv.email }}<small v-if="inv.name">{{ inv.email }}</small></td>
              <td><span class="oa-chip">{{ inv.role }}</span></td>
              <td>{{ date(inv.created_at) }}<small v-if="inv.invited_by_username">by {{ inv.invited_by_username }}</small></td>
              <td><span v-if="inv.is_expired" class="oa-chip bad">Expired</span><template v-else>{{ date(inv.expires_at) }}</template></td>
              <td class="oa-right">
                <span class="oa-actions end">
                  <button v-if="!inv.is_expired" type="button" class="oa-btn small" data-test="invite-resend" :disabled="busyId === inv.id"
                          :aria-label="`Resend the invitation to ${inv.email}`" @click="resend(inv)">Resend</button>
                  <button type="button" class="oa-btn small danger" data-test="invite-cancel"
                          :aria-label="`Cancel the invitation to ${inv.email}`" @click="cancel(inv)">Cancel</button>
                </span>
              </td>
            </tr>
            <tr v-if="!invites.length"><td colspan="5" class="oa-empty">No pending invitations.</td></tr>
          </tbody>
        </table>
      </div>
    </article>
  </div>
</template>

<script setup>
// ADM-1534: the organization's members, their roles and its pending invitations, on /dashboard/organization/members
// (moved here from the old org settings page). The org APIs answer the ACTIVE organization only; the owner/admin
// controls are hidden from anyone else, and the server refuses them anyway (tenancy/views.py).
import { computed, reactive, ref, watch } from 'vue'
import { Icon } from '@iconify/vue'
import tenancyApi from '../../services/tenancyApi'
import InviteWorkspacePicker from './InviteWorkspacePicker.vue'
import { notify } from '../../composables/useNotify'
import { confirm } from '../../composables/useConfirm'
import './orgAdmin.css'

const props = defineProps({
  orgSlug: { type: String, default: '' },
  role: { type: String, default: '' },        // the person's role in the organization (store role / my_role)
  workspaces: { type: Array, default: () => [] },   // the organization's workspaces, to add an invited person to
})

// The roles an owner or admin may give (tenancy/views.py _INVITABLE_ORG_ROLES); 'owner' is never given.
const ROLES = [
  { value: 'member', label: 'Member' },
  { value: 'admin', label: 'Admin' },
  { value: 'viewer', label: 'Viewer' },
  { value: 'billing', label: 'Billing' },
]
const canManage = computed(() => props.role === 'owner' || props.role === 'admin')

const members = ref([])
const invites = ref([])
const loading = ref(false)
const membersError = ref('')
const invitesError = ref('')
const busyId = ref(null)
const inviteOpen = ref(false)
const invite = reactive({ name: '', email: '', role: 'member', workspaceIds: [], workspaceRole: 'member', busy: false })

const list = (data) => (Array.isArray(data) ? data : (data?.results || []))
function errText(e, fallback) {
  const d = e?.response?.data
  return d?.detail || d?.error || fallback
}
function date(iso) {
  if (!iso) return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

async function loadMembers() {
  if (!props.orgSlug) return
  loading.value = true
  try {
    members.value = list((await tenancyApi.getOrgMembers(props.orgSlug)).data)
    membersError.value = ''
  } catch (e) {
    membersError.value = errText(e, "The members couldn't be loaded. Reload the page to try again.")
  } finally {
    loading.value = false
  }
}
async function loadInvites() {
  if (!props.orgSlug || !canManage.value) return      // the invitations are the owner's and admins' list
  try {
    invites.value = list((await tenancyApi.getOrgInvites(props.orgSlug)).data)
    invitesError.value = ''
  } catch (e) {
    invitesError.value = errText(e, "The invitations couldn't be loaded.")
  }
}

async function sendInvite() {
  const name = invite.name.trim()
  const email = invite.email.trim()
  if (!name || !email || invite.busy || !canManage.value) return
  invite.busy = true
  try {
    await tenancyApi.inviteOrgMember(props.orgSlug, {
      name, email, role: invite.role, workspace_ids: invite.workspaceIds, workspace_role: invite.workspaceRole,
    })
    notify.success(`Invitation sent to ${email}`)
    invite.name = ''; invite.email = ''; invite.role = 'member'; invite.workspaceIds = []; invite.workspaceRole = 'member'
    inviteOpen.value = false
    await loadInvites()
  } catch (e) {
    notify.error(errText(e, 'The invitation was not sent.'))
  } finally {
    invite.busy = false
  }
}

async function changeRole(m, role) {
  if (!canManage.value || role === m.role) return
  try {
    const { data } = await tenancyApi.updateOrgMemberRole(props.orgSlug, m.user, { role })
    m.role = data?.role || role
    notify.success(`${m.username || m.email} is now ${m.role}`)
  } catch (e) {
    notify.error(errText(e, 'The role was not changed.'))
    await loadMembers()                                 // put the select back to the saved role
  }
}

async function removeMember(m) {
  if (!canManage.value) return
  const who = m.username || m.email
  const ok = await confirm({ title: 'Remove member?', message: `${who} leaves this organization and all its workspaces.`, confirmText: 'Remove', danger: true })
  if (!ok) return
  try {
    await tenancyApi.removeOrgMember(props.orgSlug, m.user)
    members.value = members.value.filter((x) => x.user !== m.user)
    notify.success(`${who} was removed`)
  } catch (e) {
    notify.error(errText(e, 'The member was not removed.'))
  }
}

async function resend(inv) {
  busyId.value = inv.id
  try {
    await tenancyApi.resendInvite(props.orgSlug, inv.id)
    notify.success(`Invitation resent to ${inv.email}`)
    await loadInvites()
  } catch (e) {
    notify.error(errText(e, 'The invitation was not resent.'))
  } finally {
    busyId.value = null
  }
}

async function cancel(inv) {
  const ok = await confirm({ title: 'Cancel invitation?', message: `The invitation to ${inv.email} stops working.`, confirmText: 'Cancel invitation', danger: true })
  if (!ok) return
  try {
    await tenancyApi.cancelInvite(props.orgSlug, inv.id)
    invites.value = invites.value.filter((x) => x.id !== inv.id)
    notify.success('Invitation cancelled')
  } catch (e) {
    notify.error(errText(e, 'The invitation was not cancelled.'))
  }
}

watch(() => props.orgSlug, () => { loadMembers(); loadInvites() }, { immediate: true })
watch(canManage, (yes) => { if (yes) loadInvites() })   // the role can arrive after the slug
</script>
