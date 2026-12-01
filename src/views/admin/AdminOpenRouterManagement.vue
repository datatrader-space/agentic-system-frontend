<template>
  <div class="orm admin-page">
    <header class="admin-page-header">
      <div class="orm-heading">
        <span class="orm-page-icon"><KeyRound :size="24" aria-hidden="true" /></span>
        <div>
          <div class="orm-eyebrow">AI &amp; agents</div>
          <h1 class="admin-page-title">OpenRouter management</h1>
          <p>
            The OpenRouter account, managed with its management key: the balance, the API keys, rules and budgets,
            usage, workspaces, provider keys, logging, presets and the organization. The management key cannot call
            models. It is checked with OpenRouter before it is kept, stored encrypted, and never shown again.
          </p>
        </div>
      </div>
      <button class="btn" type="button" :disabled="loading" data-test="orm-refresh" @click="load">
        <RefreshCw :size="15" aria-hidden="true" />Refresh
      </button>
    </header>

    <div v-if="loading" class="orm-loading" role="status" aria-label="Loading the OpenRouter management page">
      <div class="orm-skeleton"></div>
    </div>

    <div v-else-if="loadError" class="orm-load-error admin-surface" role="alert" data-test="orm-load-error">
      <TriangleAlert :size="18" aria-hidden="true" />
      <span>{{ loadError }}</span>
      <button class="btn" type="button" @click="load">Try again</button>
    </div>

    <section v-else-if="!state.connection" class="orm-card admin-surface" data-test="orm-no-connection">
      <h2>No OpenRouter connection</h2>
      <p class="orm-help">Add OpenRouter on <router-link to="/admin-dashboard/platform-apis">Platform APIs</router-link> first. The management key belongs to that connection.</p>
    </section>

    <template v-else>
      <!-- The management key -->
      <section v-if="state.has_key" class="orm-card admin-surface" aria-labelledby="orm-status-title" data-test="orm-status">
        <div class="orm-card-head">
          <h2 id="orm-status-title">Management key</h2>
          <span class="orm-badge is-good"><CircleCheck :size="14" aria-hidden="true" />Added</span>
        </div>
        <dl class="orm-facts">
          <div><dt>Account balance</dt>
            <dd v-if="balance" data-test="orm-balance" :class="{ 'is-bad': Number(balance.balance_usd) < 0 }">
              <strong>{{ money(balance.balance_usd) }}</strong> <span class="orm-muted">({{ money(balance.total_credits) }} bought, {{ money(balance.total_usage) }} used)</span>
            </dd>
            <dd v-else class="is-bad" data-test="orm-balance-error">{{ state.balance_error || 'Not read' }}</dd>
          </div>
          <div><dt>Account type</dt><dd>{{ ACCOUNT_WORDS[state.account] || 'Not known' }}</dd></div>
          <div><dt>Connection</dt><dd>{{ state.connection.name }}</dd></div>
          <div><dt>Added</dt><dd>{{ when(state.added_at) }}</dd></div>
          <div><dt>Expires on</dt><dd>{{ state.expires_on ? day(state.expires_on) : 'Not entered' }}</dd></div>
          <div><dt>Last successful check</dt><dd>{{ when(state.checked_at) }}</dd></div>
        </dl>
        <p v-if="balance && Number(balance.balance_usd) <= 0" class="orm-note is-bad" role="note" data-test="orm-empty-note">
          The account has no credit left, so OpenRouter refuses AADML's chats. Top it up on
          <a href="https://openrouter.ai/settings/credits" target="_blank" rel="noopener noreferrer">openrouter.ai/settings/credits</a>.
        </p>
        <p v-if="expiresSoon" class="orm-note" role="note">This key expires on {{ day(state.expires_on) }}. Create a new one on OpenRouter and use Replace before then.</p>
        <p v-if="refusal" class="orm-state is-bad" role="alert" data-test="orm-refusal"><TriangleAlert :size="15" aria-hidden="true" />{{ refusal }}</p>
        <div class="orm-actions">
          <button class="btn btn-primary" type="button" :disabled="!!busy" data-test="orm-test" @click="test">
            <Activity :size="15" aria-hidden="true" />{{ busy === 'test' ? 'Testing…' : 'Test' }}
          </button>
          <button class="btn" type="button" :disabled="!!busy" :aria-expanded="replacing" aria-controls="orm-key-form" data-test="orm-replace" @click="startReplace">
            <Replace :size="15" aria-hidden="true" />Replace
          </button>
          <button class="btn orm-remove" type="button" :disabled="!!busy" data-test="orm-remove" @click="remove">
            <Trash2 :size="15" aria-hidden="true" />{{ busy === 'remove' ? 'Removing…' : 'Remove' }}
          </button>
        </div>
      </section>

      <section v-if="!state.has_key || replacing" class="orm-card admin-surface" aria-labelledby="orm-add-title" data-test="orm-add">
        <h2 id="orm-add-title">{{ replacing ? 'Replace the management key' : 'Add the management key' }}</h2>
        <ol class="orm-steps">
          <li>Open <a href="https://openrouter.ai/settings/management-keys" target="_blank" rel="noopener noreferrer">openrouter.ai/settings/management-keys</a> and create a key.</li>
          <li>Recommended there: <strong>organization</strong> scope, <strong>read/write</strong> access, a <strong>90-day</strong> expiry.</li>
          <li>Paste it below. OpenRouter shows it only once.</li>
        </ol>
        <form id="orm-key-form" class="orm-form" autocomplete="off" @submit.prevent="save">
          <label class="orm-label" for="orm-key">Management key</label>
          <input id="orm-key" ref="keyInput" v-model="keyText" class="orm-input" type="password" name="openrouter-management-key"
                 autocomplete="off" spellcheck="false" maxlength="500" placeholder="sk-or-v1-…" :aria-invalid="!!refusal || undefined"
                 aria-describedby="orm-key-help" data-test="orm-key-input" required>
          <p id="orm-key-help" class="orm-help">Sent once to AADML's server, checked with OpenRouter, and never shown again.</p>
          <label class="orm-label" for="orm-expires">Expires on <span class="orm-muted">(optional)</span></label>
          <input id="orm-expires" v-model="expiresOn" class="orm-input orm-date" type="date" :min="today"
                 aria-describedby="orm-expires-help" data-test="orm-expires-input">
          <p id="orm-expires-help" class="orm-help">The expiry you chose on OpenRouter. OpenRouter does not tell AADML later.</p>
          <p v-if="refusal && !state.has_key" class="orm-state is-bad" role="alert" data-test="orm-refusal"><TriangleAlert :size="15" aria-hidden="true" />{{ refusal }}</p>
          <div class="orm-actions">
            <button class="btn btn-primary" type="submit" :disabled="!keyText.trim() || !!busy" data-test="orm-save">
              <Save :size="15" aria-hidden="true" />{{ busy === 'save' ? 'Checking with OpenRouter…' : 'Save' }}
            </button>
            <button v-if="replacing" class="btn" type="button" :disabled="busy === 'save'" @click="cancelReplace">Cancel</button>
          </div>
        </form>
      </section>

      <!-- Auto top-up: off by default, the admin's numbers kept for when a payment method is connected -->
      <OpenRouterAutoTopUp />

      <!-- Everything else the management key controls, one tab per area (all on this one page). -->
      <div v-if="state.has_key" class="orm-tabs" role="tablist" aria-label="OpenRouter account areas" data-test="orm-tabs" @keydown="tabKey">
        <button v-for="t in TABS" :id="`orm-tab-${t.id}`" :key="t.id" ref="tabButtons" class="orm-tab" type="button" role="tab"
                :aria-selected="tab === t.id" :aria-controls="`orm-panel-${t.id}`" :tabindex="tab === t.id ? 0 : -1"
                :data-test="`orm-tab-${t.id}`" @click="pickTab(t.id)">
          <component :is="t.icon" :size="15" aria-hidden="true" />{{ t.label }}
        </button>
      </div>

      <div v-if="state.has_key && workspaces.length > 1 && WORKSPACED_TABS.includes(tab)" class="orm-ws-pick">
        <label class="orm-label" for="orm-ws">Workspace</label>
        <select id="orm-ws" class="orm-input" :value="wsParams.workspace_id" data-test="orm-ws-pick" @change="pickedWorkspace = $event.target.value">
          <option v-for="w in workspaces" :key="w.id" :value="w.id">{{ w.name }}</option>
        </select>
      </div>

      <!-- The account's API keys -->
      <div v-if="state.has_key" v-show="tab === 'keys'" id="orm-panel-keys" role="tabpanel" aria-labelledby="orm-tab-keys" tabindex="0">
      <section class="orm-card admin-surface" aria-labelledby="orm-keys-title" data-test="orm-keys">
        <div class="orm-card-head">
          <div>
            <h2 id="orm-keys-title">API keys on the account</h2>
            <p class="orm-help">Every key, disabled and expired ones included. Usage is in US dollars.</p>
          </div>
          <div class="orm-actions orm-actions-tight">
            <button class="btn" type="button" :disabled="keysLoading" data-test="orm-keys-refresh" @click="loadKeys">
              <RefreshCw :size="15" aria-hidden="true" />Reload keys
            </button>
            <button v-if="!readOnly" class="btn btn-primary" type="button" :aria-expanded="creating" aria-controls="orm-create-form" data-test="orm-create-open" @click="startCreate">
              <Plus :size="15" aria-hidden="true" />Create key
            </button>
          </div>
        </div>

        <p v-if="readOnly" class="orm-note" role="note" data-test="orm-read-only">This management key is read-only: OpenRouter refuses every change made with it, so the change buttons are hidden. Replace it with a read/write key to manage keys here.</p>
        <p v-if="keysData && !keysData.aadml_key_known" class="orm-note" role="note" data-test="orm-aadml-unknown">AADML could not tell which key its chats run on, so no key can be disabled or deleted here right now.</p>

        <!-- The one-time secret of a key just created -->
        <div v-if="secret" class="orm-secret" role="region" aria-labelledby="orm-secret-title" data-test="orm-secret">
          <h3 id="orm-secret-title">Copy the new key now</h3>
          <p class="orm-help">“{{ secret.name }}” was created. OpenRouter shows its secret only once; AADML does not keep it unless you use it as AADML's key.</p>
          <div class="orm-secret-row">
            <input class="orm-input orm-mono" :value="secret.key" readonly aria-label="The new key" data-test="orm-secret-value" @focus="$event.target.select()">
            <button class="btn" type="button" data-test="orm-secret-copy" @click="copySecret"><Copy :size="15" aria-hidden="true" />{{ copied ? 'Copied' : 'Copy' }}</button>
          </div>
          <div class="orm-actions">
            <button class="btn btn-primary" type="button" :disabled="!!busy" data-test="orm-use-as-aadml" @click="useAsAadml">
              <ArrowRightLeft :size="15" aria-hidden="true" />{{ busy === 'switch' ? 'Testing the new key…' : "Use as AADML's key" }}
            </button>
            <button class="btn" type="button" :disabled="busy === 'switch'" data-test="orm-secret-done" @click="forgetSecret">Done, I copied it</button>
          </div>
          <p v-if="switchError" class="orm-state is-bad" role="alert" data-test="orm-switch-error"><TriangleAlert :size="15" aria-hidden="true" />{{ switchError }}</p>
        </div>

        <p v-if="previousLabel" class="orm-note" role="note" data-test="orm-old-key-note">
          AADML now runs on the new key. The old key ({{ previousLabel }}) still works on OpenRouter.
          <button v-if="oldKey && !oldKey.disabled && !readOnly" class="btn orm-inline-btn" type="button" :disabled="!!busy" data-test="orm-disable-old" @click="setDisabled(oldKey, true)">Disable the old key</button>
        </p>

        <!-- Create a key -->
        <form v-if="creating" id="orm-create-form" class="orm-form orm-subform" autocomplete="off" data-test="orm-create-form" @submit.prevent="createKey">
          <h3>Create a key</h3>
          <KeyFields v-model="draft" id-prefix="orm-new" :today="today" with-expiry />
          <p v-if="formError" class="orm-state is-bad" role="alert">{{ formError }}</p>
          <div class="orm-actions">
            <button class="btn btn-primary" type="submit" :disabled="!draft.name.trim() || !!busy" data-test="orm-create-save">
              <Plus :size="15" aria-hidden="true" />{{ busy === 'create' ? 'Creating…' : 'Create' }}
            </button>
            <button class="btn" type="button" :disabled="busy === 'create'" @click="creating = false">Cancel</button>
          </div>
        </form>

        <!-- Change a key -->
        <form v-if="editing" class="orm-form orm-subform" autocomplete="off" data-test="orm-edit-form" @submit.prevent="saveEdit">
          <h3>Change “{{ editing.name }}”</h3>
          <KeyFields v-model="draft" id-prefix="orm-edit" :today="today" />
          <p v-if="formError" class="orm-state is-bad" role="alert">{{ formError }}</p>
          <div class="orm-actions">
            <button class="btn btn-primary" type="submit" :disabled="!draft.name.trim() || !!busy" data-test="orm-edit-save">
              <Save :size="15" aria-hidden="true" />{{ busy === 'edit' ? 'Saving…' : 'Save' }}
            </button>
            <button class="btn" type="button" :disabled="busy === 'edit'" @click="editing = null">Cancel</button>
          </div>
        </form>

        <div v-if="keysLoading && !keysData" class="orm-skeleton orm-skeleton-sm" role="status" aria-label="Loading the keys"></div>
        <p v-else-if="keysError" class="orm-state is-bad" role="alert" data-test="orm-keys-error"><TriangleAlert :size="15" aria-hidden="true" />{{ keysError }}</p>
        <p v-else-if="keysData && !keysData.keys.length" class="orm-help">The account has no API keys.</p>
        <ul v-else-if="keysData" class="orm-keys" data-test="orm-keys-list">
          <li v-for="k in keysData.keys" :key="k.hash" class="orm-key" :class="{ 'is-off': k.disabled }" :data-test="`orm-key-${k.hash}`">
            <div class="orm-key-head">
              <div class="orm-key-name">
                <strong>{{ k.name }}</strong>
                <span class="orm-mono orm-muted">{{ k.label }}</span>
              </div>
              <div class="orm-key-badges">
                <span v-if="k.in_use_by_aadml" class="orm-badge is-info" data-test="orm-aadml-badge">AADML's key</span>
                <span v-if="k.disabled" class="orm-badge is-off">Disabled</span>
                <span v-if="isExpired(k)" class="orm-badge is-off">Expired</span>
              </div>
            </div>
            <dl class="orm-key-facts">
              <div><dt>Limit</dt><dd>{{ k.limit == null ? 'No limit' : `${money(k.limit)}${k.limit_reset ? ` ${RESET_WORDS[k.limit_reset]}` : ''}` }}<template v-if="k.limit != null"> · {{ money(k.limit_remaining) }} left</template></dd></div>
              <div><dt>Used today / this week / this month</dt><dd>{{ money(k.usage_daily) }} / {{ money(k.usage_weekly) }} / {{ money(k.usage_monthly) }}</dd></div>
              <div><dt>Used in total</dt><dd>{{ money(k.usage) }}<template v-if="Number(k.byok_usage)"> · own provider keys {{ money(k.byok_usage) }}</template></dd></div>
              <div><dt>Last used</dt><dd>{{ k.last_used_at ? when(k.last_used_at) : 'Never' }}</dd></div>
              <div><dt>Expires</dt><dd>{{ k.expires_at ? when(k.expires_at) : 'Never' }}</dd></div>
              <div><dt>Created</dt><dd>{{ when(k.created_at) }}</dd></div>
            </dl>
            <div v-if="!readOnly" class="orm-actions orm-actions-tight">
              <button class="btn" type="button" :disabled="!!busy" :data-test="`orm-edit-${k.hash}`" @click="startEdit(k)"><Pencil :size="14" aria-hidden="true" />Change</button>
              <button v-if="k.disabled" class="btn" type="button" :disabled="!!busy" :data-test="`orm-enable-${k.hash}`" @click="setDisabled(k, false)"><Power :size="14" aria-hidden="true" />Enable</button>
              <button v-else class="btn" type="button" :disabled="!!busy || k.protected" :title="k.protected ? protectedWords(k) : undefined" :data-test="`orm-disable-${k.hash}`" @click="setDisabled(k, true)"><PowerOff :size="14" aria-hidden="true" />Disable</button>
              <button class="btn orm-remove" type="button" :disabled="!!busy || k.protected" :title="k.protected ? protectedWords(k) : undefined" :data-test="`orm-delete-${k.hash}`" @click="deleteKey(k)"><Trash2 :size="14" aria-hidden="true" />Delete</button>
            </div>
            <p v-if="k.protected && !readOnly" class="orm-help orm-key-why">{{ protectedWords(k) }}</p>
          </li>
        </ul>
      </section>
      </div>

      <template v-if="state.has_key">
        <!-- A panel is built the first time its tab is opened, then kept (its state survives switching tabs). -->
        <div v-if="seen.rules && !wsReady" v-show="tab === 'rules'" class="orm-skeleton orm-skeleton-sm" role="status" aria-label="Loading the workspace"></div>
        <div v-if="seen.rules && wsReady" v-show="tab === 'rules'" id="orm-panel-rules" role="tabpanel" aria-labelledby="orm-tab-rules" tabindex="0">
          <OpenRouterArea title="Guardrails" id-prefix="guardrails" :params="wsParams" create-label="Create guardrail"
                          intro="Rules on API keys: a spending limit, the providers and models they may use, data regions, zero data retention and content filters."
                          :ops="{ list: 'guardrails.list', create: 'guardrails.create', update: 'guardrails.update', remove: 'guardrails.delete' }"
                          :omit="['workspace_id', 'enforce_zdr']" :sub="(g) => g.description || ''" :facts="guardrailFacts" empty-text="There are no guardrails.">
            <template #item="{ item }">
              <OpenRouterGuardrailKeys :guardrail-id="item.id" :guardrail-name="item.name" :keys="keysData?.keys || []" />
            </template>
          </OpenRouterArea>
          <OpenRouterArea v-for="p in POLICY_AREAS" :key="p.id" :title="p.title" :intro="p.intro" :id-prefix="`policy-${p.id}`" :params="p.workspaced ? wsParams : {}"
                          :ops="p.ops" :defaults="p.defaults" update-mode="put" :omit="['workspace_id', 'policy_type']" create-label="Create policy"
                          :facts="policyFacts" :badges="(x) => (x.is_workspace_default || x.is_default ? ['Default'] : [])" empty-text="There are no policies of this kind." />
        </div>

        <div v-if="seen.usage" v-show="tab === 'usage'" id="orm-panel-usage" role="tabpanel" aria-labelledby="orm-tab-usage" tabindex="0">
          <OpenRouterUsage />
        </div>

        <div v-if="seen.workspaces" v-show="tab === 'workspaces'" id="orm-panel-workspaces" role="tabpanel" aria-labelledby="orm-tab-workspaces" tabindex="0">
          <OpenRouterArea title="Workspaces" id-prefix="workspaces" create-label="Create workspace"
                          intro="Each workspace has its own keys, rules, budgets and logging. AADML's key is in the default workspace unless it was moved."
                          :ops="{ list: 'workspaces.list', create: 'workspaces.create', update: 'workspaces.update', remove: 'workspaces.delete' }"
                          :sub="(w) => w.slug" :facts="workspaceFacts" @loaded="workspaces = $event">
            <template #item="{ item }">
              <OpenRouterWorkspaceExtras :workspace-id="item.id" :workspace-name="item.name" />
            </template>
          </OpenRouterArea>
        </div>

        <div v-if="seen.byok && !wsReady" v-show="tab === 'byok'" class="orm-skeleton orm-skeleton-sm" role="status" aria-label="Loading the workspace"></div>
        <div v-if="seen.byok && wsReady" v-show="tab === 'byok'" id="orm-panel-byok" role="tabpanel" aria-labelledby="orm-tab-byok" tabindex="0">
          <OpenRouterArea title="Provider keys (BYOK)" id-prefix="byok" :params="wsParams" create-label="Add provider key"
                          intro="Your own provider keys (for example OpenAI or Anthropic) used through OpenRouter. A key is write-only: OpenRouter never returns it. To rotate one, change it and paste the new key."
                          :ops="{ list: 'byok.list', create: 'byok.create', update: 'byok.update', remove: 'byok.delete' }" :omit="['workspace_id']"
                          :name="(b) => b.name || b.provider" :sub="(b) => `${b.provider} · ${b.label || ''}`" :badges="(b) => (b.disabled ? ['Disabled'] : [])"
                          :facts="byokFacts" empty-text="No provider keys are added." />
        </div>

        <div v-if="seen.logging && !wsReady" v-show="tab === 'logging'" class="orm-skeleton orm-skeleton-sm" role="status" aria-label="Loading the workspace"></div>
        <div v-if="seen.logging && wsReady" v-show="tab === 'logging'" id="orm-panel-logging" role="tabpanel" aria-labelledby="orm-tab-logging" tabindex="0">
          <OpenRouterArea title="Logging destinations" id-prefix="logging" :params="wsParams" create-label="Add destination"
                          intro="Where OpenRouter sends a copy of each request's record (Langfuse, Datadog, a webhook and others). OpenRouter allows up to 5 enabled destinations per workspace. Secret settings are never shown back; leave them out of a change to keep them."
                          :ops="{ list: 'logging.list', create: 'logging.create', update: 'logging.update', remove: 'logging.delete' }" :omit="['workspace_id']"
                          :sub="(d) => d.type" :badges="(d) => (d.enabled ? [] : ['Off'])" :facts="loggingFacts" empty-text="No logging destinations." />
        </div>

        <div v-if="seen.presets" v-show="tab === 'presets'" id="orm-panel-presets" role="tabpanel" aria-labelledby="orm-tab-presets" tabindex="0">
          <OpenRouterPresets />
        </div>

        <div v-if="seen.organization" v-show="tab === 'organization'" id="orm-panel-organization" role="tabpanel" aria-labelledby="orm-tab-organization" tabindex="0">
          <section class="orm-card admin-surface" aria-labelledby="orm-org-title" data-test="orm-org-settings">
            <h2 id="orm-org-title">Organization settings</h2>
            <div v-if="org.loading" class="orm-skeleton orm-skeleton-sm" role="status" aria-label="Loading the organization settings"></div>
            <p v-else-if="org.needsOrg" class="orm-note" role="note" data-test="orm-org-needs">{{ org.needsOrg }}</p>
            <p v-else-if="org.error" class="orm-state is-bad" role="alert">{{ org.error }}</p>
            <label v-else-if="org.settings" class="orm-check" for="orm-org-filtered">
              <input id="orm-org-filtered" type="checkbox" :checked="!!org.settings.is_filtered_model_catalog_enabled" :disabled="readOnly || !!busy" @change="setFilteredCatalog($event)">
              <span>Each key and member sees only the models it may use</span>
            </label>
          </section>
          <OpenRouterArea title="Organization members" id-prefix="org-members" :ops="{ list: 'organization.members' }"
                          :name="(m) => [m.first_name, m.last_name].filter(Boolean).join(' ') || m.email || m.id" :sub="(m) => m.email"
                          :facts="(m) => [['Role', String(m.role || '').replace('org:', '')]]" empty-text="No members." />
        </div>
      </template>
    </template>
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, reactive, ref } from 'vue'
import { Activity, ArrowRightLeft, BarChart3, Building2, CircleCheck, Copy, FileStack, KeyRound, Layers, Pencil, Plug, Plus, Power, PowerOff, RefreshCw, Replace, Save, ScrollText, ShieldCheck, Trash2, TriangleAlert } from 'lucide-vue-next'
import api from '../../services/api'
import { notify } from '../../composables/useNotify'
import { confirm } from '../../composables/useConfirm'
import KeyFields from './OpenRouterKeyFields.vue'
import OpenRouterArea from './OpenRouterArea.vue'
import OpenRouterAutoTopUp from './OpenRouterAutoTopUp.vue'
import OpenRouterGuardrailKeys from './OpenRouterGuardrailKeys.vue'
import OpenRouterPresets from './OpenRouterPresets.vue'
import OpenRouterUsage from './OpenRouterUsage.vue'
import OpenRouterWorkspaceExtras from './OpenRouterWorkspaceExtras.vue'
import { call, errorKind, errorText as opErrorText, readOnly } from './openRouterOps'

