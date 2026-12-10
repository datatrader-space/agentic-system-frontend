<template>
  <div class="modal-overlay" @click.self="$emit('close')">
    <div class="modal-content edit-service-modal">
      <!-- Header -->
      <div class="modal-header">
        <h2>✏️ Edit Service Configuration</h2>
        <button class="close-button" @click="$emit('close')">✕</button>
      </div>

      <!-- Form Body -->
      <div class="modal-body">
        <form @submit.prevent="handleSubmit">
          <!-- Service Name -->
          <div class="form-group">
            <label for="name">Service Name</label>
            <input
              id="name"
              v-model="formData.name"
              type="text"
              class="form-input"
              required
              placeholder="e.g., SessionBot API"
            />
          </div>

          <!-- Description -->
          <div class="form-group">
            <label for="description">Description</label>
            <textarea
              id="description"
              v-model="formData.description"
              class="form-textarea"
              rows="3"
              placeholder="What does this service do?"
            ></textarea>
          </div>

          <!-- Base URL -->
          <div class="form-group">
            <label for="baseUrl">Base URL</label>
            <input
              id="baseUrl"
              v-model="formData.base_url"
              type="url"
              class="form-input"
              required
              placeholder="https://api.example.com"
            />
            <p class="form-hint">The root URL for all API requests</p>
          </div>

          <!-- Category -->
          <div class="form-group">
            <label for="category">Category</label>
            <select id="category" v-model="formData.category" class="form-select">
              <option value="">Select a category</option>
              <option value="social_media">Social Media</option>
              <option value="project_management">Project Management</option>
              <option value="communication">Communication</option>
              <option value="crm">CRM</option>
              <option value="analytics">Analytics</option>
              <option value="data_enrichment">Data Enrichment</option>
              <option value="automation">Automation</option>
              <option value="other">Other</option>
            </select>
          </div>

          <!-- Icon (emoji picker or text input) -->
          <div class="form-group">
            <label for="icon">Icon (Emoji)</label>
            <input
              id="icon"
              v-model="formData.icon"
              type="text"
              class="form-input"
              maxlength="64"
              placeholder="logos:jira  ·  or an emoji"
            />
            <p class="form-hint">Emoji, or an Iconify name like <code>logos:jira</code> for the real product logo.</p>
          </div>

          <!-- Authentication Type -->
          <div class="form-group">
            <label for="authType">Authentication Type</label>
            <select id="authType" v-model="formData.auth_type" class="form-select" @change="handleAuthTypeChange">
              <option value="none">No Authentication</option>
              <option value="bearer">Bearer Token</option>
              <option value="api_key">API Key</option>
              <option value="basic">Basic Auth</option>
              <option value="oauth2">OAuth 2.0</option>
            </select>
          </div>

          <!-- Auth Config (conditional fields based on auth type) -->
          <div v-if="formData.auth_type !== 'none'" class="form-group">
            <label>Authentication Configuration</label>
            
            <!-- Bearer Token -->
            <div v-if="formData.auth_type === 'bearer'" class="auth-fields">
              <input
                v-model="formData.auth_config.token"
                type="password" autocomplete="new-password"
                :placeholder="storedSecrets.token ? 'Bearer Token — saved, leave blank to keep' : 'Bearer Token'"
                class="form-input"
              />
            </div>

            <!-- API Key -->
            <div v-else-if="formData.auth_type === 'api_key'" class="auth-fields">
              <input
                v-model="formData.auth_config.key"
                type="password" autocomplete="new-password"
                :placeholder="storedSecrets.key ? 'API Key — saved, leave blank to keep' : 'API Key'"
                class="form-input mb-2"
              />
              <input
                v-model="formData.auth_config.header_name"
                type="text"
                class="form-input"
                placeholder="Header name (e.g., X-API-Key)"
              />
            </div>

            <!-- Basic Auth -->
            <div v-else-if="formData.auth_type === 'basic'" class="auth-fields">
              <input
                v-model="formData.auth_config.username" autocomplete="off"
                type="text"
                class="form-input mb-2"
                placeholder="Username"
              />
              <input
                v-model="formData.auth_config.password"
                type="password" autocomplete="new-password"
                :placeholder="storedSecrets.password ? 'Password — saved, leave blank to keep' : 'Password'"
                class="form-input"
              />
            </div>

            <!-- OAuth 2.0 -->
            <div v-else-if="formData.auth_type === 'oauth2'" class="auth-fields">
              <input
                v-model="formData.auth_config.authorization_url"
                type="url"
                class="form-input mb-2"
                placeholder="Authorization URL *"
              />
              <input
                v-model="formData.auth_config.token_url"
                type="url"
                class="form-input mb-2"
                placeholder="Token URL *"
              />
              <input
                v-model="formData.auth_config.client_id" autocomplete="off"
                type="text"
                class="form-input mb-2"
                placeholder="Client ID *"
              />
              <input
                v-model="formData.auth_config.client_secret"
                type="password" autocomplete="new-password"
                class="form-input mb-2"
                :placeholder="storedSecrets.client_secret ? 'Client Secret — saved, leave blank to keep' : 'Client Secret'"
              />
              <input
                v-model="formData.auth_config.scopes"
                type="text"
                class="form-input mb-2"
                placeholder="Scopes (space-separated)"
              />
              <input
                v-model="formData.auth_config.user_scopes"
                type="text" autocomplete="off" spellcheck="false"
                class="form-input mb-2"
                aria-label="User token scopes"
                placeholder="User token scopes (Slack user_scope, optional) — acts as the person"
              />

              <!-- Advanced Options (collapsible) -->
              <div class="oauth-advanced">
                <button 
                  type="button" 
                  class="advanced-toggle"
                  @click="showOAuthAdvanced = !showOAuthAdvanced"
                >
                  {{ showOAuthAdvanced ? '▾' : '▸' }} Advanced Options
                </button>
                <div v-if="showOAuthAdvanced" class="advanced-fields">
                  <label class="checkbox-label">
                    <input type="checkbox" v-model="formData.auth_config.has_refresh_token" />
                    Has refresh token
                  </label>
                  <label class="checkbox-label">
                    <input type="checkbox" v-model="formData.auth_config.permanent_token" />
                    Permanent token (no expiry)
                  </label>
                  <textarea
                    v-model="formData.auth_config.extra_auth_params"
                    class="form-input mb-2"
                    placeholder='Extra auth params (JSON), e.g. {"access_type": "offline"}'
                    rows="2"
                  ></textarea>
                  <textarea
                    v-model="formData.auth_config.extra_token_params"
                    class="form-input"
                    placeholder='Extra token params (JSON), e.g. {"audience": "api.atlassian.com"}'
                    rows="2"
                  ></textarea>
                </div>
              </div>
            </div>
          </div>

          <!-- API Spec URL (optional) -->
          <div class="form-group">
            <label for="apiSpecUrl">API Spec URL (Optional)</label>
            <input
              id="apiSpecUrl"
              v-model="formData.api_spec_url"
              type="url"
              class="form-input"
              placeholder="https://api.example.com/openapi.json"
            />
          </div>

          <!-- API Docs URL (optional) -->
          <div class="form-group">
            <label for="apiDocsUrl">API Documentation URL (Optional)</label>
            <input
              id="apiDocsUrl"
              v-model="formData.api_docs_url"
              type="url"
              class="form-input"
              placeholder="https://docs.example.com"
            />
          </div>

          <!-- Built-in promotion — PLATFORM ADMINS ONLY.
               Registration could already do this; editing could not, so an existing service had no
               way to be promoted (or demoted) without re-registering it from scratch. The server
               enforces the same gate, so hiding this is a UI convenience, not the control itself. -->
          <div v-if="isPlatformAdmin" class="form-group builtin-toggle">
            <label class="flex items-start gap-2 cursor-pointer">
              <input
                v-model="formData.is_builtin"
                type="checkbox"
                class="form-checkbox"
                style="margin-top: 3px;"
              />
              <span>
                <strong>Built-in service</strong>
                <span class="builtin-note">
                  Available to <strong>every user on the platform</strong>, listed and connected in
                  Connectors alongside GitHub and Slack — each user connects their own account.
                  Only platform admins can manage it.
                </span>
              </span>
            </label>
          </div>

          <!-- Enabled Toggle -->
          <div class="form-group">
            <label class="flex items-center gap-2 cursor-pointer">
              <input
                v-model="formData.enabled"
                type="checkbox"
                class="form-checkbox"
              />
              <span>Service Enabled</span>
            </label>
            <p class="form-hint">Disabled services won't be available to agents</p>
          </div>
        </form>
      </div>

      <!-- Footer -->
      <div class="modal-footer">
        <button type="button" @click="$emit('close')" class="btn-secondary">
          Cancel
        </button>
        <button type="submit" @click="handleSubmit" class="btn-primary" :disabled="saving">
          {{ saving ? 'Saving...' : 'Save Changes' }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, onMounted } from 'vue'
