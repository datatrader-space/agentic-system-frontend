<!--
  An Iterator step's settings (ADM-1413 plan §5.2, data §9.1: { array: "" }). The array is a mapped value that
  resolves to a list; each item then runs the steps after the Iterator, up to the first aggregator whose Source is it.
  Inside that scope a step reads {{item}}, and {{nodes.<id>.output.value}}, .index (from 1) and .total.
-->
<template>
  <div class="it">
    <FieldShell :id="`${uid}-array`" title="Array" required :errors="errors"
      help="A list from an earlier step, as {{nodes.<id>.output.rows}}. Each item runs the steps after this one.">
      <WfVarField
        :id="`${uid}-array`" label="Array" mono placeholder="{{nodes.<id>.output.items}}" :disabled="editor.readOnly.value"
        :describedby="`${uid}-array-help`" v-bind="editor.bindText('array')"
      />
    </FieldShell>
    <p class="it-help">
      Later steps read the item as <code translate="no">{{ ITEM }}</code>, and <code translate="no">{{ selfValue }}</code>.
      Add an Array or Text aggregator with this step as its Source to collect the results; without one, every step after
      this runs once per item.
    </p>
  </div>
</template>

<script setup>
import { computed, useId } from 'vue'
import WfVarField from '../WfVarField.vue'
import FieldShell from './FieldShell.vue'
import { useNodeEditor } from './nodeEditor'

const editor = useNodeEditor()
const uid = `it-${useId()}`
const ITEM = '{{item}}'
const errors = computed(() => (editor.issuesAt?.('data.array') || []).map((i) => i.message))
const selfValue = computed(() => `{{nodes.${editor.node.value?.id}.output.value}}`)
</script>

<style scoped>
.it { display: grid; gap: 12px; }
.it-help { margin: 0; font-size: 12px; line-height: 1.5; color: var(--vm-ink-faint); }
.it-help code { font-family: var(--vm-font-mono, ui-monospace, monospace); color: var(--vm-ink-soft); overflow-wrap: anywhere; }
</style>