// The OpenRouter account on one page (backend ADM-1396, OPENROUTER_ACCOUNT_ADMIN_PLAN.md phase 1): the management key,
// the account balance and every API key on the account. Platform admins only; the server checks every change with
// OpenRouter, audits it, and never returns the management key. A new key's secret is shown once and kept only in this
// page's memory until the admin is done with it.
const ACCOUNT_WORDS = { organization: 'Organization', personal: 'Personal' }
const RESET_WORDS = { daily: 'a day', weekly: 'a week', monthly: 'a month' }
const emptyDraft = () => ({ name: '', limit: '', limit_reset: '', include_byok_in_limit: false, expires_on: '' })

const loading = ref(true)
const loadError = ref('')
const state = ref({ connection: null, has_key: false })
const balance = ref(null)
const refusal = ref('')
const busy = ref('')
const replacing = ref(false)
const keyText = ref('')
const expiresOn = ref('')
const keyInput = ref(null)
const today = new Date().toISOString().slice(0, 10)

const keysData = ref(null)
const keysLoading = ref(false)
const keysError = ref('')
const creating = ref(false)
const editing = ref(null)
const draft = ref(emptyDraft())
const formError = ref('')
const secret = ref(null)
const copied = ref(false)
const switchError = ref('')
const previousLabel = ref('')