import 'virtual:icon-subset-logos' // the bundled logos this file names, before its first render
import api from '../../services/api'
import { notify } from '@/composables/useNotify'

const props = defineProps({
  service: {
    type: Object,
    required: true
  }
})

const emit = defineEmits(['close', 'updated'])

const saving = ref(false)
const showOAuthAdvanced = ref(false)

// Form data with all editable fields
const formData = reactive({
  name: '',
  description: '',
  base_url: '',
  category: '',
  icon: '',
  auth_type: 'none',
  auth_config: {},
  is_builtin: false,
  api_spec_url: '',
  api_docs_url: '',
  enabled: true
})

// Initialize form with service data
onMounted(() => {
  formData.name = props.service.name || ''
  formData.description = props.service.description || ''
  formData.base_url = props.service.base_url || ''
  formData.category = props.service.category || ''
  formData.icon = props.service.icon || '🌐'
  formData.auth_type = props.service.auth_type || 'none'
  // The detail payload returns a REDACTED auth config: non-secret values verbatim, each secret as a
  // `has_<field>` flag. Copy the real values in so the form is not blank; secrets stay empty and are
  // preserved server-side when left untouched, so the user never has to retype a client secret to
  // change something else.
  const incomingAuth = props.service.auth_config || {}
  formData.auth_config = Object.fromEntries(
    Object.entries(incomingAuth).filter(([k]) => !k.startsWith('has_'))
  )
  storedSecrets.value = Object.fromEntries(
    Object.entries(incomingAuth)
      .filter(([k, v]) => k.startsWith('has_') && v)
      .map(([k]) => [k.slice(4), true])
  )
  formData.api_spec_url = props.service.api_spec_url || ''
  formData.api_docs_url = props.service.api_docs_url || ''
  formData.enabled = props.service.enabled !== false
  formData.is_builtin = !!props.service.is_builtin

  api.getCurrentUser()
    .then(({ data }) => {
      isPlatformAdmin.value = !!(data?.user?.is_platform_admin ?? data?.is_platform_admin)
    })
    .catch(() => { isPlatformAdmin.value = false })
})

