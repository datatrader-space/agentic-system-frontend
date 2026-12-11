<!--
  A Jira trigger's own settings (ADM-1520, automius.js; backend AUTOMIUS_WORKFLOW_GAPS_PLAN.md §1 and §9), drawn by
  ConnectorTriggerSettings when the provider is Jira:

  - the events, EVERY one Jira sends, grouped (issues, comments, worklogs, attachments, links, sprints, boards, versions,
    projects, users, filters, issue types, options), ticked in place; none ticked = every event. An event Jira can only
    send to an admin webhook is marked so;
  - which issues (projects, issue types, labels, statuses: empty = any) and a JQL query (dynamic registration only);
  - the comment command: a comment starting with the prefix (@automius) gives {{trigger.command}} and
    {{trigger.command_text}}; "only commands" ignores every other comment;
  - Needs Info resume: a comment on an issue in one of these statuses starts the workflow again for it;
  - the webhook at Jira: AADML registers it (dynamic, with its state and Refresh), or a Jira admin adds it by hand.

  Data, exactly (plan §9): event_types: [], registration: 'dynamic' | 'admin', projects: [], issue_types: [],
  labels: [], statuses: [], jql: '', command_prefix: '', commands_only: bool, resume_statuses: [].
  The registration's state is the binding's read-only `jira_webhook` ({ state, expires_at, error }) in the workflow's
  triggers; Refresh is offered to the owner and editors only (the server checks it).
