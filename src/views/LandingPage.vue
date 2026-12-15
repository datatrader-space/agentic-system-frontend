<template>
  <PublicLayout>
    <!-- ── Hero ─────────────────────────────────────────────── -->
    <section class="relative overflow-hidden">
      <HeroBackdrop />
      <div class="relative z-10 mx-auto max-w-7xl px-4 pb-16 pt-16 sm:px-6 lg:px-8 lg:pb-24 lg:pt-24">
      <div class="grid items-center gap-12 lg:grid-cols-2">
        <div v-reveal>
          <span class="inline-flex items-center gap-2 rounded-full border border-vm-line bg-vm-surface px-3.5 py-1.5 text-xs font-semibold text-vm-ink-soft shadow-s">
            <span class="vm-orb is-live"></span>
            Now shipping — AADML Code for VS Code and the terminal
          </span>
          <h1 class="mt-6 font-display text-4xl font-extrabold leading-[1.08] tracking-tight text-vm-ink sm:text-5xl lg:text-6xl">
            The Aadml OS for
            <span class="vm-grad-text">coding & knowledge work</span>
          </h1>
          <p class="mt-6 max-w-xl text-lg leading-relaxed text-vm-ink-soft">
            One platform where agents write and run code in a safe sandbox, answer from your documents, make videos, and run your workflows on a schedule. You review every change before it ships. Built for teams, with one balance for the whole organization.
          </p>
          <div class="mt-8 flex flex-wrap gap-3">
            <router-link to="/login" class="hero-btn-primary">
              Get started free
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="h-5 w-5">
                <path stroke-linecap="round" stroke-linejoin="round" d="M13 7l5 5m0 0l-5 5m5-5H6" />
              </svg>
            </router-link>
            <router-link to="/how-it-works" class="hero-btn-ghost">See how it works</router-link>
          </div>
          <p class="mt-7 flex items-center gap-2 text-sm text-vm-ink-faint">
            <Icon icon="lucide:shield-check" class="h-5 w-5 text-teal" />
            Every change waits in Source control for you to commit or discard. Risky commands ask you first.
          </p>
        </div>

        <!-- Hero visual: animated agent terminal -->
        <div v-reveal class="relative">
          <div class="terminal">
            <div class="terminal-badge">
              <span class="vm-orb is-live"></span> Agent working…
            </div>
            <div class="terminal-bar">
              <span class="dot" style="background:#ff5f56"></span>
              <span class="dot" style="background:#ffbd2e"></span>
              <span class="dot" style="background:#27c93f"></span>
              <span class="terminal-file">agent · my-app</span>
            </div>
            <div class="terminal-body">
              <div v-for="(line, i) in shownLines" :key="i" class="code-line">
                <span class="ln">{{ i + 1 }}</span><span v-html="line"></span>
              </div>
              <span v-if="typing" class="caret"></span>
            </div>
          </div>
          <div class="pointer-events-none absolute -bottom-6 -right-4 hidden rounded-2xl border border-vm-line bg-vm-surface px-4 py-3 shadow-l sm:block" v-reveal>
            <div class="flex items-center gap-2 text-sm font-semibold text-vm-ink">
              <Icon icon="lucide:git-pull-request" class="h-4 w-4 text-violet" /> Pull request opened · 3 files
            </div>
            <div class="mt-0.5 text-xs text-vm-ink-faint">+128 −42 · tests pass ✓</div>
          </div>
        </div>
      </div>
      </div>
    </section>

    <!-- ── Logo cloud ──────────────────────────────────────── -->
    <section class="border-y border-vm-line bg-vm-glass">
      <div class="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <p class="text-center text-xs font-semibold uppercase tracking-[0.2em] text-vm-ink-faint">
          Models from every major lab
        </p>
        <div class="mt-6 flex flex-wrap items-center justify-center gap-x-10 gap-y-4">
          <span v-for="p in providers" :key="p" class="text-base font-semibold text-vm-ink-faint transition-colors hover:text-vm-ink">{{ p }}</span>
        </div>
      </div>
    </section>

    <!-- ── Feature bento ───────────────────────────────────── -->
    <section class="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8 lg:py-28">
      <div class="mx-auto max-w-2xl text-center" v-reveal>
        <h2 class="font-display text-3xl font-extrabold tracking-tight text-vm-ink sm:text-4xl">Everything an agent needs to ship work</h2>
        <p class="mt-4 text-lg text-vm-ink-soft">A complete platform, not a wrapper. Reason, retrieve, code, run and automate in one place.</p>
      </div>

      <div class="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        <article
          v-for="(f, i) in features"
          :key="f.title"
          v-reveal
          class="bento"
          :class="{ 'sm:col-span-2': i === 0 }"
        >
          <span class="bento-icon"><Icon :icon="f.icon" class="h-6 w-6" /></span>
          <h3 class="mt-5 text-lg font-bold text-vm-ink">{{ f.title }}</h3>
          <p class="mt-2 text-[0.95rem] leading-relaxed text-vm-ink-soft">{{ f.desc }}</p>
          <span v-if="f.badge" class="bento-badge">{{ f.badge }}</span>
        </article>
      </div>

      <div class="mt-12 text-center" v-reveal>
        <router-link to="/features" class="hero-btn-ghost">Explore all features →</router-link>
      </div>
    </section>

    <!-- ── How it works ────────────────────────────────────── -->
    <section class="border-y border-vm-line bg-g-warm">
      <div class="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8 lg:py-24">
        <div class="mx-auto max-w-2xl text-center" v-reveal>
          <h2 class="font-display text-3xl font-extrabold tracking-tight text-vm-ink sm:text-4xl">From prompt to pull request</h2>
          <p class="mt-4 text-lg text-vm-ink-soft">The agent decides when to answer, edit, run, or ask — you stay in control.</p>
        </div>
        <div class="mt-14 grid gap-6 md:grid-cols-3">
          <div v-for="(s, i) in steps" :key="s.title" v-reveal class="step">
            <span class="step-num">{{ i + 1 }}</span>
            <h3 class="mt-4 text-lg font-bold text-vm-ink">{{ s.title }}</h3>
            <p class="mt-2 text-[0.95rem] leading-relaxed text-vm-ink-soft">{{ s.desc }}</p>
          </div>
        </div>
      </div>
    </section>

    <!-- ── Stats ───────────────────────────────────────────── -->
    <section class="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
      <div class="grid gap-8 rounded-2xl border border-vm-line bg-vm-surface p-10 shadow-m sm:grid-cols-4" v-reveal>
        <div v-for="st in stats" :key="st.label" class="text-center">
          <div class="font-display text-4xl font-extrabold text-vm-ink">{{ st.value }}</div>
          <div class="mt-1 text-xs font-semibold uppercase tracking-wider text-vm-ink-faint">{{ st.label }}</div>
        </div>
      </div>
    </section>

    <!-- ── Final CTA ───────────────────────────────────────── -->
    <section class="mx-auto max-w-7xl px-4 pb-24 sm:px-6 lg:px-8">
      <div class="cta-box" v-reveal>
        <h2 class="font-display text-3xl font-extrabold tracking-tight text-white sm:text-4xl">Ready to deploy your first agent?</h2>
        <p class="mx-auto mt-4 max-w-xl text-lg text-blue-100">Start in minutes with $1 of free credit after you verify your email. No API keys to manage: you pay only for what you use.</p>
        <div class="mt-8 flex flex-wrap justify-center gap-3">
          <router-link to="/login" class="cta-btn-light">Start building now</router-link>
          <router-link to="/pricing" class="cta-btn-outline">View pricing</router-link>
        </div>
      </div>
    </section>
  </PublicLayout>
