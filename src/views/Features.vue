<template>
  <PublicLayout>
    <!-- Header -->
    <section class="relative overflow-hidden">
      <HeroBackdrop />
      <div class="relative z-10 mx-auto max-w-7xl px-4 pb-10 pt-16 text-center sm:px-6 lg:px-8 lg:pt-24">
        <span v-reveal class="inline-flex items-center gap-2 rounded-full border border-vm-line bg-vm-surface px-3.5 py-1.5 text-xs font-semibold text-vm-ink-soft shadow-s">
          <Icon icon="lucide:sparkles" class="h-4 w-4 text-violet" /> Platform capabilities
        </span>
        <h1 v-reveal class="mx-auto mt-6 max-w-3xl font-display text-4xl font-extrabold leading-tight tracking-tight text-vm-ink sm:text-5xl">
          One platform. Every capability an agent needs.
        </h1>
        <p v-reveal class="mx-auto mt-5 max-w-2xl text-lg text-vm-ink-soft">
          From a coding agent in your browser, VS Code and terminal to workflows, video, training data and team governance. Everything listed here ships today.
        </p>
      </div>
    </section>

    <!-- Groups -->
    <section class="mx-auto max-w-7xl px-4 pb-16 sm:px-6 lg:px-8">
      <div v-for="group in groups" :key="group.title" class="mb-16" v-reveal>
        <div class="mb-6 flex items-center gap-3">
          <span class="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-soft text-violet">
            <Icon :icon="group.icon" class="h-5 w-5" />
          </span>
          <h2 class="font-display text-2xl font-extrabold tracking-tight text-vm-ink">{{ group.title }}</h2>
        </div>
        <div class="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <article v-for="f in group.items" :key="f.title" class="feature-card">
            <div class="flex items-start justify-between gap-3">
              <span class="feature-icon"><Icon :icon="f.icon" class="h-5 w-5" /></span>
              <span class="status" :class="f.status === 'Beta' ? 'is-beta' : 'is-shipped'">{{ f.status }}</span>
            </div>
            <h3 class="mt-4 font-bold text-vm-ink">{{ f.title }}</h3>
            <p class="mt-2 text-sm leading-relaxed text-vm-ink-soft">{{ f.desc }}</p>
          </article>
        </div>
      </div>
    </section>

    <!-- CTA -->
    <section class="mx-auto max-w-7xl px-4 pb-24 sm:px-6 lg:px-8">
      <div class="flex flex-col items-center justify-between gap-6 rounded-2xl border border-vm-line bg-vm-surface p-10 text-center shadow-m sm:flex-row sm:text-left" v-reveal>
        <div>
          <h2 class="font-display text-2xl font-extrabold text-vm-ink">See it on your own work</h2>
          <p class="mt-2 text-vm-ink-soft">Start with $1 of free credit after you verify your email. No API keys and no subscription: pay only for what you use.</p>
        </div>
        <div class="flex shrink-0 gap-3">
          <router-link to="/login" class="cta-primary">Get started</router-link>
          <router-link to="/pricing" class="cta-ghost">Pricing</router-link>
        </div>
      </div>
    </section>
  </PublicLayout>
</template>

<script setup>
import { Icon } from '@iconify/vue'
import PublicLayout from '../components/public/PublicLayout.vue'
import HeroBackdrop from '../components/public/HeroBackdrop.vue'
import { useMeta } from '../composables/useMeta'

useMeta({
  title: 'Features — AADML',
  description: 'Explore AADML: Let’s Code and AADML Code, the Super Agent, tools and connectors, Workflow Builder, Video Studio, Training Data, knowledge & RAG, and organization-wide governance and billing.',
})

