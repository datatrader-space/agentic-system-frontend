<!--
  A camera workflow's Schedule window step (ADM-1448, CAMERA_WORKFLOWS_ON_THE_CANVAS_PLAN.md §10.3): the run goes on
  through the inside output only on these days and between these times, in this timezone; else through outside.
  Data, exactly: { days: [0..6] (Monday 0), start: "HH:MM", end: "HH:MM", tz }. An end before the start runs over
  midnight (22:00 to 06:00 is the night).
-->
<template>
  <div class="swn">
    <fieldset class="swn-days" :aria-describedby="`${uid}-days-help`">
      <legend class="swn-label">Days</legend>
      <div class="swn-day-row">
        <button
          v-for="d in WINDOW_DAYS" :key="d.value" type="button" class="swn-day" :class="{ on: days.includes(d.value) }"
          :aria-pressed="days.includes(d.value) ? 'true' : 'false'" :aria-label="d.long" :disabled="ro"
          @click="editor.set('days', toggleWindowDay(days, d.value))"
        >{{ d.short }}</button>
      </div>
      <p :id="`${uid}-days-help`" class="swn-help">{{ days.length ? `${days.length} day${days.length === 1 ? '' : 's'} chosen.` : 'No day chosen.' }}</p>
    </fieldset>

    <div class="swn-times">
      <div class="swn-field">
        <label class="swn-label" :for="`${uid}-start`">From</label>
        <input :id="`${uid}-start`" class="swn-in" type="time" step="60" :value="data.start || ''" :disabled="ro" @change="editor.set('start', $event.target.value)">
      </div>
      <div class="swn-field">
        <label class="swn-label" :for="`${uid}-end`">To</label>
        <input :id="`${uid}-end`" class="swn-in" type="time" step="60" :value="data.end || ''" :disabled="ro" @change="editor.set('end', $event.target.value)">
      </div>
    </div>

    <div class="swn-field">
      <label class="swn-label" :for="`${uid}-tz`">Timezone</label>
      <select :id="`${uid}-tz`" class="swn-in" :value="zone" :disabled="ro" @change="editor.set('tz', $event.target.value)">
        <option v-for="z in zones" :key="z" :value="z">{{ z }}</option>
      </select>
    </div>

    <p v-if="problem" class="swn-msg" role="alert">{{ problem }}</p>
    <p v-else class="swn-help">{{ overMidnight(data) ? 'It runs over midnight: from the start to the end of the next day.' : 'Inside these hours the run goes on through inside; at other times, through outside.' }}</p>
  </div>
</template>

<script setup>
import { computed, useId } from 'vue'
import { browserTimeZone } from '@/utils/timeZone'
import { timeZones } from '../wfSchedule'
import { useNodeEditor } from './nodeEditor'
import { WINDOW_DAYS, overMidnight, toggleWindowDay, windowDays, windowProblem } from './cameraSteps'

const editor = useNodeEditor()
const uid = `swn-${useId()}`
const ro = computed(() => editor.readOnly.value)
const data = computed(() => editor.data.value)
const days = computed(() => windowDays(data.value.days))
const zone = computed(() => data.value.tz || browserTimeZone())
const zones = computed(() => timeZones(zone.value))
const problem = computed(() => windowProblem(data.value))
</script>

<style scoped>
.swn { display: grid; gap: 14px; min-width: 0; }
.swn-days { margin: 0; padding: 0; border: 0; display: grid; gap: 6px; }
.swn-day-row { display: flex; flex-wrap: wrap; gap: 4px; }
.swn-day {
  min-width: 44px; min-height: 34px; padding: 4px 8px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background: var(--vm-surface); color: var(--vm-ink-soft); font: inherit; font-size: 12.5px; cursor: pointer;
}
.swn-day.on { border-color: var(--vm-primary); background: var(--vm-primary-soft); color: var(--vm-ink); font-weight: 600; }
.swn-day:focus-visible, .swn-in:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.swn-day:disabled { opacity: .5; cursor: not-allowed; }
.swn-times { display: flex; flex-wrap: wrap; gap: 10px; }
.swn-field { display: grid; gap: 5px; min-width: 120px; }
.swn-label { padding: 0; font-size: 12px; font-weight: 600; color: var(--vm-ink-soft); }
.swn-in {
  width: 100%; min-height: 34px; padding: 7px 9px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background-color: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px;
}
.swn-help, .swn-msg { margin: 0; font-size: 12px; line-height: 1.5; color: var(--vm-ink-faint); }
.swn-msg { color: var(--vm-red-ink); }
@media (pointer: coarse) { .swn-day, .swn-in { min-height: 44px; } }
</style>
