<!--
  One area of the OpenRouter account (backend ADM-1396, phases 2 and 3): its items read in full, and creating,
  changing and deleting them through the operations the server pins. Every form is drawn from OpenRouter's own schema
  (OpenRouterSchemaForm); every change asks first in an in-app dialog.

    <OpenRouterArea title="Guardrails" :ops="{ list: 'guardrails.list', create: 'guardrails.create',
                    update: 'guardrails.update', remove: 'guardrails.delete' }" :facts="row => [...]" />

  - `update-mode="put"` sends the whole item (OpenRouter's PUT routes); the default sends only what changed (PATCH).
  - `defaults` are settings a NEW item always gets (a policy's type), never sent on a change; `omit` are settings this
    page does not offer.
  - A personal OpenRouter account answers an organization-only area with "needs an organization": that is shown as
    a note, not as an error.
  - The `item` slot adds an item's own extra controls ({ item, reload }).
-->
<template>
  <section class="ora orm-card admin-surface" :aria-labelledby="`${idPrefix}-title`" :data-test="`ora-${idPrefix}`">
    <div class="orm-card-head">
      <div>
        <h2 :id="`${idPrefix}-title`">{{ title }}</h2>
        <p v-if="intro" class="orm-help">{{ intro }}</p>
      </div>
      <div class="orm-actions orm-actions-tight">
        <button class="btn" type="button" :disabled="loading" @click="load"><RefreshCw :size="15" aria-hidden="true" />Reload</button>
        <button v-if="ops.create && !readOnly && !needsOrg" class="btn btn-primary" type="button" :disabled="!!busy" :aria-expanded="mode === 'create'"
                :data-test="`ora-${idPrefix}-create`" @click="startCreate">
          <Plus :size="15" aria-hidden="true" />{{ createLabel }}
        </button>
      </div>
    </div>

    <form v-if="mode" class="orm-form orm-subform" autocomplete="off" :data-test="`ora-${idPrefix}-form`" @submit.prevent="save">
      <h3>{{ mode === 'create' ? createLabel : `Change “${nameOf(editing)}”` }}</h3>
      <div v-if="schemaLoading" class="orm-skeleton orm-skeleton-sm" role="status" aria-label="Loading the settings"></div>
      <OpenRouterSchemaForm v-else-if="schema" v-model="draft" :schema="schema" :id-prefix="`${idPrefix}-f`" :omit="omit"
                            :secret-placeholder="mode === 'edit' ? 'Leave empty to keep the current one' : ''" />
      <p v-if="formError" class="orm-state is-bad" role="alert"><TriangleAlert :size="15" aria-hidden="true" />{{ formError }}</p>
      <div class="orm-actions">
        <button class="btn btn-primary" type="submit" :disabled="!!busy || schemaLoading || !schema" :data-test="`ora-${idPrefix}-save`">
          <Save :size="15" aria-hidden="true" />{{ busy === 'save' ? 'Saving…' : 'Save' }}
        </button>
        <button class="btn" type="button" :disabled="busy === 'save'" @click="mode = ''">Cancel</button>
      </div>
    </form>

    <div v-if="loading && !items" class="orm-skeleton orm-skeleton-sm" role="status" :aria-label="`Loading ${title}`"></div>
    <p v-else-if="needsOrg" class="orm-note" role="note" :data-test="`ora-${idPrefix}-needs-org`">{{ needsOrg }}</p>
    <p v-else-if="loadError" class="orm-state is-bad" role="alert"><TriangleAlert :size="15" aria-hidden="true" />{{ loadError }}</p>
    <p v-else-if="items && !items.length" class="orm-help" :data-test="`ora-${idPrefix}-empty`">{{ emptyText }}</p>
    <ul v-else-if="items" class="orm-keys">
      <li v-for="item in items" :key="idOf(item)" class="orm-key" :data-test="`ora-${idPrefix}-item`">
        <div class="orm-key-head">
          <div class="orm-key-name">
            <strong>{{ nameOf(item) }}</strong>
            <span v-if="subOf(item)" class="orm-muted orm-mono">{{ subOf(item) }}</span>
          </div>
          <div class="orm-key-badges"><span v-for="b in badgesOf(item)" :key="b" class="orm-badge is-off">{{ b }}</span></div>
        </div>
        <dl v-if="facts(item).length" class="orm-key-facts">
          <div v-for="[label, val] in facts(item)" :key="label"><dt>{{ label }}</dt><dd>{{ val }}</dd></div>
        </dl>
        <div v-if="!readOnly && (ops.update || ops.remove || $slots.actions)" class="orm-actions orm-actions-tight">
          <button v-if="ops.update" class="btn" type="button" :disabled="!!busy" @click="startEdit(item)"><Pencil :size="14" aria-hidden="true" />Change</button>
          <slot name="actions" :item="item" :reload="load" />
          <button v-if="ops.remove" class="btn orm-remove" type="button" :disabled="!!busy" @click="remove(item)"><Trash2 :size="14" aria-hidden="true" />{{ removeLabel }}</button>
        </div>
        <slot name="item" :item="item" :reload="load" />
      </li>
    </ul>
  </section>
</template>

<script setup>
import { onMounted, ref, watch } from 'vue'
import { Pencil, Plus, RefreshCw, Save, Trash2, TriangleAlert } from 'lucide-vue-next'
import { notify } from '../../composables/useNotify'
import { confirm } from '../../composables/useConfirm'
import OpenRouterSchemaForm from './OpenRouterSchemaForm.vue'
import { changedFields, cleanBody, draftFrom, withRequiredOff } from './openRouterSchema'
import { call, errorKind, errorText, readOnly, schemaOf } from './openRouterOps'

const props = defineProps({
  title: { type: String, required: true },
  intro: { type: String, default: '' },
  idPrefix: { type: String, required: true },
  ops: { type: Object, required: true },        // { list, create?, update?, remove? }
  idField: { type: String, default: 'id' },     // the item's id, sent as the path value `idParam`
  idParam: { type: String, default: 'id' },
  params: { type: Object, default: () => ({}) }, // added to every call (workspace_id)
  defaults: { type: Object, default: () => ({}) },
  omit: { type: Array, default: () => [] },
  updateMode: { type: String, default: 'patch' },
  createLabel: { type: String, default: 'Create' },
  removeLabel: { type: String, default: 'Delete' },
  emptyText: { type: String, default: 'Nothing here yet.' },
  name: { type: Function, default: (item) => item.name || item.slug || item.id },
  sub: { type: Function, default: () => '' },
  badges: { type: Function, default: () => [] },
  facts: { type: Function, default: () => [] },
  removeWords: { type: String, default: 'It is deleted on OpenRouter and cannot be brought back.' },
})
const emit = defineEmits(['loaded'])

const items = ref(null)
const loading = ref(false)
const loadError = ref('')
const needsOrg = ref('')
const mode = ref('')
const editing = ref(null)
const schema = ref(null)
const schemaLoading = ref(false)
const draft = ref({})
const formError = ref('')
const busy = ref('')

const idOf = (item) => item?.[props.idField]
const nameOf = (item) => props.name(item) || ''
const subOf = (item) => props.sub(item)
const badgesOf = (item) => props.badges(item)

async function load() {
  loading.value = true
  loadError.value = ''
  try {
    const data = await call(props.ops.list, { params: props.params })
    items.value = Array.isArray(data?.data) ? data.data : []
    needsOrg.value = ''
    emit('loaded', items.value)
  } catch (e) {
    if (errorKind(e) === 'needs_organization') needsOrg.value = errorText(e, 'This needs an OpenRouter organization account.')
    else loadError.value = errorText(e, `${props.title} could not be read. Try again.`)
  } finally {
    loading.value = false
  }
}

async function openForm(opId, start) {
  formError.value = ''
  schema.value = null
  schemaLoading.value = true
  try {
    schema.value = await schemaOf(opId)
    draft.value = start(schema.value)
  } catch (e) {
    formError.value = errorText(e, 'The settings could not be read. Try again.')
  } finally {
    schemaLoading.value = false
  }
}

function startCreate() {
  mode.value = 'create'
  editing.value = null
  openForm(props.ops.create, () => ({ ...props.defaults }))
}

function startEdit(item) {
  mode.value = 'edit'
  editing.value = item
  // `defaults` are for a new item only: OpenRouter's update schemas do not take them (a policy's type is fixed once
  // made; sending it is refused with "'policy_type' was unexpected").
  openForm(props.ops.update, (s) => draftFrom(item, s))
}

async function save() {
  const creating = mode.value === 'create'
  let body
  if (creating) body = withRequiredOff(cleanBody({ ...draft.value, ...props.defaults }), schema.value)
  else if (props.updateMode === 'put') body = withRequiredOff(cleanBody(draft.value), schema.value)
  else {
    body = changedFields(editing.value, draft.value, schema.value)
    if (!Object.keys(body).length) {
      formError.value = 'Nothing was changed.'
      return
    }
  }
  const what = creating ? `Create “${nameOf(body) || 'this'}”?` : `Save the change to “${nameOf(editing.value)}”?`
  const ok = await confirm({ title: what, message: creating ? 'It is created on the OpenRouter account.' : 'The change is made on the OpenRouter account.', confirmText: 'Save' })
  if (!ok) return
  busy.value = 'save'
  formError.value = ''
  try {
    const params = creating ? { ...props.params } : { ...props.params, [props.idParam]: idOf(editing.value) }
    const done = await call(creating ? props.ops.create : props.ops.update, { params, body })
    if (done === null) return
    mode.value = ''
    notify.success(creating ? 'Created on OpenRouter.' : 'Saved on OpenRouter.')
    await load()
  } catch (e) {
    formError.value = errorText(e, 'OpenRouter did not save it. Try again.')
  } finally {
    busy.value = ''
  }
}

async function remove(item) {
  const ok = await confirm({ title: `${props.removeLabel} “${nameOf(item)}”?`, message: props.removeWords, confirmText: props.removeLabel, danger: true })
  if (!ok) return
  busy.value = 'remove'
  try {
    const done = await call(props.ops.remove, { params: { ...props.params, [props.idParam]: idOf(item) } })
    if (done === null) return
    notify.success('Done on OpenRouter.')
    await load()
  } catch (e) {
    notify.error(errorText(e, 'OpenRouter did not do it. Try again.'))
  } finally {
    busy.value = ''
  }
}

watch(() => JSON.stringify(props.params), load)
onMounted(load)
defineExpose({ load })
</script>
