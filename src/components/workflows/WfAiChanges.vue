<!--
  The changes the AI builder proposed, as ONE compact card in its conversation, where they were proposed (ADM-1471,
  owner 2026-12-07: nine "Proposed change" cards pushed the conversation out of view). The canvas still shows each
  change (its marks and ghosts); this card says how many and what kind, and decides them:

    9 changes: 5 steps, 4 connections                    [Review] [Reject all] [Accept all]

  Review opens the list, each change with its own accept and reject. Once none is waiting the card is one line with the
  result ("Accepted 9 changes. Save to keep them."), the list still a click away, and Undo while the agent's change is
  the last one. The agent never saves: accepting changes the draft, and the person saves.

    <WfAiChanges :hunks="hunks" :issues="issues" :unsaved="bool" :undo-label="'Agent change …' | ''"
                 @accept="h => …" @reject="h => …" @accept-all @reject-all @undo />
-->
<template>
  <section class="wfac" :class="{ 'is-done': !pendingCount }" aria-label="Proposed changes" data-test="wfab-proposal">
    <div v-if="pendingCount" class="wfac-head">
      <span class="wfac-ic" aria-hidden="true"><Icon icon="lucide:git-pull-request-arrow" /></span>
      <span class="wfac-text">
        <span class="wfac-title" data-test="wfac-summary">{{ summary }}</span>
        <span class="wfac-sub" data-test="wfac-status">{{ statusLine }}</span>
      </span>
    </div>
    <p v-else ref="resultEl" class="wfac-result" tabindex="-1" data-test="wfac-result">
      <Icon :icon="accepted ? 'lucide:circle-check' : 'lucide:circle-slash'" class="wfac-result-ic" aria-hidden="true" />
      <span>{{ resultLine }}</span>
    </p>

    <div class="wfac-actions">
      <button type="button" class="wfac-btn wfac-btn--quiet" :aria-expanded="open ? 'true' : 'false'" :aria-controls="listId"
              data-test="wfac-review" @click="open = !open">
        {{ pendingCount ? 'Review' : 'Show changes' }}
        <Icon :icon="open ? 'lucide:chevron-up' : 'lucide:chevron-down'" aria-hidden="true" />
      </button>
      <template v-if="pendingCount">
        <span class="wfac-spacer" />
        <button type="button" class="wfac-btn" data-test="wfab-reject-all" @click="onRejectAll">Reject all</button>
        <button type="button" class="wfac-btn wfac-btn--primary" data-test="wfab-accept-all" @click="onAcceptAll">Accept all</button>
      </template>
      <button v-else-if="undoLabel" type="button" class="wfac-btn wfac-btn--quiet" data-test="wfab-undo" @click="emit('undo')">
        <Icon icon="lucide:undo-2" aria-hidden="true" />Undo
      </button>
    </div>

    <ul v-show="open" :id="listId" class="wfac-list" data-test="wfac-list">
      <li v-for="h in hunks" :key="h.index" class="wfac-hunk" :class="[`is-${h.state}`, `mark-${h.mark}`]" :data-test="`wfab-hunk-${h.index}`">
        <span class="wfac-mark" role="img" :aria-label="markWord(h.mark)">
          <Icon :icon="markIcon(h.mark)" aria-hidden="true" />
        </span>
        <span class="wfac-hunk-body">
          <span class="wfac-hunk-text">{{ h.summary }}</span>
          <span v-if="h.state === 'refused'" class="wfac-refused" data-test="wfab-refused">
            Can’t be applied: {{ h.error?.message || 'this change does not fit the workflow.' }}
          </span>
          <span v-else-if="h.state !== 'pending'" class="wfac-state">{{ h.state === 'accepted' ? 'Accepted' : 'Rejected' }}</span>
        </span>
        <span v-if="h.state === 'pending'" class="wfac-hunk-actions">
          <button type="button" class="wfac-icon-btn wfac-icon-btn--ok" :aria-label="`Accept: ${h.summary}`" title="Accept"
                  :data-test="`wfab-accept-${h.index}`" @click="emit('accept', h)">
            <Icon icon="lucide:check" aria-hidden="true" />
          </button>
          <button type="button" class="wfac-icon-btn wfac-icon-btn--no" :aria-label="`Reject: ${h.summary}`" title="Reject"
                  :data-test="`wfab-reject-${h.index}`" @click="emit('reject', h)">
            <Icon icon="lucide:x" aria-hidden="true" />
          </button>
        </span>
      </li>
    </ul>

    <div v-if="issues.length" class="wfac-issues" data-test="wfab-issues">
      <p class="wfac-issues-title">With these changes the workflow still has problems:</p>
      <ul>
        <li v-for="(x, i) in issues" :key="i">{{ x.node_id ? `${x.node_id}: ` : '' }}{{ x.message || x.code }}</li>
      </ul>
    </div>
  </section>
</template>