-->
<template>
  <div class="jt">
    <section class="jt-box" :aria-labelledby="`${uid}-ev`">
      <h4 :id="`${uid}-ev`" class="jt-h"><Icon icon="lucide:zap" aria-hidden="true" />Events</h4>
      <p class="jt-help">{{ chosen.length ? `${chosen.length} chosen.` : 'None chosen: every event Jira sends starts the workflow.' }}</p>
      <p v-if="!groups.length" class="jt-help" role="status">{{ catalogLoading ? 'Loading Jira events…' : 'Jira sent no event list. Reload the page to try again.' }}</p>
      <details v-for="g in groups" :key="g.id" class="jt-group" :open="openGroups[g.id]" @toggle="openGroups[g.id] = $event.target.open">
        <summary class="jt-sum">
          <span>{{ g.label }}</span>
          <span class="jt-count">{{ countIn(g) ? `${countIn(g)} of ${g.events.length}` : g.events.length }}</span>
        </summary>
        <fieldset class="jt-evs" :disabled="ro">
          <legend class="jt-sr">{{ g.label }} events</legend>
          <label v-for="e in g.events" :key="e.event_type" class="jt-ev">
            <input type="checkbox" :checked="chosen.includes(e.event_type)" @change="toggleEvent(e.event_type, $event.target.checked)">
            <span class="jt-ev-text">
              <span class="jt-ev-name">{{ e.label || e.event_type }}</span>
              <code class="jt-ev-code" translate="no">{{ e.event_type }}</code>
              <span v-if="!isDynamicEvent(e)" class="jt-tag" title="Jira sends this event only to a webhook a Jira admin adds">admin webhook</span>
            </span>
          </label>
        </fieldset>
      </details>
    </section>

    <section class="jt-box" :aria-labelledby="`${uid}-f`">
      <h4 :id="`${uid}-f`" class="jt-h"><Icon icon="lucide:filter" aria-hidden="true" />Only these issues</h4>
      <div class="jt-grid">
        <FieldShell v-for="l in JIRA_FILTER_LISTS" :id="`${uid}-${l.key}`" :key="l.key" :title="l.label" :help="l.help" :errors="errorsAt(`data.${l.key}`)">
          <input
            :id="`${uid}-${l.key}`" class="jt-in" type="text" :name="`jira-${l.key}`" autocomplete="off" spellcheck="false"
            :placeholder="l.placeholder" :value="texts[l.key]" :disabled="ro" :aria-describedby="`${uid}-${l.key}-help`"
            @input="setList(l.key, $event.target.value)"
          >
        </FieldShell>
      </div>
      <FieldShell :id="`${uid}-jql`" :title="registration === 'dynamic' ? 'JQL' : 'JQL (for the admin webhook)'" :help="jqlHelp" :errors="errorsAt('data.jql')">
        <textarea
          :id="`${uid}-jql`" class="jt-in jt-mono" rows="2" name="jira-jql" spellcheck="false" autocomplete="off"
          placeholder="project = WEB AND issuetype = Bug…" :value="data.jql || ''" :disabled="ro" :aria-describedby="`${uid}-jql-help`"
          @input="editor.set('jql', $event.target.value)"
        />
      </FieldShell>
      <label class="jt-switch">
        <input type="checkbox" role="switch" name="jira-one-run-per-issue" :checked="data.one_run_per_issue !== false" :disabled="ro" :aria-describedby="`${uid}-orpi-help`" @change="editor.set('one_run_per_issue', $event.target.checked)">
        <span><strong>One run per issue</strong></span>
      </label>
      <p :id="`${uid}-orpi-help`" class="jt-help">{{ data.one_run_per_issue !== false ? 'Skip an event for an issue that already has a running run. The trigger history shows each skip.' : 'Every event starts a run, even for an issue that already has one running.' }}</p>
    </section>

    <section class="jt-box" :aria-labelledby="`${uid}-c`">
      <h4 :id="`${uid}-c`" class="jt-h"><Icon icon="lucide:at-sign" aria-hidden="true" />Comment command</h4>
      <FieldShell :id="`${uid}-prefix`" title="Command prefix" :errors="prefixErrors" :help="prefixHelp">
        <input
          :id="`${uid}-prefix`" class="jt-in jt-mono" type="text" name="jira-command-prefix" autocomplete="off" spellcheck="false"
          translate="no" placeholder="@automius…" :value="data.command_prefix || ''" :disabled="ro" :aria-describedby="`${uid}-prefix-help`"
          @input="editor.set('command_prefix', $event.target.value)"
        >
      </FieldShell>
      <p v-if="data.command_prefix" class="jt-help">
        A comment like <code translate="no">{{ shownPrefix }} fix the login redirect</code> gives
        <code translate="no" v-text="TOKENS.command" /> = <code translate="no">fix</code> and
        <code translate="no" v-text="TOKENS.text" /> = <code translate="no">the login redirect</code>.
        <template v-if="!hasCommentEvent"> Tick a comment event above for commands to arrive.</template>
      </p>
      <label class="jt-switch">
        <input type="checkbox" role="switch" name="jira-commands-only" :checked="!!data.commands_only" :disabled="ro || !data.command_prefix" :aria-describedby="`${uid}-co-help`" @change="editor.set('commands_only', $event.target.checked)">
        <span><strong>Only commands</strong></span>
      </label>
      <p :id="`${uid}-co-help`" class="jt-help">{{ data.commands_only ? 'A comment without the prefix does not start the workflow.' : 'Every comment that passes the filters starts the workflow.' }}</p>
    </section>

    <section class="jt-box" :aria-labelledby="`${uid}-r`">
      <h4 :id="`${uid}-r`" class="jt-h"><Icon icon="lucide:message-square-reply" aria-hidden="true" />Needs Info resume</h4>
      <FieldShell :id="`${uid}-resume`" title="Resume on a comment in these statuses" :help="RESUME_HELP" :errors="errorsAt('data.resume_statuses')">
        <input
          :id="`${uid}-resume`" class="jt-in" type="text" name="jira-resume-statuses" autocomplete="off" spellcheck="false"
          placeholder="Needs Info…" :value="texts.resume_statuses" :disabled="ro" :aria-describedby="`${uid}-resume-help`"
          @input="setList('resume_statuses', $event.target.value)"
        >
      </FieldShell>
    </section>

    <section class="jt-box" :aria-labelledby="`${uid}-w`">
      <h4 :id="`${uid}-w`" class="jt-h"><Icon icon="lucide:webhook" aria-hidden="true" />Webhook at Jira</h4>
      <div class="jt-seg" role="radiogroup" :aria-labelledby="`${uid}-w`">
        <button
          v-for="r in REGISTRATIONS" :key="r.value" type="button" role="radio" class="jt-seg-btn"
          :aria-checked="registration === r.value ? 'true' : 'false'" :disabled="ro" @click="editor.set('registration', r.value)"
        >{{ r.label }}</button>
      </div>
      <p v-if="needsAdmin && registration === 'dynamic'" class="jt-help is-err" role="alert">
        {{ adminOnlyText }} Jira sends it only to a webhook a Jira admin adds.
        <button v-if="!ro" type="button" class="jt-link" @click="editor.set('registration', 'admin')">Use an admin webhook</button>
      </p>

      <template v-if="registration === 'dynamic'">
        <p class="jt-help">After you save, AADML registers the webhook in Jira with your Jira connection, and renews it before Jira ends it (30 days).</p>
        <p v-if="!splitList(data.projects).length" class="jt-help is-err" role="status">Name at least one project above: AADML registers a webhook for named projects only.</p>
        <p v-if="!binding" class="jt-help">Save the workflow to register it.</p>
        <div v-else class="jt-reg" aria-live="polite">
          <span class="jt-badge" :class="`is-${reg.tone}`">
            <Icon :icon="reg.icon" :class="{ 'wf-spin': reg.state === 'pending' }" aria-hidden="true" />{{ reg.label }}
          </span>
          <span v-if="reg.expiresAt" class="jt-when">Renews before {{ fmtDate(reg.expiresAt) }}</span>
          <button v-if="!ro" type="button" class="jt-btn" :disabled="busy" @click="register">
            <Icon :icon="busy ? 'lucide:loader-circle' : 'lucide:refresh-cw'" :class="{ 'wf-spin': busy }" aria-hidden="true" />{{ busy ? 'Working…' : (reg.state === 'not_registered' || reg.state === 'error' ? 'Register' : 'Refresh') }}
          </button>
        </div>
        <p v-if="regError" class="jt-help is-err" role="alert">{{ regError }}</p>
        <p v-else-if="reg.error" class="jt-help is-err" role="alert">{{ reg.error }}</p>
      </template>
      <ol v-else class="jt-steps">
        <li>In Jira, open <strong>Settings</strong>, then <strong>System</strong>, then <strong>WebHooks</strong>, and <strong>Create a WebHook</strong>.</li>
        <li><strong>URL</strong>: the inbound address below.</li>
        <li><strong>Secret</strong>: the signing secret below. Jira signs each delivery with it.</li>
        <li><strong>Events</strong>: the ones ticked above<template v-if="data.jql">, and the JQL above</template>.</li>
      </ol>
    </section>
  </div>
