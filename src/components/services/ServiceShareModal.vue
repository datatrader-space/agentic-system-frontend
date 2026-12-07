<template>
  <div class="modal-overlay" @click.self="$emit('close')">
    <div class="modal-content share-modal" role="dialog" aria-modal="true" aria-labelledby="share-service-title">
      <!-- Header -->
      <div class="modal-header">
        <div class="flex items-center gap-3">
          <div class="text-2xl" aria-hidden="true">🔗</div>
          <div>
            <h2 id="share-service-title">Share Service</h2>
            <p class="text-gray-500 text-sm">{{ service.name }}</p>
          </div>
        </div>
        <button class="close-button" aria-label="Close" @click="$emit('close')">✕</button>
      </div>

      <div class="modal-body">
        <!-- Share Form -->
        <div class="section">
          <h3>Share with another workspace</h3>
          <div class="share-form">
            <div class="form-row">
              <label class="sr-only" for="share-target">Share with</label>
              <select id="share-target" v-model="target" class="share-input">
                <option value="" disabled>Choose where to share it</option>
                <option v-if="activeOrg" :value="`org:${activeOrg.id}`">Every workspace of {{ activeOrg.name }}</option>
                <option v-for="w in otherWorkspaces" :key="w.id" :value="`ws:${w.id}`">
                  {{ w.name }}{{ w.org_name ? ` · ${w.org_name}` : '' }}
                </option>
              </select>
              <label class="sr-only" for="share-role">Role</label>
              <select id="share-role" v-model="shareRole" class="permission-select">
                <option value="viewer">Can see</option>
                <option value="user">Can use</option>
                <option value="editor">Can edit</option>
              </select>
              <button
                @click="handleShare"
                class="share-button"
                :disabled="!target || sharing"
              >
                {{ sharing ? 'Sharing…' : 'Share' }}
              </button>
            </div>
            <p class="form-help">
              The service stays in this workspace. People in the workspace you share with use it with
              <strong>their own sign-ins</strong>; your credentials are never shared.
            </p>
            <div v-if="shareError" class="error-msg" role="alert">{{ shareError }}</div>
            <div v-if="shareSuccess" class="success-msg" role="status">{{ shareSuccess }}</div>
          </div>
        </div>

        <!-- Current Shares -->
        <div class="section">
          <h3>Shared with</h3>
          <div v-if="loadingShares" class="loading-state">
            <div class="spinner-sm"></div>
            <span>Loading shares…</span>
          </div>
          <div v-else-if="shares.length === 0" class="empty-state">
            <p>This service is not shared with another workspace.</p>
          </div>
          <div v-else class="shares-list">
            <div v-for="share in shares" :key="share.id" class="share-item">
              <div class="share-info">
                <div class="share-user">
                  <span class="user-avatar" aria-hidden="true">{{ targetName(share).charAt(0).toUpperCase() }}</span>
                  <div>
                    <div class="font-medium">{{ targetName(share) }}</div>
                    <div class="text-xs text-gray-500">
                      Shared by {{ share.granted_by?.username || 'someone' }} · {{ formatDate(share.created_at) }}
                    </div>
                  </div>
                </div>
                <div class="share-meta">
                  <span class="permission-badge" :class="'perm-' + share.role">{{ formatRole(share.role) }}</span>
                  <span v-if="share.expires_at" class="text-xs text-gray-500">
                    Expires {{ formatDate(share.expires_at) }}
                  </span>
                </div>
              </div>
              <button
                @click="handleRevoke(share)"
                class="revoke-button"
                :disabled="revoking === share.id"
              >
                {{ revoking === share.id ? '…' : 'Stop sharing' }}
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- Footer -->
      <div class="modal-footer">
        <div></div>
        <button @click="$emit('close')" class="btn-secondary">Close</button>
      </div>
    </div>
  </div>
</template>

<script setup>
// ADM-1418: a service is shared with a WORKSPACE (or every workspace of the organization) through one ResourceShare
// (tenancyApi.createShare); the person-to-person service share is retired. Credentials are never shared.
import { computed, ref, onMounted } from 'vue'
import tenancyApi from '../../services/tenancyApi'
import { getActiveWorkspaceId } from '../../services/activeWorkspace'
import { notify } from '@/composables/useNotify'
import { confirm } from '@/composables/useConfirm'

