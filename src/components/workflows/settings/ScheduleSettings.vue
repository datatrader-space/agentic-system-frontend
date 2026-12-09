<!--
  The schedule step's settings (ADM-1354; run types ADM-1413 plan §10.1): how often, at what time, in which timezone,
  when it starts and ends, the time windows it may run in, and the next three runs.

  Data (the engine reads exactly this): `mode` minutes | hours | daily | weekdays | weekly | monthly | days | once |
  dates | cron; `at` "HH:mm"; `date` "YYYY-MM-DD" (Once, with `at`); `days_of_month` [1..31]; `dates`
  ["YYYY-MM-DD HH:mm"]; `windows`
  [{ from: "HH:mm", to: "HH:mm", days: [0..6], months: [1..12] }]; `start` / `end` "YYYY-MM-DD HH:mm"; all in
  `timezone`. "On demand" is no schedule: the window says to use a Manual trigger instead.

  It replaces a bare cron box read in UTC. The person picks a mode (every few minutes / hours, every day, every week,
  every few days, or a cron of their own); each mode shows only its own fields. The rule, the problems and the next
  runs come from the server (POST /api/workflow-graphs/schedule-preview/, agent/services/cron.py), the same code the
  scheduler fires with, so the times shown are the times it runs. Changes go into the step window's draft.
