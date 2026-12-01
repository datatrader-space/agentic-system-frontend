<!--
  OpenRouter presets (backend ADM-1396, phase 3): saved model settings a request names as `@preset/<slug>`. Saving
  under a slug that exists makes a new version; versions can be read, an archived preset restored, and a preset
  archived. A preset's settings are OpenRouter's own request settings, so the form shows the required ones and
  "Add a setting" for the rest.
-->
<template>
  <div class="orp">
    <section class="orm-card admin-surface" aria-labelledby="orp-save-title" data-test="orp-save">
      <h2 id="orp-save-title">Save a preset</h2>
      <p class="orm-help">Saving under a preset's slug again adds a new version of it.</p>
      <p v-if="readOnly" class="orm-note" role="note">This management key is read-only, so presets cannot be saved here.</p>
      <form v-else class="orm-form orp-form" autocomplete="off" @submit.prevent="save">
        <div class="orp-row">
          <div><label class="orm-label" for="orp-slug">Slug</label>
            <input id="orp-slug" v-model.trim="slug" class="orm-input orm-mono" type="text" required pattern="[a-z0-9][a-z0-9\-]*" maxlength="100" placeholder="my-preset" aria-describedby="orp-slug-help">
            <p id="orp-slug-help" class="orm-help">Lower-case letters, digits and hyphens.</p></div>
          <div><label class="orm-label" for="orp-kind">Settings in the form of</label>
            <select id="orp-kind" v-model="kind" class="orm-input" @change="loadSchema">
              <option value="save_chat">Chat completions</option><option value="save_messages">Messages</option><option value="save_responses">Responses</option>
            </select></div>
        </div>
        <div v-if="schemaLoading" class="orm-skeleton orm-skeleton-sm" role="status" aria-label="Loading the settings"></div>
        <OpenRouterSchemaForm v-else-if="schema" v-model="draft" :schema="schema" id-prefix="orp-f" :omit="['stream', 'workspace_id']" />
        <p v-if="formError" class="orm-state is-bad" role="alert"><TriangleAlert :size="15" aria-hidden="true" />{{ formError }}</p>
        <div class="orm-actions"><button class="btn btn-primary" type="submit" :disabled="busy || !slug || !schema" data-test="orp-save-btn"><Save :size="15" aria-hidden="true" />{{ busy ? 'Saving…' : 'Save preset' }}</button></div>
      </form>
    </section>

    <section v-if="!readOnly" class="orm-card admin-surface" aria-labelledby="orp-restore-title" data-test="orp-restore">
      <h2 id="orp-restore-title">Restore an archived preset</h2>
      <p class="orm-help">OpenRouter's list leaves archived presets out. Enter the slug of one to bring it back.</p>
      <form class="orm-form orp-restore-form" autocomplete="off" @submit.prevent="restoreSlug">
        <div><label class="orm-label" for="orp-restore-slug">Slug</label>
          <input id="orp-restore-slug" v-model.trim="restoreName" class="orm-input orm-mono" type="text" required pattern="[a-z0-9][a-z0-9\-]*" maxlength="100" placeholder="my-preset"></div>
        <button class="btn" type="submit" :disabled="restoring || !restoreName" data-test="orp-restore-btn"><RotateCcw :size="15" aria-hidden="true" />{{ restoring ? 'Restoring…' : 'Restore' }}</button>
      </form>
    </section>

    <OpenRouterArea ref="list" title="Presets" id-prefix="presets" :ops="{ list: 'presets.list', remove: 'presets.delete' }" id-field="slug" id-param="slug"
                    remove-label="Archive" remove-words="The preset is archived: requests naming it stop working until it is restored."
                    empty-text="There are no presets." :sub="(p) => `@preset/${p.slug}`" :badges="(p) => (p.status && p.status !== 'active' ? [words(p.status)] : [])"
                    :facts="(p) => [['Description', p.description || 'None'], ['Updated', when(p.updated_at)]]">
      <template #actions="{ item, reload }">
        <button class="btn" type="button" :aria-expanded="versionsOf === item.slug" @click="showVersions(item.slug)"><History :size="14" aria-hidden="true" />Versions</button>
        <button v-if="item.status && item.status !== 'active'" class="btn" type="button" @click="restore(item, reload)"><RotateCcw :size="14" aria-hidden="true" />Restore</button>
      </template>
      <template #item="{ item }">
        <div v-if="versionsOf === item.slug" class="orp-versions" data-test="orp-versions">
          <div v-if="versionsLoading" class="orm-skeleton orm-skeleton-sm" role="status" aria-label="Loading the versions"></div>
          <p v-else-if="versionsError" class="orm-state is-bad" role="alert">{{ versionsError }}</p>
          <ol v-else class="orp-version-list">
            <li v-for="v in versions" :key="v.id"><strong>Version {{ v.version }}</strong> <span class="orm-muted">{{ when(v.created_at) }}{{ v.id === item.designated_version_id ? ' · in use' : '' }}</span>
              <pre class="orp-config">{{ JSON.stringify({ system_prompt: v.system_prompt || undefined, ...(v.config || {}) }, null, 2) }}</pre></li>
          </ol>
        </div>
      </template>
    </OpenRouterArea>
  </div>
