<!--
  Compact chat model picker for shared/system-owned agents: summary card -> one searchable list of every chat model
  the person may use. There is no provider step and no provider is named anywhere (owner, 2026-10-29): people choose
  a model, never the provider AADML runs it on.

  `icon`: the trigger is a small settings button (a panel's header, the Workflow Builder's AI panel), named by the model it
  runs on. `placement="down"`: the menu opens under the trigger, aligned to its right edge (a header at the top).
-->
<template>
  <div v-if="agentId" ref="rootEl" class="amp" :class="{ 'amp--down': placement === 'down' }">
    <button
      v-if="icon"
      type="button"
      class="amp-icon-btn"
      :class="{ active: open }"
      :title="current ? `Model settings: ${current.name}` : 'Model settings'"
      :aria-label="current ? `Model settings. Model: ${current.name}` : 'Model settings'"
      aria-haspopup="menu"
      :aria-expanded="open ? 'true' : 'false'"
      data-test="model-picker-trigger"
      @click="toggle"
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 7h-9M14 17H5"/><circle cx="17" cy="17" r="3"/><circle cx="7" cy="7" r="3"/></svg>
    </button>
    <button
      v-else
      type="button"
      class="amp-btn"
      :class="{ 'amp-on': source === 'override' }"
      :title="current ? `Model: ${current.name}` : 'Choose the model this chat runs on'"
      aria-haspopup="menu"
      :aria-expanded="open ? 'true' : 'false'"
      data-test="model-picker-trigger"
      @click="toggle"
    >
      <svg class="amp-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M9 2v2M15 2v2M9 20v2M15 20v2M2 9h2M2 15h2M20 9h2M20 15h2"/></svg>
      <span class="amp-label">{{ pillLabel }}</span>
      <svg class="amp-caret" :class="{ open }" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M5.3 7.3a1 1 0 0 1 1.4 0L10 10.6l3.3-3.3a1 1 0 1 1 1.4 1.4l-4 4a1 1 0 0 1-1.4 0l-4-4a1 1 0 0 1 0-1.4Z" clip-rule="evenodd"/></svg>
    </button>

    <div v-if="open" class="amp-menu" role="menu" data-test="model-picker-menu" @click.stop>
      <div v-if="loading" class="amp-state">Loading your models…</div>

      <div v-else-if="!modelCount && !current" class="amp-state">
        <p><strong>No AI model is available yet.</strong></p>
        <p>The platform's AI models are added by a platform administrator. Usage is charged to your balance.</p>
        <router-link class="amp-cta" to="/dashboard/billing" @click="close">
          Open Billing →
        </router-link>
      </div>

      <template v-else>
        <div class="amp-current">
          <span class="amp-current-body">
            <span class="amp-current-name">{{ current?.name || 'Choose a model' }}</span>
            <span class="amp-current-desc">{{ currentMeta }}</span>
          </span>
          <svg v-if="current" class="amp-current-check" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" aria-label="Selected"><path d="m4 10 4 4 8-8" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </div>

        <div class="amp-divider"></div>

        <button
          type="button"
          class="amp-more"
          :class="{ active: showModels }"
          aria-haspopup="listbox"
          :aria-expanded="showModels ? 'true' : 'false'"
          data-test="model-picker-models"
          @click="toggleModels"
        >
          <span>Model</span>
          <span class="amp-more-value">{{ modelCount }} available</span>
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m8 5 5 5-5 5" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>

        <!-- ADM-1554: the model that makes pictures (GENERATE_IMAGE) and the one that looks at them (ANALYZE_MEDIA) for
             this person on this shared agent; the same choice AADML Code uses. Shown only when the server lists them. -->
        <template v-if="media">
          <button
            v-for="k in MEDIA_KINDS"
            :key="k.kind"
            type="button"
            class="amp-more"
            :class="{ active: mediaKind === k.kind }"
            aria-haspopup="listbox"
            :aria-expanded="mediaKind === k.kind ? 'true' : 'false'"
            :data-test="'model-picker-' + k.kind"
            @click="toggleMedia(k.kind)"
          >
            <span>{{ k.label }}</span>
            <span class="amp-more-value">{{ mediaChosenName(k.kind) }}</span>
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m8 5 5 5-5 5" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
          <div v-if="mediaError" class="amp-error" role="alert">{{ mediaError }}</div>
        </template>

        <div class="amp-divider"></div>

        <!-- Run MODE. Shared agents show it here rather than in a separate pill: this agent is ONE row
             serving every user, so the mode is a per-user setting resolved alongside their model and
             effort. Writes go to the caller's override row, never the shared profile. -->
        <div class="amp-mode" role="group" aria-label="Run mode">
          <div class="amp-mode-head">
            <span class="amp-mode-title">Mode</span>
            <span class="amp-mode-value">{{ modeLabel }}</span>
          </div>
          <button v-for="opt in modeOptions" :key="opt.key" type="button" class="amp-mode-item"
                  :class="{ 'is-on': opt.active }" :disabled="modeSaving"
                  :aria-pressed="opt.active ? 'true' : 'false'"
                  :data-test="'model-picker-mode-' + opt.key" @click.stop="pickMode(opt)">
            <span class="amp-mode-icon">{{ opt.icon }}</span>
            <span class="amp-mode-body">
              <span class="amp-mode-name">{{ opt.title }}</span>
              <span class="amp-mode-desc">{{ opt.desc }}</span>
            </span>
            <svg v-if="opt.active" class="amp-mode-check" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M16.7 5.3a1 1 0 0 1 0 1.4l-7.5 7.5a1 1 0 0 1-1.4 0L3.3 9.7a1 1 0 1 1 1.4-1.4l3.3 3.29 6.8-6.8a1 1 0 0 1 1.4 0Z" clip-rule="evenodd"/></svg>
          </button>
          <div v-if="modeError" class="amp-error" role="alert">{{ modeError }}</div>
        </div>

        <div class="amp-divider"></div>
        <!-- Per-turn thinking effort: a model setting, so it sits with the model. -->
        <EffortSlider :options="reasoningOptions" />

        <div v-if="error" class="amp-error" role="alert">{{ error }}</div>

        <div
          v-if="showModels"
          class="amp-model-flyout"
          role="dialog"
          aria-label="Chat models"
          data-test="model-picker-model-flyout"
        >
          <button type="button" class="amp-card-title amp-model-back" @click="closeModelCard">
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m12 5-5 5 5 5" stroke-linecap="round" stroke-linejoin="round"/></svg>
            <span>Models</span>
          </button>

          <div class="amp-model-search">
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5"/><path d="m13 13 4 4" stroke-linecap="round"/></svg>
            <input
              ref="modelSearchEl"
              v-model="modelQuery"
              type="search"
              placeholder="Search models…"
              aria-label="Search models"
              autocomplete="off"
              data-test="model-search"
              @keydown.enter.prevent="pickFirstFilteredModel"
              @keydown.esc.stop="onSearchEscape"
            />
            <button v-if="modelQuery" type="button" class="amp-search-clear" aria-label="Clear model search" @click="clearModelSearch">×</button>
          </div>

          <div class="amp-model-scroll" role="listbox" aria-label="Chat models">
            <button
              v-for="m in filteredModels"
              :key="m.id"
              type="button"
              class="amp-model"
              :class="{ active: current && current.id === m.id, 'is-off': notRunning(m) }"
              :disabled="saving || notRunning(m)"
              role="option"
              :aria-selected="current?.id === m.id ? 'true' : 'false'"
              :aria-disabled="notRunning(m) ? 'true' : null"
              :title="notRunning(m) ? m.why_not : null"
              :data-test="'model-option-' + m.id"
              @click="pick(m)"
            >
              <span class="amp-model-text">
                <span class="amp-model-name">{{ m.name }}</span>
                <span v-if="modelMeta(m)" class="amp-model-meta">{{ modelMeta(m) }}</span>
                <span v-if="notRunning(m)" class="amp-model-off" :data-test="'model-off-' + m.id">
                  Not running now{{ m.why_not ? ': ' + m.why_not : '' }}
                </span>
              </span>
              <svg v-if="current && current.id === m.id" class="amp-check" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m4 10 4 4 8-8" stroke-linecap="round" stroke-linejoin="round"/></svg>
            </button>
            <div v-if="loadingModels && !filteredModels.length" class="amp-model-empty" data-test="model-loading">
              Loading models…
            </div>
            <div v-else-if="!filteredModels.length" class="amp-model-empty" data-test="model-search-empty">
              No matching models
            </div>
            <div v-if="hiddenModelCount > 0" class="amp-model-more" data-test="model-more">
              Showing {{ filteredModels.length }} of {{ matchingModels.length }}. Type to narrow the list.
            </div>
          </div>

          <button v-if="source === 'override'" type="button" class="amp-reset" :disabled="saving" @click="pick(null)">
            <span>Use platform default</span>
            <span v-if="platformDefault.model_name">{{ platformDefault.model_name }}</span>
          </button>
        </div>

        <div
          v-if="mediaKind && media"
          class="amp-model-flyout"
          role="dialog"
          :aria-label="mediaLabel"
          :data-test="'model-picker-' + mediaKind + '-flyout'"
        >
          <button type="button" class="amp-card-title amp-model-back" @click="closeMedia">
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m12 5-5 5 5 5" stroke-linecap="round" stroke-linejoin="round"/></svg>
            <span>{{ mediaLabel }}</span>
          </button>

          <div class="amp-model-search">
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5"/><path d="m13 13 4 4" stroke-linecap="round"/></svg>
            <input
              ref="mediaSearchEl"
              v-model="mediaQuery"
              type="search"
              placeholder="Search models…"
              :aria-label="'Search ' + mediaLabel.toLowerCase() + 's'"
              autocomplete="off"
              data-test="media-model-search"
              @keydown.esc.stop="onMediaSearchEscape"
            />
            <button v-if="mediaQuery" type="button" class="amp-search-clear" aria-label="Clear model search" @click="mediaQuery = ''">×</button>
          </div>

          <div class="amp-model-scroll" role="listbox" :aria-label="mediaLabel">
            <div v-if="mediaChosenName(mediaKind) === 'Not available'" class="amp-model-off amp-media-gone"
                 :data-test="'media-' + mediaKind + '-gone'">
              Your chosen model can no longer be used here. Choose another model, or Auto.
            </div>
            <button
              v-if="!mediaQuery"
              type="button"
              class="amp-model"
              :class="{ active: !media[mediaKind].chosen_model_id }"
              :disabled="mediaSaving"
              role="option"
              :aria-selected="!media[mediaKind].chosen_model_id ? 'true' : 'false'"
              :data-test="'media-option-' + mediaKind + '-auto'"
              @click="pickMedia(null)"
            >
              <span class="amp-model-text">
                <span class="amp-model-name">Auto</span>
                <span class="amp-model-meta">{{ mediaDefaultName ? 'Now ' + mediaDefaultName : 'The platform picks' }}</span>
              </span>
              <svg v-if="!media[mediaKind].chosen_model_id" class="amp-check" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m4 10 4 4 8-8" stroke-linecap="round" stroke-linejoin="round"/></svg>
            </button>
            <button
              v-for="m in filteredMedia"
              :key="m.id"
              type="button"
              class="amp-model"
              :class="{ active: media[mediaKind].chosen_model_id === m.id, 'is-off': m.usable === false }"
              :disabled="mediaSaving || m.usable === false"
              role="option"
              :aria-selected="media[mediaKind].chosen_model_id === m.id ? 'true' : 'false'"
              :aria-disabled="m.usable === false ? 'true' : null"
              :data-test="'media-option-' + mediaKind + '-' + m.id"
              @click="pickMedia(m.id)"
            >
              <span class="amp-model-text">
                <span class="amp-model-name">{{ m.name }}</span>
                <span v-if="mediaMeta(m)" class="amp-model-meta">{{ mediaMeta(m) }}</span>
                <span v-if="m.usable === false" class="amp-model-off">
                  Not available{{ m.unavailable_reason ? ': ' + m.unavailable_reason : '' }}
                </span>
              </span>
              <svg v-if="media[mediaKind].chosen_model_id === m.id" class="amp-check" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m4 10 4 4 8-8" stroke-linecap="round" stroke-linejoin="round"/></svg>
            </button>
            <div v-if="!filteredMedia.length && mediaQuery" class="amp-model-empty">No matching models</div>
          </div>
        </div>
      </template>
    </div>

    <div v-if="open" class="amp-backdrop" @click="close"></div>
  </div>