-->
<template>
  <div class="sc">
    <fieldset class="sc-group">
      <legend class="sc-label">How often</legend>
      <div class="sc-modes">
        <label v-for="m in SCHEDULE_MODES" :key="m.value" class="sc-mode" :class="{ on: !onDemand && mode === m.value }">
          <input type="radio" class="sc-radio" :name="`${uid}-mode`" :value="m.value" :checked="!onDemand && mode === m.value" @change="pickMode(m.value)">
          <span>{{ m.label }}</span>
        </label>
        <label class="sc-mode" :class="{ on: onDemand }">
          <input type="radio" class="sc-radio" :name="`${uid}-mode`" value="on_demand" :checked="onDemand" @change="onDemand = true">
          <span>On demand</span>
        </label>
      </div>
    </fieldset>
    <p v-if="onDemand" class="sc-note" role="note">
      On demand means no schedule: the workflow runs only when someone starts it. Delete this trigger and add a Manual
      trigger instead. Until then, this step keeps its schedule ({{ chip || 'not set' }}).
    </p>

    <!-- every few minutes / hours -->
    <div v-if="mode === 'minutes' || mode === 'hours'" class="sc-row">
      <div class="sc-field">
        <label class="sc-label" :for="`${uid}-every`">Every</label>
        <div class="sc-inline">
          <select :id="`${uid}-every`" class="sc-in sc-narrow" :value="String(data.every ?? '')" :aria-describedby="errId('data.every')"
                  @change="editor.set('every', Number($event.target.value), 'Every')">
            <option v-for="n in everyChoices(mode)" :key="n" :value="String(n)">{{ n }}</option>
          </select>
          <span>{{ mode === 'minutes' ? 'minutes' : 'hours' }}</span>
        </div>
        <FieldProblems :id="errId('data.every')" :list="problemsAt('data.every')" />
      </div>
      <div v-if="mode === 'hours'" class="sc-field">
        <label class="sc-label" :for="`${uid}-minute`">At minute</label>
        <NumberField :id="`${uid}-minute`" label="At minute" :model-value="data.minute ?? 0" :min="0" :max="59" integer
                     :describedby="errId('data.minute')" @update:model-value="(v) => editor.set('minute', v, 'At minute')" />
        <FieldProblems :id="errId('data.minute')" :list="problemsAt('data.minute')" />
      </div>
    </div>

    <!-- every few days -->
    <div v-if="mode === 'days'" class="sc-field">
      <label class="sc-label" :for="`${uid}-days`">Every</label>
      <div class="sc-inline">
        <NumberField :id="`${uid}-days`" label="Every how many days" :model-value="data.every ?? 3" :min="1" :max="365" integer
                     :describedby="errId('data.every')" @update:model-value="(v) => editor.set('every', v, 'Every')" />
        <span>days</span>
      </div>
      <FieldProblems :id="errId('data.every')" :list="problemsAt('data.every')" />
    </div>

    <!-- weekly: which days -->
    <fieldset v-if="mode === 'weekly'" class="sc-group">
      <legend class="sc-label">On</legend>
      <div class="sc-days" :aria-describedby="errId('data.weekdays')">
        <button v-for="w in WEEKDAYS" :key="w.value" type="button" class="sc-day" :class="{ on: weekdays.includes(w.value) }"
                :aria-pressed="weekdays.includes(w.value) ? 'true' : 'false'" :aria-label="w.long" @click="toggleDay(w.value)">
          {{ w.short }}
        </button>
      </div>
      <FieldProblems :id="errId('data.weekdays')" :list="problemsAt('data.weekdays')" />
    </fieldset>

    <!-- monthly: which days of the month -->
    <fieldset v-if="mode === 'monthly'" class="sc-group">
      <legend class="sc-label">On these days of the month</legend>
      <div class="sc-days sc-days--month" :aria-describedby="errId('data.days_of_month')">
        <button v-for="n in 31" :key="n" type="button" class="sc-day" :class="{ on: monthDays.includes(n) }"
                :aria-pressed="monthDays.includes(n) ? 'true' : 'false'" :aria-label="`Day ${n}`" @click="toggleMonthDay(n)">{{ n }}</button>
      </div>
      <p class="sc-help">A month without the day (the 31st in April) skips it.</p>
      <FieldProblems :id="errId('data.days_of_month')" :list="problemsAt('data.days_of_month')" />
    </fieldset>

    <!-- once, or on a list of dates -->
    <div v-if="mode === 'once'" class="sc-field">
      <label class="sc-label" :for="`${uid}-once`">On</label>
      <input :id="`${uid}-once`" class="sc-in sc-mono sc-narrow" type="text" :value="onceValue" placeholder="2026-12-24 09:30" autocomplete="off"
             spellcheck="false" :aria-describedby="`${uid}-dt-help`" :aria-invalid="onceProblem ? 'true' : undefined" @input="setOnce($event.target.value)">
      <p v-if="onceProblem" class="sc-err" role="alert">{{ onceProblem }}</p>
      <FieldProblems :id="errId('data.date')" :list="problemsAt('data.date')" />
    </div>
    <fieldset v-if="mode === 'dates'" class="sc-group">
      <legend class="sc-label">On these dates</legend>
      <div v-for="(d, i) in dates" :key="i" class="sc-line">
        <input class="sc-in sc-mono sc-narrow" type="text" :value="d" placeholder="2026-12-24 09:30" autocomplete="off" spellcheck="false"
               :aria-label="`Date ${i + 1}`" :aria-describedby="`${uid}-dt-help`" :aria-invalid="dateProblem(i) ? 'true' : undefined"
               @input="setDate(i, $event.target.value)">
        <button type="button" class="sc-icon" :aria-label="`Remove date ${i + 1}`" :disabled="dates.length < 2" @click="removeDate(i)"><Icon icon="lucide:x" aria-hidden="true" /></button>
        <p v-if="dateProblem(i)" class="sc-err" role="alert">{{ dateProblem(i) }}</p>
      </div>
      <button type="button" class="sc-add" @click="addDate"><Icon icon="lucide:plus" aria-hidden="true" />Add a date</button>
      <FieldProblems :id="errId('data.dates')" :list="problemsAt('data.dates')" />
    </fieldset>
    <p v-if="mode === 'once' || mode === 'dates'" :id="`${uid}-dt-help`" class="sc-help">Year-month-day and 24-hour time, in {{ zone }}.</p>

    <!-- a time of day -->
    <div v-if="AT_MODES.includes(mode)" class="sc-row">
      <div class="sc-field">
        <label class="sc-label" :for="`${uid}-at`">At</label>
        <input :id="`${uid}-at`" class="sc-in sc-narrow" type="time" step="60" :value="data.at || ''" :aria-describedby="errId('data.at')"
               @change="editor.set('at', $event.target.value, 'At')">
        <FieldProblems :id="errId('data.at')" :list="problemsAt('data.at')" />
      </div>
      <div v-if="mode === 'days'" class="sc-field">
        <label class="sc-label" :for="`${uid}-start`">Starting</label>
        <input :id="`${uid}-start`" class="sc-in sc-narrow" type="date" :value="data.start_date || ''" :aria-describedby="errId('data.start_date')"
               @change="editor.set('start_date', $event.target.value, 'Starting')">
        <FieldProblems :id="errId('data.start_date')" :list="problemsAt('data.start_date')" />
      </div>
    </div>

    <!-- a cron of their own -->
    <div v-if="mode === 'cron'" class="sc-field">
      <label class="sc-label" :for="`${uid}-cron`">Cron</label>
      <input :id="`${uid}-cron`" class="sc-in sc-mono" type="text" :value="data.cron || ''" placeholder="0 8 * * *" autocomplete="off" spellcheck="false"
             translate="no" :aria-describedby="`${uid}-cron-help ${errId('data.cron')}`"
             @input="editor.set('cron', $event.target.value, 'Cron')">
      <p :id="`${uid}-cron-help`" class="sc-help">Five parts: minute, hour, day of the month, month, day of the week. <code translate="no">30 6 * * 1-5</code> is 06:30 on weekdays.</p>
      <FieldProblems :id="errId('data.cron')" :list="problemsAt('data.cron')" />
    </div>

    <div class="sc-row">
      <div class="sc-field">
        <label class="sc-label" :for="`${uid}-from`">Start</label>
        <input :id="`${uid}-from`" class="sc-in sc-mono sc-narrow" type="text" :value="data.start || ''" placeholder="2026-12-01 00:00" autocomplete="off"
               spellcheck="false" :aria-describedby="`${uid}-se-help`" :aria-invalid="startProblem ? 'true' : undefined"
               @input="editor.set('start', $event.target.value.trim() || undefined)">
        <p v-if="startProblem" class="sc-err" role="alert">{{ startProblem }}</p>
      </div>
      <div class="sc-field">
        <label class="sc-label" :for="`${uid}-to`">End</label>
        <input :id="`${uid}-to`" class="sc-in sc-mono sc-narrow" type="text" :value="data.end || ''" placeholder="2027-01-01 00:00" autocomplete="off"
               spellcheck="false" :aria-describedby="`${uid}-se-help`" :aria-invalid="endProblem ? 'true' : undefined"
               @input="editor.set('end', $event.target.value.trim() || undefined)">
        <p v-if="endProblem" class="sc-err" role="alert">{{ endProblem }}</p>
      </div>
    </div>
    <p :id="`${uid}-se-help`" class="sc-help">Optional. YYYY-MM-DD HH:mm in {{ zone }}. Empty: from now on, with no end.</p>

    <section class="sc-adv" :aria-labelledby="`${uid}-adv`">
      <h4 class="sc-adv-h">
        <button :id="`${uid}-adv`" type="button" class="sc-adv-btn" :aria-expanded="advOpen ? 'true' : 'false'" :aria-controls="`${uid}-advb`" @click="advToggled = !advOpen">
          <Icon :icon="advOpen ? 'lucide:chevron-down' : 'lucide:chevron-right'" aria-hidden="true" />Advanced scheduling
          <span v-if="windows.length" class="sc-count">{{ windows.length }}</span>
        </button>
      </h4>
      <div v-show="advOpen" :id="`${uid}-advb`" class="sc-adv-body">
        <p class="sc-help">Runs only inside these time windows. With none, it runs at every time the schedule says.</p>
        <fieldset v-for="(w, i) in windows" :key="i" class="sc-window">
          <legend class="sc-label">Window {{ i + 1 }}</legend>
          <div class="sc-row">
            <div class="sc-field">
              <label class="sc-label" :for="`${uid}-w${i}-from`">From</label>
              <input :id="`${uid}-w${i}-from`" class="sc-in sc-narrow" type="time" step="60" :value="w.from" @change="setWindow(i, { from: $event.target.value })">
            </div>
            <div class="sc-field">
              <label class="sc-label" :for="`${uid}-w${i}-to`">To</label>
              <input :id="`${uid}-w${i}-to`" class="sc-in sc-narrow" type="time" step="60" :value="w.to" @change="setWindow(i, { to: $event.target.value })">
            </div>
            <button type="button" class="sc-icon sc-icon--end" :aria-label="`Remove window ${i + 1}`" @click="removeWindow(i)"><Icon icon="lucide:trash-2" aria-hidden="true" /></button>
          </div>
          <div class="sc-days" role="group" :aria-label="`Window ${i + 1} days`">
            <button v-for="d in WEEKDAYS" :key="d.value" type="button" class="sc-day" :class="{ on: w.days.includes(d.value) }"
                    :aria-pressed="w.days.includes(d.value) ? 'true' : 'false'" :aria-label="`${d.long}, window ${i + 1}`"
                    @click="toggleIn(i, 'days', d.value)">{{ d.short }}</button>
          </div>
          <div class="sc-days" role="group" :aria-label="`Window ${i + 1} months`">
            <button v-for="m in MONTHS" :key="m.value" type="button" class="sc-day" :class="{ on: w.months.includes(m.value) }"
                    :aria-pressed="w.months.includes(m.value) ? 'true' : 'false'" :aria-label="`${m.long}, window ${i + 1}`"
                    @click="toggleIn(i, 'months', m.value)">{{ m.short }}</button>
          </div>
          <p v-if="windowProblem(w)" class="sc-err" role="alert">{{ windowProblem(w) }}</p>
        </fieldset>
        <button type="button" class="sc-add" @click="addWindow"><Icon icon="lucide:plus" aria-hidden="true" />Add a time window</button>
        <FieldProblems :id="errId('data.windows')" :list="problemsAt('data.windows')" />
      </div>
    </section>

    <div class="sc-field">
      <label class="sc-label" :for="`${uid}-tz`">Timezone</label>
      <select :id="`${uid}-tz`" class="sc-in" :value="zone" :aria-describedby="errId('data.timezone')" @change="editor.set('timezone', $event.target.value, 'Timezone')">
        <option v-for="z in zones" :key="z" :value="z">{{ z }}</option>
      </select>
      <FieldProblems :id="errId('data.timezone')" :list="problemsAt('data.timezone')" />
    </div>

    <section class="sc-preview" aria-live="polite" :aria-busy="preview.loading ? 'true' : 'false'">
      <h4 class="sc-label">Next runs</h4>
      <p v-if="preview.failed" class="sc-fail" role="alert">
        The next runs could not be read. <button type="button" class="sc-retry" @click="refresh()">Try again</button>
      </p>
      <template v-else-if="preview.ok">
        <p class="sc-summary">{{ preview.summary }}</p>
        <ol class="sc-next">
          <li v-for="t in preview.next" :key="t"><Icon icon="lucide:clock-3" aria-hidden="true" />{{ formatRunTime(t, zone) }}</li>
        </ol>
      </template>
      <p v-else-if="preview.loading" class="sc-help">Working out the next runs…</p>
      <p v-else class="sc-help">Fix the settings above to see when it runs.</p>
    </section>
  </div>
