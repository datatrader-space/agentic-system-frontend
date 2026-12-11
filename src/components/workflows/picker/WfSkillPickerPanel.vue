<!--
  The skill picker (ADM-1549): what an AI Agent's Skills + opens, inside the apps picker's popover or bottom sheet
  (WfNodePicker is the shell). It lists, grouped, the platform's built-in skills and the person's own skills of the
  ACTIVE workspace (GET /workflow-graphs/ai-skills/, X-Workspace-ID): never another workspace's. Search matches a
  skill's name and description. A skill the agent already has is listed but cannot be chosen again. Choosing one adds
  it as the agent's Skill node (WorkflowBuilder, aiAttach.attachSkillOps); nothing is cut short.

  Keys, as the apps picker: Down from the search box goes to the first row, Up/Down move between rows (Home/End to the
  ends), Enter in the search box chooses the first skill that can be chosen.

    <WfSkillPickerPanel :api="api" :attached="ctx.skillIds" @choose="({ skill }) => add(skill)" />
-->
<template>
  <div ref="root" class="wfp is-single" :class="{ 'is-compact': compact }" @keydown="onKeydown">
    <div class="wfp-main">
      <div class="wfp-search">
        <Icon icon="lucide:search" class="wfp-search__ic" aria-hidden="true" />
        <input
          ref="searchEl"
          v-model="search"
          type="search"
          data-wf-own-escape
          class="wfp-search__input"
          name="skill-search"
          aria-label="Search skills"
          placeholder="Search skills…"
          :aria-describedby="`${uid}-count`"
          autocomplete="off"
          spellcheck="false"
          @keydown.enter.prevent="chooseFirst"
        />
      </div>
      <p :id="`${uid}-count`" class="wf-sr" role="status">{{ resultsText }}</p>
      <p v-if="error" class="wfb-picker__error" role="alert">
        {{ error }}
        <button type="button" class="wfb-link-btn" :disabled="loading" @click="load">Try again</button>
      </p>
      <p v-else-if="loading" class="wfb-picker__note" role="status">Loading skills…</p>

      <div v-if="!loading && !error" class="wfp-scroll">
        <template v-for="g in groups" :key="g.id">
          <h4 class="wfp-group">{{ g.label }}</h4>
          <ul v-if="g.items.length" class="wfp-list" :aria-label="g.label">
            <WfPickerRow
              v-for="s in g.items" :key="s.id"
              :label="s.name" :description="s.description" icon="lucide:book-open-check" tone="--wf-cat-agent"
              :disabled="has(s)" :reason="has(s) ? 'This agent already has this skill' : ''"
              @activate="choose(s)"
            />
          </ul>
          <p v-else class="wfb-picker__note">{{ g.empty }}</p>
        </template>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, ref, useId } from 'vue'
import { Icon } from '@iconify/vue'
import WfPickerRow from './WfPickerRow.vue'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const props = defineProps({
  api: { type: Object, required: true },
  // The skill ids the agent already has (lower case): listed, not chosen twice.
  attached: { type: Object, default: () => new Set() },
  compact: { type: Boolean, default: false },
})
const emit = defineEmits(['choose'])

const uid = `wfsk-${useId()}`
const root = ref(null)
const searchEl = ref(null)
const search = ref('')
const skills = ref([])
const loading = ref(false)
const error = ref('')

async function load() {
  loading.value = true
  error.value = ''
  try {
    const res = await props.api.getWorkflowAiSkills()
    skills.value = Array.isArray(res?.data?.skills) ? res.data.skills : []
  } catch (e) {
    error.value = e?.response?.data?.error || 'The skills could not be loaded.'
  } finally {
    loading.value = false
  }
}
onMounted(async () => {
  await load()
  await nextTick()
  searchEl.value?.focus?.()
})

const has = (s) => !!props.attached?.has?.(String(s.id).toLowerCase())
const matches = computed(() => {
  const words = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return skills.value
  return skills.value.filter((s) => {
    const text = `${s.name || ''} ${s.description || ''}`.toLowerCase()
    return words.every((w) => text.includes(w))
  })
})
const groups = computed(() => {
  const q = search.value.trim()
  return [
    { id: 'builtin', label: 'Built-in', items: matches.value.filter((s) => s.source === 'builtin'), empty: q ? 'No built-in skill matches.' : 'There are no built-in skills.' },
    { id: 'workspace', label: 'Your skills', items: matches.value.filter((s) => s.source !== 'builtin'), empty: q ? 'None of your skills matches.' : 'You have no skills in this workspace yet. Create one on the Skills page.' },
  ]
})
const resultsText = computed(() => {
  if (loading.value || error.value) return ''
  const n = matches.value.length
  return `${n} ${n === 1 ? 'skill' : 'skills'}`
})

function choose(s) { if (!has(s)) emit('choose', { skill: s }) }
function chooseFirst() {
  const first = groups.value.flatMap((g) => g.items).find((s) => !has(s))
  if (first) choose(first)
}

const rows = () => [...(root.value?.querySelectorAll('[data-pick-row]') || [])]
function onKeydown(e) {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
  const list = rows()
  if (!list.length) return
  const t = e.target
  if (t instanceof HTMLInputElement && t.type === 'search') {
    if (e.key !== 'ArrowDown') return
    e.preventDefault()
    list[0].focus()
    return
  }
  const i = list.indexOf(t)
  if (i < 0) return
  e.preventDefault()
  if (e.key === 'Home') list[0].focus()
  else if (e.key === 'End') list[list.length - 1].focus()
  else if (e.key === 'ArrowDown') list[Math.min(list.length - 1, i + 1)].focus()
  else if (i === 0) searchEl.value?.focus?.()
  else list[i - 1].focus()
}
</script>