// Handle auth type change - reset auth_config
// Which secrets are already stored (from the `has_<field>` flags). Used only to label the inputs —
// the values themselves are never sent to the client.
const storedSecrets = ref({})

// Platform admin (is_staff OR is_superuser) — one server-resolved field, never the org role: signup
// makes everyone the owner of their personal org. Fails closed, so no proof means no admin control.
const isPlatformAdmin = ref(false)

// Switching auth type genuinely discards the old type's fields; they do not apply any more.
const handleAuthTypeChange = () => {
  formData.auth_config = {}
  storedSecrets.value = {}
}

// Submit form
const handleSubmit = async () => {
  saving.value = true

  try {
    const { data } = await api.updateService(props.service.id, {
      name: formData.name,
      description: formData.description,
      base_url: formData.base_url,
      category: formData.category,
      icon: formData.icon,
      auth_type: formData.auth_type,
      auth_config: formData.auth_config,
      api_spec_url: formData.api_spec_url,
      api_docs_url: formData.api_docs_url,
      enabled: formData.enabled,
      // Honoured server-side only for a platform admin; a non-admin sending it is ignored.
      is_builtin: formData.is_builtin
    })

    // Publishing an OAuth service converts its own app into the platform's shared provider; the server says
    // which redirect URI that app must now also accept, and the admin has to act on it.
    if (data?.oauth_provider) notify.success(data.message, { timeout: 15000 })
    emit('updated')
    emit('close')
  } catch (err) {
    console.error('Failed to update service:', err)
    notify.error(err.response?.data?.error || 'Failed to update service')
  } finally {
    saving.value = false
  }
}
</script>