</template>

<script setup>
import { computed, defineComponent, h, onBeforeUnmount, reactive, ref, useId, watch } from 'vue'
import { Icon } from '@iconify/vue'
import api from '@/services/api'
import NumberField from './NumberField.vue'
import { useNodeEditor } from './nodeEditor'
import { browserTimeZone } from '@/utils/timeZone'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)
import {
  AT_MODES, MONTHS, SCHEDULE_MODES, WEEKDAYS, dateTimeProblem, everyChoices, formatRunTime, modePatch, newWindow,
  scheduleChip, timeZones, windowProblem,
} from '../wfSchedule'

const editor = useNodeEditor()
const uid = `sc-${useId()}`
const data = computed(() => editor.data.value)
const mode = computed(() => data.value.mode || 'cron')
const zone = computed(() => data.value.timezone || 'UTC')
const zones = computed(() => timeZones(zone.value === 'UTC' ? browserTimeZone() : zone.value))
const weekdays = computed(() => (Array.isArray(data.value.weekdays) ? data.value.weekdays.map(Number) : []))

const onDemand = ref(false)
const chip = computed(() => scheduleChip(data.value))
function pickMode(value) {
  onDemand.value = false
  editor.patch(modePatch(value, data.value))
}

// ── days of the month, dates ──
const monthDays = computed(() => (Array.isArray(data.value.days_of_month) ? data.value.days_of_month.map(Number) : []))
function toggleMonthDay(n) {
  const next = monthDays.value.includes(n) ? monthDays.value.filter((d) => d !== n) : [...monthDays.value, n]
  editor.set('days_of_month', next.sort((a, b) => a - b))
}
const dates = computed(() => (Array.isArray(data.value.dates) ? data.value.dates.map(String) : []))
function dateProblem(i) {
  const d = dates.value[i]
  if (d) return dateTimeProblem(d)
  return mode.value === 'dates' ? 'Give a date and time.' : null
}
function setDate(i, value) {
  const next = [...dates.value]
  next[i] = value.trim()
  editor.set('dates', next)
}
function addDate() { editor.set('dates', [...dates.value, '']) }
// Once is stored as the engine reads it (agent/services/cron.py): `date` "YYYY-MM-DD" and `at` "HH:mm", shown as one
// "YYYY-MM-DD HH:mm" field. Typed text that has not split yet is kept in `onceDraft` so the field never jumps.
const onceDraft = ref(null)
const onceValue = computed(() => onceDraft.value ?? (data.value.date ? `${data.value.date} ${data.value.at || ''}`.trim() : ''))
const onceProblem = computed(() => (onceValue.value ? dateTimeProblem(onceValue.value) : 'Give a date and time.'))
function setOnce(value) {
  const text = value.trim()
  onceDraft.value = text
  const m = /^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})$/.exec(text)
  if (m) { editor.set('date', m[1]); editor.set('at', m[2]) }
}
function removeDate(i) { editor.set('dates', dates.value.filter((_, j) => j !== i)) }