const groups = [
  {
    title: 'Agents',
    icon: 'lucide:cpu',
    items: [
      { icon: 'lucide:repeat', title: 'Agent runtime', desc: 'Your agent’s own model answers, calls tools or proposes a plan in one step, streaming live, and picks up where it left off if you reconnect.', status: 'Shipped' },
      { icon: 'lucide:sparkles', title: 'Super Agent', desc: 'One agent that holds every tool and connector you have set up, without assigning anything to it.', status: 'Shipped' },
      { icon: 'lucide:bot', title: 'Agent editor & built-in agents', desc: 'Build your own agents with a model, instructions, tools, skills and knowledge, or start from the built-in agents library.', status: 'Shipped' },
      { icon: 'lucide:users', title: 'Subagents', desc: 'An agent can hand part of a task to another agent, message it, and use what comes back.', status: 'Shipped' },
      { icon: 'lucide:user-check', title: 'Approvals', desc: 'Risky actions wait for your OK. Ask-me rules and guardrails are set per agent and per organization.', status: 'Shipped' },
      { icon: 'lucide:brain', title: 'Memory', desc: 'Agents remember what matters across chats. You can see and edit what they remember in Settings → Memory.', status: 'Shipped' },
    ],
  },
  {
    title: 'Let’s Code & AADML Code',
    icon: 'lucide:code-2',
    items: [
      { icon: 'lucide:panel-left', title: 'Let’s Code', desc: 'Open a GitHub repo in its own cloud sandbox. The agent edits files, runs commands and tests, and serves a live preview of your app.', status: 'Shipped' },
      { icon: 'lucide:git-compare', title: 'Source control review', desc: 'See every file the agent changed, discard what you don’t want, then commit, push or open a pull request. Checkpoints let you roll back.', status: 'Shipped' },
      { icon: 'lucide:shield-alert', title: 'Permission cards', desc: 'Risky commands and protected files like .env ask you first. Secret values stay hidden from the model unless you allow them.', status: 'Shipped' },
      { icon: 'lucide:terminal', title: 'AADML Code', desc: 'The same coding agent as a VS Code extension and a command-line tool. It works on your own computer, signed in with your AADML account.', status: 'Shipped' },
    ],
  },
  {
    title: 'Tools & connectors',
    icon: 'lucide:wrench',
    items: [
      { icon: 'lucide:boxes', title: 'Tools for every job', desc: 'Built-in tools, service APIs and MCP servers, each one allowed or refused per agent and per run.', status: 'Shipped' },
      { icon: 'lucide:search', title: 'Tools on demand', desc: 'An agent sees its tools by name and loads one with ToolSearch only when it needs it, ranked by name and meaning.', status: 'Shipped' },
      { icon: 'lucide:plug', title: 'Connectors', desc: 'Services, MCP servers, skills and an encrypted credential vault in one place. Sign in once to GitHub, Google, Notion and more.', status: 'Shipped' },
      { icon: 'lucide:globe', title: 'Browser', desc: 'Agents browse and act on websites in a sandboxed browser, with a live view you can watch.', status: 'Shipped' },
      { icon: 'lucide:server', title: 'Sandboxes & your own machine', desc: 'Code runs in isolated cloud sandboxes or on your own computer through the workspace bridge, never on AADML’s servers.', status: 'Shipped' },
      { icon: 'lucide:cable', title: 'AADML as an MCP server', desc: 'Connect Claude or any MCP client with OAuth and drive your agents, workflows and sandboxes from there.', status: 'Shipped' },
    ],
  },
  {
    title: 'Workflows & automation',
    icon: 'lucide:zap',
    items: [
      { icon: 'lucide:workflow', title: 'Workflow Builder', desc: 'Build automations on a visual canvas: triggers, agents, tools, conditions, approval steps and sub-workflows, with run history and versions.', status: 'Shipped' },
      { icon: 'lucide:calendar-clock', title: 'Schedules', desc: 'Run agents and workflows on a schedule, with budgets, run limits and auto-pause on failure.', status: 'Shipped' },
      { icon: 'lucide:webhook', title: 'Webhooks', desc: 'Outside systems start agents and workflows with signed requests, retries and duplicate protection.', status: 'Shipped' },
    ],
  },
  {
    title: 'Knowledge, video & training data',
    icon: 'lucide:book-open',
    items: [
      { icon: 'lucide:file-text', title: 'Knowledge & RAG', desc: 'Upload documents and crawl websites; agents answer from them with semantic and keyword search.', status: 'Shipped' },
      { icon: 'lucide:images', title: 'Asset Library', desc: 'Every file your chats and agents create, in one place.', status: 'Shipped' },
      { icon: 'lucide:clapperboard', title: 'Video Studio', desc: 'Make images, video, voice and music, plan storyboards, edit on a timeline and build ad variations, with a price quote before you spend.', status: 'Shipped' },
      { icon: 'lucide:scan-line', title: 'Training Data', desc: 'Label images and data with auto-labeling and click-to-segment, then train and evaluate your own models.', status: 'Shipped' },
    ],
  },
  {
    title: 'Integrations',
    icon: 'lucide:share-2',
    items: [
      { icon: 'lucide:message-square', title: 'Chat widget & public links', desc: 'Embed an agent on your website or share a public chat link anyone can use.', status: 'Shipped' },
      { icon: 'lucide:code', title: 'API & webhooks', desc: 'Call your agents from your own code with an API key, or start them from a webhook.', status: 'Shipped' },
      { icon: 'lucide:link', title: 'Shared conversations', desc: 'Share a read-only link to a chat with anyone.', status: 'Shipped' },
    ],
  },
  {
    title: 'Teams, security & billing',
    icon: 'lucide:shield-check',
    items: [
      { icon: 'lucide:building-2', title: 'Organizations & workspaces', desc: 'Organizations, workspaces and roles. Everything follows your active workspace, and nothing crosses between workspaces.', status: 'Shipped' },
      { icon: 'lucide:key-round', title: 'Encrypted credentials', desc: 'Encrypted vault and OAuth sign-ins. Secrets are never shown to agents or written to logs.', status: 'Shipped' },
      { icon: 'lucide:lock', title: 'Single sign-on', desc: 'Sign in with your company’s identity provider through OIDC or SAML 2.0.', status: 'Shipped' },
      { icon: 'lucide:wallet', title: 'One balance per organization', desc: 'A prepaid, pay-as-you-go balance shared by the organization, with spending limits per workspace and per member.', status: 'Shipped' },
      { icon: 'lucide:bar-chart-3', title: 'Usage & activity', desc: 'See every run, its tool calls and its cost, per person, agent and workspace.', status: 'Shipped' },
    ],
  },
]
</script>

