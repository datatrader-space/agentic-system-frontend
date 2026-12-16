<!--
  The step window's tab bodies (ADM-1333; ADM-1413 plan §4.2 and §4.3): every step type's settings. `tab` picks what
  is drawn: 'settings' (the type's own fields: SchemaForm for the schema-driven types, a settings component for the
  rest, the inbound address of a trigger, then the advanced settings and notes), 'agent' (a Run agent step's agent and
  the workflows it may use) or 'model' (a Model call's model).
  Everything edits through the node editor, into the window's draft (Save writes it as one history entry).

  "Show advanced settings" (the editor's `advanced`, the window's footer switch) shows the run settings (retries,
  timeout, on error) and Turn off. A viewer or runner (ADM-1339) sees every setting in a disabled fieldset: shown,
  never changed. The approval decision sits OUTSIDE it, because an approver may be a viewer.
-->
<template>
  <div class="ns">
    <ApprovalDecision v-if="tab === 'settings' && type === 'logic.approval'" />
    <p v-if="editor.readOnly.value" class="ns-note ns-readonly"><Icon icon="lucide:eye" aria-hidden="true" />Your role on this workflow lets you see this step, not change it.</p>
    <fieldset class="ns-set" :disabled="editor.readOnly.value">
      <AgentRunSettings v-if="tab === 'agent'" section="agent" />

      <FieldShell v-else-if="tab === 'model'" :id="`${uid}-model`" title="Model" group :errors="errorsAt('data.model_id')">
        <LlmModelField />
      </FieldShell>

      <template v-else>
        <!-- triggers -->
        <template v-if="type === 'trigger.manual'">
          <div class="ns-field">
            <label class="ns-label" :for="`${uid}-desc`">Description</label>
            <textarea
              :id="`${uid}-desc`" class="ns-in" rows="3" :value="data.description ?? ''" placeholder="When should this workflow be started?"
              @input="editor.set('description', $event.target.value)"
            />
          </div>
          <SchemaForm :fields="fields" />
        </template>

        <ScheduleSettings v-else-if="type === 'trigger.schedule'" />
        <!-- ADM-1448 Phase 4: Each camera frame, its typed Inputs (the run panel's Parameters) -->
        <FrameTriggerSettings v-else-if="type === 'trigger.frame'" />

        <template v-else-if="type === 'trigger.webhook'">
          <p class="ns-note">Starts the workflow when a signed HTTP POST request arrives at this address.</p>
          <!-- ADM-1520: signed by AADML or by Sentry (its integration's Client Secret) -->
          <WebhookSigningSettings />
          <InboundUrl :path="triggerPath('webhook', 'webhook_path')" label="Endpoint address" method="POST" v-bind="addressNote" />
          <TriggerSecretField v-if="data.signing !== 'sentry'" :path="triggerPath('webhook', 'webhook_path')" />
          <FieldShell :id="`${uid}-respond`" title="Respond" :help="respondHelp" :errors="errorsAt('data.respond')">
            <select :id="`${uid}-respond`" class="ns-in" :value="data.respond || 'immediately'" :aria-describedby="`${uid}-respond-help`" @change="editor.set('respond', $event.target.value)">
              <option value="immediately">At once (202, the run goes on)</option>
              <option value="webhook_response">From a Webhook response step</option>
            </select>
          </FieldShell>
        </template>

        <template v-else-if="type === 'trigger.channel'">
          <SchemaForm :fields="fields" />
          <ChannelSecretField v-if="signs || data.secret_var" />
          <InboundUrl :path="triggerPath('channel', 'channel_path')" label="Inbound address" method="POST" v-bind="addressNote" />
          <p class="ns-help">Your channel adapter posts each message to this address.</p>
        </template>

        <ConnectorTriggerSettings v-else-if="type === 'trigger.connector'" />

        <!-- steps with their own settings component -->
        <!-- ADM-1471: a built-in agent step (Coding, Video, Training Data agent) has its own panel -->
        <AgentPresetSettings v-else-if="type === 'agent.run' && data.preset" />
        <AgentRunSettings v-else-if="type === 'agent.run'" section="settings" />
        <ToolParamsSettings v-else-if="type === 'action.tool'" />
        <McpToolSettings v-else-if="type === 'action.mcp_tool'" />
        <RouterSettings v-else-if="type === 'logic.router'" />
        <IteratorSettings v-else-if="type === 'logic.iterator'" />
        <AggregatorSettings v-else-if="type === 'logic.array_aggregator' || type === 'logic.text_aggregator'" />
        <SetVariableSettings v-else-if="type === 'data.set_variable'" />
        <WebhookResponseSettings v-else-if="type === 'action.webhook_response'" />
        <ConditionSettings v-else-if="type === 'logic.condition'" />
        <ForeachSettings v-else-if="type === 'logic.foreach'" />
        <!-- Data (ADM-1363): the column pickers, the Exists outputs, the connection's access and the query's parameters -->
        <DataTableSettings v-else-if="type === 'data.table'" />
        <DatabaseStepSettings v-else-if="DATABASE_STEPS.includes(type)" />
        <!-- A camera's program (ADM-1448): shapes drawn on a frame, a Router-style condition, a weekly window, and the
             event workflow's Alert people and Camera device -->
        <ShapeStepSettings v-else-if="type === 'vision.zone' || type === 'vision.time_in_zone'" shape-key="zone" />
        <ShapeStepSettings v-else-if="type === 'vision.line_counter'" shape-key="line" />
        <ShapeStepSettings v-else-if="type === 'vision.motion'" shape-key="zone" optional />
        <!-- ADM-1448 Phase 2: Object removed watches its zone; Left behind the whole frame or a zone; Sounds heard ticks
             its sounds from the server's list -->
        <ShapeStepSettings v-else-if="type === 'vision.object_removed'" shape-key="zone" />
        <!-- ADM-1492: Feeding and pellets draws the floor zone uneaten pellets reach; Where people look a zone they face. -->
        <ShapeStepSettings v-else-if="type === 'vision.feeding'" shape-key="zone" anchor="center" />
        <ShapeStepSettings
          v-else-if="type === 'vision.gaze'" shape-key="zone" optional anchor="center"
          on-text="The people facing this zone are listed in looking."
        />
        <ShapeStepSettings
          v-else-if="type === 'vision.left_behind'" shape-key="zone" optional anchor="center"
          on-text="Only objects left inside this zone count."
        />
        <!-- ADM-1490 (owner 2026-12-16): Speed and direction's four-point road area, for km/h right near and far. -->
        <ShapeStepSettings
          v-else-if="type === 'vision.speed'" shape-key="road" optional
          on-text="Speeds are metres on the road a second, measured inside this area. Give its real width and length below."
        />
        <SoundsSettings v-else-if="type === 'vision.sounds'" />
        <StaysSettings v-else-if="type === 'logic.stays'" />
        <ScheduleWindowSettings v-else-if="type === 'logic.schedule_window'" />
        <AlertSettings v-else-if="type === 'action.alert'" />
        <CameraDeviceSettings v-else-if="type === 'action.camera_device'" />
        <!-- ADM-1448 Phase 3: Custom code (frame), its examples and what the code sees -->
        <FrameCodeSettings v-else-if="type === 'action.frame_code'" />
        <!-- ADM-1520: Claim once, its key and its two outputs -->
        <ClaimSettings v-else-if="type === CLAIM_TYPE" />
        <!-- ADM-1548: Fail if, its condition (a Router route's filters) and its message -->
        <FailIfSettings v-else-if="type === 'logic.fail_if'" />

        <!-- ADM-1470: "Input from earlier steps" under the prompt, the same control as the Run agent step's -->
        <template v-else-if="type === 'llm.call'">
          <SchemaForm :fields="withStepInputField(fields)" :exclude="['model_id', 'output_mode', 'output_schema_json']">
            <template #field-input="{ id }"><StepInputField bare :id="id" /></template>
          </SchemaForm>
          <!-- ADM-1471: Text or Structured (the AI Agent's field editor); an older JSON output keeps its box -->
          <ModelCallOutput />
        </template>
        <!-- ADM-1471: an AI Agent's Model, Memory or Tool node -->
        <AiAttachedSettings v-else-if="isAttachedType(type)" />

        <template v-else-if="fields">
          <SchemaForm :fields="fields" :derive="derive" />
          <ApproversField v-if="type === 'logic.approval'" />
        </template>

        <p v-else class="ns-note" role="alert">This step type ({{ type }}) has no settings the builder knows. It is saved as it is.</p>

        <p v-if="def?.hint" class="ns-help">{{ def.hint }}</p>

        <section v-if="editor.advanced.value && (hasReliability(type) || canOff || canRetry)" class="ns-adv" aria-label="Advanced settings">
          <ReliabilitySettings v-if="hasReliability(type)" />
          <!-- ADM-1520: a bounded loop back to an earlier step -->
          <RetryEdgeSettings v-if="canRetry" />
          <label v-if="canOff" class="ns-switch">
            <input type="checkbox" role="switch" :checked="off" @change="editor.set('disabled', $event.target.checked ? true : undefined)">
            <span><strong>Turn this step off.</strong> {{ offText }}</span>
          </label>
        </section>

        <div class="ns-field ns-notes">
          <label class="ns-label" :for="`${uid}-notes`">Notes</label>
          <textarea
            :id="`${uid}-notes`" class="ns-in" rows="2" :value="data.notes ?? ''" placeholder="Optional note shown on the step"
            @input="editor.set('notes', $event.target.value)"
          />
        </div>
      </template>
    </fieldset>
  </div>
</template>

<script setup>
import { computed, useId } from 'vue'
import { Icon } from '@iconify/vue'
import { WF_NODE_DEFS } from '@/config/wfNodeDefinitions'
import SchemaForm from '../SchemaForm.vue'
import AgentRunSettings from './AgentRunSettings.vue'
import AgentPresetSettings from './AgentPresetSettings.vue'
import McpToolSettings from './McpToolSettings.vue'
import ConditionSettings from './ConditionSettings.vue'
import ScheduleSettings from './ScheduleSettings.vue'
import ForeachSettings from './ForeachSettings.vue'
import DataTableSettings from './DataTableSettings.vue'
import DatabaseStepSettings from './DatabaseStepSettings.vue'
import LlmModelField from './LlmModelField.vue'
import ToolParamsSettings from './ToolParamsSettings.vue'
import RouterSettings from './RouterSettings.vue'
import IteratorSettings from './IteratorSettings.vue'
import AggregatorSettings from './AggregatorSettings.vue'
import SetVariableSettings from './SetVariableSettings.vue'
import WebhookResponseSettings from './WebhookResponseSettings.vue'
import FieldShell from './FieldShell.vue'
import ConnectorTriggerSettings from './ConnectorTriggerSettings.vue'
import ReliabilitySettings from './ReliabilitySettings.vue'
import ChannelSecretField from './ChannelSecretField.vue'
import ApprovalDecision from './ApprovalDecision.vue'
import ApproversField from './ApproversField.vue'
import InboundUrl from './InboundUrl.vue'
import TriggerSecretField from './TriggerSecretField.vue'
import ShapeStepSettings from './ShapeStepSettings.vue'
import StaysSettings from './StaysSettings.vue'
import ScheduleWindowSettings from './ScheduleWindowSettings.vue'
import AlertSettings from './AlertSettings.vue'
import CameraDeviceSettings from './CameraDeviceSettings.vue'
import SoundsSettings from './SoundsSettings.vue'
import FrameCodeSettings from './FrameCodeSettings.vue'
import FrameTriggerSettings from './FrameTriggerSettings.vue'
import StepInputField from './StepInputField.vue'
import { withStepInputField } from './stepInput'
import ModelCallOutput from './ModelCallOutput.vue'
import AiAttachedSettings from './AiAttachedSettings.vue'
import ClaimSettings from './ClaimSettings.vue'
import FailIfSettings from './FailIfSettings.vue'
import WebhookSigningSettings from './WebhookSigningSettings.vue'
import RetryEdgeSettings from './RetryEdgeSettings.vue'
import { CLAIM_TYPE } from '../automius'
import { isAttachedType } from '../aiAttach'
import { useNodeEditor } from './nodeEditor'
import { OFF_EXPLAINED, canTurnOff, hasReliability, nodeIsOff } from '../wfNodeData'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

defineProps({ tab: { type: String, default: 'settings', validator: (v) => ['settings', 'agent', 'model'].includes(v) } })

// The platforms that sign their deliveries (backend triggers.py CHANNEL_SIGNING_SCHEMES).
const SIGNING_PLATFORMS = ['slack', 'telegram']
// The steps on an external database (DatabaseStepSettings): their tables and columns come from the connection.
const DATABASE_STEPS = ['data.sql', 'data.mongo', 'data.redis', 'trigger.database']

const editor = useNodeEditor()
const uid = `ns-${useId()}`
const data = computed(() => editor.data.value)
const type = computed(() => editor.type.value)
const def = computed(() => editor.def.value)
// Every declared field, custom types included (their own components above read only what they need).
const fields = computed(() => WF_NODE_DEFS[type.value]?.fields || null)
const signs = computed(() => SIGNING_PLATFORMS.includes(String(data.value.platform || '').toLowerCase()))
const errorsAt = (path) => (editor.issuesAt?.(path) || []).map((i) => i.message)
const off = computed(() => nodeIsOff(data.value))
const canOff = computed(() => canTurnOff(type.value))
// A retry goes back from a step of the flow (ADM-1520): never from a trigger or an AI Agent's attached node.
const canRetry = computed(() => !!type.value && !String(type.value).startsWith('trigger.') && !isAttachedType(type.value))
const offText = computed(() => OFF_EXPLAINED[type.value] || OFF_EXPLAINED.default)
const respondHelp = computed(() => (data.value.respond === 'webhook_response'
  ? 'The caller waits up to 30 seconds for a Webhook response step; then it gets 202 with the run id.'
  : 'The caller gets 202 at once, and the run goes on.'))

// The server sends trigger addresses only to the owner and editors (a request to one starts a run as the owner).
const addressNote = computed(() => (editor.readOnly.value ? { emptyText: 'Only the owner and editors of this workflow see this address.' } : {}))

function triggerPath(kind, key) {
  const id = editor.node.value?.id
  const t = (editor.doc.meta.triggers || []).find((x) => x.node_id === id && x.kind === kind)
  return t?.[key] || ''
}

// Companion keys written with a change, in the same history entry.
function derive(key, value) {
  if (key === 'graph_id') {
    const g = editor.lists.value.graphs.find((x) => String(x[0]) === String(value))
    return { graph_name: g ? g[1] : '' }
  }
  return null
}
</script>

<style scoped>
.ns, .ns-set { display: grid; gap: 16px; }
.ns-set { min-width: 0; margin: 0; padding: 0; border: 0; }
.ns-readonly { display: flex; gap: 6px; align-items: center; padding: 7px 9px; border-radius: 6px; background: var(--vm-surface-soft); }
.ns-readonly :deep(svg) { width: 14px; height: 14px; flex-shrink: 0; }
.ns-field { display: grid; gap: 5px; min-width: 0; }
.ns-label { font-size: 12px; font-weight: 600; color: var(--vm-ink-soft); }
.ns-in {
  width: 100%; min-height: 34px; padding: 7px 9px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background-color: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px; resize: vertical;
}
.ns-in::placeholder { color: var(--vm-ink-faint); }
.ns-in:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.ns-help, .ns-note { margin: 0; font-size: 12px; line-height: 1.5; color: var(--vm-ink-faint); }
.ns-note { color: var(--vm-ink-soft); }
.ns-help code { font-family: var(--vm-font-mono, ui-monospace, monospace); color: var(--vm-ink-soft); overflow-wrap: anywhere; }
.ns-adv { display: grid; gap: 12px; padding-top: 12px; border-top: 1px solid var(--vm-line); }
.ns-switch { display: flex; align-items: flex-start; gap: 8px; font-size: 13px; line-height: 1.45; color: var(--vm-ink-soft); cursor: pointer; }
.ns-switch input { width: 16px; height: 16px; margin-top: 2px; accent-color: var(--vm-primary); }
.ns-notes { border-top: 1px solid var(--vm-line); padding-top: 12px; }
@media (pointer: coarse) { .ns-in { min-height: 44px; } }
</style>
