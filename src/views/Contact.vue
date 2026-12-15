<template>
  <PublicLayout>
    <section class="relative overflow-hidden">
      <HeroBackdrop />
      <div class="relative z-10 mx-auto max-w-3xl px-4 pb-8 pt-16 text-center sm:px-6 lg:px-8 lg:pt-24">
        <h1 v-reveal class="font-display text-4xl font-extrabold tracking-tight text-vm-ink sm:text-5xl">Get in touch</h1>
        <p v-reveal class="mx-auto mt-4 max-w-xl text-lg text-vm-ink-soft">
          Questions about AADML, your account or your balance? Here is how to reach us.
        </p>
      </div>
    </section>

    <section class="mx-auto max-w-5xl px-4 pb-16 sm:px-6 lg:px-8">
      <div class="grid gap-6 md:grid-cols-3">
        <article v-for="c in channels" :key="c.title" v-reveal class="contact-card">
          <span class="contact-icon" aria-hidden="true"><Icon :icon="c.icon" class="h-5 w-5" /></span>
          <h2 class="mt-4 text-lg font-bold text-vm-ink">{{ c.title }}</h2>
          <p class="mt-2 flex-1 text-sm leading-relaxed text-vm-ink-soft">{{ c.text }}</p>
          <router-link v-if="c.to" :to="c.to" class="contact-cta">{{ c.cta }}</router-link>
          <a v-else :href="c.href" class="contact-cta">{{ c.cta }}</a>
        </article>
      </div>
    </section>

    <section class="mx-auto max-w-3xl px-4 pb-24 text-center sm:px-6 lg:px-8" v-reveal>
      <h2 class="font-display text-xl font-extrabold text-vm-ink">Looking for something else?</h2>
      <div class="mt-4 flex flex-wrap justify-center gap-x-5 gap-y-2 text-sm">
        <router-link to="/pricing" class="contact-link">Pricing</router-link>
        <router-link to="/docs" class="contact-link">Documentation</router-link>
        <router-link to="/how-it-works" class="contact-link">How it works</router-link>
        <router-link to="/features" class="contact-link">Features</router-link>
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
  title: 'Contact — AADML',
  description: 'Reach the AADML team: open a support ticket from your account, read the documentation, or report a security issue.',
})

// Only channels that reach a person today: a support ticket (signed in; the sign-in page returns here) and the
// security address published in /.well-known/security.txt. No form that sends nothing.
const channels = [
  {
    icon: 'lucide:life-buoy',
    title: 'Support',
    text: 'Sign in and open a support ticket. You can follow the replies and add details from the same page.',
    cta: 'Open a ticket',
    to: '/dashboard/help-center/support',
  },
  {
    icon: 'lucide:book-open',
    title: 'Documentation',
    text: 'Guides for agents, Let’s Code, workflows, connectors, billing and more.',
    cta: 'Read the docs',
    to: '/docs',
  },
  {
    icon: 'lucide:shield-check',
    title: 'Security',
    text: 'Found a vulnerability? Please report it privately to our security team.',
    cta: 'security@aadml.com',
    href: 'mailto:security@aadml.com',
  },
]
</script>

<style scoped>
.contact-card {
  display: flex; flex-direction: column;
  border-radius: 16px; border: 1px solid var(--vm-border); background: var(--vm-surface);
  padding: 24px; box-shadow: var(--vm-shadow-s);
}
.contact-icon {
  display: inline-grid; place-items: center; width: 40px; height: 40px; border-radius: 10px;
  color: var(--vm-primary); background: var(--vm-primary-soft);
}
.contact-cta {
  margin-top: 18px; align-self: flex-start; border-radius: 12px; border: 1px solid var(--vm-border);
  padding: 8px 16px; font-size: .875rem; font-weight: 600; color: var(--vm-ink);
  transition: background-color .15s;
}
.contact-cta:hover { background: var(--vm-surface-soft); }
.contact-cta:focus-visible, .contact-link:focus-visible { outline: 2px solid var(--vm-link); outline-offset: 2px; }
.contact-link { color: var(--vm-link); font-weight: 600; }
.contact-link:hover { text-decoration: underline; }
</style>