// --- Phases 2 and 3: one tab per area -------------------------------------------------------------------------
const TABS = [
  { id: 'keys', label: 'API keys', icon: KeyRound },
  { id: 'rules', label: 'Rules', icon: ShieldCheck },
  { id: 'usage', label: 'Usage', icon: BarChart3 },
  { id: 'workspaces', label: 'Workspaces', icon: Layers },
  { id: 'byok', label: 'Provider keys', icon: Plug },
  { id: 'logging', label: 'Logging', icon: ScrollText },
  { id: 'presets', label: 'Presets', icon: FileStack },
  { id: 'organization', label: 'Organization', icon: Building2 },
]
const policyOps = (kind) => ({ list: `policies.${kind}.list`, create: `policies.${kind}.create`, update: `policies.${kind}.update`, remove: `policies.${kind}.delete` })
const POLICY_AREAS = [
  { id: 'budget', title: 'Budget policies', workspaced: true, defaults: { policy_type: 'budget' }, ops: policyOps('budget'),
    intro: 'A reusable spending limit with a reset period, put on keys or members, or made the workspace default.' },
  { id: 'model', title: 'Model availability policies', workspaced: true, defaults: { policy_type: 'model_availability' }, ops: policyOps('model_availability'),
    intro: 'Which providers and models keys may use, data regions and zero data retention.' },
  { id: 'moderation', title: 'Moderation policies', workspaced: true, defaults: { policy_type: 'moderation' }, ops: policyOps('moderation'),
    intro: 'Content filters (personal data, secrets, prompt injection): redact, block or flag.' },
  { id: 'account', title: 'Workspace-wide policies', workspaced: false, defaults: {}, ops: policyOps('account'),
    intro: 'A policy of any kind over whole workspaces, or every workspace by default.' },
]
const tabIds = TABS.map((t) => t.id)
const fromHash = () => {
  const id = (typeof window !== 'undefined' ? window.location.hash : '').replace('#tab-', '')
  return tabIds.includes(id) ? id : 'keys'
}
const tab = ref(fromHash())
const seen = reactive({ [tab.value]: true })
const tabButtons = ref([])
function pickTab(id) {
  tab.value = id
  seen[id] = true
  if (typeof window !== 'undefined') window.history.replaceState(window.history.state, '', `#tab-${id}`)
  if (id === 'organization' && !org.settings && !org.loading) loadOrg()
}
function tabKey(e) {
  const i = tabIds.indexOf(tab.value)
  const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabIds.length - 1 }[e.key]
  if (next === undefined) return
  e.preventDefault()
  const id = tabIds[(next + tabIds.length) % tabIds.length]
  pickTab(id)
  nextTick(() => tabButtons.value[tabIds.indexOf(id)]?.focus())
}

