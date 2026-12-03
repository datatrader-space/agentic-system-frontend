<script setup>
// Help (ADM-1437): every guide to Training Data, from a first project to live cameras, organised like a docs site:
// a home with search, "Start here" and the categories, and each guide with the list of guides beside it and an
// "On this page" outline. The guides are AADML documentation pages kept in the backend (api/help.js); this page
// only reads and shows them. "#help" is the home, "#help/<guide>" a guide, "#help/<guide>/<heading>" a heading.
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import {
  ArrowLeft, ArrowRight, BookOpen, Cctv, Clock, Cpu, FolderOpen, GitBranch, LifeBuoy, Network, Rocket, ScanLine,
  Search, Server, ServerCog, Sparkles, Upload, Users, Workflow, Wrench, X, CreditCard, ChartNoAxesCombined,
} from 'lucide-vue-next';
import UiButton from './UiButton.vue';
import { classifyLink, getGuide, groupGuides, helpHref, listGuides, neighbours, readHelpHash, searchGuides } from '../api/help.js';
import { safeGuideHtml } from '../guideHtml.js';

const emit = defineEmits(['navigate']);

// How each category looks on the home page. A category the backend adds later still shows, with the book icon.
const CATEGORY_INFO = {
  'Get started': { icon: Rocket, blurb: 'What Training Data does, and your first model from start to finish.' },
  'Projects': { icon: FolderOpen, blurb: 'Pick the right kind of project, create it and keep it organised.' },
  'Add data': { icon: Upload, blurb: 'Photos, video, audio, text, tables and labelled datasets, from files, apps or a phone.' },
  'Label data': { icon: ScanLine, blurb: 'Label photos, recordings and text by hand or with AI, and review the work.' },
  'Datasets and versions': { icon: GitBranch, blurb: 'Freeze your labelled data into versions a model trains on.' },
  'Your machines': { icon: Server, blurb: 'Connect your own computer so AADML trains and runs models on it.' },
  'Train models': { icon: Cpu, blurb: 'Train each kind of model, follow the run and judge the result.' },
  'Models': { icon: Network, blurb: 'Your trained models, open models and ready-to-use models.' },
  'Serve and deploy': { icon: ServerCog, blurb: 'Run a model on a machine and call it from your app.' },
  'Cameras and streams': { icon: Cctv, blurb: 'Connect a camera, start a live stream and watch the detections.' },
  'Workflows': { icon: Workflow, blurb: 'Act on what a camera sees: alerts, counts, records and more.' },
  'Events and analytics': { icon: ChartNoAxesCombined, blurb: 'What your apps and cameras sent, and how your models did.' },
  'Agent': { icon: Sparkles, blurb: 'Ask the Training assistant to do the work for you.' },
  'Workspace and team': { icon: Users, blurb: 'Members and roles, notifications, the Trash and the Audit log.' },
  'Costs': { icon: CreditCard, blurb: 'What is charged, and where you see it.' },
  'Troubleshooting': { icon: Wrench, blurb: 'What a message means and what to do about it.' },
};
const infoOf = category => CATEGORY_INFO[category] || { icon: BookOpen, blurb: '' };

const guides = ref(null);          // null while loading
const listError = ref('');
const route = ref(readHelpHash(location.hash) || { slug: '', anchor: '' });
const query = ref('');
const navFilter = ref('');
const current = ref(null);         // the open guide: {slug, title, …, html}
const guideState = ref('idle');    // idle | loading | ready | missing | failed
const guideError = ref('');
const outline = ref([]);
const activeHeading = ref('');
const article = ref(null);
const cache = new Map();
let spy = null;

const groups = computed(() => groupGuides(guides.value || []));
const results = computed(() => searchGuides(guides.value || [], query.value));
const startHere = computed(() => (guides.value || []).filter(g => g.tags.includes('start-here')).sort((a, b) => a.order - b.order));
const navGroups = computed(() => {
  const q = navFilter.value.trim();
  if (!q) return groups.value;
  const found = new Set(searchGuides(guides.value || [], q).map(g => g.slug));
  return groups.value.map(g => ({ ...g, guides: g.guides.filter(x => found.has(x.slug)) })).filter(g => g.guides.length);
});
const pager = computed(() => neighbours(groups.value, route.value.slug));
const suggestions = computed(() => startHere.value.slice(0, 4));

