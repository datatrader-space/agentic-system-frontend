<!--
  The model picker (agent editor, agent memory, admin model defaults, Platform APIs > Internal & Embedding;
  backend ADM-1402). Two levels, like a provider directory:

  1. Providers: one row per maker ("OpenAI", "Google", ...), "Free" first. For a platform administrator each row also
     says the connection it runs through, "OpenRouter" or "Standalone", and a maker on both shows once per
     connection. Anyone else sees no connection (owner, 2026-10-29: people never see which provider AADML runs a
     model on). Each row counts the models this setting can take.
  2. A provider's models: every model, with its kind (Chat, Image, Video, ...). With `for-slot` set, only the models the
     server says fit it (`model.slots`, model_defaults.slots_for: the same rule the save checks) can be picked; the
     others are listed under "Other kinds", greyed out, with the reason in words.

  Typing searches every provider at once (a flat list). Click or tap opens a provider (never hover); Back, the left
  arrow, or Backspace on an empty search goes back. `:batch` copies are never listed. Long lists render in pieces
  ("Show more"), and nothing is cut: every model is reachable.
-->
<template>
  <div ref="rootEl" class="mp">
    <!-- Trigger -->
    <button
      ref="triggerEl"
      type="button"
      @click="toggleOpen"
      aria-haspopup="listbox"
      :aria-expanded="open ? 'true' : 'false'"
      :aria-controls="open ? listId : undefined"
      :aria-label="ariaLabel ? `${ariaLabel}: ${selectedModel ? selectedModel.name : placeholder}` : undefined"
      data-test="model-picker-trigger"
      class="mp-trigger"
      :class="{ 'is-open': open }"
    >
      <span v-if="selectedModel" class="mp-trigger-sel">
        <span class="mp-vendor">{{ vendorLabel(vendorKey(selectedModel)) }}</span>
        <span class="mp-trigger-name">{{ selectedModel.name }}</span>
      </span>
      <span v-else class="mp-placeholder">{{ placeholder }}</span>
      <ChevronDown class="mp-chevron" :class="{ 'is-open': open }" aria-hidden="true" />
    </button>

    <!-- Popover -->
    <div v-if="open" class="mp-pop">
      <div class="mp-search-wrap">
        <div class="mp-search">
          <Search class="mp-search-ic" aria-hidden="true" />
          <input
            ref="searchEl"
            v-model="search"
            type="search"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded="true"
            :aria-controls="listId"
            :aria-activedescendant="activeOptionId"
            :aria-label="loading ? 'Search models' : `Search ${totalCount} models`"
            :placeholder="loading ? 'Search models…' : `Search ${totalCount} models…`"
            autocomplete="off"
            data-test="model-picker-search"
            class="mp-search-in"
            @keydown.esc.prevent.stop="close(true)"
            @keydown.down.prevent="move(1)"
            @keydown.up.prevent="move(-1)"
            @keydown.right="onRight"
            @keydown.left="onLeft"
            @keydown.backspace="onBackspace"
            @keydown.enter.prevent="pickActive"
          />
        </div>

        <!-- Capability filter chips: on a list of models (a provider or a search), not on the provider list -->
        <div v-if="mode !== 'providers' && !loading" class="mp-chips" role="group" aria-label="Filter models by capability">
          <button
            v-for="f in filterChips"
            :key="f.key"
            type="button"
            class="mp-chip"
            :aria-pressed="activeFilters.has(f.key) ? 'true' : 'false'"
            :aria-label="`Only ${f.label.toLowerCase()} models`"
            :data-test="`model-filter-${f.key}`"
            @click="toggleFilter(f.key)"
          >
            <component :is="capIcon(f.key)" class="mp-chip-ic" aria-hidden="true" />{{ f.label }}
          </button>
        </div>
      </div>

      <!-- A provider's header, with the way back -->
      <div v-if="mode === 'group' && currentGroup && !loading" class="mp-head" data-test="model-picker-group-head">
        <button type="button" class="mp-back" data-test="model-picker-back" @click="back">
          <ChevronLeft class="mp-back-ic" aria-hidden="true" />Providers
        </button>
        <span class="mp-head-name">{{ currentGroup.label }}</span>
        <span v-if="currentGroup.connection" class="mp-tag" :class="`mp-tag--${currentGroup.connection}`">{{ CONNECTION_LABELS[currentGroup.connection] }}</span>
      </div>

      <div :id="listId" class="mp-list" role="listbox" :aria-label="listLabel" :aria-busy="loading ? 'true' : 'false'">
        <!-- 0. The page is still reading the list: say so, never show a part of it as if it were all (owner's live
             check, 2026-12-01: "1 of 2 fit" before the catalog arrived) -->
        <div v-if="loading" class="mp-loading" role="status" data-test="model-picker-loading">
          <span v-for="i in 5" :key="i" class="mp-skel" aria-hidden="true"></span>
          <span class="mp-loading-text">Loading every model…</span>
        </div>
        <!-- 1. Providers -->
        <template v-else-if="mode === 'providers'">
          <button
            v-for="g in groups"
            :id="itemId(g.key)"
            :key="g.key"
            type="button"
            role="option"
            tabindex="-1"
            aria-selected="false"
            :data-test="`model-group-${g.key}`"
            class="mp-prov"
            :class="{ 'is-active': activeKey === g.key }"
            @click="openGroup(g.key)"
            @mouseenter="activeKey = g.key"
          >
            <span class="mp-prov-main">
              <span class="mp-prov-name">{{ g.label }}</span>
              <span v-if="g.connection" class="mp-tag" :class="`mp-tag--${g.connection}`">{{ CONNECTION_LABELS[g.connection] }}</span>
            </span>
            <span class="mp-prov-count">
              <template v-if="forSlot">{{ g.fit }} of {{ g.models.length }} fit</template>
              <template v-else>{{ g.models.length }} {{ g.models.length === 1 ? 'model' : 'models' }}</template>
              <ChevronRight class="mp-prov-ic" aria-hidden="true" />
            </span>
          </button>
          <div v-if="!groups.length" class="mp-empty">No models are available.</div>
        </template>

        <!-- 2. A provider's models, or a search across every provider -->
        <template v-else>
          <div v-if="!listed.fit.length && !listed.other.length" class="mp-empty">No models match your search.</div>
          <template v-for="m in shownFit" :key="m.id">
            <ModelRow :m="m" />
          </template>
          <button v-if="listed.fit.length > shownFit.length" type="button" class="mp-more" data-test="model-picker-more" @click="limit += STEP">
            Show {{ Math.min(STEP, listed.fit.length - shownFit.length) }} more of {{ listed.fit.length - shownFit.length }}
          </button>
          <template v-if="listed.other.length">
            <button type="button" class="mp-other-toggle" :aria-expanded="showOther ? 'true' : 'false'" data-test="model-picker-other" @click="showOther = !showOther">
              <ChevronRight class="mp-other-ic" :class="{ 'is-open': showOther }" aria-hidden="true" />
              Other kinds ({{ listed.other.length }}) <span class="mp-other-why">can't be used here</span>
            </button>
            <template v-if="showOther">
              <template v-for="m in shownOther" :key="m.id">
                <ModelRow :m="m" />
              </template>
              <button v-if="listed.other.length > shownOther.length" type="button" class="mp-more" @click="otherLimit += STEP">
                Show {{ Math.min(STEP, listed.other.length - shownOther.length) }} more of {{ listed.other.length - shownOther.length }}
              </button>
            </template>
          </template>
        </template>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick, h } from 'vue';