const props = defineProps({
  service: { type: Object, required: true }
})

const emit = defineEmits(['close', 'updated'])

const workspaces = ref([])
const target = ref('')
const shareRole = ref('user')
const sharing = ref(false)
const shareError = ref('')
const shareSuccess = ref('')

const shares = ref([])
const loadingShares = ref(true)
const revoking = ref(null)

const activeWorkspace = computed(() =>
  workspaces.value.find(w => String(w.id) === String(getActiveWorkspaceId())) || null)
const activeOrg = computed(() => {
  const w = activeWorkspace.value
  const id = w?.organization_id ?? w?.org_id ?? w?.organization?.id
  return id ? { id, name: w.org_name || w.organization?.name || 'this organization' } : null
})
const otherWorkspaces = computed(() =>
  workspaces.value.filter(w => String(w.id) !== String(getActiveWorkspaceId())))

const loadWorkspaces = async () => {
  try {
    const res = await tenancyApi.getAllWorkspaces()
    workspaces.value = res.data?.results ?? res.data ?? []
  } catch (err) {
    console.error('Failed to load workspaces:', err)
  }
}

const loadShares = async () => {
  loadingShares.value = true
  try {
    const res = await tenancyApi.listShares({ direction: 'out' })
    shares.value = (res.data?.shares || []).filter(
      s => s.kind === 'service' && String(s.resource_id) === String(props.service.id))
  } catch (err) {
    console.error('Failed to load shares:', err)
  } finally {
    loadingShares.value = false
  }
}

const targetName = (share) =>
  share.target_workspace?.name || (share.target_organization ? `Every workspace of ${share.target_organization.name}` : '?')

const handleShare = async () => {
  if (!target.value) return
  sharing.value = true
  shareError.value = ''
  shareSuccess.value = ''
  const [kind, id] = target.value.split(':')
  try {
    await tenancyApi.createShare({
      kind: 'service',
      resource_id: props.service.id,
      role: shareRole.value,
      ...(kind === 'org' ? { target_organization_id: Number(id) } : { target_workspace_id: Number(id) }),
    })
    shareSuccess.value = 'Shared.'
    target.value = ''
    await loadShares()
    emit('updated')
  } catch (err) {
    shareError.value = err.response?.data?.detail || err.response?.data?.error || 'Failed to share service'
  } finally {
    sharing.value = false
  }
}

const handleRevoke = async (share) => {
  if (!(await confirm({ title: 'Stop sharing?', message: `${props.service.name} will no longer be shared with ${targetName(share)}.`, confirmText: 'Stop sharing', danger: true }))) return
  revoking.value = share.id
  try {
    await tenancyApi.revokeShare(share.id)
    await loadShares()
    emit('updated')
  } catch (err) {
    notify.error('Failed to stop sharing: ' + (err.response?.data?.detail || err.response?.data?.error || err.message))
  } finally {
    revoking.value = null
  }
}

const formatRole = (role) => ({ viewer: 'Can see', user: 'Can use', editor: 'Can edit' }[role] || role)