</template>

<script setup>
import EffortSlider from '../chat/EffortSlider.vue'
import { uniqueModels } from '../../utils/uniqueModels'
import { useAgentRunMode } from '../../composables/useAgentRunMode'
import { useReasoningOptions } from '../../composables/useReasoningOptions'
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import api from '../../services/api'

const props = defineProps({
  agentId: { type: [Number, String], default: null },
  // A small settings button instead of the model pill (a panel's header).
  icon: { type: Boolean, default: false },
  // 'up' (above the trigger, the composer's) or 'down' (under it, right-aligned: a header at the top).
  placement: { type: String, default: 'up' },
})
const emit = defineEmits(['changed'])

const open = ref(false)
const rootEl = ref(null)
// What Effort may offer: depends on the model THIS user runs the shared agent on, so it reloads after a pick.
const { options: reasoningOptions, reload: reloadReasoning } = useReasoningOptions(() => props.agentId)
const showModels = ref(false)
const modelQuery = ref('')
const modelSearchEl = ref(null)
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const modelCount = ref(0)
const current = ref(null)
const source = ref(null)
const platformDefault = ref({})
// Every chat model the person may use, one list across every platform provider, each model once (`?models=1`),
// fetched when they open the list and kept for the session. The page load reads only the count and the current pick:
// fetching every model to show one label was 1,111 rows and 194 KB for one account.
const models = ref(null)
const loadingModels = ref(false)
// Rows drawn at once. One key can list 533 chat models; drawing all of them on a click froze the tab.
// Search still filters the whole list.
const RENDER_LIMIT = 60