</template>

<script setup>
import { ref, onMounted, onUnmounted } from 'vue'
import { Icon } from '@iconify/vue'
import PublicLayout from '../components/public/PublicLayout.vue'
import HeroBackdrop from '../components/public/HeroBackdrop.vue'
import { useMeta } from '../composables/useMeta'

useMeta({
  title: 'AADML — The Aadml OS for coding & knowledge work',
  description: 'Build and run AI agents that code in a safe sandbox, answer from your knowledge, make videos and automate workflows. Models from six leading labs, pay as you go.',
  jsonLd: {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'AADML',
    applicationCategory: 'DeveloperApplication',
    operatingSystem: 'Web, VS Code, Windows, macOS, Linux',
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    description: 'The Aadml OS for coding and knowledge work: agents, workflows, video and training data in one place.',
  },
})

// Model makers, never the providers AADML reaches them through (owner, 2026-10-29).
const providers = ['OpenAI', 'Anthropic', 'Google', 'xAI', 'Meta', 'Mistral']

const features = [
  { icon: 'lucide:code-2', title: 'Let’s Code & AADML Code', desc: 'Open a GitHub repo in its own cloud sandbox, or work in VS Code and your terminal. The agent edits files, runs tests and previews your app; you review each change in Source control and commit, push or open a pull request.' },
  { icon: 'lucide:sparkles', title: 'Super Agent', desc: 'One agent that holds every tool and connector you have set up. Ask it anything and it picks the right tool.' },
  { icon: 'lucide:wrench', title: 'Tools & connectors', desc: 'Built-in tools, service APIs and any MCP server. Each agent sees its tools by name and loads one only when it needs it, so prompts stay small and fast.' },
  { icon: 'lucide:workflow', title: 'Workflow Builder', desc: 'Put triggers, agents, tools, conditions and approval steps on a canvas. Run on a schedule or a webhook, and see every run.' },
  { icon: 'lucide:book-open', title: 'Knowledge & RAG', desc: 'Ground agents in your uploaded documents and crawled websites with semantic and keyword search.' },
  { icon: 'lucide:clapperboard', title: 'Video Studio', desc: 'Make images, video, voice and music, plan storyboards and build ads, paid from the same balance.' },
  { icon: 'lucide:scan-line', title: 'Training Data', desc: 'Label images and data with auto-labeling and click-to-segment, then train and evaluate your own models.' },
  { icon: 'lucide:building-2', title: 'Teams, safety & billing', desc: 'Organizations, workspaces, roles and an encrypted credential vault. Code runs in sandboxes or on your own machine, never on our servers. One prepaid balance per organization, with limits per workspace and per member.' },
]