const formatDate = (dateString) => {
  if (!dateString) return ''
  const date = new Date(dateString)
  const now = new Date()
  const diff = now - date
  if (diff < 60000) return 'Just now'
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`
  return date.toLocaleDateString()
}

onMounted(() => { loadWorkspaces(); loadShares() })
</script>

<style scoped>
.modal-overlay {
  position: fixed;
  top: 0; left: 0; right: 0; bottom: 0;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
  padding: 20px;
}

.share-modal {
  width: 100%;
  max-width: 640px;
  max-height: 80vh;
  display: flex;
  flex-direction: column;
}

.modal-content {
  background: white;
  border-radius: 12px;
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.3);
  overflow: hidden;
}

.modal-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 20px 24px;
  border-bottom: 1px solid var(--vm-line-2);
}

.modal-header h2 { margin: 0; font-size: 20px; font-weight: 600; }

.close-button {
  background: none; border: none;
  font-size: 20px; cursor: pointer;
  color: var(--vm-ink-faint); padding: 8px; line-height: 1;
}
.close-button:hover { color: var(--vm-ink); }

.modal-body {
  flex: 1;
  overflow-y: auto;
  padding: 24px;
}

.modal-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 12px 24px;
  border-top: 1px solid var(--vm-line-2);
  background: var(--vm-surface-soft);
}

.section { margin-bottom: 24px; }
.section h3 {
  font-size: 16px;
  font-weight: 600;
  margin-bottom: 12px;
  color: var(--vm-ink);
}

/* Share Form */
.share-form { display: flex; flex-direction: column; gap: 8px; }
.form-row { display: flex; gap: 8px; }
.share-input {
  flex: 1;
  padding: 8px 12px;
  border: 1px solid #d1d5db;
  border-radius: 6px;
  font-size: 14px;
}
.share-input:focus { outline: none; border-color: #3b82f6; box-shadow: 0 0 0 2px rgba(59,130,246,0.15); }
.permission-select {
  padding: 8px 12px;
  border: 1px solid #d1d5db;
  border-radius: 6px;
  font-size: 14px;
  min-width: 130px;
}
.share-button {
  padding: 8px 20px;
  background: #3b82f6;
  color: white;
  border: none;
  border-radius: 6px;
  font-weight: 600;
  cursor: pointer;
  font-size: 14px;
  white-space: nowrap;
}
.share-button:hover { background: #2563eb; }
.share-button:disabled { background: #93c5fd; cursor: not-allowed; }
.form-help { font-size: 12px; color: var(--vm-ink-faint); line-height: 1.5; }
.error-msg { color: var(--vm-red-ink); font-size: 13px; padding: 6px 10px; background: var(--vm-red-soft); border-radius: 6px; }
.success-msg { color: var(--vm-green-ink); font-size: 13px; padding: 6px 10px; background: var(--vm-green-soft); border-radius: 6px; }

/* Shares List */
.shares-list { display: flex; flex-direction: column; gap: 8px; }
.share-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  background: var(--vm-surface-soft);
  border: 1px solid var(--vm-line-2);
  border-radius: 8px;
}
.share-info { display: flex; flex-direction: column; gap: 6px; }
.share-user { display: flex; align-items: center; gap: 10px; }
.user-avatar {
  width: 32px; height: 32px;
  background: linear-gradient(135deg, #6366f1, #2563EB);
  color: white;
  border-radius: 50%;
  display: flex; align-items: center; justify-content: center;
  font-weight: 700; font-size: 14px;
}
.share-meta { display: flex; align-items: center; gap: 8px; margin-left: 42px; }
.permission-badge {
  padding: 2px 8px;
  border-radius: 12px;
  font-size: 11px;
  font-weight: 600;
}
.perm-viewer { background: var(--vm-surface-soft); color: var(--vm-link); }
.perm-user { background: var(--vm-amber-soft); color: var(--vm-amber-ink); }
.perm-editor { background: var(--vm-red-soft); color: var(--vm-red-ink); }
.revoke-button {
  padding: 6px 14px;
  background: transparent;
  color: var(--vm-red-ink);
  border: 1px solid #fca5a5;
  border-radius: 6px;
  font-size: 13px;
  cursor: pointer;
  font-weight: 500;
}
.revoke-button:hover { background: var(--vm-red-soft); }
.revoke-button:disabled { opacity: 0.5; cursor: not-allowed; }

/* Utility */
.loading-state, .empty-state {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 16px;
  color: var(--vm-ink-faint);
  font-size: 14px;
}
.empty-state { justify-content: center; }
.spinner-sm {
  width: 16px; height: 16px;
  border: 2px solid var(--vm-line-2);
  border-top-color: #3b82f6;
  border-radius: 50%;
  animation: spin 0.6s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg); } }

.btn-secondary {
  padding: 8px 16px;
  background: var(--vm-surface-soft);
  color: var(--vm-ink-soft);
  border: 1px solid #d1d5db;
  border-radius: 6px;
  cursor: pointer;
  font-weight: 500;
}
.btn-secondary:hover { background: #e5e7eb; }
</style>
