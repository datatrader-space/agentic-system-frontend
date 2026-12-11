<!--
  A GitHub trigger's own settings (ADM-1548, githubTrigger.js; backend github_events.py and github_webhooks.py), drawn
  by ConnectorTriggerSettings when the provider is GitHub, like n8n's GitHub Trigger and our Jira trigger:

  - the events, EVERY repository event GitHub sends, grouped (Code, Pull requests, Issues, CI/CD, ...), with a search,
    ticked in place; none ticked = every event;
  - Actions: only deliveries whose `action` is one of these, offered for the chosen events (empty = every action);
  - the repository (owner/name), typed or picked from the repositories of the person's GitHub sign-in;
  - the webhook on GitHub: AADML adds it with the owner's GitHub sign-in (its state, the hook id or GitHub's refusal,
    and Register again), or the person adds it (the steps, the payload URL and the signing secret).

  A step saved with the older single `event_type` shows it ticked; the first change writes `event_types`.
-->
<template>
  <div class="gt">
    <section class="gt-box" :aria-labelledby="`${uid}-ev`">
      <h4 :id="`${uid}-ev`" class="gt-h"><Icon icon="lucide:zap" aria-hidden="true" />Events</h4>
      <p class="gt-help">{{ chosen.length ? `${chosen.length} chosen: ${chosen.join(', ')}.` : 'None chosen: every event the webhook sends starts the workflow.' }}</p>
      <p v-if="problems.event_types" class="gt-help is-err" role="status">{{ problems.event_types }}</p>
      <input
        v-if="events.length" :id="`${uid}-q`" v-model="query" class="gt-in" type="search" name="github-event-search"
        autocomplete="off" spellcheck="false" placeholder="Search events, e.g. pull request…" aria-label="Search GitHub events"
      >
      <p v-if="!events.length" class="gt-help" role="status">{{ catalogLoading ? 'Loading GitHub events…' : 'GitHub sent no event list. Reload the page to try again.' }}</p>
      <p v-else-if="!groups.length" class="gt-help" role="status">No event matches “{{ query }}”.</p>
      <details v-for="g in groups" :key="g.id" class="gt-group" :open="!!query || openGroups[g.id]" @toggle="onToggle(g.id, $event)">
        <summary class="gt-sum">
          <span>{{ g.label }}</span>
          <span class="gt-count">{{ countIn(g) ? `${countIn(g)} of ${g.events.length}` : g.events.length }}</span>
        </summary>
        <fieldset class="gt-evs" :disabled="ro">
          <legend class="gt-sr">{{ g.label }} events</legend>
          <label v-for="e in g.events" :key="e.event_type" class="gt-ev" :title="e.description || undefined">
            <input type="checkbox" :checked="chosen.includes(e.event_type)" @change="toggleEvent(e.event_type, $event.target.checked)">
            <span class="gt-ev-text">
              <span class="gt-ev-name">{{ e.label || e.event_type }}</span>
              <code class="gt-ev-code" translate="no">{{ e.event_type }}</code>
            </span>
          </label>
        </fieldset>
      </details>
    </section>

    <section class="gt-box" :aria-labelledby="`${uid}-ac`">
      <h4 :id="`${uid}-ac`" class="gt-h"><Icon icon="lucide:filter" aria-hidden="true" />Actions</h4>
      <p class="gt-help">{{ actions.length ? `Only these actions: ${actions.join(', ')}.` : 'Every action of the chosen events.' }}</p>
      <fieldset v-if="offered.length" class="gt-acts" :disabled="ro">
        <legend class="gt-sr">Actions</legend>
        <label v-for="a in offered" :key="a" class="gt-act">
          <input type="checkbox" :checked="actions.includes(a)" @change="toggleAction(a, $event.target.checked)">
          <code translate="no">{{ a }}</code>
        </label>
      </fieldset>
      <p v-else class="gt-help">{{ chosen.length ? 'The chosen events carry no action.' : 'Choose events to filter by their actions (pull_request: opened, closed, synchronize…).' }}</p>
    </section>

    <section class="gt-box" :aria-labelledby="`${uid}-r`">
      <h4 :id="`${uid}-r`" class="gt-h"><Icon icon="lucide:book-marked" aria-hidden="true" />Repository</h4>
      <FieldShell :id="`${uid}-repo`" title="Repository (owner/name)" :help="repoHelp" :errors="repoErrors">
        <input
          :id="`${uid}-repo`" class="gt-in gt-mono" type="text" name="github-repository" autocomplete="off" spellcheck="false"
          translate="no" placeholder="octo-org/website…" :list="repos.length ? `${uid}-repos` : undefined" :value="data.repository || ''"
          :disabled="ro" :aria-describedby="`${uid}-repo-help`" @focus="loadRepos" @input="editor.set('repository', $event.target.value.trim())"
        >
        <datalist v-if="repos.length" :id="`${uid}-repos`">
          <option v-for="r in repos" :key="r" :value="r" />
        </datalist>
      </FieldShell>
    </section>

    <section class="gt-box" :aria-labelledby="`${uid}-w`">
      <h4 :id="`${uid}-w`" class="gt-h"><Icon icon="lucide:webhook" aria-hidden="true" />Webhook on GitHub</h4>
      <div class="gt-seg" role="radiogroup" :aria-labelledby="`${uid}-w`">
        <button
          v-for="r in GITHUB_REGISTRATIONS" :key="r.value" type="button" role="radio" class="gt-seg-btn"
          :aria-checked="registration === r.value ? 'true' : 'false'" :disabled="ro" @click="editor.set('registration', r.value)"
        >{{ r.label }}</button>
      </div>

      <template v-if="registration === 'dynamic'">
        <p class="gt-help">After you save, AADML adds the webhook to the repository with your GitHub sign-in (content type JSON, this trigger's signing secret, the chosen events), changes it when you change them, and removes it when the workflow is archived or the step removed. Your GitHub sign-in must be an admin of the repository.</p>
        <p v-if="!binding" class="gt-help">Save the workflow to add it.</p>
        <div v-else class="gt-reg" aria-live="polite">
          <span class="gt-badge" :class="`is-${reg.tone}`">
            <Icon :icon="reg.icon" :class="{ 'wf-spin': reg.state === 'pending' }" aria-hidden="true" />{{ reg.label }}
          </span>
          <span v-if="reg.repository" class="gt-when" translate="no">{{ reg.repository }}</span>
          <button v-if="!ro" type="button" class="gt-btn" :disabled="busy" @click="register">
            <Icon :icon="busy ? 'lucide:loader-circle' : 'lucide:refresh-cw'" :class="{ 'wf-spin': busy }" aria-hidden="true" />{{ busy ? 'Working…' : 'Register again' }}
          </button>
        </div>
        <p v-if="regError" class="gt-help is-err" role="alert">{{ regError }}</p>
        <p v-else-if="reg.error" class="gt-help is-err" role="alert">{{ reg.error }}</p>
        <p v-if="regError || reg.error" class="gt-help">
          Or add it yourself:
          <button v-if="!ro" type="button" class="gt-link" @click="editor.set('registration', 'manual')">I add it myself</button>
        </p>
      </template>
      <ol v-else class="gt-steps">
        <li>In the repository on GitHub, open <strong>Settings</strong>, then <strong>Webhooks</strong>, then <strong>Add webhook</strong>.</li>
        <li>
          <span><strong>Payload URL</strong>: this trigger's address.</span>
          <InboundUrl :path="path" label="Payload URL" v-bind="addressNote" />
        </li>
        <li><strong>Content type</strong>: <code translate="no">application/json</code>. The default form type arrives empty here, so no event would ever match.</li>
        <li><strong>Secret</strong>: the signing secret below.</li>
        <li>
          <strong>Events</strong>: “Let me select individual events”, and tick
          <template v-if="chosen.length">the same ones (<code translate="no">{{ chosen.join(', ') }}</code>).</template>
          <template v-else>the ones you want, or “Send me everything”.</template>
        </li>
      </ol>
    </section>
  </div>
</template>

<script setup>
import { computed, reactive, ref, useId, watch } from 'vue'
import { Icon } from '@iconify/vue'
import FieldShell from './FieldShell.vue'
import InboundUrl from './InboundUrl.vue'
import { useNodeEditor } from './nodeEditor'
import automiusApi from '@/services/workflowAutomiusApi'
import appApi from '@/services/api'
import { serverSentence } from '@/utils/workflowAccess'
import {
  GITHUB_REGISTRATIONS, actionsFor, eventTypesPatch, githubEventTypes, githubProblems, githubRegistration,
  githubRegistrationOf, groupGithubEvents, listOf,
} from '../githubTrigger'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const props = defineProps({
  // The provider's events from the apps catalog ([{ event_type, label, description, group, actions }]).
  events: { type: Array, default: () => [] },
  catalogLoading: { type: Boolean, default: false },
  // The trigger's inbound address (for the manual steps), and its note for a viewer.
  path: { type: String, default: '' },
  addressNote: { type: Object, default: () => ({}) },
  api: { type: Object, default: () => automiusApi },
  // The repositories of the person's GitHub sign-in (GET /api/auth/github/repos).
  listRepos: { type: Function, default: () => appApi.githubListRepos() },
})

const editor = useNodeEditor()
const uid = `gt-${useId()}`
const ro = computed(() => editor.readOnly.value)
const data = computed(() => editor.data.value)
const errorsAt = (path) => (editor.issuesAt?.(path) || []).map((i) => i.message)
const problems = computed(() => githubProblems(data.value))

// ── events ──
const query = ref('')
const groups = computed(() => groupGithubEvents(props.events, query.value))
const chosen = computed(() => githubEventTypes(data.value))
const openGroups = reactive({})
watch(() => groupGithubEvents(props.events), (gs) => {
  // A group with a chosen event opens; with none chosen, the first group (Code) does.
  for (const g of gs) if (openGroups[g.id] === undefined) openGroups[g.id] = g.events.some((e) => chosen.value.includes(e.event_type))
  if (gs.length && !chosen.value.length && !Object.values(openGroups).some(Boolean)) openGroups[gs[0].id] = true
}, { immediate: true })
function onToggle(id, event) { if (!query.value) openGroups[id] = event.target.open }
const countIn = (g) => g.events.filter((e) => chosen.value.includes(e.event_type)).length
function toggleEvent(type, on) {
  const next = on ? [...chosen.value, type] : chosen.value.filter((t) => t !== type)
  // An action no chosen event carries any more goes with it.
  const keep = new Set(actionsFor(next, props.events))
  const values = eventTypesPatch(next)
  if (actions.value.some((a) => !keep.has(a))) values.actions = actions.value.filter((a) => keep.has(a))
  editor.patch(values)
}

// ── actions ──
const actions = computed(() => listOf(data.value.actions))
const offered = computed(() => actionsFor(chosen.value, props.events, actions.value))
function toggleAction(action, on) {
  editor.set('actions', on ? [...actions.value, action] : actions.value.filter((a) => a !== action))
}

// ── repository ──
const repos = ref([])
const reposNote = ref('')
let reposAsked = false
async function loadRepos() {
  if (ro.value || reposAsked) return
  reposAsked = true
  try {
    const { data: body } = await props.listRepos()
    repos.value = (Array.isArray(body?.repositories) ? body.repositories : []).map((r) => r?.full_name).filter(Boolean)
    reposNote.value = repos.value.length ? '' : 'Your GitHub sign-in lists no repositories.'
  } catch (e) {
    reposNote.value = e?.response?.data?.github_not_connected
      ? 'Connect GitHub (Connectors) to pick from your repositories, or type owner/name.'
      : serverSentence(e, 'Your repositories could not be read; type owner/name')
  }
}
const repoErrors = computed(() => {
  const found = errorsAt('data.repository')
  return found.length ? found : (problems.value.repository ? [problems.value.repository] : [])
})
const repoHelp = computed(() => reposNote.value
  || (repos.value.length ? 'Type or pick one of your repositories. A delivery from another repository starts nothing.'
    : 'For example octo-org/website. A delivery from another repository starts nothing.'))

// ── registration ──
const registration = computed(() => githubRegistration(data.value))
const nodeId = computed(() => editor.node.value?.id)
const binding = computed(() => (editor.doc.meta.id == null ? null
  : (editor.doc.meta.triggers || []).find((t) => t.node_id === nodeId.value && t.kind === 'connector') || null))
const answered = ref(null)   // the binding's github_webhook as the last Register again answered it
watch(nodeId, () => { answered.value = null })
const reg = computed(() => githubRegistrationOf(answered.value ? { github_webhook: answered.value } : binding.value))
const busy = ref(false)
const regError = ref('')
async function register() {
  if (ro.value || busy.value || !binding.value) return
  busy.value = true
  regError.value = ''
  try {
    const { data: body } = await props.api.registerTrigger(editor.doc.meta.id, nodeId.value)
    // The server answers { github_webhook: { state, hook_id, repository, events, error, url, registered_at } }.
    answered.value = body && typeof body === 'object' && 'github_webhook' in body ? (body.github_webhook || { state: 'not_registered' }) : null
    editor.announce(`Webhook on GitHub: ${reg.value.label}.`)
  } catch (e) {
    regError.value = serverSentence(e, 'GitHub did not add the webhook')
  } finally {
    busy.value = false
  }
}
</script>

<style scoped>
.gt { display: grid; gap: 12px; min-width: 0; }
.gt-box { display: grid; gap: 10px; padding: 10px 12px; border: 1px solid var(--vm-line); border-radius: 8px; background: var(--vm-surface-soft); min-width: 0; }
.gt-h { display: flex; align-items: center; gap: 6px; margin: 0; font-size: 12.5px; font-weight: 600; color: var(--vm-ink); }
.gt-h :deep(svg) { width: 14px; height: 14px; }
.gt-group { border: 1px solid var(--vm-line); border-radius: 6px; background: var(--vm-surface); }
.gt-sum { display: flex; justify-content: space-between; align-items: center; gap: 8px; min-height: 34px; padding: 0 10px; font-size: 12.5px; font-weight: 600; color: var(--vm-ink); cursor: pointer; }
.gt-sum:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: -2px; border-radius: 6px; }
.gt-count { font-weight: 500; font-size: 12px; color: var(--vm-ink-faint); font-variant-numeric: tabular-nums; }
.gt-evs { display: grid; gap: 2px; margin: 0; padding: 4px 10px 8px; border: 0; min-width: 0; }
.gt-ev { display: flex; align-items: flex-start; gap: 8px; min-height: 30px; padding: 4px 0; cursor: pointer; }
.gt-ev input, .gt-act input { width: 16px; height: 16px; margin-top: 2px; accent-color: var(--vm-primary); flex-shrink: 0; }
.gt-ev-text { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 8px; min-width: 0; font-size: 12.5px; color: var(--vm-ink); }
.gt-ev-code, .gt-act code { font-family: var(--vm-font-mono, ui-monospace, monospace); font-size: 11.5px; color: var(--vm-ink-faint); overflow-wrap: anywhere; }
.gt-acts { display: flex; flex-wrap: wrap; gap: 4px 14px; margin: 0; padding: 0; border: 0; min-width: 0; }
.gt-act { display: inline-flex; align-items: center; gap: 6px; min-height: 28px; cursor: pointer; }
.gt-act code { color: var(--vm-ink); }
.gt-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.gt-in {
  width: 100%; min-height: 34px; padding: 7px 9px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background-color: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px;
}
.gt-in::placeholder { color: var(--vm-ink-faint); }
.gt-mono { font-family: var(--vm-font-mono, ui-monospace, monospace); font-size: 12px; }
.gt-help { margin: 0; font-size: 12px; line-height: 1.5; color: var(--vm-ink-faint); overflow-wrap: anywhere; }
.gt-help.is-err { color: var(--vm-red-ink); }
.gt-seg { display: inline-flex; justify-self: start; border: 1px solid var(--vm-line-2); border-radius: 6px; overflow: hidden; }
.gt-seg-btn { min-height: 32px; padding: 0 12px; border: 0; background: var(--vm-surface); color: var(--vm-ink-soft); font: inherit; font-size: 12.5px; cursor: pointer; transition: background-color .15s, color .15s; }
.gt-seg-btn + .gt-seg-btn { border-left: 1px solid var(--vm-line-2); }
.gt-seg-btn[aria-checked="true"] { background: var(--vm-primary-soft); color: var(--vm-ink); font-weight: 600; }
.gt-steps { display: grid; gap: 8px; margin: 0; padding-left: 20px; font-size: 12.5px; line-height: 1.5; color: var(--vm-ink-soft); }
.gt-steps li > span { display: block; margin-bottom: 4px; }
.gt-steps code { font-family: var(--vm-font-mono, ui-monospace, monospace); color: var(--vm-ink-soft); }
.gt-reg { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
.gt-badge { display: inline-flex; align-items: center; gap: 5px; padding: 2px 8px; border-radius: 999px; font-size: 12px; font-weight: 600; background: var(--vm-surface); border: 1px solid var(--vm-line-2); color: var(--vm-ink-soft); }
.gt-badge :deep(svg) { width: 13px; height: 13px; }
.gt-badge.is-ok { color: var(--vm-green-ink); border-color: currentColor; }
.gt-badge.is-bad { color: var(--vm-red-ink); border-color: currentColor; }
.gt-when { font-size: 12px; color: var(--vm-ink-soft); font-family: var(--vm-font-mono, ui-monospace, monospace); }
.gt-btn {
  display: inline-flex; align-items: center; gap: 6px; min-height: 30px; margin-left: auto; padding: 0 10px;
  border: 1px solid var(--vm-line-2); border-radius: 6px; background: var(--vm-surface); color: var(--vm-ink);
  font: inherit; font-size: 12.5px; cursor: pointer; transition: background-color .15s;
}
.gt-btn:hover:not(:disabled) { background: var(--vm-surface-soft); }
.gt-btn:disabled { opacity: .6; cursor: default; }
.gt-btn :deep(svg) { width: 14px; height: 14px; }
.gt-link { padding: 0; border: 0; background: none; color: var(--vm-link); font: inherit; text-decoration: underline; cursor: pointer; }
.gt-in:focus-visible, .gt-ev input:focus-visible, .gt-act input:focus-visible, .gt-btn:focus-visible, .gt-link:focus-visible, .gt-seg-btn:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
@media (pointer: coarse) { .gt-in, .gt-btn, .gt-seg-btn, .gt-ev, .gt-act, .gt-sum { min-height: 44px; } }
@media (prefers-reduced-motion: reduce) { .gt-btn, .gt-seg-btn { transition: none; } }
</style>