// ── per-turn thinking effort ──────────────────────────────────────────────────────────────────────────

// Run mode for the CALLER (shared agents store it per user — see useAgentRunMode).
const { label: modeLabel, options: modeOptions, saving: modeSaving, error: modeError,
        select: applyMode } = useAgentRunMode(() => props.agentId)
// A mode that took effect closes the menu, as a model pick does (release check A-04: picking Plan left it open over
// the composer). A cancelled confirmation (Autonomous) or a failed save keeps it open.
const pickMode = async (opt) => { if (await applyMode(opt)) close() }

const pillLabel = computed(() => {
  if (loading.value && !current.value) return 'Model…'
  if (current.value) return current.value.name
  return modelCount.value ? 'Choose model' : 'No model'
})

const sourceLabel = computed(() => ({
  override: 'Your pick',
  platform_default: 'Platform default',
}[source.value] || ''))

// Who chose the model ("Your pick", "Admin default"), never the provider it runs on.
const currentMeta = computed(() => sourceLabel.value || 'Select the model used for this chat')

const matchingModels = computed(() => {
  const list = models.value || []
  const query = modelQuery.value.trim().toLowerCase()
  if (!query) return list
  return list.filter((model) =>
    [model.name, model.model_id].some((value) => String(value || '').toLowerCase().includes(query)))
})
const filteredModels = computed(() => matchingModels.value.slice(0, RENDER_LIMIT))
const hiddenModelCount = computed(() => matchingModels.value.length - filteredModels.value.length)