async function loadList() {
  listError.value = '';
  try { guides.value = await listGuides(); }
  catch (error) { guides.value = guides.value || []; listError.value = `The guides could not be loaded: ${error.message}`; }
}

async function openGuide(slug, anchor) {
  if (!slug) { current.value = null; guideState.value = 'idle'; outline.value = []; spy?.disconnect(); return; }
  if (current.value?.slug === slug && guideState.value === 'ready') { scrollToHeading(anchor); return; }
  guideState.value = 'loading';
  guideError.value = '';
  try {
    const guide = cache.get(slug) || await getGuide(slug);
    if (!guide) { current.value = null; guideState.value = 'missing'; return; }
    cache.set(slug, guide);
    current.value = { ...guide, html: safeGuideHtml(guide.html) };
    guideState.value = 'ready';
    await nextTick();
    enhance();
    if (anchor) scrollToHeading(anchor); else window.scrollTo({ top: 0 });
  } catch (error) {
    current.value = null;
    guideState.value = error.status === 404 ? 'missing' : 'failed';
    guideError.value = error.message;
  }
}

function slugify(text) { return String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'section'; }

// After a guide is shown: its outline, its links, copy buttons on code and tables that scroll on a phone.
function enhance() {
  const root = article.value;
  if (!root) return;
  const seen = new Set();
  const items = [];
  root.querySelectorAll('h2, h3').forEach(h => {
    let id = h.id || slugify(h.textContent);
    while (seen.has(id)) id = `${id}-x`;
    seen.add(id);
    h.id = id;
    items.push({ id, text: h.textContent.trim(), level: h.tagName === 'H3' ? 3 : 2 });
  });
  outline.value = items;
  root.querySelectorAll('a[href]').forEach(a => {
    const link = classifyLink(a.getAttribute('href'));
    // A guide, an app page or an AADML page opens in this tab: never a target a sanitiser hook may have added.
    if (link.kind === 'guide' || link.kind === 'app' || link.kind === 'aadml') { a.removeAttribute('target'); a.removeAttribute('rel'); }
    if (link.kind === 'guide' || link.kind === 'app') a.setAttribute('href', link.hash);
    else if (link.kind === 'aadml') a.setAttribute('href', link.href);
    else if (link.kind === 'external') { a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noopener noreferrer'); }
    else a.replaceWith(document.createTextNode(a.textContent));
  });
  root.querySelectorAll('pre').forEach(pre => {
    if (pre.parentElement?.classList.contains('code-block')) return;
    const wrap = document.createElement('div');
    wrap.className = 'code-block';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'code-copy';
    button.textContent = 'Copy';
    button.setAttribute('aria-label', 'Copy this code');
    button.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(pre.innerText); button.textContent = 'Copied'; }
      catch { button.textContent = 'Select and copy'; }
      setTimeout(() => { button.textContent = 'Copy'; }, 1600);
    });
    pre.replaceWith(wrap);
    wrap.append(button, pre);
  });
  root.querySelectorAll('table').forEach(table => {
    if (table.parentElement?.classList.contains('table-scroll')) return;
    const wrap = document.createElement('div');
    wrap.className = 'table-scroll';
    wrap.tabIndex = 0;
    wrap.setAttribute('role', 'region');
    wrap.setAttribute('aria-label', 'Table');
    table.replaceWith(wrap);
    wrap.append(table);
  });
  spy?.disconnect();
  if ('IntersectionObserver' in window && items.length) {
    spy = new IntersectionObserver(entries => {
      const shown = entries.filter(e => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      if (shown) activeHeading.value = shown.target.id;
    }, { rootMargin: '-80px 0px -65% 0px' });
    items.forEach(i => { const el = document.getElementById(i.id); if (el) spy.observe(el); });
  }
  activeHeading.value = items[0]?.id || '';
}

function scrollToHeading(id) {
  if (!id) return;
  const el = document.getElementById(id);
  if (!el) return;
  const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'start' });
  activeHeading.value = id;
}