// The workspace the workspaced areas show: the account's default unless several exist and one is picked.
const workspaces = ref([])
const pickedWorkspace = ref('')
const WORKSPACED_TABS = ['rules', 'byok', 'logging']
// OpenRouter's policy lists refuse a call without a workspace (400 "Invalid guardrail policy request", read live
// 2026-11-30), so every workspaced area names one: the picked one, else the account's first. The areas wait for it.
const wsReady = ref(false)
const wsParams = computed(() => {
  const id = pickedWorkspace.value || workspaces.value[0]?.id
  return id ? { workspace_id: id } : {}
})
async function loadWorkspaces() {
  try {
    workspaces.value = (await call('workspaces.list'))?.data || []
  } catch {
    workspaces.value = []      // the areas then say what OpenRouter answered; the Workspaces tab says why it failed
  } finally {
    wsReady.value = true
  }
}

const list = (v) => (Array.isArray(v) && v.length ? v.join(', ') : 'Any')
const RESET = { daily: 'each day', weekly: 'each week', monthly: 'each month' }
function guardrailFacts(g) {
  return [
    ['Limit', g.limit_usd == null ? 'No limit' : `${money(g.limit_usd)}${g.reset_interval ? ` ${RESET[g.reset_interval]}` : ''}`],
    ['Providers', list(g.allowed_providers)], ['Models', list(g.allowed_models)],
    ['Data regions', list(g.allowed_data_regions)],
  ]
}
function policyFacts(p) {
  const c = p.config || {}
  const out = []
  if ('limit_usd' in c) out.push(['Limit', c.limit_usd == null ? 'No limit' : `${money(c.limit_usd)}${c.reset_interval ? ` ${RESET[c.reset_interval]}` : ''}`])
  if (c.allowed_providers !== undefined) out.push(['Providers', list(c.allowed_providers)])
  if (c.allowed_models !== undefined) out.push(['Models', list(c.allowed_models)])
  if (p.policy_type) out.push(['Kind', String(p.policy_type).replace('_', ' ')])
  if (Array.isArray(p.api_key_hashes)) out.push(['On keys', String(p.api_key_hashes.length)])
  return out
}
const workspaceFacts = (w) => [['Description', w.description || 'None'], ['Default text model', w.default_text_model || 'Not set'],
  ['Request logging', w.is_observability_io_logging_enabled ? 'On' : 'Off']]