</template>

<script setup>
import { computed, reactive, ref, useId, watch } from 'vue'
import { Icon } from '@iconify/vue'
import FieldShell from './FieldShell.vue'
import { useNodeEditor } from './nodeEditor'
import automiusApi from '@/services/workflowAutomiusApi'
import { serverSentence } from '@/utils/workflowAccess'
import {
  COMMAND_EVENTS, JIRA_FILTER_LISTS, REGISTRATIONS, groupJiraEvents, isDynamicEvent, neededRegistration, readPrefix,
  registrationOf, splitList,
} from '../automius'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const props = defineProps({
  // The provider's events from the apps catalog ([{ event_type, label, description, group?, dynamic? }]).
  events: { type: Array, default: () => [] },
  catalogLoading: { type: Boolean, default: false },
  api: { type: Object, default: () => automiusApi },
})
// The values a run reads from a command (written here, not in the template, where {{ }} is Vue's own).
const TOKENS = { command: '{{trigger.command}}', text: '{{trigger.command_text}}' }
const RESUME_HELP = 'For example Needs Info. A run that asks on the issue moves it there; the reply starts the workflow again for that issue, with {{trigger.resumed}} true. Empty: off.'

const editor = useNodeEditor()
const uid = `jt-${useId()}`
const ro = computed(() => editor.readOnly.value)
const data = computed(() => editor.data.value)
const errorsAt = (path) => (editor.issuesAt?.(path) || []).map((i) => i.message)

// ── events ──
const groups = computed(() => groupJiraEvents(props.events))
const chosen = computed(() => splitList(data.value.event_types))
const openGroups = reactive({})
watch(groups, (gs) => {
  // A group with a chosen event opens; with none chosen, the first group (Issues) does.
  for (const g of gs) if (openGroups[g.id] === undefined) openGroups[g.id] = g.events.some((e) => chosen.value.includes(e.event_type))
  if (gs.length && !chosen.value.length && !Object.values(openGroups).some(Boolean)) openGroups[gs[0].id] = true
}, { immediate: true })
const countIn = (g) => g.events.filter((e) => chosen.value.includes(e.event_type)).length
function toggleEvent(type, on) {
  const next = on ? [...chosen.value, type] : chosen.value.filter((t) => t !== type)
  const values = { event_types: next }
  // An admin-only event can come only from an admin webhook (plan §1.2): the choice follows, said beside the switch.
  if (on && neededRegistration(next, props.events) === 'admin' && registration.value === 'dynamic') values.registration = 'admin'
  editor.patch(values)
}
const hasCommentEvent = computed(() => !chosen.value.length || chosen.value.some((t) => COMMAND_EVENTS.includes(t)))