import { ChevronDown, ChevronLeft, ChevronRight, Search, Image, Palette, Video, Brain, Code, FileText, Zap, CircleDollarSign, Wrench, Circle } from 'lucide-vue-next';
import {
  CONNECTION_LABELS, connectionOf, fitsSlot, groupModels, isBatch, isFree, kindLabel, splitByFit, vendorKey, vendorLabel, whyNot,
} from './modelPickerGroups';

const props = defineProps({
  modelValue: { type: [Number, String], default: null },
  models: { type: Array, default: () => [] },
  placeholder: { type: String, default: 'Select a model…' },
  // The field's name, read out with the chosen model ("Main model: GPT-5"), and the list's name.
  ariaLabel: { type: String, default: '' },
  // When true, embedding-only models are left out (a picker with no `for-slot`; with one, the slot decides).
  excludeEmbedding: { type: Boolean, default: true },
  // The setting this picker fills (an agent slot such as "default_model", or an internal job such as
  // "summarize_model_id"): only the models the server says fit it can be picked.
  forSlot: { type: String, default: '' },
  // The page is still reading the models: the panel says "Loading every model…" instead of the part it has.
  loading: { type: Boolean, default: false },
});
const emit = defineEmits(['update:modelValue']);

const STEP = 60;
const open = ref(false);
const search = ref('');
const activeFilters = ref(new Set());
const rootEl = ref(null);
const searchEl = ref(null);
const triggerEl = ref(null);
const groupKey = ref(null);           // the provider whose models are shown; null = the provider list
const activeKey = ref(null);          // the row the arrow keys are on: a group key or a model id
const showOther = ref(false);
const limit = ref(STEP);
const otherLimit = ref(STEP);
const listId = `model-picker-${Math.random().toString(36).slice(2, 9)}`;
const itemId = (key) => `${listId}-it-${String(key).replace(/[^\w-]/g, '_')}`;

