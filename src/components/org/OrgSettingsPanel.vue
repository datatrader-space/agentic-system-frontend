<template>
  <div class="oa-stack" data-test="org-settings-panel">
    <article class="oa-panel" aria-labelledby="org-general-title">
      <header class="oa-head"><h2 id="org-general-title">General</h2></header>
      <p v-if="loadError" class="oa-error" role="alert">{{ loadError }}</p>
      <template v-else-if="org">
        <p v-if="!canManage" class="oa-note" role="note" data-test="settings-readonly">
          You are a {{ myRole || 'member' }} of this organization. Only its owner or an admin can change these settings.
        </p>
        <form class="oa-form" @submit.prevent="save">
          <div class="oa-row">
            <label for="org-name">Organization name</label>
            <input id="org-name" v-model="form.name" name="name" autocomplete="off" class="oa-input" maxlength="200" :readonly="!canManage" data-test="org-name" />
          </div>
          <div class="oa-row">
            <label for="org-slug">Address name (slug)</label>
            <input id="org-slug" v-model="form.slug" name="slug" autocomplete="off" spellcheck="false" translate="no" class="oa-input" maxlength="100" :readonly="!canManage" aria-describedby="org-slug-hint" data-test="org-slug" />
            <p id="org-slug-hint" class="oa-muted">Used in links to this organization. Changing it breaks links people saved.</p>
          </div>
          <div v-if="canManage" class="oa-actions">
            <button type="submit" class="oa-btn primary" data-test="org-save" :disabled="saving || !form.name.trim() || !form.slug.trim() || !dirty">
              {{ saving ? 'Saving…' : 'Save changes' }}
            </button>
          </div>
        </form>
      </template>
      <p v-else class="oa-muted" role="status">Loading…</p>
    </article>

    <article v-if="org && canManage" class="oa-panel" aria-labelledby="org-security-title" data-test="org-security">
      <header class="oa-head"><h2 id="org-security-title">Security and single sign-on</h2></header>
      <OrgSsoSettings :org-slug="slug" />
    </article>

    <article v-if="org && isOwner" class="oa-panel danger" aria-labelledby="org-danger-title" data-test="org-danger">
      <header class="oa-head"><h2 id="org-danger-title">Danger zone</h2></header>
      <div class="oa-danger-row">
        <div>
          <strong>Delete this organization</strong>
          <p>Deletes the organization with all its workspaces, members and their data. This cannot be undone.</p>
        </div>
        <button type="button" class="oa-btn danger" data-test="org-delete" :disabled="deleting" @click="deleteOrg">
          {{ deleting ? 'Deleting…' : 'Delete organization' }}
        </button>
      </div>
    </article>
  </div>
</template>

<script setup>
// ADM-1534: the organization's own settings on /dashboard/organization/settings (moved here from the old org
// settings page): its name and address name, single sign-on (owners and admins), and deleting it (owner only).
// The org APIs answer the ACTIVE organization only; the server checks every write (tenancy/views.py OrgDetailView).
import { computed, reactive, ref, watch } from 'vue'
import { lazyComponent } from '../../utils/lazyComponent'
import tenancyApi from '../../services/tenancyApi'
import { notify } from '../../composables/useNotify'
import { confirm } from '../../composables/useConfirm'
import './orgAdmin.css'

const OrgSsoSettings = lazyComponent(() => import('./OrgSsoSettings.vue'), { loadingLabel: 'Loading single sign-on…' })

const props = defineProps({ orgSlug: { type: String, default: '' } })
const emit = defineEmits(['saved'])

const slug = ref(props.orgSlug)
const org = ref(null)
const loadError = ref('')
const form = reactive({ name: '', slug: '' })
const saving = ref(false)
const deleting = ref(false)

// The person's role in this organization (the org API's my_role). Unknown until it loads: nothing offered.
const myRole = computed(() => org.value?.my_role || null)
const isOwner = computed(() => myRole.value === 'owner')
const canManage = computed(() => myRole.value === 'owner' || myRole.value === 'admin')
const dirty = computed(() => !!org.value && (form.name.trim() !== org.value.name || form.slug.trim() !== org.value.slug))

function errText(e, fallback) {
  const d = e?.response?.data
  if (d?.detail || d?.error) return d.detail || d.error
  const first = d && typeof d === 'object' ? Object.values(d).flat().find((v) => typeof v === 'string') : null
  return first || fallback
}

async function load() {
  if (!slug.value) return
  try {
    const { data } = await tenancyApi.getOrg(slug.value)
    org.value = data
    form.name = data.name || ''
    form.slug = data.slug || ''
    loadError.value = ''
  } catch (e) {
    loadError.value = errText(e, "This organization's settings couldn't be loaded. Reload the page to try again.")
  }
}

async function save() {
  if (!canManage.value || saving.value || !dirty.value) return
  saving.value = true
  try {
    const { data } = await tenancyApi.updateOrg(slug.value, { name: form.name.trim(), slug: form.slug.trim() })
    org.value = { ...org.value, ...data }
    slug.value = data?.slug || form.slug.trim()
    form.name = org.value.name; form.slug = org.value.slug
    notify.success('Organization saved')
    emit('saved', { name: org.value.name, slug: slug.value })
  } catch (e) {
    notify.error(errText(e, 'The organization was not saved.'))
  } finally {
    saving.value = false
  }
}

async function deleteOrg() {
  if (!isOwner.value || deleting.value) return
  const ok = await confirm({
    title: 'Delete organization?',
    message: `"${org.value?.name}" is deleted with all its workspaces, members and data. This cannot be undone.`,
    confirmText: 'Delete organization', danger: true,
  })
  if (!ok) return
  deleting.value = true
  try {
    await tenancyApi.deleteOrg(slug.value)
    window.location.assign('/dashboard')                // a full reload: nothing of the deleted org stays in a store
  } catch (e) {
    notify.error(errText(e, 'The organization was not deleted.'))
    deleting.value = false
  }
}

watch(() => props.orgSlug, (s) => { if (s && s !== slug.value) slug.value = s; load() }, { immediate: true })
</script>