const steps = [
  { title: 'Ask or assign', desc: 'Ask in chat, or start an agent from a webhook, a schedule or a workflow. It answers, uses tools, or proposes a plan.' },
  { title: 'Edit & verify', desc: 'The agent edits files in your project’s sandbox, runs tests and a live preview, and asks before anything risky.' },
  { title: 'Review & ship', desc: 'Review each change in Source control, then discard, commit, push or open a pull request.' },
]

const stats = [
  { value: '6', label: 'Model makers' },
  { value: '3', label: 'Ways to code: web, VS Code, CLI' },
  { value: '24/7', label: 'Schedules & webhooks' },
  { value: '1', label: 'Balance per organization' },
]

/* ── Animated terminal ── */
const sequence = [
  '<span class="c-gray">// agent: implement the change</span>',
  '<span class="c-violet">CODE_GREP</span>(<span class="c-str">"checkout limit"</span>)',
  '<span class="c-gray">// 3 matches</span>',
  '<span class="c-violet">CODE_PATCH_FILE</span>(<span class="c-str">"src/checkout.py"</span>)',
  '<span class="c-violet">CODE_RUN_TESTS</span>()',
  '<span class="c-ok">✓ 4 tests pass</span>',
  '<span class="c-violet">CODE_OPEN_PULL_REQUEST</span>({ base: <span class="c-str">"main"</span> })',
  '<span class="c-ok">✓ Pull request opened · awaiting review</span>',
]
const shownLines = ref([])
const typing = ref(true)
let timers = []

function run() {
  shownLines.value = []
  typing.value = true
  let d = 350
  sequence.forEach((line) => {
    timers.push(setTimeout(() => { shownLines.value.push(line) }, d))
    d += 650
  })
  timers.push(setTimeout(() => { typing.value = false }, d + 400))
  timers.push(setTimeout(run, d + 3200))
}

onMounted(run)
onUnmounted(() => { timers.forEach(clearTimeout); timers = [] })
</script>

<style scoped>
.hero-btn-primary {
  display: inline-flex; align-items: center; gap: 8px;
  padding: 13px 24px; border-radius: 13px;
  font-weight: 600; color: #fff; text-decoration: none;
  background: var(--vm-g-brand); box-shadow: var(--vm-glow-p);
  transition: transform .18s var(--vm-ease), box-shadow .18s;
}
.hero-btn-primary:hover { box-shadow: var(--vm-glow-v); }