</template>

<script setup>
import { onMounted, ref } from 'vue'
import { History, RotateCcw, Save, TriangleAlert } from 'lucide-vue-next'
import { notify } from '../../composables/useNotify'
import { confirm } from '../../composables/useConfirm'
import OpenRouterArea from './OpenRouterArea.vue'
import OpenRouterSchemaForm from './OpenRouterSchemaForm.vue'
import { cleanBody, withRequiredOff } from './openRouterSchema'
import { call, errorText, readOnly, schemaOf } from './openRouterOps'

const slug = ref('')
const kind = ref('save_chat')
const schema = ref(null)
const schemaLoading = ref(false)
const draft = ref({})
const formError = ref('')
const busy = ref(false)
const list = ref(null)
const versionsOf = ref('')
const versions = ref([])
const versionsLoading = ref(false)
const versionsError = ref('')

const when = (v) => (v ? new Date(v).toLocaleString() : 'Not known')
const words = (v) => String(v).charAt(0).toUpperCase() + String(v).slice(1).replace(/_/g, ' ')

async function loadSchema() {
  schemaLoading.value = true
  formError.value = ''
  draft.value = {}
  try {
    schema.value = await schemaOf(`presets.${kind.value}`)
  } catch (e) {
    formError.value = errorText(e, 'The settings could not be read. Try again.')
  } finally {
    schemaLoading.value = false
  }
}

async function save() {
  const ok = await confirm({ title: `Save the preset “${slug.value}”?`, message: 'If it exists, this becomes its new version, used by every request that names it.', confirmText: 'Save' })
  if (!ok) return
  busy.value = true
  formError.value = ''
  try {
    const done = await call(`presets.${kind.value}`, { params: { slug: slug.value }, body: withRequiredOff(cleanBody(draft.value), schema.value) })
    if (done === null) return
    notify.success('Preset saved on OpenRouter.')
    await list.value?.load()
  } catch (e) {
    formError.value = errorText(e, 'OpenRouter did not save the preset. Try again.')
  } finally {
    busy.value = false
  }
}

async function showVersions(s) {
  if (versionsOf.value === s) { versionsOf.value = ''; return }
  versionsOf.value = s
  versionsLoading.value = true
  versionsError.value = ''
  try {
    versions.value = ((await call('presets.versions', { params: { slug: s } }))?.data || []).slice().sort((a, b) => b.version - a.version)
  } catch (e) {
    versionsError.value = errorText(e, 'The versions could not be read. Try again.')
  } finally {
    versionsLoading.value = false
  }
}

async function restore(item, reload) {
  const ok = await confirm({ title: `Restore “${item.slug}”?`, message: 'Requests naming it work again.', confirmText: 'Restore' })
  if (!ok) return false
  try {
    const done = await call('presets.restore', { params: { slug: item.slug } })
    if (done === null) return false
    notify.success('Preset restored.')
    await reload()
    return true
  } catch (e) {
    notify.error(errorText(e, 'OpenRouter did not restore it. Try again.'))
    return false
  }
}

const restoreName = ref('')
const restoring = ref(false)
async function restoreSlug() {
  restoring.value = true
  try {
    if (await restore({ slug: restoreName.value }, () => list.value?.load?.())) restoreName.value = ''
  } finally {
    restoring.value = false
  }
}

onMounted(loadSchema)
</script>

<style scoped>
.orp-form { max-width: none; }
.orp-restore-form { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 10px; }
.orp-restore-form > div { flex: 1 1 220px; }
.orp-row { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 10px; }
.orp-versions { margin-top: 10px; }
.orp-version-list { margin: 0; padding-left: 20px; display: grid; gap: 8px; font-size: 13px; }
.orp-config { margin: 6px 0 0; padding: 8px 10px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; font-size: 12px; white-space: pre-wrap; overflow-wrap: anywhere; max-height: 260px; overflow-y: auto; }
</style>
