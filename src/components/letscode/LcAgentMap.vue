<!--
  LcAgentMap: the chat's agent map (ADM-1483, AADML Code's /agent-map), opened from the "N agents" chip or /agent-map.
  The chat's agent at the top, the subagents it launched under it (and theirs under them), each with its type, what it
  was asked, its state, how long it ran, its tokens, its cost and the messages sent to it and back (SEND_MESSAGE). A
  background subagent opens in the background-task drawer. Read again when a subagent's task changes (the socket's
  background_task frames reach the page's task list; `refreshKey` follows it).
-->
<template>
  <LcSheet :title="t('agentMap.title')" :close-label="t('agentMap.close')" test-id="lc-agent-map" @close="emit('close')">
    <template #head-end>
      <button type="button" class="lcam-reload" :aria-label="t('agentMap.reload')" :title="t('agentMap.reload')"
              :disabled="loading" data-test="lc-agent-map-reload" @click="load">
        <Icon icon="lucide:refresh-cw" :class="{ spin: loading }" aria-hidden="true" />
      </button>
    </template>
    <p v-if="error" class="lcam-error" role="alert">{{ error }}</p>
    <p v-else-if="loading && !map" class="lcam-muted">{{ t('agentMap.loading') }}</p>
    <template v-if="map">
      <p class="lcam-sum" data-test="lc-agent-map-summary">
        {{ t('agentMap.summary', { running: map.running, total: map.total, tokens: fmtTokens(map.total_tokens),
                                   cost: fmtCost(map.total_cost_usd) }) }}
      </p>
      <ul class="lcam-tree" role="tree" :aria-label="t('agentMap.title')">
        <li role="treeitem" aria-expanded="true" class="lcam-root">
          <div class="lcam-node is-root">
            <Icon icon="lucide:bot" aria-hidden="true" />
            <span class="lcam-type">{{ map.root?.name || t('agentMap.thisChat') }}</span>
            <span class="lcam-detail">{{ t('agentMap.thisChat') }}</span>
          </div>
          <p v-if="!map.agents.length" class="lcam-muted lcam-empty" data-test="lc-agent-map-empty">{{ t('agentMap.none') }}</p>
          <ul v-else role="group" class="lcam-children">
            <LcAgentMapNode v-for="n in childrenOf('chat')" :key="n.id" :node="n" :children-of="childrenOf"
                            @open="openNode" />
          </ul>
        </li>
      </ul>
    </template>
  </LcSheet>
</template>

<script setup>
import { onMounted, ref, watch } from 'vue'
import { Icon } from '@iconify/vue'
import { fmtTokens, fmtCost } from '@/composables/tokens'
import LcSheet from './LcSheet.vue'
import LcAgentMapNode from './LcAgentMapNode.vue'
import { t } from './messages'

const props = defineProps({
  conversationId: { type: [Number, String], required: true },
  // Changes whenever a subagent task of the chat changes: the map is read again.
  refreshKey: { type: [Number, String], default: 0 },
  client: { type: Object, default: null },
})
const emit = defineEmits(['close', 'open-task', 'loaded'])

const map = ref(null)
const loading = ref(false)
const error = ref('')
let seq = 0
const getClient = () => (props.client ? Promise.resolve(props.client)
  : import('@/services/lcExtensionsApi').then((m) => m.default))

function childrenOf(id) {
  return (map.value?.agents || []).filter((n) => n.parent_id === id)
}

async function load() {
  if (!props.conversationId) return
  const mine = ++seq
  loading.value = true
  try {
    const c = await getClient()
    const { data } = await c.agentMap(props.conversationId)
    if (mine !== seq) return
    map.value = { ...data, agents: Array.isArray(data?.agents) ? data.agents : [] }
    error.value = ''
    emit('loaded', map.value)
  } catch (e) {
    if (mine !== seq) return
    const d = e?.response?.data
    error.value = String((d && (d.error || d.detail)) || t('agentMap.failed'))
  } finally {
    if (mine === seq) loading.value = false
  }
}

function openNode(n) { if (n.task_id) emit('open-task', n.task_id) }

onMounted(load)
watch(() => [props.conversationId, props.refreshKey], load)
</script>

<style scoped>
.lcam-error { margin: 0 0 8px; padding: 6px 8px; border: 1px solid var(--vm-amber); border-radius: 8px; }
.lcam-muted { margin: 4px 0; color: var(--vm-ink-faint); }
.lcam-sum { margin: 0 0 8px; color: var(--vm-ink-soft); font-variant-numeric: tabular-nums; }
.lcam-tree, .lcam-children { list-style: none; margin: 0; padding: 0; }
.lcam-children { margin-left: 10px; padding-left: 10px; border-left: 1px solid var(--vm-line-2); }
.lcam-node { display: flex; align-items: center; gap: 6px; padding: 6px 4px; }
.lcam-node :deep(svg) { width: 15px; height: 15px; flex: 0 0 auto; color: var(--vm-violet); }
.lcam-type { font-weight: 600; }
.lcam-detail { color: var(--vm-ink-faint); font-size: 12px; }
.lcam-empty { margin-left: 24px; }
.lcam-reload { display: grid; place-items: center; width: 30px; height: 30px; border: none; border-radius: 8px; background: transparent; color: var(--vm-ink-soft); cursor: pointer; touch-action: manipulation; transition: background-color .15s, color .15s; }
.lcam-reload:hover:not(:disabled) { background: var(--vm-surface-soft); color: var(--vm-ink); }
.lcam-reload:focus-visible { outline: 2px solid var(--vm-focus, var(--vm-violet)); outline-offset: 2px; }
.lcam-reload :deep(svg) { width: 15px; height: 15px; }
.spin { animation: lcam-spin 1s linear infinite; }
@keyframes lcam-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .spin { animation: none; } .lcam-reload { transition: none; } }
@media (pointer: coarse) { .lcam-reload { width: 44px; height: 44px; } }
</style>