const filterChips = [
  { key: 'image_input', label: 'Vision' },
  { key: 'reasoning', label: 'Reasoning' },
  { key: 'coding', label: 'Coding' },
  { key: 'tools', label: 'Tools' },
  { key: 'long_context', label: 'Long context' },
  { key: 'free', label: 'Free' },
];

// ---- capabilities ----
const modelCaps = (m) => {
  // "free" only for a model that is free (isFree): rows synced before 2026-12-01 carry it for any token price of 0.
  const caps = (m.metadata?.capabilities || []).filter((c) => c !== 'free' || isFree(m));
  if (isFree(m) && !caps.includes('free')) caps.push('free');
  const params = m.metadata?.supported_parameters || [];
  if ((m.supports_tools || params.includes('tools')) && !caps.includes('tools')) caps.push('tools');
  if ((m.supports_vision || m.metadata?.vision) && !caps.includes('image_input')) caps.push('image_input');
  return caps;
};
// Each capability's colour (a pair of --vm-* tokens, light and dark) and Lucide icon; never an emoji.
const capTone = (c) => ({
  image_input: 'violet', image_output: 'violet', video_input: 'blue', reasoning: 'violet',
  coding: 'green', long_context: 'amber', fast: 'amber', free: 'green', tools: 'teal',
}[c] || 'neutral');
const CAP_ICONS = {
  image_input: Image, image_output: Palette, video_input: Video, reasoning: Brain,
  coding: Code, long_context: FileText, fast: Zap, free: CircleDollarSign, tools: Wrench,
};
const capIcon = (c) => CAP_ICONS[c] || Circle;
const capLabel = (c) => c.replace(/_/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase());

// ---- formatting ----
const formatContext = (m) => {
  const c = m.context_window;
  if (!c) return '';
  if (c >= 1000) return `${Math.round(c / 1000)}K ctx`;
  return `${c} ctx`;
};
// An AADML hosted model says whether it runs (metadata.running); one that does not cannot be chosen.
const notRunning = (m) => m?.metadata?.running === false;
const formatPrice = (m) => {
  if (m.metadata?.price_per_1000_tokens != null) return `$${Number(m.metadata.price_per_1000_tokens)} per 1K tokens`;
  const inp = parseFloat(m.metadata?.pricing_input ?? '');
  const out = parseFloat(m.metadata?.pricing_output ?? '');
  if (Number.isNaN(inp) || Number.isNaN(out)) return '';
  if (inp === 0 && out === 0) return isFree(m) ? 'Free' : '';   // a 0 token price on a paid model: price not listed
  const fmt = (v) => `$${(v * 1e6).toFixed(2)}`;
  return `${fmt(inp)}/${fmt(out)} per 1M`;
};

