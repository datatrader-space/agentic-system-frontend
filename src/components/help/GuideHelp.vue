<script setup>
// In-app Help (ADM-1437 Training Data, ADM-1444 Video Studio): every guide to one product, organised like a docs site: a
// home with search, "Start here" and the topics, and each guide with the list of guides beside it and an "On this page"
// outline. The guides are AADML documentation pages kept in the backend (help/guides.js); this page only reads and
// shows them. "#<prefix>" is the home, "#<prefix>/<guide>" a guide, "#<prefix>/<guide>/<heading>" a heading.
// A product gives its section, prefix, page path, API call, topic icons and words; nothing here is product-specific.
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { ArrowLeft, ArrowRight, BookOpen, Clock, LifeBuoy, Search, Sparkles, X } from 'lucide-vue-next';
import { classifyLink, getGuide, groupGuides, helpHref, listGuides, neighbours, readHelpHash, searchGuides } from '../../help/guides.js';
import { safeGuideHtml } from '../../help/guideHtml.js';

const props = defineProps({
  section: { type: String, required: true },          // the guides' parent slug in the docs backend
  prefix: { type: String, default: 'help' },          // the address prefix: #<prefix>/<guide>
  appPath: { type: String, default: '' },             // where this Help page lives, e.g. /dashboard/video-studio/help
  getJson: { type: Function, required: true },        // the product's GET of a path under /api
  openPath: { type: Function, default: null },        // opens an AADML path in this app (router.push); none: a plain link
  categories: { type: Object, default: () => ({}) },  // topic name -> { icon, blurb }
  eyebrow: { type: String, default: 'HELP' },
  heading: { type: String, default: 'How can we help?' },
  lead: { type: String, default: '' },
  searchPlaceholder: { type: String, default: 'Search guides' },
  askTitle: { type: String, default: 'Still stuck?' },
  askText: { type: String, default: '' },
  askLabel: { type: String, default: 'Ask the Agent' },
});
const emit = defineEmits(['ask']);

// A topic the backend adds later still shows, with the book icon.
const infoOf = category => props.categories[category] || { icon: BookOpen, blurb: '' };
const href = (slug = '', anchor = '') => helpHref(slug, anchor, props.prefix);

const guides = ref(null);          // null while loading
const listError = ref('');
const route = ref(readHelpHash(location.hash, props.prefix) || { slug: '', anchor: '' });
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
  try { guides.value = await listGuides(props.section, props.getJson); }
  catch (error) { guides.value = guides.value || []; listError.value = `The guides could not be loaded: ${wordsOf(error)}`; }
}

async function openGuide(slug, anchor) {
  if (!slug) { current.value = null; guideState.value = 'idle'; outline.value = []; spy?.disconnect(); return; }
  if (current.value?.slug === slug && guideState.value === 'ready') { scrollToHeading(anchor); return; }
  guideState.value = 'loading';
  guideError.value = '';
  let guide;
  try {
    guide = cache.get(slug) || await getGuide(props.section, slug, props.getJson);
  } catch (error) {
    current.value = null;
    guideState.value = statusOf(error) === 404 ? 'missing' : 'failed';
    guideError.value = wordsOf(error);
    return;
  }
  if (!guide) { current.value = null; guideState.value = 'missing'; return; }
  cache.set(slug, guide);
  current.value = { ...guide, html: safeGuideHtml(guide.html) };
  guideState.value = 'ready';
  // The guide is shown; what follows only polishes it, and never turns a shown guide into an error.
  await nextTick();
  enhance();
  // The page may scroll inside its own container (the Studio's), so the Help itself is brought to the top.
  if (anchor) scrollToHeading(anchor); else article.value?.closest('.help')?.scrollIntoView?.({ block: 'start' });
}

