<template>
  <!-- Thumbs-down detail sheet: inline under the answer's actions, never a blocking dialog. Optional and dismissible:
       the thumb itself is already recorded, so skipping costs nothing; this only adds the "why". -->
  <div class="fb-sheet" data-test="fb-sheet">
    <div class="fb-head">
      <span>What went wrong?</span>
      <button type="button" class="fb-skip" @click="emit('skip')">Skip</button>
    </div>
    <div class="fb-chips">
      <button v-for="[key, label] in REASONS" :key="key" type="button" class="fb-chip"
              :class="{ on: chosen.includes(key) }" :aria-pressed="chosen.includes(key) ? 'true' : 'false'" @click="toggle(key)">
        {{ label }}
      </button>
    </div>
    <textarea v-model="comment" class="fb-note" rows="2" aria-label="Anything else? (optional)"
              placeholder="Anything else? (optional)"></textarea>
    <button type="button" class="fb-submit" @click="submit">Send feedback</button>
  </div>
</template>

<script setup>
// The thumbs-down reasons sheet, shared by the main chat's ChatMessage and the Let's Code chat. `submit` gives
// { reasons, comment } only when something was chosen or written: the thumb was recorded when the sheet opened, and
// an identical second write would be read as a toggle and CLEAR it. Nothing chosen is the same as Skip.
import { ref } from 'vue'

const emit = defineEmits(['submit', 'skip'])
const REASONS = [
  ['incorrect', 'Not factually correct'],
  ['not_helpful', "Didn't help"],
  ['incomplete', 'Incomplete answer'],
  ['didnt_follow_instructions', "Didn't follow instructions"],
  ['too_long', 'Too long'],
  ['unsafe', 'Unsafe or inappropriate'],
]
const chosen = ref([])
const comment = ref('')
function toggle(key) {
  const i = chosen.value.indexOf(key)
  if (i >= 0) chosen.value.splice(i, 1)
  else chosen.value.push(key)
}
function submit() {
  const reasons = [...chosen.value]
  const text = comment.value.trim()
  if (reasons.length || text) emit('submit', { reasons, comment: text })
  else emit('skip')
}
</script>

<style scoped>
.fb-sheet { margin-top: 8px; padding: 12px 14px; border-radius: 12px; max-width: 480px;
  border: 1px solid var(--vm-line-2); background: var(--vm-surface-soft); }
.fb-head { display: flex; align-items: center; justify-content: space-between; font-size: .8rem;
  font-weight: 600; color: var(--vm-ink-soft); margin-bottom: 9px; }
.fb-skip { background: none; border: 0; padding: 0; cursor: pointer; font-size: .76rem; color: var(--vm-ink-faint); }
.fb-skip:hover { color: var(--vm-ink-soft); }
.fb-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.fb-chip { padding: 5px 10px; border-radius: 999px; border: 1px solid #cbd5e1; background: var(--vm-surface);
  color: var(--vm-ink-soft); font-size: .75rem; cursor: pointer; transition: background-color .12s, border-color .12s, color .12s, opacity .12s, box-shadow .12s, transform .12s; }
.fb-chip:hover { border-color: #94a3b8; }
.fb-chip.on { background: var(--vm-violet-d, #4f46e5); border-color: var(--vm-violet-d, #4f46e5); color: #fff; }
.fb-note { width: 100%; margin-top: 9px; padding: 7px 9px; border-radius: 8px; border: 1px solid #cbd5e1;
  font: inherit; font-size: .78rem; resize: vertical; color: var(--vm-ink-soft); background: var(--vm-surface); }
.fb-submit { margin-top: 8px; padding: 6px 14px; border: 0; border-radius: 8px;
  background: var(--vm-violet-d, #4f46e5); color: #fff; font-size: .78rem; font-weight: 600; cursor: pointer; }
</style>