// ── start, end and time windows ──
const startProblem = computed(() => dateTimeProblem(data.value.start))
const endProblem = computed(() => dateTimeProblem(data.value.end) || (data.value.start && data.value.end && !startProblem.value
  && String(data.value.end) <= String(data.value.start) ? 'The end must be after the start.' : null))
const windows = computed(() => (Array.isArray(data.value.windows) ? data.value.windows : []).map((w) => ({
  from: w?.from || '', to: w?.to || '', days: Array.isArray(w?.days) ? w.days.map(Number) : [], months: Array.isArray(w?.months) ? w.months.map(Number) : [],
})))
const advToggled = ref(null)
const advOpen = computed(() => (advToggled.value === null ? windows.value.length > 0 || !!editor.advanced?.value : advToggled.value))
const writeWindows = (next) => editor.set('windows', next.length ? next : undefined)
function addWindow() { advToggled.value = true; writeWindows([...windows.value, newWindow()]) }
function removeWindow(i) { writeWindows(windows.value.filter((_, j) => j !== i)) }
function setWindow(i, values) { writeWindows(windows.value.map((w, j) => (j === i ? { ...w, ...values } : w))) }
function toggleIn(i, key, value) {
  const list = windows.value[i][key]
  setWindow(i, { [key]: (list.includes(value) ? list.filter((x) => x !== value) : [...list, value]).sort((a, b) => a - b) })
}