const selectedModel = computed(() => props.models.find((m) => m.id === props.modelValue) || null);

// Every model this picker lists: never a :batch copy; without a slot, embedders only when asked for.
const available = computed(() => props.models.filter((m) => !isBatch(m) && (props.forSlot || !(props.excludeEmbedding && m.is_embedding))));
const totalCount = computed(() => available.value.length);
const pickable = (m) => fitsSlot(m, props.forSlot) && !notRunning(m);

const groups = computed(() => groupModels(available.value, props.forSlot));
const currentGroup = computed(() => groups.value.find((g) => g.key === groupKey.value) || null);
const mode = computed(() => (search.value.trim() ? 'search' : (currentGroup.value ? 'group' : 'providers')));
const listLabel = computed(() => (mode.value === 'providers' ? 'Providers' : (props.ariaLabel || 'Models')));

// Search by name: every word typed must appear in the model's name, id or maker, punctuation ignored, so
// "kling pro" finds "Kling v3.0 Pro" and "veo 3.1" finds "google/veo-3.1". A model whose description holds every
// word still matches, after the name matches.
const _norm = (s) => String(s || '').toLowerCase().replace(/[-_/:.,()]+/g, ' ');
const searched = computed(() => {
  const words = _norm(search.value).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const byName = [];
  const byDesc = [];
  for (const m of available.value) {
    const hay = ` ${_norm(m.name)} ${_norm(m.model_id)} ${_norm(vendorLabel(vendorKey(m)))} `;
    if (words.every((w) => hay.includes(w))) byName.push(m);
    else if (words.every((w) => _norm(m.metadata?.description).includes(w))) byDesc.push(m);
  }
  return byName.concat(byDesc);
});
const withChips = (list) => (activeFilters.value.size
  ? list.filter((m) => { const caps = new Set(modelCaps(m)); return [...activeFilters.value].every((f) => caps.has(f)); })
  : list);
const listed = computed(() => {
  if (mode.value === 'search') {
    const all = withChips(searched.value);
    return { fit: all.filter((m) => fitsSlot(m, props.forSlot)), other: all.filter((m) => !fitsSlot(m, props.forSlot)) };
  }
  if (mode.value === 'group') return splitByFit(withChips(currentGroup.value.models), props.forSlot);
  return { fit: [], other: [] };
});
const shownFit = computed(() => listed.value.fit.slice(0, limit.value));
const shownOther = computed(() => listed.value.other.slice(0, otherLimit.value));

// One model row: its name, price, context, kind and capabilities; a model this setting cannot take says why.
const ModelRow = (rowProps) => {
  const m = rowProps.m;
  const can = pickable(m);
  const selected = m.id === props.modelValue;
  const reason = !fitsSlot(m, props.forSlot) ? whyNot(m, props.forSlot) : (notRunning(m) ? `Not running now${m.metadata?.why_not ? ': ' + m.metadata.why_not : ''}` : '');
  const conn = mode.value === 'search' ? connectionOf(m) : '';
  return h('button', {
    id: itemId(m.id), type: 'button', role: 'option', tabindex: '-1',
    'aria-selected': selected ? 'true' : 'false', 'aria-disabled': can ? null : 'true',
    disabled: !can && !selected, title: reason || null, 'data-test': `model-option-${m.id}`,
    class: ['mp-opt', { 'is-selected': selected, 'is-active': !selected && m.id === activeKey.value, 'is-off': !can }],
    onClick: () => select(m), onMouseenter: () => { activeKey.value = m.id; },
  }, [
    h('div', { class: 'mp-opt-row' }, [
      h('span', { class: 'mp-opt-name' }, m.name),
      h('span', { class: 'mp-opt-price' }, formatPrice(m)),
    ]),
    h('div', { class: 'mp-opt-meta' }, [
      h('span', { class: `mp-kind mp-kind--${can ? 'on' : 'off'}`, 'data-test': `model-kind-${m.id}` }, kindLabel(m)),
      mode.value === 'search' ? h('span', { class: 'mp-opt-ctx' }, vendorLabel(vendorKey(m))) : null,
      conn ? h('span', { class: `mp-tag mp-tag--${conn}` }, CONNECTION_LABELS[conn]) : null,
      formatContext(m) ? h('span', { class: 'mp-opt-ctx' }, formatContext(m)) : null,
      ...modelCaps(m).map((cap) => h('span', { key: cap, class: ['mp-cap', `mp-cap--${capTone(cap)}`] }, [
        h(capIcon(cap), { class: 'mp-cap-ic', 'aria-hidden': 'true' }), capLabel(cap)])),
    ]),
    reason ? h('div', { class: 'mp-opt-off', 'data-test': `model-why-${m.id}` }, reason) : null,
  ]);
};
ModelRow.props = ['m'];

