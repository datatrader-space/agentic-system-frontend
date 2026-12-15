<template>
  <PublicLayout>
  <div class="about-page">
    <div class="page-header">
      <h1>About Us</h1>
      <p>Building the agent platform for coding and knowledge work</p>
    </div>

    <div class="about-container">
      <section class="mission-section">
        <h2>Our Mission</h2>
        <p class="lead">
          We believe people should spend their time on the work that matters, not on repetitive tasks.
          Our mission is to give every person, team and organization AI agents they can trust: agents that code, research,
          make media and run workflows, with every change reviewable and every cent accounted for.
        </p>
      </section>

      <section class="story-section">
        <div class="story-content">
          <h2>Our Story</h2>
          <p>
            We started AADML with a simple question: what would it take for a team to hand real work to an AI agent and
            trust the result?
          </p>
          <p>
            After experiencing firsthand the power of AI language models for code generation, we realized the missing piece
            wasn't just better models. It was safe execution, the right tools at the right moment, human approval for
            risky steps, and honest cost control.
          </p>
          <p>
            Today AADML brings chat, coding (on the web, in VS Code and in the terminal), workflows, video, training data
            and knowledge into one platform, with one prepaid balance per organization.
          </p>
        </div>
        <div class="story-image">
          <div class="image-placeholder">
            <svg class="icon" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z"></path>
            </svg>
          </div>
        </div>
      </section>

      <section class="values-section">
        <h2>Our Values</h2>
        <div class="values-grid">
          <div class="value-card">
            <div class="value-icon">🎯</div>
            <h3>People in control</h3>
            <p>Agents ask before risky steps, and every change waits for your review.</p>
          </div>
          <div class="value-card">
            <div class="value-icon">🔓</div>
            <h3>Open & Transparent</h3>
            <p>Pay-as-you-go pricing with no subscription, and honest reporting of what each run did and cost.</p>
          </div>
          <div class="value-card">
            <div class="value-icon">⚡</div>
            <h3>Innovation</h3>
            <p>We push the boundaries of what's possible with AI while maintaining practical, production-ready solutions.</p>
          </div>
          <div class="value-card">
            <div class="value-icon">🤝</div>
            <h3>Secure by default</h3>
            <p>Your code runs in sandboxes or on your own machine, and nothing crosses between workspaces.</p>
          </div>
        </div>
      </section>

      <section class="stats-section">
        <div class="stats-grid">
          <div class="stat">
            <div class="stat-number">0</div>
            <div class="stat-label">API keys to manage</div>
          </div>
          <div class="stat">
            <div class="stat-number">6</div>
            <div class="stat-label">Model makers</div>
          </div>
          <div class="stat">
            <div class="stat-number">3</div>
            <div class="stat-label">Ways to code: web, VS Code, CLI</div>
          </div>
          <div class="stat">
            <div class="stat-number">1</div>
            <div class="stat-label">Balance per organization</div>
          </div>
        </div>
      </section>

      <section class="cta-section">
        <h2>Join Us on This Journey</h2>
        <p>Whether you're a developer, a team lead or running a whole organization, start with $1 of free credit and see what your agents can do.</p>
        <div class="cta-buttons">
          <router-link to="/login" class="btn btn-primary">Get Started Free</router-link>
          <router-link to="/contact" class="btn btn-secondary">Contact Us</router-link>
        </div>
      </section>
    </div>
  </div>
  </PublicLayout>
</template>

<script setup>
import PublicLayout from '../components/public/PublicLayout.vue'
import { useMeta } from '../composables/useMeta'

useMeta({
  title: 'About — AADML',
  description: 'AADML is one platform for AI agents that code, research, make media and run workflows, with every change reviewable and one balance per organization.',
})
</script>

<style scoped>
.about-page {
  min-height: 100vh;
  background: var(--vm-surface-soft);
}

.page-header {
  text-align: center;
  padding: 6rem 2rem 4rem;
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
  color: white;
}

