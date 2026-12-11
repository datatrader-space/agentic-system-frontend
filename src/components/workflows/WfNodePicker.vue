<!--
  The node picker (ADM-1413, plan §2, §3): the apps picker, opened by the toolbar +, an output's +, a connection's +, a
  connection dropped on the canvas, the empty canvas's big +, N, Tab or Ctrl/⌘+K. It is not on screen otherwise.

  A popover (about 640 × 520) anchored to the + that opened it: `ctx.anchor` (a screen rectangle, e.g. where a
  connection was dropped), else the element that had focus when it opened (the + button), else the middle of the
  window. Reka's Popover places it beside the anchor and flips it to stay on screen; it is modal, so focus stays
  inside (aria-modal, so the builder's own shortcuts stand aside), Escape closes it, even from the search box (its
  inputs carry data-wf-own-escape), and focus goes back to the + (appOverlayFocus). Below 640 px wide it is a bottom sheet
  (AppSheet) instead. The content is WfPickerPanel, drawn afresh on each open.

  An AI Agent's Skills + (ADM-1549, ctx.mode 'attach' on the 'ai_skill' port) opens the same popover on the skill picker
  (WfSkillPickerPanel) instead of the apps, and chooses { skill }.

  The apps, tools and MCP list load on first open; a failed load says why and can be tried again (F11). `frame`
  (ADM-1351): the workflow starts with "Each camera frame", and the steps a frame cannot run are listed disabled with
  the reason.
-->
<template>
  <AppSheet v-if="narrow" :open="open" :title="title" side="bottom" size="lg" :initial-focus="searchInput" @update:open="emit('update:open', $event)">
    <div ref="sheetBody" class="wfb-layer wfb-root wfb-picker wfp-shell is-sheet">
      <WfSkillPickerPanel v-if="open && skillMode" :api="api" :attached="ctx?.skillIds" compact @choose="emit('choose', $event)" />
      <WfPickerPanel v-else-if="open" v-bind="panelProps" compact @choose="emit('choose', $event)" />
    </div>
  </AppSheet>
  <PopoverRoot v-else :open="open" :modal="true" @update:open="emit('update:open', $event)">
    <PopoverAnchor :reference="reference" />
    <PopoverPortal>
      <PopoverContent
        class="wf-tokens wfp-pop"
        side="right"
        align="center"
        :side-offset="10"
        :collision-padding="12"
        :avoid-collisions="true"
        :aria-label="title"
        aria-modal="true"
        @open-auto-focus="onOpenAutoFocus"
        @close-auto-focus="onCloseAutoFocus"
        @interact-outside="onInteractOutside"
      >
        <div ref="popBody" class="wfb-layer wfb-root wfb-picker wfp-shell">
          <h2 class="wf-sr">{{ title }}</h2>
          <WfSkillPickerPanel v-if="open && skillMode" :api="api" :attached="ctx?.skillIds" @choose="emit('choose', $event)" />
          <WfPickerPanel v-else-if="open" v-bind="panelProps" @choose="emit('choose', $event)" />
        </div>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { PopoverAnchor, PopoverContent, PopoverPortal, PopoverRoot } from 'reka-ui'
import AppSheet from '@/components/common/AppSheet.vue'
import { useOpenerFocus } from '@/components/common/appOverlayFocus'
import defaultApi from '@/services/api'
import WfPickerPanel from './picker/WfPickerPanel.vue'
import WfSkillPickerPanel from './picker/WfSkillPickerPanel.vue'
import { SKILL_PORT } from './aiAttach'
import { isTriggerMode } from './picker/wfApps'
import { loadRecent } from './wfPickerItems'
import './picker/wf-picker.css'

const props = defineProps({
  open: { type: Boolean, default: false },
  ctx: { type: Object, default: null },
  catalog: { type: Object, required: true },
  agents: { type: Array, default: () => [] },
  // The workflow starts with "Each camera frame" (wfFrame.js).
  frame: { type: Boolean, default: false },
  api: { type: Object, default: () => defaultApi },
})
const emit = defineEmits(['update:open', 'choose'])

const NARROW = '(max-width: 639px)'
const narrow = ref(false)
let mq = null
const onMq = () => { narrow.value = !!mq?.matches }
onMounted(() => {
  try { mq = window.matchMedia ? window.matchMedia(NARROW) : null } catch { mq = null }
  onMq()
  mq?.addEventListener?.('change', onMq)
})
onBeforeUnmount(() => mq?.removeEventListener?.('change', onMq))

const recentIds = ref([])
const popBody = ref(null)
const sheetBody = ref(null)
const searchInput = () => (popBody.value || sheetBody.value)?.querySelector('input[type="search"]') || null

// An AI Agent's Skills + (ADM-1549): the skill picker, not the apps.
const skillMode = computed(() => props.ctx?.mode === 'attach' && props.ctx?.target?.port === SKILL_PORT)
const title = computed(() => {
  const m = props.ctx?.mode
  if (skillMode.value) return 'Add a skill for the agent'
  if (isTriggerMode(props.ctx)) return 'Add a trigger'
  if (m === 'attach') return 'Add a tool for the agent'
  if (m === 'insert') return 'Insert a step'
  if (m === 'from' || m === 'into') return 'Add a connected step'
  return 'Add a step'
})
const panelProps = computed(() => ({
  ctx: props.ctx, catalog: props.catalog, agents: props.agents, frame: props.frame, recentIds: recentIds.value, api: props.api,
}))

// ── the anchor ──
const rect = ref(null)
const center = () => ({ left: window.innerWidth / 2, top: window.innerHeight / 2, width: 0, height: 0 })
/** The screen rectangle the picker opens beside. */
function readAnchor() {
  const a = props.ctx?.anchor
  if (a && Number.isFinite(a.left) && Number.isFinite(a.top)) return { left: a.left, top: a.top, width: a.width || 0, height: a.height || 0 }
  const el = typeof document !== 'undefined' ? document.activeElement : null
  if (el && el !== document.body && typeof el.getBoundingClientRect === 'function') {
    const r = el.getBoundingClientRect()
    if (r.width || r.height) return { left: r.left, top: r.top, width: r.width, height: r.height }
  }
  return center()
}
const reference = computed(() => {
  const r = rect.value || { left: 0, top: 0, width: 0, height: 0 }
  const box = { x: r.left, y: r.top, left: r.left, top: r.top, width: r.width, height: r.height, right: r.left + r.width, bottom: r.top + r.height }
  return { getBoundingClientRect: () => ({ ...box, toJSON: () => box }) }
})

const { remember, onOpenAutoFocus, onCloseAutoFocus, onInteractOutside } = useOpenerFocus(searchInput)
watch(() => props.open, (now) => {
  if (!now) return
  remember()
  rect.value = readAnchor()
  recentIds.value = loadRecent()
  if (!skillMode.value) props.catalog.load()
}, { immediate: true, flush: 'sync' })

defineExpose({ anchorRect: () => rect.value })
</script>