const toggleFilter = (key) => {
  const next = new Set(activeFilters.value);
  next.has(key) ? next.delete(key) : next.add(key);
  activeFilters.value = next;
};

const select = (m) => {
  if (!pickable(m)) return;
  emit('update:modelValue', m.id);
  close(true);
};
const openGroup = (key) => {
  groupKey.value = key;
  activeKey.value = null;
  showOther.value = false;
  limit.value = STEP;
  otherLimit.value = STEP;
  nextTick(() => searchEl.value?.focus());
};
const back = () => {
  const was = groupKey.value;
  groupKey.value = null;
  activeKey.value = was;
  nextTick(() => searchEl.value?.focus());
};

// The rows in the order they are shown, which is the order the arrow keys walk: the provider rows, or the models
// that can be picked (a greyed-out model is skipped).
const ordered = computed(() => {
  if (mode.value === 'providers') return groups.value.map((g) => g.key);
  const rows = [...shownFit.value, ...(showOther.value ? shownOther.value : [])];
  return rows.filter((m) => pickable(m)).map((m) => m.id);
});
const activeOptionId = computed(() => (ordered.value.includes(activeKey.value) ? itemId(activeKey.value) : undefined));
const move = (step) => {
  if (props.loading) return;                 // nothing to move to or pick until the list is there
  const list = ordered.value;
  if (!list.length) return;
  const i = list.indexOf(activeKey.value);
  const next = list[(i < 0 ? (step > 0 ? 0 : list.length - 1) : (i + step + list.length) % list.length)];
  activeKey.value = next;
  nextTick(() => document.getElementById(itemId(next))?.scrollIntoView?.({ block: 'nearest' }));
};
const pickActive = () => {
  if (props.loading) return;
  if (mode.value === 'providers') {
    const key = ordered.value.includes(activeKey.value) ? activeKey.value : null;
    if (key) openGroup(key);
    return;
  }
  const id = ordered.value.includes(activeKey.value) ? activeKey.value : (search.value.trim() ? ordered.value[0] : null);
  const m = available.value.find((x) => x.id === id);
  if (m) select(m);
};
// The right arrow opens the provider the arrow keys are on; the left arrow (or Backspace with nothing typed) goes
// back to the providers. In the search box the arrows still move the caret while there is text.
const onRight = (e) => {
  if (props.loading) return;
  if (mode.value === 'providers' && ordered.value.includes(activeKey.value)) { e.preventDefault(); openGroup(activeKey.value); }
};
const onLeft = (e) => {
  if (mode.value === 'group' && !search.value) { e.preventDefault(); back(); }
};
const onBackspace = (e) => {
  if (mode.value === 'group' && !search.value) { e.preventDefault(); back(); }
};