<style scoped>
.modal-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
  padding: 20px;
}

.edit-service-modal {
  width: 100%;
  max-width: 600px;
  max-height: 90vh;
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
  padding: 24px;
  border-bottom: 1px solid var(--vm-line-2);
}

.modal-header h2 {
  margin: 0;
  font-size: 20px;
  font-weight: 600;
}

.close-button {
  background: none;
  border: none;
  font-size: 24px;
  cursor: pointer;
  color: var(--vm-ink-faint);
  padding: 8px;
  line-height: 1;
}

.close-button:hover {
  color: var(--vm-ink);
}

.modal-body {
  flex: 1;
  overflow-y: auto;
  padding: 24px;
}

.modal-footer {
  display: flex;
  justify-content: flex-end;
  gap: 12px;
  padding: 16px 24px;
  border-top: 1px solid var(--vm-line-2);
  background: var(--vm-surface-soft);
}

/* Form Styles */
.form-group {
  margin-bottom: 20px;
}

.form-group label {
  display: block;
  font-size: 14px;
  font-weight: 600;
  color: var(--vm-ink-soft);
  margin-bottom: 6px;
}

.form-input,
.form-select,
.form-textarea {
  width: 100%;
  padding: 10px 12px;
  border: 1px solid #d1d5db;
  border-radius: 6px;
  font-size: 14px;
  transition: border-color 0.2s, box-shadow 0.2s;
}

.form-input:focus,
.form-select:focus,
.form-textarea:focus {
  outline: none;
  border-color: #3b82f6;
  box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.1);
}

.form-textarea {
  resize: vertical;
  font-family: inherit;
}

.form-hint {
  margin-top: 4px;
  font-size: 12px;
  color: var(--vm-ink-faint);
}

.form-checkbox {
  width: 18px;
  height: 18px;
  cursor: pointer;
}

.auth-fields {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.mb-2 {
  margin-bottom: 8px;
}

/* Buttons */
.btn-primary {
  padding: 10px 20px;
  background: #3b82f6;
  color: white;
  border: none;
  border-radius: 6px;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.2s;
}

.btn-primary:hover:not(:disabled) {
  background: #2563eb;
}

.btn-primary:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.btn-secondary {
  padding: 10px 20px;
  background: white;
  color: var(--vm-ink-soft);
  border: 1px solid #d1d5db;
  border-radius: 6px;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.2s;
}

.btn-secondary:hover {
  background: var(--vm-surface-soft);
}

/* OAuth2 Advanced Options */
.oauth-advanced {
  margin-top: 8px;
}

.advanced-toggle {
  background: none;
  border: none;
  color: var(--vm-ink-faint);
  cursor: pointer;
  font-size: 13px;
  padding: 4px 0;
}
.advanced-toggle:hover {
  color: var(--vm-ink-soft);
}

.advanced-fields {
  margin-top: 8px;
  padding: 12px;
  border: 1px solid var(--vm-line-2);
  border-radius: 6px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.checkbox-label {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
  color: var(--vm-ink-soft);
  cursor: pointer;
}
.builtin-toggle {
  padding: 10px 12px;
  border: 1px solid #fcd34d;
  border-radius: 8px;
  background: var(--vm-amber-soft);
}
.builtin-note {
  display: block;
  margin-top: 2px;
  font-size: 12px;
  font-weight: 400;
  line-height: 1.45;
  color: var(--vm-amber-ink);
}
</style>