// ── filters (typed text kept as typed: "ABC, " while the next key is on its way) ──
const LIST_KEYS = [...JIRA_FILTER_LISTS.map((l) => l.key), 'resume_statuses']
const textsFrom = () => Object.fromEntries(LIST_KEYS.map((k) => [k, splitList(data.value[k]).join(', ')]))
const texts = reactive(textsFrom())
watch(() => editor.node.value?.id, () => Object.assign(texts, textsFrom()))
function setList(key, text) {
  texts[key] = text
  editor.set(key, splitList(text))
}
const registration = computed(() => (data.value.registration === 'admin' ? 'admin' : 'dynamic'))
const jqlHelp = computed(() => (registration.value === 'dynamic'
  ? 'Optional. Jira checks it before it sends an issue or comment event (not sprint or version events). Fields: project, issuetype, status, priority, assignee, reporter, issueKey; = != IN NOT IN.'
  : 'Optional. Paste it into the admin webhook in Jira: AADML does not check it.'))

// ── command ──
const prefixErrors = computed(() => {
  const found = errorsAt('data.command_prefix')
  return data.value.command_prefix && !readPrefix(data.value.command_prefix) && !found.length ? ['One word after @: letters, digits, _ . or -.'] : found
})
const shownPrefix = computed(() => readPrefix(data.value.command_prefix) || '@automius')
const prefixHelp = 'Optional, e.g. @automius. Empty: comments carry no command.'

// ── registration ──
const needsAdmin = computed(() => neededRegistration(chosen.value, props.events) === 'admin')
const adminOnlyText = computed(() => {
  const names = props.events.filter((e) => chosen.value.includes(e.event_type) && !isDynamicEvent(e)).map((e) => e.label || e.event_type)
  return names.length === 1 ? `${names[0]} is an admin-only event.` : `${names.join(', ')} are admin-only events.`
})
const nodeId = computed(() => editor.node.value?.id)
const binding = computed(() => (editor.doc.meta.id == null ? null
  : (editor.doc.meta.triggers || []).find((t) => t.node_id === nodeId.value && t.kind === 'connector') || null))
const answered = ref(null)   // the binding's jira_webhook as the last Refresh answered it
watch(nodeId, () => { answered.value = null })
const reg = computed(() => registrationOf(answered.value ? { jira_webhook: answered.value } : binding.value))
const busy = ref(false)
const regError = ref('')
const dateFmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })
const fmtDate = (iso) => { try { return dateFmt.format(new Date(iso)) } catch { return '' } }
async function register() {
  if (ro.value || busy.value || !binding.value) return
  busy.value = true
  regError.value = ''
  try {
    const { data: body } = await props.api.registerTrigger(editor.doc.meta.id, nodeId.value)
    // The server answers { jira_webhook: { state, ids, expires_at, error, url } } (a Jira refusal is in its error).
    answered.value = body && typeof body === 'object' && 'jira_webhook' in body ? (body.jira_webhook || { state: 'not_registered' }) : null
    editor.announce(`Webhook at Jira: ${reg.value.label}.`)
  } catch (e) {
    regError.value = serverSentence(e, 'Jira did not register the webhook')
  } finally {
    busy.value = false
  }
}
</script>