// Save waits while a date, the start, the end or a window cannot be saved.
const localProblem = computed(() => {
  if (mode.value === 'once' && onceProblem.value) return onceProblem.value
  if (mode.value === 'dates') {
    for (let i = 0; i < Math.max(dates.value.length, 1); i += 1) if (dateProblem(i)) return dateProblem(i)
  }
  return startProblem.value || endProblem.value || windows.value.map(windowProblem).find(Boolean) || null
})
watch(localProblem, (p) => editor.setProblem?.('schedule', p), { immediate: true })

function toggleDay(value) {
  const next = weekdays.value.includes(value) ? weekdays.value.filter((d) => d !== value) : [...weekdays.value, value]
  editor.set('weekdays', next.sort((a, b) => a - b), 'Days of the week')
}

// ── the preview: what the server's rule makes of these settings ──
const preview = reactive({ loading: false, failed: false, ok: false, summary: '', next: [], problems: [] })
let timer = null
let asked = 0
async function refresh() {
  const mine = ++asked
  preview.loading = true
  preview.failed = false
  try {
    const { data: res } = await api.previewWorkflowSchedule(data.value)
    if (mine !== asked) return
    Object.assign(preview, { ok: !!res.ok, summary: res.summary || '', next: res.next || [], problems: res.problems || [] })
  } catch {
    if (mine !== asked) return
    Object.assign(preview, { ok: false, failed: true, next: [], problems: [] })
  } finally {
    if (mine === asked) preview.loading = false
  }
}
watch(() => JSON.stringify([data.value.mode, data.value.every, data.value.minute, data.value.at, data.value.weekdays,
  data.value.start_date, data.value.cron, data.value.timezone, data.value.days_of_month, data.value.dates, data.value.windows,
  data.value.start, data.value.end]), () => {
  clearTimeout(timer)
  timer = setTimeout(refresh, 300)
}, { immediate: true })
onBeforeUnmount(() => { clearTimeout(timer); asked += 1 })