// A product's API call fails its own way: fetch-style (status, message) or axios-style (response.status, response.data).
const statusOf = error => error?.status ?? error?.response?.status;
function wordsOf(error) {
  const body = error?.response?.data;
  const said = typeof body?.error === 'string' ? body.error : body?.error?.message || body?.detail;
  return String(said || error?.message || 'Something went wrong.').slice(0, 300);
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
    const link = classifyLink(a.getAttribute('href'), { prefix: props.prefix, appPath: props.appPath });
    // A guide, an app page or an AADML page opens in this tab: never a target a sanitiser hook may have added.
    if (link.kind === 'guide' || link.kind === 'app' || link.kind === 'aadml') { a.removeAttribute('target'); a.removeAttribute('rel'); }
    if (link.kind === 'guide' || link.kind === 'app') a.setAttribute('href', link.hash);
    else if (link.kind === 'aadml') {
      a.setAttribute('href', link.href);
      // An AADML page opens inside this app (no reload) when the product can route it.
      if (props.openPath) a.addEventListener('click', event => { if (event.metaKey || event.ctrlKey || event.shiftKey || event.button) return; event.preventDefault(); props.openPath(link.href); });
    }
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
  el.scrollIntoView?.({ behavior: still ? 'auto' : 'smooth', block: 'start' });
  activeHeading.value = id;
}

function goHeading(id) {
  // The address names the heading, so it can be shared, without opening the guide again.
  history.replaceState(history.state, '', `${location.pathname}${location.search}${href(route.value.slug, id)}`);
  scrollToHeading(id);
}

function readRoute() {
  // No hash at all is the Help home too (Back to the bare Help address).
  const next = readHelpHash(location.hash, props.prefix) || (location.hash ? null : { slug: '', anchor: '' });
  if (!next) return;
  route.value = next;
}

function askAgent() { emit('ask'); }
function clearSearch() { query.value = ''; }
function goHome() { location.hash = href(); }

watch(() => [route.value.slug, route.value.anchor], ([slug, anchor]) => { if (guides.value !== null || slug) openGuide(slug, anchor); });

onMounted(async () => {
  window.addEventListener('hashchange', readRoute);
  await loadList();
  openGuide(route.value.slug, route.value.anchor);
});
onUnmounted(() => { window.removeEventListener('hashchange', readRoute); spy?.disconnect(); });
</script>