<script setup>
import { computed, nextTick, ref, useId, watch } from 'vue'
import { Icon } from '@iconify/vue'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const props = defineProps({
  // useWorkflowProposal's hunks: [{ index, target: { kind }, mark, state, summary, error }].
  hunks: { type: Array, default: () => [] },
  // The Publish validation of the draft with the changes: [{ node_id, message, code }].
  issues: { type: Array, default: () => [] },
  // The draft has changes not saved yet.
  unsaved: { type: Boolean, default: false },
  // The last step in the draft's history is the agent's change, which can be undone ('' when not).
  undoLabel: { type: String, default: '' },
})
const emit = defineEmits(['accept', 'reject', 'accept-all', 'reject-all', 'undo'])

const listId = `wfac-list-${useId()}`
const open = ref(false)
const resultEl = ref(null)

const count = (state) => props.hunks.filter((h) => h.state === state).length
const pendingCount = computed(() => count('pending'))
const accepted = computed(() => count('accepted'))
const rejected = computed(() => count('rejected'))
const refused = computed(() => count('refused'))

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const KINDS = [['node', 'step'], ['edge', 'connection'], ['note', 'note'], ['vars', 'variables change']]
// "9 changes: 5 steps, 4 connections"
const summary = computed(() => {
  const parts = KINDS.map(([kind, word]) => [props.hunks.filter((h) => (h.target?.kind || 'node') === kind).length, word])
    .filter(([n]) => n).map(([n, word]) => plural(n, word))
  return `${plural(props.hunks.length, 'change')}${parts.length ? `: ${parts.join(', ')}` : ''}`
})
// What is left to decide, and what was decided: "Shown on the canvas. 4 waiting, 3 accepted, 1 can’t be applied."
const statusLine = computed(() => {
  const done = [
    accepted.value ? `${accepted.value} accepted` : '',
    rejected.value ? `${rejected.value} rejected` : '',
    refused.value ? `${refused.value} can’t be applied` : '',
  ].filter(Boolean)
  if (!done.length) return 'Shown on the canvas. Nothing changes until you accept.'
  return `${pendingCount.value} waiting, ${done.join(', ')}.`
})
// "Accepted 9 changes. Save to keep them." / "Accepted 6 changes, rejected 3." / "Rejected 9 changes."
const resultLine = computed(() => {
  const parts = []
  if (accepted.value) parts.push(`accepted ${plural(accepted.value, 'change')}`)
  if (rejected.value) parts.push(`rejected ${accepted.value ? rejected.value : plural(rejected.value, 'change')}`)
  if (refused.value) parts.push(`${refused.value} can’t be applied`)
  const said = parts.join(', ')
  const first = said ? `${said[0].toUpperCase()}${said.slice(1)}.` : 'No changes.'
  return accepted.value && props.unsaved ? `${first} Save to keep them.` : first
})

const markWord = (mark) => ({ add: 'Added', remove: 'Removed' }[mark] || 'Changed')
const markIcon = (mark) => ({ add: 'lucide:plus', remove: 'lucide:minus' }[mark] || 'lucide:pencil')

// Accept all / Reject all remove the buttons the person pressed: focus goes to the result line that replaces them.
function settle() { nextTick(() => { if (!pendingCount.value) { open.value = false; resultEl.value?.focus?.() } }) }
function onAcceptAll() { emit('accept-all'); settle() }
function onRejectAll() { emit('reject-all'); settle() }

// A new proposal starts closed.
watch(() => props.hunks, () => { open.value = false })
</script>