function goHeading(id) {
  // The address names the heading, so it can be shared, without opening the guide again.
  history.replaceState(null, '', `${location.pathname}${location.search}${helpHref(route.value.slug, id)}`);
  scrollToHeading(id);
}

function readRoute() {
  const next = readHelpHash(location.hash);
  if (!next) return;
  route.value = next;
}

function askAgent() { emit('navigate', 'agent'); }
function clearSearch() { query.value = ''; }
function goHome() { location.hash = helpHref(); }

watch(() => [route.value.slug, route.value.anchor], ([slug, anchor]) => { if (guides.value !== null || slug) openGuide(slug, anchor); });

onMounted(async () => {
  window.addEventListener('hashchange', readRoute);
  await loadList();
  openGuide(route.value.slug, route.value.anchor);
});
onUnmounted(() => { window.removeEventListener('hashchange', readRoute); spy?.disconnect(); });
</script>

<template>
  <section class="help" data-test="training-help">
    <!-- ── Home: search, Start here, categories ── -->
    <template v-if="!route.slug">
      <header class="help-hero">
        <div class="hero-copy">
          <p class="eyebrow">TRAINING DATA · HELP</p>
          <h1>How can we help?</h1>
          <p>Guides for every part of Training Data, from your first project to models that watch a live camera.</p>
        </div>
        <label class="hero-search" role="search">
          <Search :size="18" aria-hidden="true" />
          <span class="sr-only">Search the guides</span>
          <input v-model="query" type="search" placeholder="Search guides, e.g. “connect a camera” or “train on my machine”" autocomplete="off">
          <button v-if="query" class="icon-button" aria-label="Clear the search" @click="clearSearch"><X :size="16" /></button>
        </label>
      </header>

      <p v-if="listError" class="help-error" role="alert">{{ listError }} <UiButton @click="loadList">Try again</UiButton></p>

      <div v-if="guides === null" class="skeleton-grid" aria-busy="true" aria-label="Loading the guides">
        <div v-for="i in 6" :key="i" class="skeleton-card"><span></span><span></span><span></span></div>
      </div>

      <!-- Search results -->
      <section v-else-if="query.trim()" class="results" aria-labelledby="results-title">
        <h2 id="results-title" aria-live="polite">{{ results.length ? `${results.length} guide${results.length === 1 ? '' : 's'} for “${query.trim()}”` : `No guide matches “${query.trim()}”` }}</h2>
        <ul v-if="results.length" class="result-list">
          <li v-for="g in results" :key="g.slug">
            <a :href="helpHref(g.slug)" class="result">
              <span class="result-cat"><component :is="infoOf(g.category).icon" :size="14" aria-hidden="true" />{{ g.category }}</span>
              <strong>{{ g.title }}</strong>
              <span class="result-text">{{ g.excerpt }}</span>
            </a>
          </li>
        </ul>
        <div v-else class="no-results">
          <p>Try fewer or different words, such as “camera”, “machine”, “deploy” or “label”. Or start with one of these:</p>
          <ul><li v-for="g in suggestions" :key="g.slug"><a :href="helpHref(g.slug)">{{ g.title }}</a></li></ul>
          <UiButton @click="askAgent"><Sparkles :size="15" aria-hidden="true" />Ask the Agent instead</UiButton>
        </div>
      </section>

      <template v-else>
        <section v-if="startHere.length" class="start" aria-labelledby="start-title">
          <div class="section-head"><h2 id="start-title">Start here</h2><p>Your first model, in order. Each step is a short guide.</p></div>
          <ol class="start-steps">
            <li v-for="(g, i) in startHere" :key="g.slug">
              <a :href="helpHref(g.slug)" class="start-step">
                <span class="step-number" aria-hidden="true">{{ i + 1 }}</span>
                <strong>{{ g.title }}</strong>
                <span>{{ g.excerpt }}</span>
                <span class="step-more">Read <ArrowRight :size="13" aria-hidden="true" /></span>
              </a>
            </li>
          </ol>
        </section>

        <section class="categories" aria-labelledby="cat-title">
          <div class="section-head"><h2 id="cat-title">Browse by topic</h2><p>{{ (guides || []).length }} guides in {{ groups.length }} topics.</p></div>
          <div class="category-grid">
            <article v-for="g in groups" :key="g.category" class="category-card">
              <header>
                <span class="category-icon" aria-hidden="true"><component :is="infoOf(g.category).icon" :size="18" /></span>
                <div><h3>{{ g.category }}</h3><p v-if="infoOf(g.category).blurb">{{ infoOf(g.category).blurb }}</p></div>
              </header>
              <ul>
                <li v-for="guide in g.guides" :key="guide.slug"><a :href="helpHref(guide.slug)">{{ guide.title }}<ArrowRight :size="13" aria-hidden="true" /></a></li>
              </ul>
            </article>
          </div>
          <div v-if="guides && !guides.length && !listError" class="no-results"><p>No guides have been published yet.</p></div>
        </section>

        <section class="more-help" aria-label="More help">
          <span class="category-icon" aria-hidden="true"><LifeBuoy :size="18" /></span>
          <div><h2>Still stuck?</h2><p>The Agent knows your projects and can do the work with you, with your own role in each project.</p></div>
          <UiButton variant="primary" @click="askAgent"><Sparkles :size="15" aria-hidden="true" />Ask the Agent</UiButton>
        </section>
      </template>
    </template>

    <!-- ── One guide: guide list | guide | on this page ── -->
    <div v-else class="guide-layout">
      <aside class="guide-nav" aria-label="All guides">
        <a class="back-home" :href="helpHref()"><ArrowLeft :size="14" aria-hidden="true" />Help home</a>
        <label class="nav-search"><Search :size="14" aria-hidden="true" /><span class="sr-only">Filter the guides</span><input v-model="navFilter" type="search" placeholder="Filter guides" autocomplete="off"></label>
        <details class="nav-groups" open>
          <summary>All guides</summary>
          <nav>
            <div v-for="g in navGroups" :key="g.category" class="nav-group">
              <p class="nav-group-label">{{ g.category }}</p>
              <a v-for="guide in g.guides" :key="guide.slug" :href="helpHref(guide.slug)" :class="['nav-guide', { active: guide.slug === route.slug }]" :aria-current="guide.slug === route.slug ? 'page' : undefined">{{ guide.title }}</a>
            </div>
            <p v-if="!navGroups.length" class="nav-empty">No guide matches.</p>
          </nav>
        </details>
      </aside>

      <article class="guide-main" :aria-busy="guideState === 'loading'">
        <div v-if="guideState === 'loading'" class="guide-skeleton"><span></span><span></span><span></span><span></span></div>
        <div v-else-if="guideState === 'missing'" class="guide-missing">
          <BookOpen :size="28" aria-hidden="true" />
          <h1>This guide is not here</h1>
          <p>It may have moved or been renamed. Search the guides from the Help home.</p>
          <UiButton variant="primary" @click="goHome">Open the Help home</UiButton>
        </div>
        <div v-else-if="guideState === 'failed'" class="guide-missing" role="alert">
          <h1>The guide could not be loaded</h1>
          <p>{{ guideError }}</p>
          <UiButton @click="openGuide(route.slug, route.anchor)">Try again</UiButton>
        </div>
        <template v-else-if="current">
          <nav class="crumbs" aria-label="Breadcrumb"><a :href="helpHref()">Help</a><span aria-hidden="true">/</span><span>{{ current.category }}</span></nav>
          <h1 class="guide-title">{{ current.title }}</h1>
          <p v-if="current.excerpt" class="guide-lead">{{ current.excerpt }}</p>
          <p class="guide-meta"><Clock :size="13" aria-hidden="true" />{{ current.minutes }} min read</p>
          <!-- eslint-disable-next-line vue/no-v-html: sanitized by safeGuideHtml, links checked in enhance() -->
          <div ref="article" class="guide-body" v-html="current.html"></div>
          <nav class="pager" aria-label="Next and previous guides">
            <a v-if="pager.previous" :href="helpHref(pager.previous.slug)" class="pager-link"><small><ArrowLeft :size="12" aria-hidden="true" />Previous</small><strong>{{ pager.previous.title }}</strong></a>
            <span v-else></span>
            <a v-if="pager.next" :href="helpHref(pager.next.slug)" class="pager-link next"><small>Next<ArrowRight :size="12" aria-hidden="true" /></small><strong>{{ pager.next.title }}</strong></a>
          </nav>
          <section class="more-help compact" aria-label="More help">
            <div><h2>Did not find your answer?</h2><p>Ask the Agent: it can look at your project and do the step with you.</p></div>
            <UiButton @click="askAgent"><Sparkles :size="15" aria-hidden="true" />Ask the Agent</UiButton>
          </section>
        </template>
      </article>

      <aside v-if="guideState === 'ready' && outline.length > 1" class="guide-toc" aria-label="On this page">
        <p class="toc-title">On this page</p>
        <ul>
          <li v-for="item in outline" :key="item.id" :class="{ sub: item.level === 3 }">
            <a :href="helpHref(route.slug, item.id)" :class="{ active: activeHeading === item.id }" @click.prevent="goHeading(item.id)">{{ item.text }}</a>
          </li>
        </ul>
      </aside>
    </div>
  </section>