const byokFacts = (b) => [['Models', list(b.allowed_models)], ['Keys', b.allowed_api_key_hashes?.length ? String(b.allowed_api_key_hashes.length) : 'Any'],
  ['Fallback only', b.is_fallback ? 'Yes' : 'No'], ['Data region', b.declared_region || 'Not declared']]
const loggingFacts = (d) => [['Regions', list(d.regions)], ['Sampling', `${Math.round(Number(d.sampling_rate ?? 1) * 100)}%`],
  ['Bodies sent', d.privacy_mode ? 'No (metadata only)' : 'Yes']]

const org = reactive({ loading: false, settings: null, needsOrg: '', error: '' })
async function loadOrg() {
  org.loading = true
  org.error = ''
  try {
    org.settings = (await call('organization.settings'))?.data || {}
  } catch (e) {
    if (errorKind(e) === 'needs_organization') org.needsOrg = opErrorText(e, 'This needs an OpenRouter organization account.')
    else org.error = opErrorText(e, 'The organization settings could not be read. Try again.')
  } finally {
    org.loading = false
  }
}
async function setFilteredCatalog(e) {
  const on = e.target.checked
  const ok = await confirm({ title: on ? 'Show each key only its allowed models?' : 'Show every model to every key?',
    message: 'This changes the model list every key and member of the OpenRouter organization sees.', confirmText: 'Save' })
  if (!ok) { e.target.checked = !on; return }
  busy.value = 'org'
  try {
    org.settings = (await call('organization.update_settings', { body: { is_filtered_model_catalog_enabled: on } }))?.data || { is_filtered_model_catalog_enabled: on }
    notify.success('Organization setting saved.')
  } catch (err) {
    e.target.checked = !on
    notify.error(opErrorText(err, 'OpenRouter did not save it. Try again.'))
  } finally {
    busy.value = ''
  }
}