.page-header h1 {
  font-size: 3rem;
  font-weight: 800;
  margin-bottom: 1rem;
}

.page-header p {
  font-size: 1.5rem;
  opacity: 0.95;
}

.about-container {
  max-width: 1200px;
  margin: 0 auto;
  padding: 4rem 2rem;
}

section {
  margin-bottom: 6rem;
}

h2 {
  font-size: 2.5rem;
  font-weight: 700;
  color: var(--vm-ink);
  text-align: center;
  margin-bottom: 3rem;
}

.mission-section {
  text-align: center;
}

.lead {
  font-size: 1.5rem;
  color: var(--vm-ink-soft);
  line-height: 1.8;
  max-width: 900px;
  margin: 0 auto;
}

.story-section {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4rem;
  align-items: center;
}

.story-content h2 {
  text-align: left;
  margin-bottom: 2rem;
}

.story-content p {
  color: var(--vm-ink-soft);
  font-size: 1.125rem;
  line-height: 1.8;
  margin-bottom: 1.5rem;
}

.story-image {
  height: 400px;
}

.image-placeholder {
  width: 100%;
  height: 100%;
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
  border-radius: 1rem;
  display: flex;
  align-items: center;
  justify-content: center;
}

.image-placeholder .icon {
  width: 120px;
  height: 120px;
  color: white;
  opacity: 0.8;
}

.values-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
  gap: 2rem;
}

.value-card {
  background: white;
  padding: 2.5rem 2rem;
  border-radius: 1rem;
  box-shadow: 0 4px 6px rgba(0, 0, 0, 0.05);
  text-align: center;
  transition: all 0.3s ease;
}

.value-card:hover {
  box-shadow: 0 12px 24px rgba(102, 126, 234, 0.15);
}

.value-icon {
  font-size: 3rem;
  margin-bottom: 1rem;
}

.value-card h3 {
  font-size: 1.5rem;
  font-weight: 700;
  color: var(--vm-ink);
  margin-bottom: 1rem;
}

.value-card p {
  color: var(--vm-ink-faint);
  line-height: 1.6;
}

.stats-section {
  background: white;
  padding: 4rem 2rem;
  border-radius: 1rem;
  box-shadow: 0 4px 6px rgba(0, 0, 0, 0.05);
}

.stats-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 3rem;
  text-align: center;
}

.stat-number {
  font-size: 3rem;
  font-weight: 800;
  color: var(--vm-link);
  margin-bottom: 0.5rem;
}

.stat-label {
  color: var(--vm-ink-faint);
  font-size: 1rem;
}

.cta-section {
  text-align: center;
  padding: 4rem 2rem;
  background: linear-gradient(135deg, #2563EB 0%, #1E40AF 100%);
  border-radius: 1rem;
  color: white;
}

.cta-section h2 {
  color: white;
}

.cta-section p {
  font-size: 1.25rem;
  opacity: 0.9;
  margin-bottom: 2rem;
  max-width: 700px;
  margin-left: auto;
  margin-right:auto;
}

.cta-buttons {
  display: flex;
  gap: 1rem;
  justify-content: center;
  flex-wrap: wrap;
}

.btn {
  padding: 1rem 2rem;
  border-radius: 0.5rem;
  font-weight: 600;
  text-decoration: none;
  transition: all 0.2s ease;
  display: inline-block;
}

.btn-primary {
  background: white;
  color: var(--vm-ink);
}

.btn-primary:hover {
  background: var(--vm-surface-soft);
}

.btn-secondary {
  background: transparent;
  color: white;
  border: 2px solid white;
}

.btn-secondary:hover {
  background: rgba(255, 255, 255, 0.1);
}

@media (max-width: 768px) {
  .page-header h1 {
    font-size: 2rem;
  }

  .story-section {
    grid-template-columns: 1fr;
  }

  .story-content h2 {
    text-align: center;
  }

  h2 {
    font-size: 2rem;
  }

  .lead {
    font-size: 1.125rem;
  }
}
</style>
