<!--
  ProjectPermissions: the project's permission rules and its hooks (ADM-1484 parts 2 and 3).
  Rules: allow / ask / deny in AADML Code's syntax (CODE_RUN_COMMAND(npm test *), CODE_WRITE_FILE(./src/**)), kept on
  the server for this project in the active workspace. A deny rule wins over an ask rule, an ask rule over an allow rule.
  The approval card's "Always allow for this project" adds one here. What no rule changes is listed as the server says.
  Hooks: the project's own commands from .aadml/settings.json, run inside the project's sandbox only after the person
  turns them on, for exactly the hooks shown; a change waits for them again. Opened from the editor's top bar, and with
  /permissions and /hooks in the chat. GET/POST/PATCH/DELETE /api/lets-code/projects/<id>/permission-rules/ and
  GET/POST /api/lets-code/projects/<id>/hooks/. No native dialogs.
-->
<template>
  <div class="pp">
    <button
      ref="triggerEl" type="button" class="pp-trigger" aria-label="Permissions and hooks" aria-haspopup="dialog"
      :aria-expanded="open ? 'true' : 'false'" title="What the Coding Agent may do without asking, and the project's hooks"
      data-test="perms-open" @click="openPanel('rules')"
    >
      <Icon icon="lucide:shield-check" aria-hidden="true" />
      <span class="pp-trigger-t">Permissions</span>
    </button>

    <Teleport to="body">
      <div v-if="open" class="pp-overlay" :data-theme="ideTheme" @pointerdown.self="close">
        <div
          ref="dialogEl" class="pp-dialog" role="dialog" aria-modal="true" aria-labelledby="pp-title" aria-describedby="pp-desc"
          @keydown.esc.stop="close" @keydown.tab="trapTab"
        >
          <header class="pp-head">
            <div class="pp-head-t">
              <h2 id="pp-title" class="pp-title">Permissions</h2>
              <p id="pp-desc" class="pp-desc">
                What the Coding Agent may do in this project without asking you, and the project's hooks. Kept for you, for
                this project, in this workspace.
              </p>
            </div>
            <button ref="closeEl" type="button" class="pp-ibtn" aria-label="Close" @click="close"><Icon icon="lucide:x" /></button>
          </header>

          <div class="pp-tabs" role="tablist" aria-label="Permissions and hooks">
            <button
              v-for="tb in TABS" :id="`pp-tab-${tb.id}`" :key="tb.id" type="button" role="tab" class="pp-tab"
              :class="{ on: tab === tb.id }" :aria-selected="tab === tb.id ? 'true' : 'false'"
              :aria-controls="`pp-panel-${tb.id}`" :tabindex="tab === tb.id ? 0 : -1" :data-test="`perms-tab-${tb.id}`"
              @click="setTab(tb.id)" @keydown.right.prevent="moveTab(1)" @keydown.left.prevent="moveTab(-1)"
            >
              <Icon :icon="tb.icon" aria-hidden="true" /> {{ tb.label }}
            </button>
          </div>

          <!-- ── Rules ── -->
          <div v-if="tab === 'rules'" id="pp-panel-rules" class="pp-body vm-scroll" role="tabpanel" aria-labelledby="pp-tab-rules">
            <div v-if="rulesLoading" class="pp-skel" aria-busy="true" aria-label="Loading the rules"><span v-for="n in 4" :key="n"></span></div>
            <div v-else-if="rulesError" class="pp-load-err" role="alert">
              <p>{{ rulesError }}</p>
              <button type="button" class="pp-btn" @click="loadRules">Try again</button>
            </div>
            <template v-else>
              <p v-if="!rules.length" class="pp-empty">
                No rules yet. The agent asks you before a risky command, a change to a protected file, a commit, a push or a
                deploy. Add a rule below, or choose "Always allow for this project" on an approval card.
              </p>
              <section v-for="g in groups" v-show="g.rows.length" :key="g.behavior" class="pp-group" :aria-label="g.title">
                <h3 class="pp-group-t"><span class="pp-dot" :class="g.behavior" aria-hidden="true"></span>{{ g.title }}</h3>
                <ul class="pp-list">
                  <li v-for="r in g.rows" :key="r.id" class="pp-row" :data-test="`perms-rule-${r.id}`">
                    <template v-if="editingId === r.id">
                      <div class="pp-edit">
                        <label class="sr-only" :for="`pp-eb-${r.id}`">What the rule does</label>
                        <select :id="`pp-eb-${r.id}`" v-model="editBehavior" class="pp-select">
                          <option v-for="b in BEHAVIORS" :key="b.id" :value="b.id">{{ b.label }}</option>
                        </select>
                        <label class="sr-only" :for="`pp-er-${r.id}`">The rule</label>
                        <input :id="`pp-er-${r.id}`" ref="editEl" v-model="editRule" class="pp-input mono" type="text" name="rule"
                               autocomplete="off" spellcheck="false" :aria-invalid="editError ? 'true' : 'false'"
                               :aria-describedby="editError ? `pp-ee-${r.id}` : undefined" @keydown.enter.prevent="saveEdit(r)" />
                        <button type="button" class="pp-btn sm primary" :disabled="busy" @click="saveEdit(r)">Save</button>
                        <button type="button" class="pp-btn sm ghost" @click="cancelEdit">Cancel</button>
                      </div>
                      <p v-if="editError" :id="`pp-ee-${r.id}`" class="pp-err" role="alert">{{ editError }}</p>
                    </template>
                    <template v-else>
                      <div class="pp-row-main">
                        <code class="pp-rule" translate="no">{{ r.rule }}</code>
                        <span class="pp-meta">{{ sourceText(r) }}</span>
                      </div>
                      <div class="pp-actions">
                        <button type="button" class="pp-btn sm ghost" :aria-label="`Change the rule ${r.rule}`" @click="startEdit(r)">Change</button>
                        <button type="button" class="pp-btn sm ghost danger" :aria-label="`Remove the rule ${r.rule}`" :disabled="busy" @click="removeRule(r)">Remove</button>
                      </div>
                    </template>
                  </li>
                </ul>
              </section>

              <form class="pp-add" novalidate @submit.prevent="addRule">
                <fieldset class="pp-fieldset">
                  <legend class="pp-legend">Add a rule</legend>
                  <div class="pp-seg" role="radiogroup" aria-label="What the rule does">
                    <label v-for="b in BEHAVIORS" :key="b.id" class="pp-seg-opt" :class="{ on: newBehavior === b.id }">
                      <input v-model="newBehavior" type="radio" name="pp-behavior" :value="b.id" class="sr-only" />
                      <span class="pp-dot" :class="b.id" aria-hidden="true"></span>{{ b.label }}
                    </label>
                  </div>
                  <div class="pp-add-row">
                    <label class="sr-only" for="pp-new-rule">The rule</label>
                    <input id="pp-new-rule" v-model="newRule" class="pp-input mono" type="text" name="rule" autocomplete="off"
                           spellcheck="false" placeholder="CODE_RUN_COMMAND(npm test *)…" :aria-invalid="addError ? 'true' : 'false'"
                           :aria-describedby="addError ? 'pp-add-err' : 'pp-add-hint'" @input="addError = ''" />
                    <button type="submit" class="pp-btn primary" :disabled="busy || !newRule.trim()" data-test="perms-add">
                      <Icon :icon="busy ? 'lucide:loader-2' : 'lucide:plus'" :class="{ spin: busy }" aria-hidden="true" /> Add
                    </button>
                  </div>
                  <p v-if="addError" id="pp-add-err" class="pp-err" role="alert">{{ addError }}</p>
                  <p v-else id="pp-add-hint" class="pp-hint">
                    A tool's name, then what it acts on in brackets: <code translate="no">CODE_RUN_COMMAND(npm install *)</code>,
                    <code translate="no">CODE_WRITE_FILE(./src/**)</code>, or <code translate="no">CODE_GIT_PUSH</code> alone for every use.
                  </p>
                </fieldset>
              </form>

              <details class="pp-more">
                <summary>How rules decide</summary>
                <ul class="pp-bullets">
                  <li>A deny rule wins. Then an ask rule, then an allow rule. A step no rule matches asks you as usual.</li>
                  <li>In a command, <code translate="no">*</code> matches any text, and <code translate="no">npm test *</code> also covers
                    plain <code translate="no">npm test</code>. A line such as <code translate="no">a &amp;&amp; b</code> runs without asking only
                    when an allow rule covers every part that would ask.</li>
                  <li>In a file rule, <code translate="no">**</code> crosses folders and <code translate="no">*</code> does not; paths start at
                    the project's root.</li>
                </ul>
              </details>

              <section class="pp-never" aria-labelledby="pp-never-t">
                <h3 id="pp-never-t" class="pp-group-t"><Icon icon="lucide:lock" aria-hidden="true" /> No rule changes these</h3>
                <ul class="pp-bullets">
                  <li v-for="(line, i) in neverOverridden" :key="i">{{ line }}</li>
                </ul>
              </section>
            </template>
          </div>

          <!-- ── Hooks ── -->
          <div v-else id="pp-panel-hooks" class="pp-body vm-scroll" role="tabpanel" aria-labelledby="pp-tab-hooks">
            <div v-if="hooksLoading" class="pp-skel" aria-busy="true" aria-label="Loading the hooks"><span v-for="n in 3" :key="n"></span></div>
            <div v-else-if="hooksError && !hooks" class="pp-load-err" role="alert">
              <p>{{ hooksError }}</p>
              <button type="button" class="pp-btn" @click="loadHooks">Try again</button>
            </div>
            <template v-else-if="hooks">
              <div class="pp-state" :class="hooks.state" role="status" data-test="hooks-state">
                <Icon :icon="STATE_ICON[hooks.state] || 'lucide:info'" aria-hidden="true" />
                <div>
                  <p class="pp-state-t">{{ stateTitle }}</p>
                  <p class="pp-state-d">{{ stateText }}</p>
                </div>
              </div>

              <p v-if="hooksError" class="pp-banner" role="alert">{{ hooksError }}</p>

              <ul v-if="hooks.hooks.length" class="pp-list" aria-label="The project's hooks">
                <li v-for="(h, i) in hooks.hooks" :key="i" class="pp-row hook" :class="{ idle: !h.runs_here }">
                  <div class="pp-row-main">
                    <div class="pp-hook-top">
                      <span class="pp-chip">{{ h.event }}</span>
                      <span v-if="h.matcher" class="pp-meta">for <code translate="no">{{ h.matcher }}</code></span>
                      <span class="pp-meta">{{ h.timeout }}&nbsp;s · {{ h.source }}</span>
                    </div>
                    <code class="pp-rule" translate="no">{{ h.command }}</code>
                    <span v-if="!h.runs_here" class="pp-meta">Runs only in AADML Code, not here.</span>
                  </div>
                </li>
              </ul>
              <p v-else class="pp-empty">
                No hooks found in <code translate="no">.aadml/settings.json</code> or <code translate="no">.aadml/settings.local.json</code>
                {{ hooks.seen_at ? `(read ${when(hooks.seen_at)})` : '(not read yet)' }}.
              </p>
              <ul v-if="hooks.problems.length" class="pp-bullets warn" aria-label="Problems reading the hooks">
                <li v-for="(p, i) in hooks.problems" :key="i">{{ p }}</li>
              </ul>

              <div class="pp-hook-actions">
                <button type="button" class="pp-btn" :disabled="busy" data-test="hooks-read" @click="hookAction('read')">
                  <Icon :icon="busy && pendingAction === 'read' ? 'lucide:loader-2' : 'lucide:refresh-cw'" :class="{ spin: busy && pendingAction === 'read' }" aria-hidden="true" />
                  {{ busy && pendingAction === 'read' ? 'Reading…' : 'Read again from the project' }}
                </button>
                <button v-if="hooks.state === 'on'" type="button" class="pp-btn danger-outline" :disabled="busy" data-test="hooks-off" @click="hookAction('off')">
                  <Icon icon="lucide:power-off" aria-hidden="true" /> Turn hooks off
                </button>
                <button v-else-if="hooks.hooks.length" type="button" class="pp-btn primary" :disabled="busy" data-test="hooks-on" @click="turnOn">
                  <Icon icon="lucide:power" aria-hidden="true" /> {{ hooks.state === 'changed' ? 'Turn these hooks on' : 'Turn hooks on' }}
                </button>
                <button v-if="hooks.state === 'changed'" type="button" class="pp-btn ghost" :disabled="busy" @click="hookAction('off')">Turn hooks off</button>
              </div>

              <details class="pp-more">
                <summary>How hooks work here</summary>
                <ul class="pp-bullets">
                  <li>They run inside this project's sandbox, never on AADML's servers, in this chat's copy of the project, with its
                    environment variables.</li>
                  <li>SessionStart runs on a chat's first message, UserPromptSubmit on each message, PreToolUse and PostToolUse around
                    each step, Stop when the agent's turn ends.</li>
                  <li>Exit code 2 blocks (its error output is the reason). A JSON answer can block, ask you first or add context. A hook
                    can never let a step run that would ask you or that a rule refuses.</li>
                  <li>What a hook prints reaches the agent with secret values hidden.</li>
                </ul>
              </details>
            </template>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { returnFocus } from './returnFocus'
import { Icon } from '@iconify/vue'
import api from '@/services/lcRulesApi'
import { notify } from '@/composables/useNotify'
import { confirm } from '@/composables/useConfirm'
import { useIdeTheme } from '@/composables/useIdeTheme'

const { theme: ideTheme } = useIdeTheme()

const props = defineProps({ repoId: { type: String, required: true } })    // the project's UUID (ADM-1452)

const TABS = [
  { id: 'rules', label: 'Rules', icon: 'lucide:list-checks' },
  { id: 'hooks', label: 'Hooks', icon: 'lucide:webhook' },
]
const BEHAVIORS = [
  { id: 'allow', label: 'Allow', title: 'Allowed without asking' },
  { id: 'ask', label: 'Ask', title: 'Always asks you' },
  { id: 'deny', label: 'Deny', title: 'Never done' },
]
const STATE_ICON = { on: 'lucide:circle-check', off: 'lucide:circle-pause', changed: 'lucide:triangle-alert', none: 'lucide:info' }
const SOURCE_TEXT = { card: 'Saved from an approval card', panel: 'Added here', migrated: 'Kept from an earlier "for this project" choice' }

const open = ref(false)
const tab = ref('rules')
const busy = ref(false)
const pendingAction = ref('')

const rules = ref([])
const neverOverridden = ref([])
const rulesLoading = ref(false)
const rulesError = ref('')
const newBehavior = ref('allow')
const newRule = ref('')
const addError = ref('')
const editingId = ref('')
const editBehavior = ref('allow')
const editRule = ref('')
const editError = ref('')

const hooks = ref(null)
const hooksLoading = ref(false)
const hooksError = ref('')

const triggerEl = ref(null)
const dialogEl = ref(null)
const closeEl = ref(null)
const editEl = ref(null)

const groups = computed(() => [
  { behavior: 'deny', title: 'Deny: never done', rows: rules.value.filter((r) => r.behavior === 'deny') },
  { behavior: 'ask', title: 'Ask: always asks you', rows: rules.value.filter((r) => r.behavior === 'ask') },
  { behavior: 'allow', title: 'Allow: done without asking', rows: rules.value.filter((r) => r.behavior === 'allow') },
])

const stateTitle = computed(() => ({
  on: 'Hooks are on',
  off: 'Hooks are off',
  changed: 'The hooks changed: they do not run',
  none: 'No hooks',
}[hooks.value?.state] || 'Hooks'))
const stateText = computed(() => ({
  on: `These hooks run in the project's sandbox${hooks.value?.approved_at ? `, since ${when(hooks.value.approved_at)}` : ''}.`,
  off: 'The project has hooks, and none of them runs. Check them below, then turn them on if you want them.',
  changed: 'The project\'s hooks are not the ones you turned on (the file changed). They wait until you check them and turn them on again.',
  none: 'Add hooks to .aadml/settings.json in the project, then read them again here.',
}[hooks.value?.state] || ''))

function when(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}
function sourceText(r) {
  const w = when(r.updated_at || r.created_at)
  return [SOURCE_TEXT[r.source] || '', w].filter(Boolean).join(' · ')
}
function errorOf(e, fallback) {
  return e?.response?.data?.error || fallback
}

async function loadRules() {
  rulesLoading.value = true
  rulesError.value = ''
  try {
    const { data } = await api.getPermissionRules(props.repoId)
    rules.value = Array.isArray(data?.rules) ? data.rules : []
    neverOverridden.value = Array.isArray(data?.never_overridden) ? data.never_overridden : []
  } catch (e) {
    rulesError.value = errorOf(e, 'The rules could not be loaded.')
  } finally {
    rulesLoading.value = false
  }
}

async function addRule() {
  const raw = newRule.value.trim()
  if (!raw || busy.value) return
  busy.value = true
  addError.value = ''
  try {
    const { data } = await api.addPermissionRule(props.repoId, newBehavior.value, raw)
    if (data?.created === false) notify.info('This project already has that rule.')
    newRule.value = ''
    await loadRules()
  } catch (e) {
    addError.value = errorOf(e, 'The rule was not added.')
  } finally {
    busy.value = false
  }
}

async function startEdit(r) {
  editingId.value = r.id
  editBehavior.value = r.behavior
  editRule.value = r.rule
  editError.value = ''
  await nextTick()
  const el = Array.isArray(editEl.value) ? editEl.value[0] : editEl.value
  el?.focus()
}
function cancelEdit() { editingId.value = ''; editError.value = '' }

async function saveEdit(r) {
  if (busy.value) return
  busy.value = true
  editError.value = ''
  try {
    await api.updatePermissionRule(props.repoId, r.id, { behavior: editBehavior.value, rule: editRule.value.trim() })
    editingId.value = ''
    await loadRules()
  } catch (e) {
    editError.value = errorOf(e, 'The rule was not changed.')
  } finally {
    busy.value = false
  }
}

async function removeRule(r) {
  const yes = await confirm({
    title: 'Remove this rule?',
    message: `${r.rule} will no longer ${r.behavior === 'allow' ? 'let the agent go ahead without asking' : r.behavior === 'ask' ? 'make the agent ask you' : 'stop the agent'}.`,
    confirmText: 'Remove',
    danger: true,
  })
  if (!yes) return
  busy.value = true
  try {
    await api.deletePermissionRule(props.repoId, r.id)
    await loadRules()
  } catch (e) {
    notify.error(errorOf(e, 'The rule was not removed.'))
  } finally {
    busy.value = false
  }
}

async function loadHooks() {
  hooksLoading.value = true
  hooksError.value = ''
  try {
    const { data } = await api.getProjectHooks(props.repoId)
    hooks.value = normalizeHooks(data)
    // Never read from this project yet (a turn reads them only while hooks are on): read them now, once.
    if (!hooks.value.seen_at && tab.value === 'hooks') readOnce()
  } catch (e) {
    hooksError.value = errorOf(e, 'The hooks could not be loaded.')
  } finally {
    hooksLoading.value = false
  }
}
function normalizeHooks(data) {
  return {
    state: data?.state || 'none',
    hooks: Array.isArray(data?.hooks) ? data.hooks : [],
    problems: Array.isArray(data?.problems) ? data.problems : [],
    digest: data?.digest || '',
    seen_at: data?.seen_at || null,
    approved_at: data?.approved_at || null,
  }
}

let readTried = false
function readOnce() {
  if (readTried) return
  readTried = true
  hookAction('read')
}

async function hookAction(action, extra = {}) {
  if (busy.value) return
  busy.value = true
  pendingAction.value = action
  hooksError.value = ''
  try {
    const { data } = await api.setProjectHooks(props.repoId, { action, ...extra })
    hooks.value = normalizeHooks(data)
    if (action === 'on') notify.success('Hooks are on. They run from the next message.')
    if (action === 'off') notify.info('Hooks are off.')
  } catch (e) {
    const data = e?.response?.data
    if (data && data.state) hooks.value = normalizeHooks(data)
    hooksError.value = errorOf(e, 'That did not work. Try again.')
  } finally {
    busy.value = false
    pendingAction.value = ''
  }
}

async function turnOn() {
  const n = hooks.value?.hooks.length || 0
  const yes = await confirm({
    title: 'Turn the project\'s hooks on?',
    message: `${n} ${n === 1 ? 'command' : 'commands'} from the project's settings will run in its sandbox at the points shown, `
      + 'with the project\'s environment variables. A hook can stop a step or ask you first, never let one through. '
      + 'If the hooks change, they stop until you turn them on again.',
    confirmText: 'Turn on',
  })
  if (yes) await hookAction('on', { digest: hooks.value.digest })
}

function setTab(id) {
  tab.value = id
  if (id === 'hooks' && !hooks.value && !hooksLoading.value) loadHooks()
  else if (id === 'hooks' && hooks.value && !hooks.value.seen_at) readOnce()
  if (id === 'rules' && !rules.value.length && !rulesLoading.value) loadRules()
}
function moveTab(step) {
  const i = TABS.findIndex((x) => x.id === tab.value)
  const next = TABS[(i + step + TABS.length) % TABS.length].id
  setTab(next)
  nextTick(() => document.getElementById(`pp-tab-${next}`)?.focus())
}

async function openPanel(which = 'rules') {
  open.value = true
  editingId.value = ''
  addError.value = ''
  hooksError.value = ''
  tab.value = which === 'hooks' ? 'hooks' : 'rules'
  loadRules()
  loadHooks()
  await nextTick()
  closeEl.value?.focus()
}
async function close() {
  if (!open.value) return
  if ((newRule.value.trim() || editingId.value) && !busy.value) {
    const discard = await confirm({
      title: 'Discard this rule?',
      message: 'The rule you are writing is not saved.',
      confirmText: 'Discard',
      danger: true,
    })
    if (!discard) return
  }
  newRule.value = ''
  editingId.value = ''
  open.value = false
  nextTick(() => returnFocus(triggerEl.value))
}
function trapTab(e) {
  const items = [...(dialogEl.value?.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), summary, [tabindex="0"]') || [])]
    .filter((el) => el.offsetParent !== null)
  if (!items.length) return
  const first = items[0]
  const last = items[items.length - 1]
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
}

watch(() => props.repoId, () => { open.value = false; rules.value = []; hooks.value = null; readTried = false })
watch(open, (v) => { document.documentElement.style.overflow = v ? 'hidden' : '' })
onBeforeUnmount(() => { document.documentElement.style.overflow = '' })

defineExpose({ openPanel })
</script>

<style scoped>
.pp { position: relative; --pp-on: #fff; }
.pp-trigger { display: inline-flex; align-items: center; gap: 7px; min-height: 34px; padding: 0 12px; border: 1px solid var(--vm-line-2); border-radius: 8px; background: var(--vm-surface); color: var(--vm-ink); font: 600 13px var(--vm-font-sans); cursor: pointer; transition: border-color .15s, background-color .15s; touch-action: manipulation; }
.pp-trigger:hover { border-color: var(--vm-violet); background: var(--vm-violet-soft); }
.pp-trigger :deep(svg) { width: 15px; height: 15px; color: var(--vm-violet); }
.pp-trigger:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }

.pp-overlay { position: fixed; inset: 0; z-index: 60; display: grid; place-items: center; padding: 24px; background: color-mix(in srgb, #000 55%, transparent); backdrop-filter: blur(2px); overscroll-behavior: contain; }
.pp-dialog { width: min(720px, 100%); max-height: min(820px, calc(100vh - 48px)); display: flex; flex-direction: column; border: 1px solid var(--vm-line-2); border-radius: 16px; background: var(--vm-surface); color: var(--vm-ink); box-shadow: 0 30px 80px rgba(0, 0, 0, .35); overflow: hidden; font-family: var(--vm-font-sans); }

.pp-head { display: flex; align-items: flex-start; gap: 12px; padding: 18px 20px 12px; }
.pp-head-t { flex: 1; min-width: 0; }
.pp-title { margin: 0; font: 800 18px/1.25 var(--vm-font-display); text-wrap: balance; }
.pp-desc { margin: 6px 0 0; max-width: 64ch; font-size: 13px; line-height: 1.5; color: var(--vm-ink-soft); }

.pp-tabs { display: flex; gap: 4px; padding: 0 20px; border-bottom: 1px solid var(--vm-line); }
.pp-tab { display: inline-flex; align-items: center; gap: 6px; min-height: 38px; padding: 0 12px; border: none; border-bottom: 2px solid transparent; background: transparent; color: var(--vm-ink-soft); font: 600 13px var(--vm-font-sans); cursor: pointer; transition: color .15s, border-color .15s; touch-action: manipulation; }
.pp-tab :deep(svg) { width: 15px; height: 15px; }
.pp-tab:hover { color: var(--vm-ink); }
.pp-tab.on { color: var(--vm-ink); border-bottom-color: var(--vm-violet); }
.pp-tab:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: -2px; border-radius: 6px; }

.pp-body { flex: 1; min-height: 0; overflow-y: auto; padding: 8px 20px 18px; overscroll-behavior: contain; }
.pp-empty { margin: 12px 0; font-size: 13.5px; line-height: 1.5; color: var(--vm-ink-faint); }
.pp-group { margin-top: 12px; }
.pp-group-t { display: flex; align-items: center; gap: 8px; margin: 0 0 4px; font-size: 12.5px; font-weight: 700; color: var(--vm-ink-soft); text-transform: none; }
.pp-group-t :deep(svg) { width: 14px; height: 14px; }
.pp-dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; flex: 0 0 auto; }
.pp-dot.allow { background: var(--vm-green, #16a34a); }
.pp-dot.ask { background: var(--vm-amber, #d97706); }
.pp-dot.deny { background: var(--vm-danger, #dc2626); }
.pp-list { list-style: none; margin: 0; padding: 0; }
.pp-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 9px 0; border-bottom: 1px solid var(--vm-line); }
.pp-row.idle { opacity: .7; }
.pp-row-main { flex: 1 1 260px; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.pp-rule { font: 600 12.5px/1.45 var(--vm-font-mono); color: var(--vm-ink); overflow-wrap: anywhere; white-space: pre-wrap; }
.pp-meta { font-size: 12px; color: var(--vm-ink-faint); }
.pp-meta code { font-family: var(--vm-font-mono); font-size: 11.5px; }
.pp-actions { display: flex; gap: 6px; flex: 0 0 auto; }
.pp-edit { flex: 1 1 100%; display: flex; align-items: center; gap: 6px; min-width: 0; }
.pp-hook-top { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; }
.pp-chip { display: inline-flex; align-items: center; min-height: 22px; padding: 0 8px; border-radius: 999px; background: var(--vm-violet-soft); color: var(--vm-violet); font: 700 11.5px var(--vm-font-sans); }

.pp-add { margin: 16px 0 0; }
.pp-fieldset { margin: 0; padding: 12px 14px 14px; border: 1px solid var(--vm-line-2); border-radius: 10px; min-width: 0; }
.pp-legend { padding: 0 6px; font-size: 13px; font-weight: 700; color: var(--vm-ink); }
.pp-seg { display: inline-flex; gap: 4px; padding: 3px; margin-bottom: 10px; border: 1px solid var(--vm-line-2); border-radius: 9px; background: var(--vm-surface-soft); }
.pp-seg-opt { display: inline-flex; align-items: center; gap: 6px; min-height: 30px; padding: 0 12px; border-radius: 7px; font-size: 12.5px; font-weight: 600; color: var(--vm-ink-soft); cursor: pointer; transition: background-color .15s, color .15s; }
.pp-seg-opt.on { background: var(--vm-surface); color: var(--vm-ink); box-shadow: 0 1px 2px rgba(0, 0, 0, .08); }
.pp-seg-opt:focus-within { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.pp-add-row { display: flex; gap: 8px; align-items: center; }
.pp-input { width: 100%; min-width: 0; min-height: 38px; padding: 0 11px; border: 1px solid var(--vm-line-2); border-radius: 8px; background: var(--vm-surface); color: var(--vm-ink); font: 13px var(--vm-font-sans); transition: border-color .15s, box-shadow .15s; }
.pp-input.mono { font-family: var(--vm-font-mono); font-size: 12.5px; }
.pp-input::placeholder { color: var(--vm-ink-faint); opacity: .7; }
.pp-input:focus { outline: none; border-color: var(--vm-focus); box-shadow: 0 0 0 3px color-mix(in srgb, var(--vm-focus) 18%, transparent); }
.pp-input[aria-invalid="true"] { border-color: var(--vm-danger); }
.pp-select { min-height: 38px; padding: 0 8px; border: 1px solid var(--vm-line-2); border-radius: 8px; background: var(--vm-surface); color: var(--vm-ink); font: 600 12.5px var(--vm-font-sans); }
.pp-select:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.pp-err { margin: 6px 0 0; font-size: 12.5px; color: var(--vm-red-ink); }
.pp-hint { margin: 8px 0 0; font-size: 12px; line-height: 1.55; color: var(--vm-ink-soft); }
.pp-hint code, .pp-bullets code, .pp-empty code { font-family: var(--vm-font-mono); font-size: 11.5px; padding: 1px 4px; border-radius: 4px; background: var(--vm-surface-soft); }
.pp-more { margin-top: 14px; }
.pp-more summary { cursor: pointer; font-size: 13px; font-weight: 600; color: var(--vm-link, var(--vm-violet)); width: fit-content; }
.pp-more summary:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; border-radius: 4px; }
.pp-bullets { margin: 8px 0 0; padding-left: 18px; font-size: 12.5px; line-height: 1.55; color: var(--vm-ink-soft); }
.pp-bullets li + li { margin-top: 4px; }
.pp-bullets.warn { color: var(--vm-red-ink); }
.pp-never { margin-top: 16px; padding: 12px 14px; border-radius: 10px; background: var(--vm-surface-soft); border: 1px solid var(--vm-line); }

.pp-state { display: flex; align-items: flex-start; gap: 10px; margin: 12px 0; padding: 12px 14px; border: 1px solid var(--vm-line-2); border-radius: 10px; }
.pp-state :deep(svg) { width: 18px; height: 18px; flex: 0 0 auto; margin-top: 1px; }
.pp-state.on { border-color: color-mix(in srgb, var(--vm-green, #16a34a) 40%, transparent); background: color-mix(in srgb, var(--vm-green, #16a34a) 7%, transparent); }
.pp-state.on :deep(svg) { color: var(--vm-green, #16a34a); }
.pp-state.changed { border-color: color-mix(in srgb, var(--vm-amber) 45%, transparent); background: color-mix(in srgb, var(--vm-amber) 9%, transparent); }
.pp-state.changed :deep(svg) { color: color-mix(in srgb, var(--vm-amber) 70%, var(--vm-ink)); }
.pp-state-t { margin: 0; font-size: 13.5px; font-weight: 700; }
.pp-state-d { margin: 3px 0 0; font-size: 12.5px; line-height: 1.5; color: var(--vm-ink-soft); }
.pp-hook-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 14px; }

.pp-banner { margin: 8px 0 0; padding: 9px 12px; border: 1px solid color-mix(in srgb, var(--vm-danger) 35%, transparent); border-radius: 8px; background: color-mix(in srgb, var(--vm-danger) 7%, transparent); color: var(--vm-red-ink); font-size: 13px; }
.pp-load-err { padding: 24px 0; text-align: center; color: var(--vm-ink-soft); font-size: 13.5px; }
.pp-load-err p { margin: 0 0 12px; }
.pp-skel { display: flex; flex-direction: column; gap: 12px; padding: 12px 0; }
.pp-skel span { height: 38px; border-radius: 8px; background: var(--vm-surface-soft); animation: pp-pulse 1.4s ease-in-out infinite; }

.pp-btn { display: inline-flex; align-items: center; justify-content: center; gap: 7px; min-height: 38px; padding: 0 15px; border: 1px solid var(--vm-line-2); border-radius: var(--vm-r); background: var(--vm-surface); color: var(--vm-ink); font: 600 13px var(--vm-font-sans); cursor: pointer; transition: border-color .15s, background-color .15s; touch-action: manipulation; white-space: nowrap; }
.pp-btn:hover:not(:disabled) { border-color: var(--vm-violet); background: var(--vm-violet-soft); }
.pp-btn.sm { min-height: 30px; padding: 0 10px; font-size: 12.5px; }
.pp-btn.ghost { border-color: transparent; background: transparent; }
.pp-btn.ghost:hover:not(:disabled) { border-color: var(--vm-line-2); background: var(--vm-surface-soft); }
.pp-btn.danger { color: var(--vm-red-ink); }
.pp-btn.danger-outline { color: var(--vm-red-ink); border-color: color-mix(in srgb, var(--vm-danger) 40%, transparent); }
.pp-btn.primary { background: var(--vm-violet); border-color: var(--vm-violet); color: var(--pp-on); }
.pp-btn.primary:hover:not(:disabled) { background: var(--vm-violet-d); border-color: var(--vm-violet-d); }
.pp-btn:disabled { opacity: .55; cursor: not-allowed; }
.pp-btn :deep(svg) { width: 15px; height: 15px; }
.pp-ibtn { display: grid; place-items: center; width: 36px; height: 36px; flex: 0 0 auto; border: none; border-radius: 8px; background: transparent; color: var(--vm-ink-soft); cursor: pointer; touch-action: manipulation; }
.pp-ibtn:hover { background: var(--vm-surface-soft); color: var(--vm-ink); }
.pp-ibtn :deep(svg) { width: 17px; height: 17px; }
.pp-btn:focus-visible, .pp-ibtn:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }

.spin { animation: pp-spin 1s linear infinite; }
@keyframes pp-spin { to { transform: rotate(360deg); } }
@keyframes pp-pulse { 50% { opacity: .5; } }

@media (max-width: 900px) { .pp-trigger-t { display: none; } }
@media (max-width: 640px) {
  .pp-overlay { padding: 12px; }
  .pp-add-row, .pp-edit { flex-wrap: wrap; }
  .pp-input { min-height: 44px; font-size: 16px; }
  .pp-input.mono { font-size: 15px; }
  .pp-btn, .pp-ibtn, .pp-trigger, .pp-tab, .pp-select, .pp-seg-opt { min-height: 44px; }
  .pp-ibtn { width: 44px; height: 44px; }
}
@media (prefers-reduced-motion: reduce) { .spin, .pp-skel span { animation: none; } }
</style>