<style scoped>
.jt { display: grid; gap: 12px; min-width: 0; }
.jt-box { display: grid; gap: 10px; padding: 10px 12px; border: 1px solid var(--vm-line); border-radius: 8px; background: var(--vm-surface-soft); min-width: 0; }
.jt-h { display: flex; align-items: center; gap: 6px; margin: 0; font-size: 12.5px; font-weight: 600; color: var(--vm-ink); }
.jt-h :deep(svg) { width: 14px; height: 14px; }
.jt-group { border: 1px solid var(--vm-line); border-radius: 6px; background: var(--vm-surface); }
.jt-sum { display: flex; justify-content: space-between; align-items: center; gap: 8px; min-height: 34px; padding: 0 10px; font-size: 12.5px; font-weight: 600; color: var(--vm-ink); cursor: pointer; }
.jt-sum:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: -2px; border-radius: 6px; }
.jt-count { font-weight: 500; font-size: 12px; color: var(--vm-ink-faint); font-variant-numeric: tabular-nums; }
.jt-evs { display: grid; gap: 2px; margin: 0; padding: 4px 10px 8px; border: 0; min-width: 0; }
.jt-ev { display: flex; align-items: flex-start; gap: 8px; min-height: 30px; padding: 4px 0; cursor: pointer; }
.jt-ev input { width: 16px; height: 16px; margin-top: 2px; accent-color: var(--vm-primary); flex-shrink: 0; }
.jt-ev-text { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 8px; min-width: 0; font-size: 12.5px; color: var(--vm-ink); }
.jt-ev-code { font-family: var(--vm-font-mono, ui-monospace, monospace); font-size: 11.5px; color: var(--vm-ink-faint); overflow-wrap: anywhere; }
.jt-tag { padding: 0 6px; border-radius: 999px; background: var(--vm-amber-soft); color: var(--vm-amber-ink); font-size: 11px; }
.jt-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.jt-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; }
.jt-in {
  width: 100%; min-height: 34px; padding: 7px 9px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background-color: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px; resize: vertical;
}
.jt-in::placeholder { color: var(--vm-ink-faint); }
.jt-mono { font-family: var(--vm-font-mono, ui-monospace, monospace); font-size: 12px; }
.jt-switch { display: inline-flex; align-items: center; gap: 8px; min-height: 32px; font-size: 13px; color: var(--vm-ink); cursor: pointer; }
.jt-switch input { width: 16px; height: 16px; accent-color: var(--vm-primary); }
.jt-help { margin: 0; font-size: 12px; line-height: 1.5; color: var(--vm-ink-faint); overflow-wrap: anywhere; }
.jt-help code { font-family: var(--vm-font-mono, ui-monospace, monospace); color: var(--vm-ink-soft); }
.jt-help.is-err { color: var(--vm-red-ink); }
.jt-seg { display: inline-flex; justify-self: start; border: 1px solid var(--vm-line-2); border-radius: 6px; overflow: hidden; }
.jt-seg-btn { min-height: 32px; padding: 0 12px; border: 0; background: var(--vm-surface); color: var(--vm-ink-soft); font: inherit; font-size: 12.5px; cursor: pointer; transition: background-color .15s, color .15s; }
.jt-seg-btn + .jt-seg-btn { border-left: 1px solid var(--vm-line-2); }
.jt-seg-btn[aria-checked="true"] { background: var(--vm-primary-soft); color: var(--vm-ink); font-weight: 600; }
.jt-steps { display: grid; gap: 6px; margin: 0; padding-left: 20px; font-size: 12.5px; line-height: 1.5; color: var(--vm-ink-soft); }
.jt-reg { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
.jt-badge { display: inline-flex; align-items: center; gap: 5px; padding: 2px 8px; border-radius: 999px; font-size: 12px; font-weight: 600; background: var(--vm-surface); border: 1px solid var(--vm-line-2); color: var(--vm-ink-soft); }
.jt-badge :deep(svg) { width: 13px; height: 13px; }
.jt-badge.is-ok { color: var(--vm-green-ink); border-color: currentColor; }
.jt-badge.is-warn { color: var(--vm-amber-ink); border-color: currentColor; }
.jt-badge.is-bad { color: var(--vm-red-ink); border-color: currentColor; }
.jt-when { font-size: 12px; color: var(--vm-ink-soft); font-variant-numeric: tabular-nums; }
.jt-btn {
  display: inline-flex; align-items: center; gap: 6px; min-height: 30px; margin-left: auto; padding: 0 10px;
  border: 1px solid var(--vm-line-2); border-radius: 6px; background: var(--vm-surface); color: var(--vm-ink);
  font: inherit; font-size: 12.5px; cursor: pointer; transition: background-color .15s;
}
.jt-btn:hover:not(:disabled) { background: var(--vm-surface-soft); }
.jt-btn:disabled { opacity: .6; cursor: default; }
.jt-btn :deep(svg) { width: 14px; height: 14px; }
.jt-link { padding: 0; border: 0; background: none; color: var(--vm-link); font: inherit; text-decoration: underline; cursor: pointer; }
.jt-in:focus-visible, .jt-switch input:focus-visible, .jt-ev input:focus-visible, .jt-btn:focus-visible, .jt-link:focus-visible, .jt-seg-btn:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
@media (pointer: coarse) { .jt-in, .jt-switch, .jt-btn, .jt-seg-btn, .jt-ev, .jt-sum { min-height: 44px; } }
@media (prefers-reduced-motion: reduce) { .jt-btn, .jt-seg-btn { transition: none; } }
</style>