const expiresSoon = computed(() => {
  if (!state.value.expires_on) return false
  return (new Date(`${state.value.expires_on}T00:00:00`) - new Date()) / 86400000 <= 14
})
const oldKey = computed(() => keysData.value?.keys.find(k => k.label === previousLabel.value) || null)

const when = v => (v ? new Date(v).toLocaleString() : 'Not yet')
const day = v => new Date(`${v}T00:00:00`).toLocaleDateString()
function money(v) {
  const n = Number(v || 0)
  return `${n < 0 ? '-' : ''}$${Math.abs(n).toFixed(2)}`
}
const isExpired = k => !!k.expires_at && new Date(k.expires_at) < new Date()
const protectedWords = k => (k.in_use_by_aadml
  ? "AADML's chats run on this key, so it cannot be disabled or deleted here. Create a new key and use it as AADML's key first."
  : 'AADML could not tell which key its chats run on, so this key cannot be disabled or deleted right now.')
const errorText = (e, fallback) => e?.response?.data?.detail || e?.response?.data?.error || fallback

function apply(data) {
  const { balance: b, ...rest } = data || {}
  state.value = rest
  if (b !== undefined) balance.value = b
  if (!rest.has_key) { balance.value = null; keysData.value = null }
}

function clearForm() {
  keyText.value = ''
  expiresOn.value = ''
}