</template>

<style scoped>
.help { --help-ink:#0f172a; --help-body:#334155; --help-muted:#64748b; --help-line:#e2e8f0; color:var(--help-body); }
.sr-only { position:absolute; width:1px; height:1px; overflow:hidden; clip:rect(0 0 0 0); white-space:nowrap; }
.eyebrow { font-size:10px; letter-spacing:1.7px; font-weight:650; color:var(--aadml-primary); margin-bottom:10px; }

/* Home */
.help-hero { display:grid; grid-template-columns:minmax(0,1fr) minmax(280px,460px); gap:28px; align-items:end; padding:30px 32px; border:1px solid var(--aadml-soft); border-radius:12px; background:radial-gradient(ellipse at 90% 0,#2563eb22,transparent 60%),var(--aadml-tint); margin-bottom:32px; }
.help-hero h1 { font-size:28px; color:var(--help-ink); }
.help-hero p { font-size:14px; margin-top:8px; color:var(--help-body); max-width:58ch; }
.hero-search { display:flex; align-items:center; gap:10px; background:#fff; border:1px solid #cbd5e1; border-radius:10px; padding:0 8px 0 14px; color:var(--help-muted); box-shadow:0 2px 8px #0f172a08; }
.hero-search:focus-within { outline:3px solid var(--aadml-outline); border-color:var(--aadml-primary); }
.hero-search input { flex:1; min-width:0; border:0; outline:none; background:transparent; padding:14px 0; font-size:14px; color:var(--help-ink); }
/* The page has its own clear button: the browser's own one of a search field would show a second. */
.help input[type=search]::-webkit-search-cancel-button { -webkit-appearance:none; appearance:none; }
.help-error { display:flex; align-items:center; gap:12px; flex-wrap:wrap; padding:12px 16px; border:1px solid #fecaca; background:#fef2f2; color:#991b1b; border-radius:8px; margin-bottom:20px; font-size:13px; }
.section-head { display:flex; align-items:baseline; justify-content:space-between; gap:16px; flex-wrap:wrap; margin-bottom:16px; }
.section-head h2 { font-size:18px; color:var(--help-ink); }
.section-head p { font-size:13px; }
.start { margin-bottom:36px; }
.start-steps { list-style:none; padding:0; margin:0; display:grid; grid-template-columns:repeat(auto-fit,minmax(200px,1fr)); gap:14px; }
.start-step { display:flex; flex-direction:column; gap:8px; height:100%; padding:18px; background:#fff; border:1px solid var(--help-line); border-radius:11px; transition:border-color .18s, box-shadow .18s; }
.start-step:hover { border-color:var(--aadml-outline); box-shadow:0 6px 18px #2563eb12; }
.start-step strong { font-size:14px; color:var(--help-ink); }
.start-step span { font-size:13px; line-height:1.55; color:var(--help-muted); }
.step-number { display:grid; place-items:center; width:26px; height:26px; border-radius:50%; background:var(--aadml-soft); color:var(--aadml-primary-dark)!important; font-weight:650; font-size:12px!important; }
.step-more { margin-top:auto; display:inline-flex; align-items:center; gap:4px; color:var(--aadml-primary)!important; font-weight:550; font-size:12px!important; }
.category-grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(290px,1fr)); gap:16px; }
.category-card { background:#fff; border:1px solid var(--help-line); border-radius:12px; padding:18px; }
.category-card header { display:flex; gap:12px; align-items:flex-start; padding-bottom:12px; margin-bottom:8px; border-bottom:1px solid #f1f5f9; }
.category-card h3 { font-size:15px; color:var(--help-ink); }
.category-card header p { font-size:12.5px; line-height:1.5; margin-top:3px; }
.category-icon { display:grid; place-items:center; flex-shrink:0; width:36px; height:36px; border-radius:9px; background:var(--aadml-soft); color:var(--aadml-primary); border:1px solid var(--aadml-outline); }
.category-card ul { list-style:none; margin:0; padding:0; }
.category-card li a { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:8px 6px; border-radius:6px; font-size:13.5px; color:var(--help-body); }
.category-card li a svg { color:#94a3b8; transition:transform .18s, color .18s; }
.category-card li a:hover { background:var(--aadml-tint); color:var(--aadml-primary-dark); }
.category-card li a:hover svg { color:var(--aadml-primary); transform:translateX(2px); }
.more-help { display:flex; align-items:center; gap:16px; margin-top:32px; padding:20px 22px; border:1px solid var(--help-line); border-radius:12px; background:#fff; }
.more-help > div { flex:1; }
.more-help h2 { font-size:16px; color:var(--help-ink); }
.more-help p { font-size:13px; margin-top:4px; }
.more-help.compact { margin-top:40px; background:var(--aadml-tint); border-color:var(--aadml-soft); }
.results h2 { font-size:16px; color:var(--help-ink); margin-bottom:14px; }
.result-list { list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:10px; }
.result { display:flex; flex-direction:column; gap:5px; padding:14px 16px; background:#fff; border:1px solid var(--help-line); border-radius:10px; }
.result:hover { border-color:var(--aadml-outline); background:var(--aadml-tint); }
.result strong { font-size:15px; color:var(--help-ink); }
.result-cat { display:inline-flex; gap:6px; align-items:center; font-size:11px; font-weight:600; color:var(--aadml-primary); }
.result-text { font-size:13px; color:var(--help-muted); line-height:1.55; }
.no-results { padding:22px; border:1px dashed var(--aadml-outline); border-radius:10px; background:#fff; }
.no-results p { font-size:13px; }
.no-results ul { margin:10px 0 16px; padding-left:18px; font-size:13.5px; }
.no-results a { color:var(--aadml-primary); }
.skeleton-grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(290px,1fr)); gap:16px; }
.skeleton-card { display:flex; flex-direction:column; gap:10px; padding:18px; border:1px solid var(--help-line); border-radius:12px; background:#fff; }
.skeleton-card span, .guide-skeleton span { display:block; height:12px; border-radius:6px; background:linear-gradient(90deg,#f1f5f9,#e2e8f0,#f1f5f9); background-size:200% 100%; animation:shine 1.3s infinite; }
.skeleton-card span:first-child { width:45%; height:16px; }
.skeleton-card span:last-child { width:70%; }
@keyframes shine { to { background-position:-200% 0; } }

/* One guide */
.guide-layout { display:grid; grid-template-columns:230px minmax(0,1fr) 210px; gap:36px; align-items:start; }
.guide-nav { position:sticky; top:16px; max-height:calc(100vh - 32px); overflow:auto; padding-right:4px; }
.back-home { display:inline-flex; align-items:center; gap:6px; font-size:12.5px; font-weight:550; color:var(--aadml-primary); padding:6px 0; margin-bottom:10px; }
.nav-search { display:flex; align-items:center; gap:7px; border:1px solid var(--help-line); background:#fff; border-radius:8px; padding:0 10px; color:var(--help-muted); margin-bottom:14px; }
.nav-search:focus-within { outline:2px solid var(--aadml-outline); }
.nav-search input { border:0; outline:none; background:transparent; padding:9px 0; font-size:13px; width:100%; min-width:0; }
.nav-groups summary { display:none; }
.nav-group { margin-bottom:16px; }
.nav-group-label { font-size:10.5px; letter-spacing:1.2px; text-transform:uppercase; font-weight:650; color:#475569; margin:0 0 6px 8px; }
.nav-guide { display:block; font-size:13px; line-height:1.4; padding:7px 8px; border-radius:6px; color:var(--help-body); border-left:2px solid transparent; }
.nav-guide:hover { background:#f1f5f9; color:var(--help-ink); }
.nav-guide.active { background:var(--aadml-soft); color:var(--aadml-primary-dark); border-left-color:var(--aadml-primary); font-weight:600; }
.nav-empty { font-size:12px; padding:0 8px; }
.guide-main { min-width:0; max-width:760px; }
.crumbs { display:flex; gap:8px; font-size:12px; color:var(--help-muted); margin-bottom:12px; }
.crumbs a { color:var(--aadml-primary); }
.guide-title { font-size:30px; color:var(--help-ink); line-height:1.2; }
.guide-lead { font-size:16px; line-height:1.6; color:var(--help-body); margin-top:10px; }
.guide-meta { display:flex; align-items:center; gap:6px; font-size:12px; color:var(--help-muted); margin:12px 0 26px; padding-bottom:20px; border-bottom:1px solid var(--help-line); }
.guide-skeleton { display:flex; flex-direction:column; gap:14px; }
.guide-skeleton span:first-child { height:28px; width:55%; }
.guide-skeleton span:nth-child(2) { width:85%; }
.guide-skeleton span:nth-child(3) { width:75%; }
.guide-missing { display:flex; flex-direction:column; align-items:flex-start; gap:12px; padding:30px; border:1px dashed var(--aadml-outline); border-radius:12px; background:#fff; color:var(--aadml-primary); }
.guide-missing h1 { font-size:22px; color:var(--help-ink); }
.pager { display:grid; grid-template-columns:1fr 1fr; gap:14px; margin-top:44px; padding-top:22px; border-top:1px solid var(--help-line); }
.pager-link { display:flex; flex-direction:column; gap:4px; padding:14px 16px; border:1px solid var(--help-line); border-radius:10px; background:#fff; }
.pager-link:hover { border-color:var(--aadml-outline); background:var(--aadml-tint); }
.pager-link.next { text-align:right; align-items:flex-end; }
.pager-link small { display:inline-flex; align-items:center; gap:4px; font-size:11.5px; color:var(--help-muted); }
.pager-link strong { font-size:14px; color:var(--aadml-primary-dark); }
.guide-toc { position:sticky; top:16px; max-height:calc(100vh - 32px); overflow:auto; }
.toc-title { font-size:10.5px; letter-spacing:1.2px; text-transform:uppercase; font-weight:650; color:#475569; margin-bottom:8px; }
.guide-toc ul { list-style:none; margin:0; padding:0; border-left:1px solid var(--help-line); }
.guide-toc li a { display:block; font-size:12.5px; line-height:1.4; padding:5px 10px; margin-left:-1px; border-left:2px solid transparent; color:var(--help-muted); }
.guide-toc li.sub a { padding-left:22px; font-size:12px; }
.guide-toc li a:hover { color:var(--help-ink); }
.guide-toc li a.active { color:var(--aadml-primary-dark); border-left-color:var(--aadml-primary); font-weight:600; }

/* The guide's own text (rendered Markdown). */
.guide-body { font-size:15px; line-height:1.75; color:var(--help-body); }
.guide-body :deep(h2) { font-size:21px; color:var(--help-ink); margin:38px 0 12px; scroll-margin-top:20px; letter-spacing:-.02em; }
.guide-body :deep(h3) { font-size:16.5px; color:var(--help-ink); margin:28px 0 8px; scroll-margin-top:20px; }
.guide-body :deep(h4) { font-size:14.5px; color:var(--help-ink); margin:22px 0 6px; }
.guide-body :deep(p) { margin:0 0 14px; color:var(--help-body); line-height:1.75; }
.guide-body :deep(ul), .guide-body :deep(ol) { margin:0 0 16px; padding-left:22px; }
.guide-body :deep(li) { margin:5px 0; }
.guide-body :deep(li > p) { margin:0 0 6px; }
.guide-body :deep(a) { color:var(--aadml-primary); text-decoration:underline; text-underline-offset:2px; text-decoration-color:#93c5fd; }
.guide-body :deep(a:hover) { text-decoration-color:currentColor; }
.guide-body :deep(strong) { color:var(--help-ink); font-weight:620; }
.guide-body :deep(code) { font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; font-size:.86em; background:#f1f5f9; border:1px solid #e2e8f0; border-radius:5px; padding:1px 5px; color:#0f172a; }
.guide-body :deep(kbd) { font-family:inherit; font-size:.82em; border:1px solid #cbd5e1; border-bottom-width:2px; border-radius:5px; padding:1px 6px; background:#fff; color:var(--help-ink); }
.guide-body :deep(.code-block) { position:relative; margin:0 0 18px; }
.guide-body :deep(pre) { margin:0; background:#0f172a; color:#e2e8f0; border-radius:10px; padding:16px 18px; padding-top:34px; overflow-x:auto; font-size:13px; line-height:1.6; }
.guide-body :deep(pre code) { background:none; border:0; padding:0; color:inherit; font-size:inherit; }
.guide-body :deep(.code-copy) { position:absolute; top:8px; right:8px; font-size:11px; font-weight:550; color:#cbd5e1; background:#1e293b; border:1px solid #334155; border-radius:6px; padding:3px 9px; min-height:24px; }
.guide-body :deep(.code-copy:hover) { color:#fff; background:#334155; }
.guide-body :deep(blockquote) { margin:0 0 18px; padding:12px 16px; border-left:3px solid var(--aadml-primary); background:var(--aadml-tint); border-radius:0 8px 8px 0; }
.guide-body :deep(blockquote p) { margin:0; }
.guide-body :deep(blockquote p + p) { margin-top:8px; }
.guide-body :deep(.table-scroll) { overflow-x:auto; margin:0 0 18px; border:1px solid var(--help-line); border-radius:10px; }
.guide-body :deep(table) { border-collapse:collapse; width:100%; font-size:13.5px; line-height:1.55; }
.guide-body :deep(th) { background:#f8fafc; text-align:left; font-weight:620; color:var(--help-ink); }
.guide-body :deep(th), .guide-body :deep(td) { padding:9px 12px; border-bottom:1px solid var(--help-line); vertical-align:top; }
.guide-body :deep(tr:last-child td) { border-bottom:0; }
.guide-body :deep(hr) { border:0; border-top:1px solid var(--help-line); margin:28px 0; }

@media (max-width:1240px) {
  .guide-layout { grid-template-columns:220px minmax(0,1fr); }
  .guide-toc { display:none; }
}
@media (max-width:900px) {
  .help-hero { grid-template-columns:1fr; padding:24px; }
  .guide-layout { grid-template-columns:1fr; gap:18px; }
  .guide-nav { position:static; max-height:none; overflow:visible; }
  .nav-groups { border:1px solid var(--help-line); border-radius:10px; background:#fff; padding:4px 10px; }
  .nav-groups summary { display:list-item; cursor:pointer; padding:10px 2px; font-size:13px; font-weight:600; color:var(--help-ink); }
  .nav-groups nav { padding-bottom:8px; }
}
@media (max-width:700px) {
  .help-hero h1 { font-size:24px; }
  .guide-title { font-size:24px; }
  .guide-body { font-size:16px; }
  .pager { grid-template-columns:1fr; }
  .more-help { flex-direction:column; align-items:flex-start; }
  .category-grid, .skeleton-grid { grid-template-columns:1fr; }
}
@media (prefers-reduced-motion: reduce) {
  .skeleton-card span, .guide-skeleton span { animation:none; }
  .category-card li a svg, .start-step { transition:none; }
}
</style>