<template>
  <section class="help" data-test="guide-help">
    <!-- ── Home: search, Start here, categories ── -->
    <template v-if="!route.slug">
      <header class="help-hero">
        <div class="hero-copy">
          <p class="eyebrow">{{ eyebrow }}</p>
          <h1>{{ heading }}</h1>
          <p v-if="lead">{{ lead }}</p>
        </div>
        <label class="hero-search" role="search">
          <Search :size="18" aria-hidden="true" />
          <span class="sr-only">Search the guides</span>
          <input v-model="query" type="search" :placeholder="searchPlaceholder" autocomplete="off">
          <button v-if="query" class="icon-button" aria-label="Clear the search" @click="clearSearch"><X :size="16" /></button>
        </label>
      </header>

      <p v-if="listError" class="help-error" role="alert">{{ listError }} <button type="button" class="gh-btn" @click="loadList">Try again</button></p>

      <div v-if="guides === null" class="skeleton-grid" aria-busy="true" aria-label="Loading the guides">
        <div v-for="i in 6" :key="i" class="skeleton-card"><span></span><span></span><span></span></div>
      </div>

      <!-- Search results -->
      <section v-else-if="query.trim()" class="results" aria-labelledby="results-title">
        <h2 id="results-title" aria-live="polite">{{ results.length ? `${results.length} guide${results.length === 1 ? '' : 's'} for “${query.trim()}”` : `No guide matches “${query.trim()}”` }}</h2>
        <ul v-if="results.length" class="result-list">
          <li v-for="g in results" :key="g.slug">
            <a :href="href(g.slug)" class="result">
              <span class="result-cat"><component :is="infoOf(g.category).icon" :size="14" aria-hidden="true" />{{ g.category }}</span>
              <strong>{{ g.title }}</strong>
              <span class="result-text">{{ g.excerpt }}</span>
            </a>
          </li>
        </ul>
        <div v-else class="no-results">
          <p>Try fewer or different words, such as “camera”, “machine”, “deploy” or “label”. Or start with one of these:</p>
          <ul><li v-for="g in suggestions" :key="g.slug"><a :href="href(g.slug)">{{ g.title }}</a></li></ul>
          <button type="button" class="gh-btn" @click="askAgent"><Sparkles :size="15" aria-hidden="true" />{{ askLabel }}</button>
        </div>
      </section>

      <template v-else>
        <section v-if="startHere.length" class="start" aria-labelledby="start-title">
          <div class="section-head"><h2 id="start-title">Start here</h2><p>Your first model, in order. Each step is a short guide.</p></div>
          <ol class="start-steps">
            <li v-for="(g, i) in startHere" :key="g.slug">
              <a :href="href(g.slug)" class="start-step">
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
                <li v-for="guide in g.guides" :key="guide.slug"><a :href="href(guide.slug)">{{ guide.title }}<ArrowRight :size="13" aria-hidden="true" /></a></li>
              </ul>
            </article>
          </div>
          <div v-if="guides && !guides.length && !listError" class="no-results"><p>No guides have been published yet.</p></div>
        </section>

        <!-- What only the product can show, live (Video Studio: the person's own models and Try it recipes). -->
        <slot name="home" />

        <section class="more-help" aria-label="More help">
          <span class="category-icon" aria-hidden="true"><LifeBuoy :size="18" /></span>
          <div><h2>{{ askTitle }}</h2><p v-if="askText">{{ askText }}</p></div>
          <button type="button" class="gh-btn gh-btn--primary" @click="askAgent"><Sparkles :size="15" aria-hidden="true" />{{ askLabel }}</button>
        </section>
      </template>
    </template>

    <!-- ── One guide: guide list | guide | on this page ── -->
    <div v-else class="guide-layout">
      <aside class="guide-nav" aria-label="All guides">
        <a class="back-home" :href="href()"><ArrowLeft :size="14" aria-hidden="true" />Help home</a>
        <label class="nav-search"><Search :size="14" aria-hidden="true" /><span class="sr-only">Filter the guides</span><input v-model="navFilter" type="search" placeholder="Filter guides" autocomplete="off"></label>
        <details class="nav-groups" open>
          <summary>All guides</summary>
          <nav>
            <div v-for="g in navGroups" :key="g.category" class="nav-group">
              <p class="nav-group-label">{{ g.category }}</p>
              <a v-for="guide in g.guides" :key="guide.slug" :href="href(guide.slug)" :class="['nav-guide', { active: guide.slug === route.slug }]" :aria-current="guide.slug === route.slug ? 'page' : undefined">{{ guide.title }}</a>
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
          <button type="button" class="gh-btn gh-btn--primary" @click="goHome">Open the Help home</button>
        </div>
        <div v-else-if="guideState === 'failed'" class="guide-missing" role="alert">
          <h1>The guide could not be loaded</h1>
          <p>{{ guideError }}</p>
          <button type="button" class="gh-btn" @click="openGuide(route.slug, route.anchor)">Try again</button>
        </div>
        <template v-else-if="current">
          <nav class="crumbs" aria-label="Breadcrumb"><a :href="href()">Help</a><span aria-hidden="true">/</span><span>{{ current.category }}</span></nav>
          <h1 class="guide-title">{{ current.title }}</h1>
          <p v-if="current.excerpt" class="guide-lead">{{ current.excerpt }}</p>
          <p class="guide-meta"><Clock :size="13" aria-hidden="true" />{{ current.minutes }} min read</p>
          <!-- eslint-disable-next-line vue/no-v-html: sanitized by safeGuideHtml, links checked in enhance() -->
          <div ref="article" class="guide-body" v-html="current.html"></div>
          <nav class="pager" aria-label="Next and previous guides">
            <a v-if="pager.previous" :href="href(pager.previous.slug)" class="pager-link"><small><ArrowLeft :size="12" aria-hidden="true" />Previous</small><strong>{{ pager.previous.title }}</strong></a>
            <span v-else></span>
            <a v-if="pager.next" :href="href(pager.next.slug)" class="pager-link next"><small>Next<ArrowRight :size="12" aria-hidden="true" /></small><strong>{{ pager.next.title }}</strong></a>
          </nav>
          <section class="more-help compact" aria-label="More help">
            <div><h2>Did not find your answer?</h2><p v-if="askText">{{ askText }}</p></div>
            <button type="button" class="gh-btn" @click="askAgent"><Sparkles :size="15" aria-hidden="true" />{{ askLabel }}</button>
          </section>
        </template>
      </article>

      <aside v-if="guideState === 'ready' && outline.length > 1" class="guide-toc" aria-label="On this page">
        <p class="toc-title">On this page</p>
        <ul>
          <li v-for="item in outline" :key="item.id" :class="{ sub: item.level === 3 }">
            <a :href="href(route.slug, item.id)" :class="{ active: activeHeading === item.id }" @click.prevent="goHeading(item.id)">{{ item.text }}</a>
          </li>
        </ul>
      </aside>
    </div>
  </section>
</template>

<style scoped>
/* Every colour is a token: the AADML theme (--vm-*, light or dark) where the page has it, else the light defaults. */
.help {
  --help-ink: var(--vm-ink, #0f172a); --help-body: var(--vm-ink, #334155); --help-muted: var(--vm-ink-soft, #64748b);
  --help-line: var(--vm-line-2, #e2e8f0); --help-line-strong: var(--vm-line, #cbd5e1);
  --gh-surface: var(--vm-surface, #fff); --gh-soft: var(--vm-surface-soft, #f1f5f9);
  --gh-accent: var(--vm-primary, var(--aadml-primary, #2563eb)); --gh-accent-strong: var(--vm-primary-d, var(--aadml-primary-dark, #1d4ed8));
  --gh-accent-soft: var(--vm-primary-soft, var(--aadml-soft, #eff6ff)); --gh-accent-line: var(--vm-primary-line, var(--aadml-outline, #bfdbfe));
  --gh-tint: var(--vm-surface-soft, var(--aadml-tint, #f8fbff)); --gh-link: var(--vm-link, var(--aadml-primary, #2563eb));
  color: var(--help-body);
}
.gh-btn { display:inline-flex; align-items:center; justify-content:center; gap:8px; min-height:38px; padding:9px 15px; border-radius:8px; border:1px solid var(--help-line-strong); background:var(--gh-surface); color:var(--help-ink); font:inherit; font-size:13px; font-weight:550; cursor:pointer; transition:background .15s, border-color .15s; }
.gh-btn:hover { background:var(--gh-tint); border-color:var(--gh-accent-line); }
.gh-btn:focus-visible { outline:3px solid var(--gh-accent-line); outline-offset:2px; }
.gh-btn--primary { background:var(--gh-accent); border-color:var(--gh-accent); color:#fff; }
.gh-btn--primary:hover { background:var(--gh-accent-strong); border-color:var(--gh-accent-strong); }
.sr-only { position:absolute; width:1px; height:1px; overflow:hidden; clip:rect(0 0 0 0); white-space:nowrap; }
.eyebrow { font-size:10px; letter-spacing:1.7px; font-weight:650; color:var(--gh-accent); margin-bottom:10px; }

/* Home */
.help-hero { display:grid; grid-template-columns:minmax(0,1fr) minmax(280px,460px); gap:28px; align-items:end; padding:30px 32px; border:1px solid var(--gh-accent-soft); border-radius:12px; background:radial-gradient(ellipse at 90% 0,#2563eb22,transparent 60%),var(--gh-tint); margin-bottom:32px; }
.help-hero h1 { font-size:28px; color:var(--help-ink); }
.help-hero p { font-size:14px; margin-top:8px; color:var(--help-body); max-width:58ch; }
.hero-search { display:flex; align-items:center; gap:10px; background:var(--gh-surface); border:1px solid var(--help-line-strong); border-radius:10px; padding:0 8px 0 14px; color:var(--help-muted); box-shadow:0 2px 8px #0f172a08; }
.hero-search:focus-within { outline:3px solid var(--gh-accent-line); border-color:var(--gh-accent); }
.hero-search input { flex:1; min-width:0; border:0; outline:none; background:transparent; padding:14px 0; font-size:14px; color:var(--help-ink); }
/* The page has its own clear button: the browser's own one of a search field would show a second. */
.help input[type=search]::-webkit-search-cancel-button { -webkit-appearance:none; appearance:none; }
.help-error { display:flex; align-items:center; gap:12px; flex-wrap:wrap; padding:12px 16px; border:1px solid #fecaca; background:#fef2f2; color:#991b1b; border-radius:8px; margin-bottom:20px; font-size:13px; }
.section-head { display:flex; align-items:baseline; justify-content:space-between; gap:16px; flex-wrap:wrap; margin-bottom:16px; }
.section-head h2 { font-size:18px; color:var(--help-ink); }
.section-head p { font-size:13px; }
.start { margin-bottom:36px; }
.start-steps { list-style:none; padding:0; margin:0; display:grid; grid-template-columns:repeat(auto-fit,minmax(200px,1fr)); gap:14px; }
.start-step { display:flex; flex-direction:column; gap:8px; height:100%; padding:18px; background:var(--gh-surface); border:1px solid var(--help-line); border-radius:11px; transition:border-color .18s, box-shadow .18s; }
.start-step:hover { border-color:var(--gh-accent-line); box-shadow:0 6px 18px #2563eb12; }
.start-step strong { font-size:14px; color:var(--help-ink); }
.start-step span { font-size:13px; line-height:1.55; color:var(--help-muted); }
.step-number { display:grid; place-items:center; width:26px; height:26px; border-radius:50%; background:var(--gh-accent-soft); color:var(--gh-accent-strong)!important; font-weight:650; font-size:12px!important; }
.step-more { margin-top:auto; display:inline-flex; align-items:center; gap:4px; color:var(--gh-accent)!important; font-weight:550; font-size:12px!important; }
.category-grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(290px,1fr)); gap:16px; }
.category-card { background:var(--gh-surface); border:1px solid var(--help-line); border-radius:12px; padding:18px; }
.category-card header { display:flex; gap:12px; align-items:flex-start; padding-bottom:12px; margin-bottom:8px; border-bottom:1px solid var(--gh-soft); }
.category-card h3 { font-size:15px; color:var(--help-ink); }
.category-card header p { font-size:12.5px; line-height:1.5; margin-top:3px; }
.category-icon { display:grid; place-items:center; flex-shrink:0; width:36px; height:36px; border-radius:9px; background:var(--gh-accent-soft); color:var(--gh-accent); border:1px solid var(--gh-accent-line); }
.category-card ul { list-style:none; margin:0; padding:0; }
.category-card li a { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:8px 6px; border-radius:6px; font-size:13.5px; color:var(--help-body); }
.category-card li a svg { color:var(--help-muted); transition:transform .18s, color .18s; }
.category-card li a:hover { background:var(--gh-tint); color:var(--gh-accent-strong); }
.category-card li a:hover svg { color:var(--gh-accent); transform:translateX(2px); }
.more-help { display:flex; align-items:center; gap:16px; margin-top:32px; padding:20px 22px; border:1px solid var(--help-line); border-radius:12px; background:var(--gh-surface); }
.more-help > div { flex:1; }
.more-help h2 { font-size:16px; color:var(--help-ink); }
.more-help p { font-size:13px; margin-top:4px; }
.more-help.compact { margin-top:40px; background:var(--gh-tint); border-color:var(--gh-accent-soft); }
.results h2 { font-size:16px; color:var(--help-ink); margin-bottom:14px; }
.result-list { list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:10px; }
.result { display:flex; flex-direction:column; gap:5px; padding:14px 16px; background:var(--gh-surface); border:1px solid var(--help-line); border-radius:10px; }
.result:hover { border-color:var(--gh-accent-line); background:var(--gh-tint); }
.result strong { font-size:15px; color:var(--help-ink); }
.result-cat { display:inline-flex; gap:6px; align-items:center; font-size:11px; font-weight:600; color:var(--gh-accent); }
.result-text { font-size:13px; color:var(--help-muted); line-height:1.55; }
.no-results { padding:22px; border:1px dashed var(--gh-accent-line); border-radius:10px; background:var(--gh-surface); }
.no-results p { font-size:13px; }
.no-results ul { margin:10px 0 16px; padding-left:18px; font-size:13.5px; }
.no-results a { color:var(--gh-accent); }
.skeleton-grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(290px,1fr)); gap:16px; }
.skeleton-card { display:flex; flex-direction:column; gap:10px; padding:18px; border:1px solid var(--help-line); border-radius:12px; background:var(--gh-surface); }
.skeleton-card span, .guide-skeleton span { display:block; height:12px; border-radius:6px; background:linear-gradient(90deg,var(--gh-soft),var(--help-line),var(--gh-soft)); background-size:200% 100%; animation:shine 1.3s infinite; }
.skeleton-card span:first-child { width:45%; height:16px; }
.skeleton-card span:last-child { width:70%; }
@keyframes shine { to { background-position:-200% 0; } }

/* One guide */
.guide-layout { display:grid; grid-template-columns:230px minmax(0,1fr) 210px; gap:36px; align-items:start; }
.guide-nav { position:sticky; top:16px; max-height:calc(100vh - 32px); overflow:auto; padding-right:4px; }
.back-home { display:inline-flex; align-items:center; gap:6px; font-size:12.5px; font-weight:550; color:var(--gh-accent); padding:6px 0; margin-bottom:10px; }
.nav-search { display:flex; align-items:center; gap:7px; border:1px solid var(--help-line); background:var(--gh-surface); border-radius:8px; padding:0 10px; color:var(--help-muted); margin-bottom:14px; }
.nav-search:focus-within { outline:2px solid var(--gh-accent-line); }
.nav-search input { border:0; outline:none; background:transparent; padding:9px 0; font-size:13px; width:100%; min-width:0; }
.nav-groups summary { display:none; }
.nav-group { margin-bottom:16px; }
.nav-group-label { font-size:10.5px; letter-spacing:1.2px; text-transform:uppercase; font-weight:650; color:var(--help-muted); margin:0 0 6px 8px; }
.nav-guide { display:block; font-size:13px; line-height:1.4; padding:7px 8px; border-radius:6px; color:var(--help-body); border-left:2px solid transparent; }
.nav-guide:hover { background:var(--gh-soft); color:var(--help-ink); }
.nav-guide.active { background:var(--gh-accent-soft); color:var(--gh-accent-strong); border-left-color:var(--gh-accent); font-weight:600; }
.nav-empty { font-size:12px; padding:0 8px; }
.guide-main { min-width:0; max-width:760px; }
.crumbs { display:flex; gap:8px; font-size:12px; color:var(--help-muted); margin-bottom:12px; }
.crumbs a { color:var(--gh-accent); }
.guide-title { font-size:30px; color:var(--help-ink); line-height:1.2; }
.guide-lead { font-size:16px; line-height:1.6; color:var(--help-body); margin-top:10px; }
.guide-meta { display:flex; align-items:center; gap:6px; font-size:12px; color:var(--help-muted); margin:12px 0 26px; padding-bottom:20px; border-bottom:1px solid var(--help-line); }
.guide-skeleton { display:flex; flex-direction:column; gap:14px; }
.guide-skeleton span:first-child { height:28px; width:55%; }
.guide-skeleton span:nth-child(2) { width:85%; }
.guide-skeleton span:nth-child(3) { width:75%; }
.guide-missing { display:flex; flex-direction:column; align-items:flex-start; gap:12px; padding:30px; border:1px dashed var(--gh-accent-line); border-radius:12px; background:var(--gh-surface); color:var(--gh-accent); }
.guide-missing h1 { font-size:22px; color:var(--help-ink); }
.pager { display:grid; grid-template-columns:1fr 1fr; gap:14px; margin-top:44px; padding-top:22px; border-top:1px solid var(--help-line); }
.pager-link { display:flex; flex-direction:column; gap:4px; padding:14px 16px; border:1px solid var(--help-line); border-radius:10px; background:var(--gh-surface); }
.pager-link:hover { border-color:var(--gh-accent-line); background:var(--gh-tint); }
.pager-link.next { text-align:right; align-items:flex-end; }
.pager-link small { display:inline-flex; align-items:center; gap:4px; font-size:11.5px; color:var(--help-muted); }
.pager-link strong { font-size:14px; color:var(--gh-accent-strong); }
.guide-toc { position:sticky; top:16px; max-height:calc(100vh - 32px); overflow:auto; }
.toc-title { font-size:10.5px; letter-spacing:1.2px; text-transform:uppercase; font-weight:650; color:var(--help-muted); margin-bottom:8px; }
.guide-toc ul { list-style:none; margin:0; padding:0; border-left:1px solid var(--help-line); }
.guide-toc li a { display:block; font-size:12.5px; line-height:1.4; padding:5px 10px; margin-left:-1px; border-left:2px solid transparent; color:var(--help-muted); }
.guide-toc li.sub a { padding-left:22px; font-size:12px; }
.guide-toc li a:hover { color:var(--help-ink); }
.guide-toc li a.active { color:var(--gh-accent-strong); border-left-color:var(--gh-accent); font-weight:600; }

/* The guide's own text (rendered Markdown). */
.guide-body { font-size:15px; line-height:1.75; color:var(--help-body); }
.guide-body :deep(h2) { font-size:21px; color:var(--help-ink); margin:38px 0 12px; scroll-margin-top:20px; letter-spacing:-.02em; }
.guide-body :deep(h3) { font-size:16.5px; color:var(--help-ink); margin:28px 0 8px; scroll-margin-top:20px; }
.guide-body :deep(h4) { font-size:14.5px; color:var(--help-ink); margin:22px 0 6px; }
.guide-body :deep(p) { margin:0 0 14px; color:var(--help-body); line-height:1.75; }
.guide-body :deep(ul), .guide-body :deep(ol) { margin:0 0 16px; padding-left:22px; }
.guide-body :deep(li) { margin:5px 0; }
.guide-body :deep(li > p) { margin:0 0 6px; }
.guide-body :deep(a) { color:var(--gh-accent); text-decoration:underline; text-underline-offset:2px; text-decoration-color:var(--gh-accent-line); }
.guide-body :deep(a:hover) { text-decoration-color:currentColor; }
.guide-body :deep(strong) { color:var(--help-ink); font-weight:620; }
.guide-body :deep(code) { font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; font-size:.86em; background:var(--gh-soft); border:1px solid var(--help-line); border-radius:5px; padding:1px 5px; color:var(--help-ink); }
.guide-body :deep(kbd) { font-family:inherit; font-size:.82em; border:1px solid var(--help-line-strong); border-bottom-width:2px; border-radius:5px; padding:1px 6px; background:var(--gh-surface); color:var(--help-ink); }
.guide-body :deep(.code-block) { position:relative; margin:0 0 18px; }
.guide-body :deep(pre) { margin:0; background:#0f172a; color:var(--help-line); border-radius:10px; padding:16px 18px; padding-top:34px; overflow-x:auto; font-size:13px; line-height:1.6; }
.guide-body :deep(pre code) { background:none; border:0; padding:0; color:inherit; font-size:inherit; }
.guide-body :deep(.code-copy) { position:absolute; top:8px; right:8px; font-size:11px; font-weight:550; color:var(--help-line-strong); background:#1e293b; border:1px solid #334155; border-radius:6px; padding:3px 9px; min-height:24px; }
.guide-body :deep(.code-copy:hover) { color:#fff; background:#334155; }
.guide-body :deep(blockquote) { margin:0 0 18px; padding:12px 16px; border-left:3px solid var(--gh-accent); background:var(--gh-tint); border-radius:0 8px 8px 0; }
.guide-body :deep(blockquote p) { margin:0; }
.guide-body :deep(blockquote p + p) { margin-top:8px; }
.guide-body :deep(.table-scroll) { overflow-x:auto; margin:0 0 18px; border:1px solid var(--help-line); border-radius:10px; }
.guide-body :deep(table) { border-collapse:collapse; width:100%; font-size:13.5px; line-height:1.55; }
.guide-body :deep(th) { background:var(--gh-soft); text-align:left; font-weight:620; color:var(--help-ink); }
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
  .nav-groups { border:1px solid var(--help-line); border-radius:10px; background:var(--gh-surface); padding:4px 10px; }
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