async function loadKeys() {
  if (!state.value.has_key) return
  keysLoading.value = true
  keysError.value = ''
  try {
    keysData.value = (await api.openRouterManagementKeys()).data
  } catch (e) {
    keysError.value = errorText(e, 'The keys could not be read. Try again.')
  } finally {
    keysLoading.value = false
  }
}

async function load() {
  loading.value = true
  loadError.value = ''
  try {
    apply((await api.openRouterManagementStatus()).data)
  } catch (e) {
    loadError.value = errorText(e, 'The OpenRouter management status could not be read. Try again.')
  } finally {
    loading.value = false
  }
  await loadKeys()
  if (state.value.has_key) {
    loadWorkspaces()
    if (tab.value === 'organization') loadOrg()
  }
}

async function save() {
  const key = keyText.value.trim()
  if (!key) return
  busy.value = 'save'
  refusal.value = ''
  const wasReplacing = replacing.value
  try {
    apply((await api.openRouterManagementSaveKey({ key, expires_on: expiresOn.value || null })).data)
    clearForm()
    replacing.value = false
    readOnly.value = false
    notify.success(wasReplacing ? 'Management key replaced.' : 'Management key added.')
    await loadKeys()
  } catch (e) {
    // A refused key is not kept; on Replace the old key stays in use.
    if (e?.response?.data && 'has_key' in e.response.data) apply(e.response.data)
    refusal.value = errorText(e, 'The key was not saved. Try again.')
    keyText.value = ''
    await nextTick()
    keyInput.value?.focus()
  } finally {
    busy.value = ''
  }
}

async function test() {
  busy.value = 'test'
  refusal.value = ''
  try {
    apply((await api.openRouterManagementTest()).data)
    notify.success('OpenRouter accepted the management key.')
  } catch (e) {
    if (e?.response?.data && 'has_key' in e.response.data) apply(e.response.data)
    refusal.value = errorText(e, 'The key could not be tested. Try again.')
  } finally {
    busy.value = ''
  }
}

async function startReplace() {
  replacing.value = true
  refusal.value = ''
  clearForm()
  await nextTick()
  keyInput.value?.focus()
}

function cancelReplace() {
  replacing.value = false
  refusal.value = ''
  clearForm()
}

async function remove() {
  const ok = await confirm({
    title: 'Remove the management key?',
    message: 'AADML stops reading the OpenRouter account balance and managing its keys, and goes back to the chat key\'s own spending cap. The key itself keeps working on OpenRouter until you delete it there.',
    confirmText: 'Remove',
    danger: true,
  })
  if (!ok) return
  busy.value = 'remove'
  refusal.value = ''
  try {
    apply((await api.openRouterManagementRemove()).data)
    replacing.value = false
    clearForm()
    notify.success('Management key removed.')
  } catch (e) {
    notify.error(errorText(e, 'The key was not removed. Try again.'))
  } finally {
    busy.value = ''
  }
}