<style scoped>
.feature-card {
  border-radius: 16px;
  border: 1px solid var(--vm-border);
  background: var(--vm-surface);
  padding: 22px;
  box-shadow: var(--vm-shadow-s);
  transition: transform .2s var(--vm-ease), box-shadow .2s, border-color .2s;
}
.feature-card:hover { box-shadow: var(--vm-shadow-m); border-color: rgba(37,99,235,.3); }
.feature-icon {
  display: inline-flex; align-items: center; justify-content: center;
  width: 42px; height: 42px; border-radius: 12px;
  color: var(--vm-primary); background: var(--vm-primary-soft);
}
.status {
  padding: 3px 9px; border-radius: 999px;
  font-size: .65rem; font-weight: 700; letter-spacing: .04em; text-transform: uppercase;
}
.is-shipped { color: var(--vm-green); background: rgba(16,185,129,.12); }
.is-beta { color: var(--vm-accent); background: var(--vm-accent-soft); }

.cta-primary {
  display: inline-flex; padding: 12px 24px; border-radius: 12px;
  font-weight: 600; color: #fff; text-decoration: none; background: var(--vm-g-brand);
  box-shadow: var(--vm-glow-p); transition: transform .18s var(--vm-ease);
}
.cta-ghost {
  display: inline-flex; padding: 12px 24px; border-radius: 12px;
  font-weight: 600; color: var(--vm-ink); text-decoration: none;
  border: 1px solid var(--vm-border);
}
.cta-ghost:hover { border-color: var(--vm-primary); }
</style>