.hero-btn-ghost {
  display: inline-flex; align-items: center; gap: 8px;
  padding: 13px 22px; border-radius: 13px;
  font-weight: 600; color: var(--vm-ink); text-decoration: none;
  background: var(--vm-surface); border: 1px solid var(--vm-border); box-shadow: var(--vm-shadow-s);
  transition: transform .18s var(--vm-ease), border-color .18s;
}
.hero-btn-ghost:hover { border-color: var(--vm-primary); }

/* Terminal */
.terminal {
  position: relative;
  border-radius: 18px;
  overflow: hidden;
  background: linear-gradient(180deg, #0d1117, #161b22);
  box-shadow: var(--vm-shadow-l);
  border: 1px solid rgba(255,255,255,.08);
  height: 360px;
  font-family: 'JetBrains Mono', 'Fira Code', Consolas, monospace;
}
.terminal-badge {
  position: absolute; top: -1px; right: 18px;
  display: inline-flex; align-items: center; gap: 8px;
  padding: 7px 14px; border-radius: 0 0 12px 12px;
  font-size: .75rem; font-weight: 600; color: #e5e7eb;
  background: rgba(37,99,235,.9);
}
.terminal-bar {
  display: flex; align-items: center; gap: 8px;
  padding: 14px 16px; border-bottom: 1px solid rgba(255,255,255,.06);
}
.dot { width: 12px; height: 12px; border-radius: 50%; }
.terminal-file { margin-left: 12px; font-size: .8rem; color: #6b7280; }
.terminal-body { padding: 18px 20px; font-size: .86rem; color: #e6edf3; overflow: hidden; }
.code-line { display: flex; gap: 18px; margin-bottom: 6px; animation: vmCardIn .3s var(--vm-ease2) both; }
.ln { color: #484f58; min-width: 16px; text-align: right; user-select: none; }
.caret { display: inline-block; width: 8px; height: 15px; background: #2563EB; animation: blink 1s step-end infinite; }
@keyframes blink { 50% { opacity: 0; } }
.c-gray { color: #8b949e; } .c-violet { color: #79c0ff; } .c-str { color: #7ee787; }
.c-num { color: #f2cc60; } .c-ok { color: #56d364; }

/* Bento */
.bento {
  position: relative;
  border-radius: 18px;
  border: 1px solid var(--vm-border);
  background: var(--vm-surface);
  padding: 26px;
  box-shadow: var(--vm-shadow-s);
  transition: transform .22s var(--vm-ease), box-shadow .22s, border-color .22s;
}
.bento:hover { box-shadow: var(--vm-shadow-m); border-color: rgba(37,99,235,.35); }
.bento-icon {
  display: inline-flex; align-items: center; justify-content: center;
  width: 48px; height: 48px; border-radius: 13px;
  color: var(--vm-primary); background: var(--vm-primary-soft);
}
.bento-badge {
  position: absolute; top: 20px; right: 20px;
  padding: 3px 9px; border-radius: 999px;
  font-size: .65rem; font-weight: 700; letter-spacing: .04em; text-transform: uppercase;
  color: var(--vm-accent); background: var(--vm-accent-soft);
}

/* Steps */
.step {
  border-radius: 18px; border: 1px solid var(--vm-border);
  background: var(--vm-glass-strong); backdrop-filter: blur(10px);
  padding: 28px; box-shadow: var(--vm-shadow-s);
}
.step-num {
  display: inline-flex; align-items: center; justify-content: center;
  width: 40px; height: 40px; border-radius: 12px;
  font-family: var(--vm-font-display); font-weight: 800; color: #fff;
  background: var(--vm-g-brand);
}

/* CTA */
.cta-box {
  position: relative; overflow: hidden;
  border-radius: 26px; padding: 72px 32px; text-align: center;
  background: var(--vm-g-multi); box-shadow: var(--vm-shadow-l);
}
.cta-btn-light {
  display: inline-flex; padding: 13px 28px; border-radius: 13px;
  font-weight: 700; text-decoration: none; color: var(--vm-primary); background: #fff;
  transition: transform .18s var(--vm-ease);
}
.cta-btn-outline {
  display: inline-flex; padding: 13px 28px; border-radius: 13px;
  font-weight: 700; text-decoration: none; color: #fff;
  border: 1px solid rgba(255,255,255,.5);
  transition: background .18s;
}
.cta-btn-outline:hover { background: rgba(255,255,255,.14); }
</style>

