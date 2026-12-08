<!--
  An event workflow's Alert people step (ADM-1448, CAMERA_WORKFLOWS_ON_THE_CANVAS_PLAN.md §10.4): tells workspace members
  in the bell and by e-mail, through the camera alerts (each person's quiet hours and e-mail switch apply; a critical
  alert e-mails even in quiet hours). Data, exactly:
    { who: 'managers' | 'everyone' | 'me' | 'members', members: '5, 9' (with 'members'), critical: bool, message }
  Named members are picked from the people of the workflow's workspace (Training Data's members list); the server
  checks each id again when the workflow is saved and when it runs.
-->
<template>
  <div class="alr">
    <fieldset class="alr-who">
      <legend class="alr-label">Who</legend>
      <label v-for="g in choices" :key="g.value" class="alr-radio">
        <input type="radio" :name="`${uid}-who`" :value="g.value" :checked="choice === g.value" :disabled="ro" @change="pick(g.value)">
        <span>{{ g.label }}</span>
      </label>
    </fieldset>

    <fieldset v-if="choice === 'members'" class="alr-people" :aria-describedby="`${uid}-people-help`">
      <legend class="alr-label">People</legend>
      <p :id="`${uid}-people-help`" class="alr-help">{{ members.length ? `${members.length} ${members.length === 1 ? 'person' : 'people'} ticked.` : 'Tick at least one person.' }}</p>
      <p v-if="foreign" class="alr-msg" role="status">{{ OTHER_WORKSPACE_TEXT }}</p>
      <p v-else-if="people.loading" class="alr-help" role="status">Loading the workspace's people…</p>
      <p v-else-if="people.error" class="alr-msg alr-msg--err" role="alert">
        {{ people.error }} <button type="button" class="alr-link" @click="loadPeople({ force: true })">Try again</button>
      </p>
      <ul v-if="rows.length" class="alr-list">
        <li v-for="r in rows" :key="r.id">
          <label class="alr-row">
            <input type="checkbox" :checked="members.includes(r.id)" :disabled="ro" @change="editor.set('members', toggleMember(data.members, r.id, $event.target.checked))">
            <span class="alr-name">{{ r.name }}<template v-if="r.you"> (you)</template></span>
            <span v-if="r.email && r.email !== r.name" class="alr-email" translate="no">{{ r.email }}</span>
            <span v-if="r.gone" class="alr-gone">No longer in this workspace</span>
          </label>
        </li>
      </ul>
    </fieldset>

    <label class="alr-check">
      <input type="checkbox" :checked="data.critical === true" :disabled="ro" @change="editor.set('critical', $event.target.checked)">
      <span><strong>Critical:</strong> e-mail even in a person's quiet hours.</span>
    </label>

    <FieldShell :id="`${uid}-msg`" title="Message" help="Optional. Empty sends the event's name, its camera and its snapshot link.">
      <WfVarField
        :id="`${uid}-msg`" label="Message" multiline :rows="3" placeholder="{{trigger.name}} on {{trigger.source.name}}"
        :model-value="data.message ?? ''" :disabled="ro" @update:model-value="(v) => editor.set('message', v)"
      />
    </FieldShell>
  </div>
</template>

<script setup>
import { computed, onMounted, useId, watch } from 'vue'
import WfVarField from '../WfVarField.vue'
import FieldShell from './FieldShell.vue'
import { useNodeEditor } from './nodeEditor'
import { ALERT_GROUPS, alertChoice, alertMembers, toggleMember } from './cameraSteps'
import { OTHER_WORKSPACE_TEXT, loadPeople, otherWorkspace, peopleState } from './cameraLists'
import { isPublicId } from '@/utils/publicId'


const editor = useNodeEditor()
const uid = `alr-${useId()}`
const ro = computed(() => editor.readOnly.value)
const data = computed(() => editor.data.value)
const choices = [...ALERT_GROUPS, { value: 'members', label: 'People I pick' }]
const choice = computed(() => alertChoice(data.value.who))
const members = computed(() => alertMembers(data.value.members))
const foreign = computed(() => otherWorkspace(editor.doc.meta))
const people = computed(() => peopleState())
const rows = computed(() => {
  const list = (foreign.value ? [] : people.value.items || []).filter((p) => p && isPublicId(p.id))
    .map((p) => ({ id: String(p.id).toLowerCase(), name: String(p.name || p.email || 'Unnamed person'), email: p.email || '', you: !!p.you, gone: false }))
  for (const id of members.value) if (!list.some((r) => r.id === id)) list.push({ id, name: 'Unknown person', email: '', you: false, gone: true })
  return list
})

function pick(value) { editor.set('who', value) }
function loadIfPicking() { if (choice.value === 'members' && !foreign.value) loadPeople() }
onMounted(loadIfPicking)
watch(choice, loadIfPicking)
</script>

<style scoped>
.alr { display: grid; gap: 14px; min-width: 0; }
.alr-who, .alr-people { display: grid; gap: 6px; min-width: 0; margin: 0; padding: 0; border: 0; }
.alr-label { padding: 0; font-size: 12px; font-weight: 600; color: var(--vm-ink-soft); }
.alr-radio, .alr-check { display: flex; align-items: flex-start; gap: 8px; font-size: 13px; line-height: 1.45; color: var(--vm-ink); cursor: pointer; }
.alr-radio input, .alr-check input, .alr-row input { width: 16px; height: 16px; margin-top: 2px; flex-shrink: 0; accent-color: var(--vm-primary); }
.alr-radio input:focus-visible, .alr-check input:focus-visible, .alr-row input:focus-visible, .alr-link:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.alr-list { display: grid; margin: 0; padding: 0; list-style: none; border: 1px solid var(--vm-line-2); border-radius: 6px; }
.alr-list li + li { border-top: 1px solid var(--vm-line); }
.alr-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-height: 36px; padding: 4px 9px; font-size: 13px; color: var(--vm-ink); cursor: pointer; }
.alr-email { font-size: 12px; color: var(--vm-ink-faint); }
.alr-gone { font-size: 12px; color: var(--vm-amber-ink); }
.alr-help, .alr-msg { margin: 0; font-size: 12px; line-height: 1.5; color: var(--vm-ink-faint); }
.alr-msg { color: var(--vm-ink-soft); }
.alr-msg--err { color: var(--vm-red-ink); }
.alr-link { padding: 0; border: 0; background: none; color: var(--vm-link); font: inherit; text-decoration: underline; cursor: pointer; }
@media (pointer: coarse) { .alr-row { min-height: 44px; } }
</style>