// Context window + per-1M pricing, formatted exactly like the agent editor's model picker
// (components/common/ModelPicker.vue) so the same model reads the same way in both places.
// Prices arrive as per-TOKEN decimals; ×1e6 gives the familiar "$3.00/$15.00 per 1M".
function formatContext(m) {
  const c = Number(m.context_window)
  if (!c) return ''
  if (c >= 1000) return `${Math.round(c / 1000)}K ctx`
  return `${c} ctx`
}
// An AADML hosted model (running is sent for these only): listed whether it runs or not, chosen only while it runs.
function notRunning(m) { return m?.running === false }
function formatPrice(m) {
  if (m.price_per_1000_tokens != null) return `$${Number(m.price_per_1000_tokens)} per 1K tokens`
  const inp = parseFloat(m.pricing_input ?? '')
  const out = parseFloat(m.pricing_output ?? '')
  if (Number.isNaN(inp) || Number.isNaN(out)) return ''
  if (inp === 0 && out === 0) return 'Free'
  const fmt = (v) => `$${(v * 1e6).toFixed(2)}`
  return `${fmt(inp)}/${fmt(out)} per 1M`
}
function modelMeta(m) {
  return [formatContext(m), formatPrice(m)].filter(Boolean).join(' · ')
}

function applyPayload(data) {
  // Frontend and backend releases can arrive separately. Older servers return
  // authorized connection counts; keep their names out of the model picker.
  modelCount.value = Number(data.model_count ?? (data.providers || []).reduce((n, p) => n + Number(p.model_count ?? p.models?.length ?? 0), 0))
  if (Array.isArray(data.models)) models.value = data.models
  current.value = data.current || null
  source.value = data.source || null
  platformDefault.value = data.platform_default || {}
}

async function load() {
  if (!props.agentId) return
  loading.value = true
  error.value = ''
  try {
    const { data } = await api.getAgentModelOptions(props.agentId)
    applyPayload(data)
  } catch {
    error.value = 'Could not load your models.'
  } finally {
    loading.value = false
  }
}

async function pick(model) {
  saving.value = true
  error.value = ''
  try {
    const { data } = await api.selectAgentModel(props.agentId, model ? model.id : null)
    reloadReasoning()
    applyPayload(data)
    emit('changed', { current: current.value, source: source.value })
    close()
  } catch (e) {
    error.value = e?.response?.data?.detail || 'Could not switch the model.'
  } finally {
    saving.value = false
  }
}

function toggle() {
  open.value = !open.value
  if (!open.value) closeLayers()
  if (open.value && !current.value && !modelCount.value && !loading.value) load()
  if (open.value) loadMedia()
}