const toggleOpen = () => (open.value ? close(true) : openMenu());
const openMenu = () => {
  open.value = true;
  placeOnSelection();
};
// Opened on the provider of the current pick, so the person sees it among its neighbours; again when the full list
// arrives while the panel is open.
const placeOnSelection = () => {
  const sel = selectedModel.value;
  const g = sel ? groups.value.find((x) => x.key !== 'free' && x.models.some((m) => m.id === sel.id)) : null;
  groupKey.value = g ? g.key : null;
  activeKey.value = sel ? sel.id : null;
  showOther.value = !!(sel && !fitsSlot(sel, props.forSlot));
  limit.value = STEP;
  otherLimit.value = STEP;
  nextTick(() => {
    searchEl.value?.focus();
    if (sel) document.getElementById(itemId(sel.id))?.scrollIntoView?.({ block: 'nearest' });
  });
};
// `refocus`: give the focus back to the trigger (a keyboard close or a pick), so the person is not dropped to <body>.
const close = (refocus = false) => {
  const wasOpen = open.value;
  open.value = false;
  if (refocus === true && wasOpen) nextTick(() => triggerEl.value?.focus());
};

const onDocClick = (e) => {
  if (open.value && rootEl.value && !rootEl.value.contains(e.target)) close();
};
onMounted(() => document.addEventListener('mousedown', onDocClick));
onBeforeUnmount(() => document.removeEventListener('mousedown', onDocClick));
watch(open, (v) => { if (!v) search.value = ''; });
watch(() => props.loading, (now, was) => { if (was && !now && open.value) placeOnSelection(); });
watch(search, () => { activeKey.value = null; limit.value = STEP; otherLimit.value = STEP; });
</script>

