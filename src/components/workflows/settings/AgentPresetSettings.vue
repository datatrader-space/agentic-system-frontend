<!--
  A built-in agent step's settings (ADM-1471 part B, agentPresets.js): the Coding agent, the Video agent or the Training
  Data agent. Each is an Agent step whose built-in agent is fixed (no Agent tab, no agent to pick). The panel shows who
  runs it, the step's own fields (PresetCodingSettings, PresetVideoSettings, PresetTrainingSettings), the task and the
  input from earlier steps, and what the step hands to the next steps. Everything edits through the node editor.
-->
<template>
  <div class="aps">
    <p class="aps-who">
      <Icon :icon="icon" aria-hidden="true" />
      <span>Runs the built-in <strong>{{ preset.agent }}</strong> agent, as the person who runs the workflow. A step like this always uses that agent.</span>
    </p>

    <PresetCodingSettings v-if="preset.id === 'coding'" />
    <PresetTrainingSettings v-else-if="preset.id === 'training_data'" />

    <FieldShell :id="`${uid}-task`" title="Task" required :help="TASK_HELP[preset.id]" :errors="errorsAt('data.prompt')">
      <WfVarField
        :id="`${uid}-task`" label="Task" multiline :rows="5" :placeholder="TASK_PLACEHOLDER[preset.id]"
        v-bind="editor.bindText('prompt')"
      />
    </FieldShell>
    <StepInputField />

    <PresetVideoSettings v-if="preset.id === 'video'" />

    <section class="aps-outs" :aria-labelledby="`${uid}-outs`">
      <h3 :id="`${uid}-outs`" class="aps-label">Hands to the next steps</h3>
      <ul class="aps-list">
        <li v-for="o in outputs" :key="o.name">
          <code translate="no">{{ o.name }}</code><span>{{ o.text }}</span>
        </li>
      </ul>
    </section>
  </div>
</template>

<script setup>
import { computed, useId } from 'vue'
import { Icon } from '@iconify/vue'
import WfVarField from '../WfVarField.vue'
import FieldShell from './FieldShell.vue'
import StepInputField from './StepInputField.vue'
import PresetCodingSettings from './PresetCodingSettings.vue'
import PresetVideoSettings from './PresetVideoSettings.vue'
import PresetTrainingSettings from './PresetTrainingSettings.vue'
import { useNodeEditor } from './nodeEditor'
import { PRESET_ICONS, presetOf } from '../agentPresets'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const TASK_PLACEHOLDER = {
  coding: 'What should change? For example: fix the login bug in {{trigger.issue}} and add a test for it.',
  video: 'What should the video show? For example: a slow camera move around {{nodes.product.output.name}} on a white table.',
  training_data: 'What should it do? For example: label the photos that came in today, then freeze a train and validation version.',
}
const TASK_HELP = {
  coding: 'The agent changes the project with its code tools. Type {{ to insert a value from an earlier step.',
  video: 'The agent writes the prompt from this and makes the video with the settings below.',
  training_data: 'The agent works in the project with your own role in it. Type {{ to insert a value from an earlier step.',
}

const editor = useNodeEditor()
const uid = `aps-${useId()}`
const preset = computed(() => presetOf('agent.run', editor.data.value) || { id: '', agent: 'built-in', outputs: {} })
const icon = computed(() => PRESET_ICONS[preset.value.id] || 'lucide:bot')
const outputs = computed(() => Object.entries(preset.value.outputs || {}).map(([name, o]) => ({ name, text: o?.description || '' })))
const errorsAt = (path) => (editor.issuesAt?.(path) || []).map((i) => i.message)
</script>

<style scoped>
.aps { display: grid; gap: 14px; }
.aps-who {
  display: flex; gap: 8px; align-items: flex-start; margin: 0; padding: 8px 10px; border-radius: 8px;
  background: var(--vm-primary-soft); color: var(--vm-ink); font-size: 13px; line-height: 1.45;
}
.aps-who :deep(svg) { flex: none; width: 16px; height: 16px; margin-top: 2px; color: var(--vm-primary); }
.aps-label { margin: 0 0 6px; font-size: 12px; font-weight: 600; color: var(--vm-ink-soft); }
.aps-outs { padding: 10px; border: 1px solid var(--vm-line); border-radius: 8px; }
.aps-list { display: grid; gap: 4px; margin: 0; padding: 0; list-style: none; font-size: 12px; color: var(--vm-ink-soft); }
.aps-list li { display: flex; gap: 8px; align-items: baseline; }
.aps-list code { flex: none; font-family: var(--vm-font-mono, ui-monospace, monospace); color: var(--vm-ink); }
</style>