async function loadModels() {
  if (models.value) return
  loadingModels.value = true
  try {
    const { data } = await api.getAgentModelOptions(props.agentId, { models: 1 })
    let rows = data.models
    if (!Array.isArray(rows) && Array.isArray(data.providers)) {
      const cards = await Promise.all(data.providers.map(async (p) => {
        if (Array.isArray(p.models)) return p
        const response = await api.getAgentModelOptions(props.agentId, { provider: p.id })
        return { models: (response.data.providers || []).flatMap((c) => c.models || []) }
      }))
      rows = cards.flatMap((p) => p.models || [])
    }
    models.value = uniqueModels(Array.isArray(rows) ? rows : [], [current.value?.id])
    modelCount.value = models.value.length
  } catch {
    error.value = 'Could not load the models.'
  } finally {
    loadingModels.value = false
  }
}

async function toggleModels() {
  if (showModels.value) { closeModelCard(); return }
  closeMedia()
  modelQuery.value = ''
  showModels.value = true
  await nextTick()
  modelSearchEl.value?.focus()
  await loadModels()
}

function clearModelSearch() {
  modelQuery.value = ''
  nextTick(() => modelSearchEl.value?.focus())
}

function closeModelCard() {
  showModels.value = false
  modelQuery.value = ''
}

// Escape in the model search: a typed search is cleared first (a search field's own Escape); an empty one closes the
// whole picker and gives the focus back to its button. Before this it closed only the model list and stopped the key
// (`.stop`), so the menu stayed open over the composer: /model in Let's Code opens the picker on this search box, and
// Escape "did not close" it (live check 2026-12-08).
function onSearchEscape() {
  if (modelQuery.value) { clearModelSearch(); return }
  close()
  nextTick(() => triggerEl()?.focus())
}

function triggerEl() {
  return rootEl.value?.querySelector('[data-test="model-picker-trigger"]') || null
}

function pickFirstFilteredModel() {
  const first = filteredModels.value.find(m => !notRunning(m))
  if (first && !saving.value) pick(first)
}

// ── image and vision models (ADM-1554) ──────────────────────────────────────────────────────────────────────
// Read when the menu first opens, never on page load. A non-shared agent answers 400 and the rows stay hidden: its
// own settings hold its models.
const MEDIA_KINDS = [{ kind: 'image', label: 'Image model' }, { kind: 'vision', label: 'Vision model' }]
const media = ref(null)
const mediaKind = ref(null)
const mediaQuery = ref('')
const mediaSearchEl = ref(null)
const mediaSaving = ref(false)
const mediaError = ref('')
let mediaRequested = false

const mediaLabel = computed(() => MEDIA_KINDS.find(k => k.kind === mediaKind.value)?.label || '')
const filteredMedia = computed(() => {
  const list = (mediaKind.value && media.value?.[mediaKind.value]?.models) || []
  const query = mediaQuery.value.trim().toLowerCase()
  if (!query) return list
  return list.filter(m => [m.name, m.maker, m.id].some(v => String(v || '').toLowerCase().includes(query)))
})
const mediaDefaultName = computed(() => {
  const body = mediaKind.value && media.value?.[mediaKind.value]
  if (!body?.default_model_id) return ''
  return body.models.find(m => m.id === body.default_model_id)?.name || ''
})

// A stored model the person can no longer use is not in the list; it is named as such, never shown as Auto: the tool
// refuses it until they choose another one (no silent fallback).
function mediaChosenName(kind) {
  const body = media.value?.[kind]
  if (!body?.chosen_model_id) return 'Auto'
  return body.models.find(m => m.id === body.chosen_model_id)?.name || 'Not available'
}

function mediaMeta(m) {
  if (mediaKind.value === 'image') {
    if (m.price_label) return m.price_label
    return m.price_per_image_usd != null ? `$${Number(m.price_per_image_usd).toFixed(3)} per image` : ''
  }
  const p = m.price_per_million_usd || {}
  if (p.input == null || p.output == null) return ''
  if (p.input === 0 && p.output === 0) return 'Free'
  return `$${Number(p.input).toFixed(2)}/$${Number(p.output).toFixed(2)} per 1M`
}

async function loadMedia() {
  if (mediaRequested || !props.agentId) return
  mediaRequested = true
  try {
    const { data } = await api.getAgentMediaModels(props.agentId)
    media.value = data?.image && data?.vision ? data : null
  } catch {
    media.value = null  // not a shared agent, or an older server: no rows
  }
}