// --- keys ----------------------------------------------------------------------------------------------------
function changeFailed(e, fallback) {
  if (e?.response?.data?.error === 'read_only') readOnly.value = true
  return errorText(e, fallback)
}

function draftBody(withExpiry) {
  const d = draft.value
  const body = {
    name: d.name.trim(),
    limit: d.limit === '' || d.limit == null ? null : Number(d.limit),
    limit_reset: d.limit_reset || null,
    include_byok_in_limit: !!d.include_byok_in_limit,
  }
  if (withExpiry && d.expires_on) body.expires_on = d.expires_on
  return body
}

function startCreate() {
  editing.value = null
  formError.value = ''
  draft.value = emptyDraft()
  creating.value = true
}

async function createKey() {
  const body = draftBody(true)
  const ok = await confirm({ title: 'Create this key?', message: `“${body.name}” is created on the OpenRouter account${body.limit == null ? ' with no spending limit' : ` with a ${money(body.limit)} limit`}.`, confirmText: 'Create' })
  if (!ok) return
  busy.value = 'create'
  formError.value = ''
  try {
    const { data } = await api.openRouterManagementCreateKey(body)
    secret.value = { key: data.key, name: data.data?.name || body.name, hash: data.data?.hash }
    copied.value = false
    switchError.value = ''
    previousLabel.value = ''
    creating.value = false
    notify.success('Key created. Copy it now: it is shown only once.')
    await loadKeys()
  } catch (e) {
    formError.value = changeFailed(e, 'The key was not created. Try again.')
  } finally {
    busy.value = ''
  }
}

function startEdit(k) {
  creating.value = false
  formError.value = ''
  editing.value = k
  draft.value = { name: k.name || '', limit: k.limit == null ? '' : String(k.limit), limit_reset: k.limit_reset || '',
    include_byok_in_limit: !!k.include_byok_in_limit, expires_on: '' }
}

async function saveEdit() {
  const k = editing.value
  const body = draftBody(false)
  const ok = await confirm({ title: `Change “${k.name}”?`, message: `Name “${body.name}”, ${body.limit == null ? 'no spending limit' : `limit ${money(body.limit)}${body.limit_reset ? ` ${RESET_WORDS[body.limit_reset]}` : ''}`}.`, confirmText: 'Save' })
  if (!ok) return
  busy.value = 'edit'
  formError.value = ''
  try {
    await api.openRouterManagementUpdateKey(k.hash, body)
    editing.value = null
    notify.success('Key changed.')
    await loadKeys()
  } catch (e) {
    formError.value = changeFailed(e, 'The key was not changed. Try again.')
  } finally {
    busy.value = ''
  }
}

async function setDisabled(k, disabled) {
  const ok = await confirm(disabled
    ? { title: `Disable “${k.name}”?`, message: 'Every request made with this key is refused until it is enabled again.', confirmText: 'Disable', danger: true }
    : { title: `Enable “${k.name}”?`, message: 'Requests made with this key work again.', confirmText: 'Enable' })
  if (!ok) return
  busy.value = `toggle-${k.hash}`
  try {
    await api.openRouterManagementUpdateKey(k.hash, { disabled })
    notify.success(disabled ? 'Key disabled.' : 'Key enabled.')
    await loadKeys()
  } catch (e) {
    notify.error(changeFailed(e, 'The key was not changed. Try again.'))
  } finally {
    busy.value = ''
  }
}

async function deleteKey(k) {
  const ok = await confirm({ title: `Delete “${k.name}”?`, message: 'The key stops working at once and cannot be brought back.', confirmText: 'Delete', danger: true })
  if (!ok) return
  busy.value = `delete-${k.hash}`
  try {
    await api.openRouterManagementDeleteKey(k.hash)
    notify.success('Key deleted.')
    await loadKeys()
  } catch (e) {
    notify.error(changeFailed(e, 'The key was not deleted. Try again.'))
  } finally {
    busy.value = ''
  }
}

async function copySecret() {
  try {
    await navigator.clipboard.writeText(secret.value.key)
    copied.value = true
  } catch {
    notify.error('Copying was blocked by the browser. Select the key and copy it.')
  }
}

function forgetSecret() {
  secret.value = null
  copied.value = false
  switchError.value = ''
}

async function useAsAadml() {
  const ok = await confirm({ title: "Use the new key as AADML's key?", message: 'AADML tests the new key with one small chat request first. Only if the test passes do AADML\'s chats move to it; otherwise the old key stays in use.', confirmText: 'Test and switch' })
  if (!ok) return
  busy.value = 'switch'
  switchError.value = ''
  try {
    const { data } = await api.openRouterManagementUseAsAadml({ key: secret.value.key })
    previousLabel.value = data.previous_label || ''
    forgetSecret()
    notify.success("AADML's chats now run on the new key.")
    await loadKeys()
  } catch (e) {
    switchError.value = errorText(e, "The key was not switched; AADML still uses its old key.")
  } finally {
    busy.value = ''
  }
}

onMounted(load)
</script>

<style src="./openRouterManagement.css"></style>