<style scoped>
.wfac {
  --c-surface: var(--ab-surface, var(--vm-surface));
  --c-soft: var(--ab-soft, var(--vm-surface-soft));
  --c-ink: var(--ab-ink, var(--vm-ink));
  --c-ink-soft: var(--ab-ink-soft, var(--vm-ink-soft));
  --c-line: var(--ab-line, var(--vm-line));
  --c-accent: var(--ab-accent, var(--vm-primary));
  --c-accent-strong: var(--ab-accent-strong, var(--vm-primary-d));
  --c-accent-ink: var(--ab-accent-ink, var(--vm-link));
  --c-accent-soft: var(--ab-accent-soft, var(--vm-primary-soft));
  --c-on-accent: var(--ab-on-accent, #FFFFFF);
  --c-focus: var(--ab-focus, var(--vm-focus));
  --c-ok-ink: var(--ab-ok-ink, var(--vm-green-ink));
  --c-ok-soft: var(--ab-ok-soft, var(--vm-green-soft));
  --c-no-ink: var(--ab-no-ink, var(--vm-red-ink));
  --c-no-soft: var(--ab-no-soft, var(--vm-red-soft));
  --c-warn-ink: var(--ab-warn-ink, var(--vm-amber-ink));
  --c-warn-soft: var(--ab-warn-soft, var(--vm-amber-soft));
  display: grid;
  gap: 8px;
  margin: 0 0 14px 30px;               /* under the reply's text, past its avatar */
  padding: 10px 10px 10px 12px;
  border: 1px solid var(--c-line);
  border-left: 3px solid var(--c-accent);
  border-radius: 10px;
  background: var(--c-surface);
  color: var(--c-ink);
  font-size: 12.5px;
}
.wfac.is-done { gap: 6px; padding: 8px 10px; border-left-color: var(--c-line); background: var(--c-soft); }
.wfac-head { display: flex; align-items: flex-start; gap: 10px; min-width: 0; }
.wfac-ic { display: grid; flex: none; place-items: center; width: 28px; height: 28px; border-radius: 8px; background: var(--c-accent-soft); color: var(--c-accent-ink); font-size: 15px; }
.wfac-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.wfac-title { font-size: 13px; font-weight: 600; line-height: 1.35; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.wfac-sub { color: var(--c-ink-soft); font-size: 12px; line-height: 1.4; font-variant-numeric: tabular-nums; }
.wfac-result { display: flex; align-items: flex-start; gap: 6px; margin: 0; font-weight: 550; line-height: 1.45; font-variant-numeric: tabular-nums; }
.wfac-result:focus-visible { outline: 2px solid var(--c-focus); outline-offset: 2px; border-radius: 4px; }
.wfac-result-ic { flex: none; margin-top: 2px; color: var(--c-ok-ink); }

.wfac-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.wfac-spacer { flex: 1; }
.wfac-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 4px; min-height: 30px; padding: 0 12px;
  border: 1px solid var(--c-line); border-radius: 8px; background: var(--c-surface); color: var(--c-ink);
  font: inherit; font-size: 12.5px; font-weight: 600; cursor: pointer; touch-action: manipulation;
  transition: background-color .15s ease, border-color .15s ease, color .15s ease;
}
.wfac-btn:hover { background: var(--c-soft); }
.wfac-btn--quiet { padding: 0 8px; border-color: transparent; background: transparent; color: var(--c-accent-ink); }
.wfac-btn--quiet:hover { background: var(--c-accent-soft); }
.wfac-btn--primary { border-color: var(--c-accent); background: var(--c-accent); color: var(--c-on-accent); }
.wfac-btn--primary:hover { border-color: var(--c-accent-strong); background: var(--c-accent-strong); }

.wfac-list { display: flex; flex-direction: column; gap: 2px; margin: 0; padding: 4px 0 0; border-top: 1px solid var(--c-line); list-style: none; max-height: 320px; overflow-y: auto; overscroll-behavior: contain; }
.wfac-hunk { display: flex; align-items: flex-start; gap: 8px; padding: 5px 2px 5px 0; border-radius: 6px; }
.wfac-hunk.is-accepted, .wfac-hunk.is-rejected { color: var(--c-ink-soft); }
.wfac-hunk.is-rejected .wfac-hunk-text { text-decoration: line-through; }
.wfac-mark { display: inline-flex; flex: none; align-items: center; justify-content: center; width: 20px; height: 20px; margin-top: 1px; border-radius: 6px; font-size: 13px; }
.mark-add .wfac-mark { background: var(--c-ok-soft); color: var(--c-ok-ink); }
.mark-change .wfac-mark { background: var(--c-warn-soft); color: var(--c-warn-ink); }
.mark-remove .wfac-mark { background: var(--c-no-soft); color: var(--c-no-ink); }
.wfac-hunk-body { display: flex; flex: 1; flex-direction: column; gap: 1px; min-width: 0; padding-top: 2px; }
.wfac-hunk-text { overflow-wrap: anywhere; line-height: 1.4; }
.wfac-state { color: var(--c-ink-soft); font-size: 12px; }
.wfac-refused { color: var(--c-no-ink); font-size: 12px; overflow-wrap: anywhere; }
.wfac-hunk-actions { display: flex; flex: none; gap: 2px; }
.wfac-icon-btn {
  display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; padding: 0;
  border: 0; border-radius: 7px; background: transparent; color: var(--c-ink-soft); font-size: 15px; cursor: pointer;
  touch-action: manipulation; transition: background-color .15s ease, color .15s ease;
}
.wfac-icon-btn--ok:hover { background: var(--c-ok-soft); color: var(--c-ok-ink); }
.wfac-icon-btn--no:hover { background: var(--c-no-soft); color: var(--c-no-ink); }
.wfac-btn:focus-visible, .wfac-icon-btn:focus-visible { outline: 2px solid var(--c-focus); outline-offset: 2px; }

.wfac-issues { padding: 7px 10px; border-radius: 8px; background: var(--c-warn-soft); color: var(--c-warn-ink); font-size: 12px; }
.wfac-issues-title { margin: 0 0 4px; font-weight: 600; }
.wfac-issues ul { margin: 0; padding-left: 18px; list-style: disc; overflow-wrap: anywhere; }

@media (prefers-reduced-motion: reduce) { .wfac-btn, .wfac-icon-btn { transition: none; } }
@media (pointer: coarse) {
  .wfac-btn { min-height: 44px; }
  .wfac-icon-btn { width: 44px; height: 44px; }
}
</style>