async function toggleMedia(kind) {
  if (mediaKind.value === kind) { closeMedia(); return }
  showModels.value = false
  modelQuery.value = ''
  mediaKind.value = kind
  mediaQuery.value = ''
  mediaError.value = ''
  await nextTick()
  mediaSearchEl.value?.focus()
}

function closeMedia() {
  mediaKind.value = null
  mediaQuery.value = ''
}

function onMediaSearchEscape() {
  if (mediaQuery.value) { mediaQuery.value = ''; return }
  closeMedia()
}

async function pickMedia(modelId) {
  const kind = mediaKind.value
  mediaSaving.value = true
  mediaError.value = ''
  try {
    const { data } = await api.selectAgentMediaModel(props.agentId, kind, modelId)
    if (data?.image && data?.vision) media.value = data
    closeMedia()
  } catch (e) {
    mediaError.value = e?.response?.data?.detail || 'Could not switch the model.'
    closeMedia()
  } finally {
    mediaSaving.value = false
  }
}

function closeLayers() {
  showModels.value = false
  modelQuery.value = ''
  closeMedia()
}

function close() {
  open.value = false
  closeLayers()
}

function onKeydown(event) {
  if (event.key === 'Escape' && open.value) close()
}

onMounted(() => {
  load()
  document.addEventListener('keydown', onKeydown)
})
onBeforeUnmount(() => document.removeEventListener('keydown', onKeydown))

watch(() => props.agentId, () => {
  close()
  modelCount.value = 0
  models.value = null
  current.value = null
  source.value = null
  media.value = null
  mediaRequested = false
  load()
})

// Let's Code's /model and /fast (ADM-1485): open this same picker on its model list, and read the pick again after a
// command changed it.
async function openModels() {
  if (!open.value) toggle()
  if (!showModels.value) await toggleModels()
}
function reload() {
  models.value = null
  reloadReasoning()
  return load()
}
defineExpose({ openModels, reload })
</script>

<style scoped>
.amp { position: relative; display: inline-block; color: var(--vm-ink); }
.amp button, .amp a { font: inherit; }
.amp-btn { display: inline-flex; align-items: center; gap: 6px; min-height: 30px; max-width: 220px; padding: 5px 10px;
  border: 1px solid transparent; border-radius: 9px; background: var(--vm-surface-soft); color: var(--vm-ink); font-size: 12px;
  font-weight: 560; line-height: 1; cursor: pointer; transition: background .14s ease, border-color .14s ease, box-shadow .14s ease; }
