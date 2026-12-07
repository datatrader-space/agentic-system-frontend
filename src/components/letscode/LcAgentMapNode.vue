<!--
  LcAgentMapNode: one subagent in the chat's agent map (ADM-1483), with the subagents it launched under it. Its state
  is said in words beside its icon (never by colour alone).
-->
<template>
  <li role="treeitem" :aria-expanded="kids.length ? 'true' : undefined" :data-test="`lc-agent-node-${node.id}`">
    <div class="lcan" :class="'is-' + node.state">
      <Icon :icon="ICON[node.state] || 'lucide:circle'" :class="{ spin: node.state === 'running' }" aria-hidden="true" />
      <div class="lcan-main">
        <div class="lcan-line">
          <span class="lcan-type" translate="no">{{ node.type }}</span>
          <span class="lcan-state">{{ t('agentMap.state.' + node.state) }}</span>
          <span v-if="node.background" class="lcan-tag">{{ t('agentMap.background') }}</span>
        </div>
        <p v-if="node.description" class="lcan-desc">{{ node.description }}</p>
        <p class="lcan-facts">
          <span v-if="seconds != null">{{ t('agentMap.ran', { time: duration(seconds) }) }}</span>
          <span>{{ t('agentMap.tokens', { tokens: fmtTokens(node.tokens || 0) }) }}</span>
          <span>{{ fmtCost(node.cost_usd || 0) }}</span>
          <span v-if="node.messages && (node.messages.sent || node.messages.replies)">
            {{ t('agentMap.messages', { sent: node.messages.sent, replies: node.messages.replies }) }}
          </span>
        </p>
      </div>
      <button v-if="node.task_id" type="button" class="lcan-open" :aria-label="t('agentMap.open', { name: node.type })"
              :data-test="`lc-agent-open-${node.id}`" @click="emit('open', node)">{{ t('agentMap.openShort') }}</button>
    </div>
    <ul v-if="kids.length" role="group" class="lcan-children">
      <LcAgentMapNode v-for="k in kids" :key="k.id" :node="k" :children-of="childrenOf" @open="(n) => emit('open', n)" />
    </ul>
  </li>
</template>

<script setup>
import { computed } from 'vue'
import { Icon } from '@iconify/vue'
import { fmtTokens, fmtCost } from '@/composables/tokens'
import { t } from './messages'

const props = defineProps({
  node: { type: Object, required: true },
  childrenOf: { type: Function, required: true },
})
const emit = defineEmits(['open'])

const ICON = { running: 'lucide:loader-2', needs_approval: 'lucide:hand', done: 'lucide:circle-check',
               failed: 'lucide:circle-x', stopped: 'lucide:circle-stop' }
const kids = computed(() => props.childrenOf(props.node.id))
const seconds = computed(() => {
  const a = Date.parse(props.node.started_at || '')
  if (!Number.isFinite(a)) return null
  const b = props.node.ended_at ? Date.parse(props.node.ended_at) : Date.now()
  return Number.isFinite(b) ? Math.max(0, Math.round((b - a) / 1000)) : null
})
function duration(s) {
  if (s < 60) return t('agentMap.seconds', { n: s })
  const m = Math.floor(s / 60)
  return m < 60 ? t('agentMap.minutes', { m, s: s % 60 }) : t('agentMap.hours', { h: Math.floor(m / 60), m: m % 60 })
}
</script>

<style scoped>
.lcan { display: flex; align-items: flex-start; gap: 8px; padding: 6px 4px; border-radius: 8px; }
.lcan > :deep(svg) { width: 15px; height: 15px; flex: 0 0 auto; margin-top: 2px; color: var(--vm-ink-soft); }
.lcan.is-running > :deep(svg) { color: var(--vm-violet); }
.lcan.is-needs_approval > :deep(svg), .lcan.is-failed > :deep(svg) { color: var(--vm-amber); }
.lcan-main { flex: 1 1 auto; min-width: 0; }
.lcan-line { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px; }
.lcan-type { font-weight: 600; font-family: var(--vm-font-mono); overflow-wrap: anywhere; }
.lcan-state { font-size: 12px; color: var(--vm-ink-soft); }
.lcan-tag { font-size: 11px; padding: 0 6px; border: 1px solid var(--vm-line-2); border-radius: 999px; color: var(--vm-ink-faint); }
.lcan-desc { margin: 2px 0 0; color: var(--vm-ink); line-height: 1.4; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.lcan-facts { margin: 2px 0 0; display: flex; flex-wrap: wrap; gap: 4px 10px; color: var(--vm-ink-faint); font-size: 12px; font-variant-numeric: tabular-nums; }
.lcan-open { flex: 0 0 auto; min-height: 26px; padding: 2px 10px; border: 1px solid var(--vm-line-2); border-radius: 7px; background: transparent; color: var(--vm-ink); font: inherit; font-size: 12px; cursor: pointer; touch-action: manipulation; transition: background-color .15s; }
.lcan-open:hover { background: var(--vm-surface-soft); }
.lcan-open:focus-visible { outline: 2px solid var(--vm-focus, var(--vm-violet)); outline-offset: 1px; }
.lcan-children { list-style: none; margin: 0 0 0 10px; padding: 0 0 0 10px; border-left: 1px solid var(--vm-line-2); }
.spin { animation: lcan-spin 1s linear infinite; }
@keyframes lcan-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .spin { animation: none; } .lcan-open { transition: none; } }
@media (pointer: coarse) { .lcan-open { min-height: 44px; } }
</style>
