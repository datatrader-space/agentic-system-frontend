<!--
  LcCommandPanel: what a `/` command answers (ADM-1485), above the message box: a side question's answer, the recap, a
  goal's progress, the output styles, the status, /help. It is never part of the conversation (AADML Code shows these as
  lines outside it). One at a time; Escape or Close dismisses it. Rows can be pressed (an output style, a file to open);
  actions are links to the page that has the rest (Billing, Connectors, Schedules, ...).
-->
<template>
  <section class="lcp" :class="'is-' + (panel.level || 'info')" role="region" :aria-label="panel.title"
           data-test="lc-command-panel" @keydown.esc.stop="emit('close')">
    <header class="lcp-head">
      <Icon :icon="panel.loading ? 'lucide:loader-2' : (panel.level === 'warning' ? 'lucide:triangle-alert' : 'lucide:square-terminal')"
            :class="{ spin: panel.loading }" aria-hidden="true" />
      <span class="lcp-title" translate="no">{{ panel.title }}</span>
      <button type="button" class="lcp-x" :aria-label="t('slash.close')" :title="t('slash.close')"
              data-test="lc-command-close" @click="emit('close')">
        <Icon icon="lucide:x" aria-hidden="true" />
      </button>
    </header>
    <!-- Said to a screen reader by the chat's own live line (UnifiedAgentChat `uac-cmd-live`), which stays in the page;
         a live region added with its text already in it is not read by every screen reader. -->
    <!-- Focusable, so a long list (/help) scrolls with the keyboard too. -->
    <div class="lcp-body" tabindex="0" :aria-busy="panel.loading ? 'true' : 'false'">
      <p v-if="panel.text" class="lcp-text" data-test="lc-command-text">{{ panel.text }}</p>
      <ul v-if="panel.rows && panel.rows.length" class="lcp-rows">
        <li v-for="(r, i) in panel.rows" :key="i">
          <button v-if="r.onClick" type="button" class="lcp-row lcp-row-btn" :class="{ on: r.current }"
                  :aria-pressed="r.current !== undefined ? String(!!r.current) : undefined" @click="r.onClick()">
            <span class="lcp-label">{{ r.label }}</span><span v-if="r.detail" class="lcp-detail">{{ r.detail }}</span>
          </button>
          <div v-else class="lcp-row">
            <span class="lcp-label">{{ r.label }}</span><span v-if="r.detail" class="lcp-detail">{{ r.detail }}</span>
          </div>
        </li>
      </ul>
      <template v-for="g in panel.groups || []" :key="g.group">
        <h3 class="lcp-group">{{ g.group }}</h3>
        <ul class="lcp-rows">
          <li v-for="r in g.rows" :key="r.label" class="lcp-row">
            <span class="lcp-label" translate="no">{{ r.label }}</span><span class="lcp-detail">{{ r.detail }}</span>
          </li>
        </ul>
      </template>
    </div>
    <footer v-if="panel.actions && panel.actions.length" class="lcp-acts">
      <button v-for="a in panel.actions" :key="a.label" type="button" class="lcp-act" @click="a.run()">{{ a.label }}</button>
    </footer>
  </section>
</template>

<script setup>
import { Icon } from '@iconify/vue'
import { t } from './messages'

defineProps({ panel: { type: Object, required: true } })
const emit = defineEmits(['close'])
</script>

<style scoped>
.lcp { margin: 0 0 6px; border: 1px solid var(--vm-line); border-radius: 10px; background: var(--vm-bg); color: var(--vm-ink); font-size: 12.5px; max-height: min(45vh, 420px); display: flex; flex-direction: column; overflow: hidden; }
.lcp.is-warning { border-color: var(--vm-amber); }
.lcp-head { display: flex; align-items: center; gap: 6px; padding: 6px 6px 6px 10px; border-bottom: 1px solid var(--vm-line); color: var(--vm-ink-soft); }
.lcp-head :deep(svg) { width: 14px; height: 14px; flex: 0 0 auto; }
.lcp.is-warning .lcp-head :deep(svg:first-child) { color: var(--vm-amber); }
.lcp-title { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; color: var(--vm-ink); }
.lcp-x { display: grid; place-items: center; width: 24px; height: 24px; border: none; border-radius: 6px; background: transparent; color: var(--vm-ink-soft); cursor: pointer; touch-action: manipulation; }
.lcp-x:hover { background: var(--vm-surface-soft); color: var(--vm-ink); }
.lcp-x:focus-visible, .lcp-row-btn:focus-visible, .lcp-act:focus-visible, .lcp-body:focus-visible { outline: 2px solid var(--vm-focus, var(--vm-violet)); outline-offset: 1px; }
.lcp .lcp-body:focus-visible { outline-offset: -2px; }
.lcp-body { overflow: auto; padding: 8px 10px; overscroll-behavior: contain; }
.lcp-text { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.5; }
.lcp-text + .lcp-rows { margin-top: 8px; }
.lcp-rows { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; }
.lcp-row { display: flex; gap: 8px; align-items: baseline; width: 100%; padding: 3px 4px; border-radius: 6px; text-align: left; }
.lcp-row-btn { border: 1px solid transparent; background: transparent; color: inherit; font: inherit; cursor: pointer; }
.lcp-row-btn:hover { background: var(--vm-surface-soft); }
.lcp-row-btn.on { border-color: var(--vm-violet); }
.lcp-label { flex: 0 0 auto; max-width: 45%; overflow-wrap: anywhere; font-family: var(--vm-font-mono); color: var(--vm-ink); }
.lcp-detail { flex: 1 1 auto; min-width: 0; color: var(--vm-ink-soft); overflow-wrap: anywhere; }
.lcp-group { margin: 10px 0 4px; font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: .04em; color: var(--vm-ink-faint); }
.lcp-group:first-child { margin-top: 0; }
.lcp-acts { display: flex; flex-wrap: wrap; gap: 6px; padding: 6px 10px; border-top: 1px solid var(--vm-line); }
.lcp-act { padding: 4px 10px; border: 1px solid var(--vm-line); border-radius: 6px; background: transparent; color: var(--vm-ink); font: inherit; cursor: pointer; touch-action: manipulation; }
.lcp-act:hover { background: var(--vm-surface-soft); }
.spin { animation: lcp-spin 1s linear infinite; }
@keyframes lcp-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .spin { animation: none; } }
.lcp-x, .lcp-row-btn, .lcp-act { transition: background-color .15s ease, color .15s ease, border-color .15s ease; }
@media (prefers-reduced-motion: reduce) { .lcp-x, .lcp-row-btn, .lcp-act { transition: none; } }
/* A finger needs 44 px (ui-ux-pro-max touch-target-size); a phone also gets the panel's text at 13 px. */
@media (pointer: coarse) { .lcp-x { width: 44px; height: 44px; } .lcp-row-btn, .lcp-act { min-height: 44px; } }
@media (max-width: 640px) { .lcp { font-size: 13px; max-height: 50vh; } .lcp-row { flex-wrap: wrap; } .lcp-label { max-width: 100%; } }
</style>