// The live preview's problems while it has answered; the last save's validation before that.
function problemsAt(path) {
  const live = preview.problems.filter((p) => p.path === path).map((p) => p.message)
  if (live.length || preview.ok) return live
  return editor.issuesAt(path).filter((i) => i.level === 'error').map((i) => i.message)
}
const errId = (path) => (problemsAt(path).length ? `${uid}-${path.replace('data.', '')}-err` : undefined)

const FieldProblems = defineComponent({
  props: { id: { type: String, default: undefined }, list: { type: Array, default: () => [] } },
  setup(props) {
    return () => (props.list.length ? h('p', { id: props.id, class: 'sc-err', role: 'alert' }, props.list.join(' ')) : null)
  },
})
</script>

<style scoped>
.sc { display: grid; gap: 16px; }
.sc-group { min-width: 0; margin: 0; padding: 0; border: 0; display: grid; gap: 6px; }
.sc-label { margin: 0; padding: 0; font-size: 12px; font-weight: 600; color: var(--vm-ink-soft); }
.sc-modes { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
.sc-mode {
  display: flex; align-items: center; gap: 8px; min-height: 36px; padding: 6px 10px; border: 1px solid var(--vm-line-2);
  border-radius: 6px; background: var(--vm-surface); color: var(--vm-ink); font-size: 13px; cursor: pointer;
  transition: border-color 150ms ease, background-color 150ms ease;
}
.sc-mode:hover { border-color: var(--vm-ink-faint); }
.sc-mode.on { border-color: var(--vm-accent, var(--vm-focus)); background: var(--vm-surface-soft); font-weight: 600; }
.sc-mode:focus-within { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.sc-radio { accent-color: var(--vm-accent, var(--vm-focus)); margin: 0; }
.sc-row { display: flex; flex-wrap: wrap; gap: 12px 16px; }
.sc-field { display: grid; gap: 5px; min-width: 0; }
.sc-inline { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--vm-ink); }
.sc-in {
  width: 100%; min-height: 34px; padding: 7px 9px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background-color: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px;
}
.sc-narrow { width: auto; min-width: 7.5rem; }
.sc-mono { font-family: var(--vm-font-mono, ui-monospace, monospace); }
.sc-in:focus-visible, .sc-day:focus-visible, .sc-retry:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.sc-days { display: flex; flex-wrap: wrap; gap: 6px; }
.sc-day {
  min-width: 44px; min-height: 34px; padding: 0 10px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px; cursor: pointer;
  transition: border-color 150ms ease, background-color 150ms ease;
}
.sc-day.on { border-color: var(--vm-accent, var(--vm-focus)); background: var(--vm-surface-soft); font-weight: 600; }
.sc-help, .sc-fail { margin: 0; font-size: 12px; line-height: 1.5; color: var(--vm-ink-faint); }
.sc-help code { font-family: var(--vm-font-mono, ui-monospace, monospace); color: var(--vm-ink-soft); }
.sc-err { margin: 0; font-size: 12px; line-height: 1.5; color: var(--vm-danger, #b42318); }
.sc-fail { color: var(--vm-ink-soft); }
.sc-retry { padding: 0; border: 0; background: none; color: inherit; font: inherit; text-decoration: underline; cursor: pointer; }
.sc-note { margin: 0; padding: 8px 10px; border-radius: 6px; background: var(--vm-amber-soft); color: var(--vm-amber-ink); font-size: 12px; line-height: 1.5; }
.sc-days--month .sc-day { min-width: 38px; padding: 0 6px; }
.sc-line { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.sc-line .sc-err { flex-basis: 100%; }
.sc-icon { display: grid; place-items: center; width: 32px; height: 32px; border: 1px solid transparent; border-radius: 6px; background: none; color: var(--vm-ink-faint); cursor: pointer; }
.sc-icon:hover:not(:disabled) { color: var(--vm-red-ink); background: var(--vm-red-soft); }
.sc-icon:disabled { opacity: .4; cursor: not-allowed; }
.sc-icon--end { align-self: end; }
.sc-icon :deep(svg), .sc-add :deep(svg), .sc-adv-btn :deep(svg) { width: 14px; height: 14px; }
.sc-add {
  justify-self: start; display: inline-flex; align-items: center; gap: 6px; min-height: 32px; padding: 5px 10px;
  border: 1px dashed var(--vm-line-2); border-radius: 6px; background: none; color: var(--vm-link); font: inherit; font-size: 12px; cursor: pointer;
}
.sc-add:hover { background: var(--vm-primary-soft); border-color: var(--vm-primary-line); }
.sc-icon:focus-visible, .sc-add:focus-visible, .sc-adv-btn:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.sc-adv { display: grid; gap: 8px; padding-top: 10px; border-top: 1px solid var(--vm-line); }
.sc-adv-h { margin: 0; }
.sc-adv-btn { display: flex; align-items: center; gap: 6px; min-height: 30px; padding: 0; border: 0; background: none; color: var(--vm-ink); font: inherit; font-size: 12.5px; font-weight: 600; cursor: pointer; }
.sc-count { padding: 0 6px; border-radius: 999px; background: var(--vm-surface-soft); color: var(--vm-ink-soft); font-size: 11px; font-weight: 500; }
.sc-adv-body { display: grid; gap: 10px; }
.sc-window { display: grid; gap: 8px; margin: 0; padding: 10px; border: 1px solid var(--vm-line-2); border-radius: 8px; }
.sc-preview { display: grid; gap: 6px; padding: 10px 12px; border: 1px solid var(--vm-line); border-radius: 8px; background: var(--vm-surface-soft); }
.sc-summary { margin: 0; font-size: 13px; color: var(--vm-ink); }
.sc-next { margin: 0; padding: 0; list-style: none; display: grid; gap: 4px; font-size: 13px; color: var(--vm-ink); font-variant-numeric: tabular-nums; }
.sc-next li { display: flex; align-items: center; gap: 6px; }
.sc-next :deep(svg) { width: 14px; height: 14px; color: var(--vm-ink-faint); flex-shrink: 0; }
@media (pointer: coarse) { .sc-mode, .sc-in, .sc-day { min-height: 44px; } }
@media (prefers-reduced-motion: reduce) { .sc-mode, .sc-day { transition: none; } }
</style>