.amp-btn:hover, .amp-btn:focus-visible { background: #ececec; border-color: var(--vm-line-2); }
.amp-btn:focus-visible { outline: none; box-shadow: 0 0 0 3px rgba(37, 99, 235, .16); }
.amp-on { background: var(--vm-surface-soft); }
.amp-ic { width: 14px; height: 14px; flex: 0 0 auto; color: var(--vm-ink-faint); }
.amp-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.amp-caret { width: 12px; height: 12px; flex: 0 0 auto; color: var(--vm-ink-faint); transition: transform .16s ease; }
.amp-caret.open { transform: rotate(180deg); }
.amp-backdrop { position: fixed; inset: 0; z-index: 40; }
.amp-icon-btn { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; padding: 0;
  border: 1px solid transparent; border-radius: 8px; background: transparent; color: var(--vm-ink-soft); cursor: pointer;
  touch-action: manipulation; transition: background-color .15s ease, color .15s ease; }
.amp-icon-btn svg { width: 16px; height: 16px; }
.amp-icon-btn:hover, .amp-icon-btn.active { background: var(--vm-surface-soft); color: var(--vm-ink); }
.amp-icon-btn:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
@media (pointer: coarse) { .amp-icon-btn { width: 44px; height: 44px; } }
/* Under the trigger, right-aligned; the model list opens beside the menu from its top. */
.amp--down .amp-menu { top: calc(100% + 6px); right: 0; bottom: auto; left: auto; }
.amp--down .amp-model-flyout { top: -5px; bottom: auto; }
.amp-menu { position: absolute; left: 0; bottom: calc(100% + 8px); z-index: 50; width: 272px; max-width: calc(100vw - 24px);
  padding: 5px; background: rgba(255, 255, 255, .98); border: 1px solid rgba(0, 0, 0, .14); border-radius: 14px;
  box-shadow: 0 12px 34px rgba(0, 0, 0, .13), 0 2px 8px rgba(0, 0, 0, .06); backdrop-filter: blur(16px); }
.amp-current { display: flex; min-height: 52px; align-items: center; gap: 12px; padding: 8px 10px; }
.amp-current-body { display: flex; min-width: 0; flex: 1; flex-direction: column; gap: 3px; }
.amp-current-name { overflow: hidden; color: var(--vm-ink); font-size: 13px; font-weight: 570; line-height: 1.25; text-overflow: ellipsis; white-space: nowrap; }
.amp-current-desc { overflow: hidden; color: var(--vm-ink-faint); font-size: 11.5px; line-height: 1.25; text-overflow: ellipsis; white-space: nowrap; }
.amp-current-check { width: 17px; height: 17px; flex: 0 0 auto; color: var(--vm-link); }
.amp-divider { height: 1px; margin: 0 9px; background: #e5e5e5; }
.amp-more { display: grid; width: 100%; min-height: 44px; grid-template-columns: 1fr auto 16px; align-items: center; gap: 6px;
  padding: 7px 8px 7px 10px; border: 0; border-radius: 9px; background: transparent; color: var(--vm-ink); font-size: 12.5px;
  text-align: left; cursor: pointer; transition: background .12s ease; }
.amp-more:hover, .amp-more.active, .amp-more:focus-visible { background: var(--vm-surface-soft); }
.amp-more:focus-visible, .amp-model:focus-visible, .amp-reset:focus-visible, .amp-model-back:focus-visible {
  outline: 2px solid rgba(37, 99, 235, .42); outline-offset: -2px; }
.amp-more-value { overflow: hidden; max-width: 116px; color: var(--vm-ink-faint); font-size: 11.5px; text-align: right; text-overflow: ellipsis; white-space: nowrap; }
.amp-more svg { width: 16px; height: 16px; color: var(--vm-ink-faint); }
.amp-state { padding: 14px 12px; color: var(--vm-ink-soft); font-size: 12.5px; line-height: 1.45; }
.amp-state p { margin: 0 0 8px; }
.amp-cta { display: inline-block; color: var(--vm-link); font-size: 12px; font-weight: 600; text-decoration: none; }
.amp-cta:hover { text-decoration: underline; }
.amp-model-flyout { position: absolute; left: calc(100% + 8px); bottom: -5px; z-index: 1; width: 218px;
  max-width: calc(100vw - 24px); padding: 5px; background: rgba(255, 255, 255, .98); border: 1px solid rgba(0, 0, 0, .14);
  border-radius: 14px; box-shadow: 0 14px 38px rgba(0, 0, 0, .14), 0 2px 8px rgba(0, 0, 0, .06); backdrop-filter: blur(16px); }
.amp-model-flyout { bottom: -5px; width: 280px; }
.amp-card-title { display: flex; min-height: 31px; align-items: center; padding: 6px 9px; color: var(--vm-ink-faint);
  font-size: 10px; font-weight: 650; letter-spacing: .035em; text-transform: uppercase; }
.amp-model-scroll { max-height: min(390px, calc(100vh - 32px)); overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; }
.amp-model-back { width: 100%; gap: 5px; border: 0; border-radius: 8px; background: transparent; text-align: left; cursor: pointer; }
.amp-model-back:hover { background: var(--vm-surface-soft); color: var(--vm-ink-soft); }
.amp-model-back svg { width: 14px; height: 14px; }
.amp-model-search { position: relative; display: flex; align-items: center; margin: 2px 4px 5px; }
.amp-model-search > svg { position: absolute; left: 9px; width: 14px; height: 14px; color: var(--vm-ink-faint); pointer-events: none; }
.amp-model-search input { width: 100%; height: 34px; padding: 6px 30px 6px 29px; border: 1px solid var(--vm-line-2); border-radius: 8px;
  background: var(--vm-surface-soft); color: var(--vm-ink); font: inherit; font-size: 12px; outline: none; transition: border-color .12s ease, box-shadow .12s ease, background .12s ease; }
.amp-model-search input::placeholder { color: var(--vm-ink-faint); }
.amp-model-search input:focus { border-color: #8eb0ff; background: var(--vm-surface); box-shadow: 0 0 0 3px rgba(37, 99, 235, .12); }
.amp-model-search input::-webkit-search-cancel-button { display: none; }
.amp-search-clear { position: absolute; right: 5px; display: grid; width: 24px; height: 24px; place-items: center; padding: 0;
  border: 0; border-radius: 6px; background: transparent; color: var(--vm-ink-faint); font-size: 17px; line-height: 1; cursor: pointer; }
.amp-search-clear:hover { background: #ececec; color: var(--vm-ink); }
.amp-model-empty { padding: 26px 12px; color: var(--vm-ink-faint); font-size: 12px; text-align: center; }
.amp-model-more { padding: 8px 12px 10px; color: var(--vm-ink-faint); font-size: 11.5px; text-align: center; }
.amp-model { position: relative; display: flex; width: 100%; min-height: 44px; align-items: center; gap: 8px; padding: 7px 30px 7px 9px;
  border: 0; border-radius: 8px; background: transparent; color: var(--vm-ink); text-align: left; cursor: pointer; transition: background .12s ease; }
.amp-model:hover, .amp-model.active { background: var(--vm-surface-soft); }
.amp-model:disabled { opacity: .55; cursor: wait; }
.amp-model.is-off:disabled { opacity: 1; cursor: not-allowed; }
.amp-model.is-off .amp-model-name { color: var(--vm-ink-faint); }
.amp-model-off { color: var(--vm-amber-ink); font-size: 10.5px; line-height: 1.3; white-space: normal; }
/* Two-line row: model name over its context-window + per-1M price (same info the agent editor's
   ModelPicker shows). min-width:0 on the flex child is what lets the ellipsis actually kick in. */
.amp-model-text { display: flex; min-width: 0; flex: 1; flex-direction: column; gap: 1px; }
.amp-model-name { overflow: hidden; font-size: 12.5px; font-weight: 480; line-height: 1.25; text-overflow: ellipsis; white-space: nowrap; }
.amp-model-meta { overflow: hidden; color: var(--vm-ink-faint); font-size: 10.5px; font-variant-numeric: tabular-nums;
  line-height: 1.25; text-overflow: ellipsis; white-space: nowrap; }
.amp-model.active .amp-model-meta, .amp-model:hover .amp-model-meta { color: var(--vm-ink-faint); }
.amp-check { position: absolute; top: 50%; right: 9px; width: 15px; height: 15px; color: var(--vm-link); transform: translateY(-50%); }
.amp-reset { display: flex; width: 100%; min-height: 38px; align-items: center; justify-content: space-between; gap: 8px; margin-top: 4px;
  padding: 7px 9px; border: 0; border-top: 1px solid var(--vm-line-2); background: transparent; color: var(--vm-ink-soft); font-size: 11.5px;
  text-align: left; cursor: pointer; }
.amp-reset span:last-child { overflow: hidden; max-width: 104px; color: var(--vm-ink-faint); text-overflow: ellipsis; white-space: nowrap; }
.amp-reset:hover { color: var(--vm-ink); }
.amp-media-gone { display: block; padding: 6px 9px 8px; }
.amp-error { margin: 4px 5px 2px; padding: 7px 8px; border-radius: 7px; background: var(--vm-red-soft); color: var(--vm-red-ink); font-size: 11px; }

@media (max-width: 640px) {
  .amp-menu { max-width: min(272px, calc(100vw - 20px)); }
  .amp-model-flyout { left: 0; bottom: 0; z-index: 2; width: 100%; }
  .amp-model-scroll { max-height: min(310px, calc(100vh - 190px)); }
}

@media (prefers-reduced-motion: reduce) {
  .amp-btn, .amp-icon-btn, .amp-caret, .amp-more, .amp-model { transition: none; }
}
.amp-mode { padding: 4px 0 2px; }
.amp-mode-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; padding: 3px 10px 5px; }
.amp-mode-title { color: var(--vm-ink); font-size: 12.5px; font-weight: 570; }
.amp-mode-value { color: var(--vm-ink-faint); font-size: 11.5px; }
.amp-mode-item { display: grid; width: 100%; grid-template-columns: 18px 1fr 16px; align-items: center; gap: 8px;
  padding: 6px 10px; border: 0; background: transparent; text-align: left; cursor: pointer;
  transition: background .12s ease; }
.amp-mode-item:hover:not(:disabled) { background: var(--vm-surface-soft); }
.amp-mode-item:focus-visible { outline: 2px solid rgba(37, 99, 235, .42); outline-offset: -2px; }
.amp-mode-item:disabled { cursor: default; opacity: .6; }
.amp-mode-icon { font-size: 13px; line-height: 1; text-align: center; }
.amp-mode-body { display: grid; gap: 1px; overflow: hidden; }
.amp-mode-name { overflow: hidden; color: var(--vm-ink); font-size: 12.5px; font-weight: 500; text-overflow: ellipsis; white-space: nowrap; }
.amp-mode-desc { overflow: hidden; color: var(--vm-ink-faint); font-size: 11px; line-height: 1.3; text-overflow: ellipsis; white-space: nowrap; }
.amp-mode-item.is-on .amp-mode-name { color: var(--vm-link); font-weight: 570; }
.amp-mode-check { width: 15px; height: 15px; color: var(--vm-link); }
</style>