<style scoped>
/* Every colour is an app token (src/style.css), so the picker follows the light and dark themes on every page. */
.mp { position: relative; font-family: var(--vm-font-sans, Inter, system-ui, sans-serif); }
.mp-trigger {
  width: 100%; min-height: 44px; display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 10px 12px; border: 1px solid var(--vm-line-2); border-radius: 10px; background: var(--vm-surface);
  color: var(--vm-ink); text-align: left; cursor: pointer; transition: border-color .15s, box-shadow .15s;
}
.mp-trigger:hover { border-color: var(--vm-ink-faint); }
.mp-trigger.is-open { border-color: var(--vm-primary); box-shadow: 0 0 0 3px var(--vm-primary-soft); }
.mp-trigger:focus-visible { border-color: var(--vm-primary); outline: 2px solid var(--vm-focus); outline-offset: 2px; }
.mp-trigger-sel { display: flex; align-items: center; gap: 8px; min-width: 0; }
.mp-vendor {
  flex-shrink: 0; padding: 2px 6px; border-radius: 4px; background: var(--vm-surface-soft); color: var(--vm-ink-soft);
  font-size: 10px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase;
}
.mp-trigger-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13.5px; color: var(--vm-ink); }
.mp-placeholder { font-size: 13.5px; color: var(--vm-ink-faint); }
.mp-chevron { width: 16px; height: 16px; flex-shrink: 0; color: var(--vm-ink-faint); transition: transform .15s; }
.mp-chevron.is-open { transform: rotate(180deg); }
.mp-pop {
  position: absolute; z-index: 50; margin-top: 4px; width: 100%; min-width: min(360px, calc(100vw - 32px)); max-height: 420px;
  display: flex; flex-direction: column; overflow: hidden; border: 1px solid var(--vm-line); border-radius: 12px;
  background: var(--vm-surface); box-shadow: var(--vm-shadow-l);
}
.mp-search-wrap { padding: 8px; border-bottom: 1px solid var(--vm-line); }
.mp-search { position: relative; }
.mp-search-ic { position: absolute; left: 10px; top: 50%; transform: translateY(-50%); width: 16px; height: 16px; color: var(--vm-ink-faint); }
.mp-search-in {
  width: 100%; min-height: 40px; padding: 8px 12px 8px 32px; border: 1px solid var(--vm-line); border-radius: 8px;
  background: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px;
}
.mp-search-in::placeholder { color: var(--vm-ink-faint); }
.mp-search-in:focus { border-color: var(--vm-primary); box-shadow: 0 0 0 3px var(--vm-primary-soft); outline: none; }
.mp-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.mp-chip {
  display: inline-flex; align-items: center; gap: 4px; min-height: 32px; padding: 2px 10px; border: 1px solid var(--vm-line);
  border-radius: 999px; background: var(--vm-surface); color: var(--vm-ink-soft); font: inherit; font-size: 11px; font-weight: 500;
  cursor: pointer; transition: border-color .15s, background-color .15s;
}
.mp-chip:hover { border-color: var(--vm-ink-faint); }
.mp-chip[aria-pressed='true'] { border-color: var(--vm-primary); background: var(--vm-primary); color: #fff; }
.mp-chip:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.mp-chip-ic, .mp-cap-ic { width: 12px; height: 12px; flex-shrink: 0; }
.mp-opt :deep(.mp-cap-ic) { width: 12px; height: 12px; flex-shrink: 0; }
.mp-opt :deep(.mp-tag) { flex-shrink: 0; padding: 1px 6px; border-radius: 999px; font-size: 10px; font-weight: 600; }
.mp-opt :deep(.mp-tag--openrouter) { background: var(--vm-violet-soft); color: var(--vm-violet-ink); }
.mp-opt :deep(.mp-tag--standalone) { background: var(--vm-teal-soft); color: var(--vm-teal-ink); }
.mp-head { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-bottom: 1px solid var(--vm-line); background: var(--vm-surface-soft); }
.mp-back {
  display: inline-flex; align-items: center; gap: 2px; min-height: 36px; padding: 4px 8px; border: 0; border-radius: 8px;
  background: none; color: var(--vm-link); font: inherit; font-size: 12px; font-weight: 600; cursor: pointer;
}
.mp-back:hover { background: var(--vm-primary-soft); }
.mp-back:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.mp-back-ic { width: 14px; height: 14px; }
.mp-head-name { font-size: 13px; font-weight: 600; color: var(--vm-ink); }
.mp-list { flex: 1; overflow-y: auto; overscroll-behavior: contain; padding: 4px 0; }
.mp-prov {
  width: 100%; min-height: 44px; display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 8px 12px; border: 0; background: none; color: var(--vm-ink); text-align: left; cursor: pointer; transition: background-color .15s;
}
.mp-prov:hover, .mp-prov.is-active { background: var(--vm-surface-soft); }
.mp-prov:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: -2px; }
.mp-prov-main { display: flex; align-items: center; gap: 8px; min-width: 0; }
.mp-prov-name { font-size: 13px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mp-prov-count { display: inline-flex; align-items: center; gap: 4px; flex-shrink: 0; font-size: 11px; color: var(--vm-ink-faint); font-variant-numeric: tabular-nums; }
.mp-prov-ic { width: 14px; height: 14px; }
.mp-tag { flex-shrink: 0; padding: 1px 6px; border-radius: 999px; font-size: 10px; font-weight: 600; }
.mp-tag--openrouter { background: var(--vm-violet-soft); color: var(--vm-violet-ink); }
.mp-tag--standalone { background: var(--vm-teal-soft); color: var(--vm-teal-ink); }
.mp-opt {
  width: 100%; min-height: 44px; display: flex; flex-direction: column; justify-content: center; gap: 2px; padding: 8px 12px;
  border: 0; background: none; color: var(--vm-ink); text-align: left; cursor: pointer; transition: background-color .15s;
}
.mp-opt:hover, .mp-opt.is-active { background: var(--vm-surface-soft); }
.mp-opt.is-selected { background: var(--vm-primary-soft); }
.mp-opt.is-off { cursor: not-allowed; }
.mp-opt.is-off :deep(.mp-opt-name) { color: var(--vm-ink-faint); }
.mp-opt :deep(.mp-opt-off) { font-size: 11px; line-height: 1.3; color: var(--vm-amber-ink); }
.mp-opt :deep(.mp-opt-row) { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.mp-opt :deep(.mp-opt-name) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; color: var(--vm-ink); }
.mp-opt.is-selected :deep(.mp-opt-name) { font-weight: 600; color: var(--vm-link); }
.mp-opt :deep(.mp-opt-price) { flex-shrink: 0; font-size: 11px; color: var(--vm-ink-faint); font-variant-numeric: tabular-nums; }
.mp-opt :deep(.mp-opt-meta) { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 8px; }
.mp-opt :deep(.mp-opt-ctx) { font-size: 10.5px; color: var(--vm-ink-faint); }
.mp-opt :deep(.mp-kind) { padding: 1px 6px; border-radius: 4px; font-size: 10px; font-weight: 600; letter-spacing: .02em; }
.mp-opt :deep(.mp-kind--on) { background: var(--vm-primary-soft); color: var(--vm-link); }
.mp-opt :deep(.mp-kind--off) { background: var(--vm-surface-soft); color: var(--vm-ink-soft); }
.mp-opt :deep(.mp-cap) { display: inline-flex; align-items: center; gap: 3px; padding: 1px 6px; border-radius: 999px; font-size: 10px; font-weight: 500; }
.mp-opt :deep(.mp-cap--violet) { background: var(--vm-violet-soft); color: var(--vm-violet-ink); }
.mp-opt :deep(.mp-cap--blue) { background: var(--vm-primary-soft); color: var(--vm-link); }
.mp-opt :deep(.mp-cap--green) { background: var(--vm-green-soft); color: var(--vm-green-ink); }
.mp-opt :deep(.mp-cap--amber) { background: var(--vm-amber-soft); color: var(--vm-amber-ink); }
.mp-opt :deep(.mp-cap--teal) { background: var(--vm-teal-soft); color: var(--vm-teal-ink); }
.mp-opt :deep(.mp-cap--neutral) { background: var(--vm-surface-soft); color: var(--vm-ink-soft); }
.mp-more, .mp-other-toggle {
  width: 100%; min-height: 44px; display: flex; align-items: center; gap: 6px; padding: 8px 12px; border: 0;
  border-top: 1px solid var(--vm-line); background: none; color: var(--vm-link); font: inherit; font-size: 12px; font-weight: 600;
  text-align: left; cursor: pointer;
}
.mp-more:hover, .mp-other-toggle:hover { background: var(--vm-surface-soft); }
.mp-more:focus-visible, .mp-other-toggle:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: -2px; }
.mp-other-toggle { color: var(--vm-ink-soft); }
.mp-other-ic { width: 14px; height: 14px; transition: transform .15s; }
.mp-other-ic.is-open { transform: rotate(90deg); }
.mp-other-why { font-weight: 400; color: var(--vm-ink-faint); }
.mp-empty { padding: 32px 12px; text-align: center; font-size: 13px; color: var(--vm-ink-faint); }
.mp-loading { display: flex; flex-direction: column; gap: 8px; padding: 12px; }
.mp-skel { height: 32px; border-radius: 8px; background: var(--vm-surface-soft); animation: mp-pulse 1.2s ease-in-out infinite; }
.mp-loading-text { font-size: 12px; color: var(--vm-ink-soft); text-align: center; }
@keyframes mp-pulse { 50% { opacity: .55; } }
@media (prefers-reduced-motion: reduce) { .mp-skel { animation: none; } }
/* Below 640px the panel is exactly as wide as its field: a wider minimum ran past the field's card and made the
   page scroll sideways while the panel was open (owner's phone check, 2026-12-01). */
@media (max-width: 640px) { .mp-pop { min-width: 100%; } }
@media (pointer: coarse) { .mp-chip, .mp-back { min-height: 44px; } }
@media (prefers-reduced-motion: reduce) { .mp-trigger, .mp-chevron, .mp-chip, .mp-opt, .mp-prov, .mp-other-ic { transition: none; } }
</style>
