<template>
  <!-- First-run welcome (bridge into the tour). Shown once for new users. -->
  <WelcomeModal
    :show="welcomeOpen"
    :name="firstName"
    :credit-note="creditNote"
    @create="onCreateAgent"
    @tour="onStartFromWelcome"
    @later="onLater"
  />

  <!-- The spotlight tour itself. -->
  <TourSpotlight
    v-if="ob.state.active && currentStep"
    :step="currentStep"
    :index="ob.state.step"
    :total="steps.length"
    @next="onNext"
    @back="ob.prevStep"
    @skip="onSkip"
    @finish="onFinish"
  />
</template>

<script setup>
import { ref, computed, inject, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import WelcomeModal from './WelcomeModal.vue'
import TourSpotlight from './TourSpotlight.vue'
import { useOnboarding } from '../../composables/useOnboarding'
import api from '../../services/api'

const route = useRoute()
const router = useRouter()
const ob = useOnboarding()
const currentUser = inject('currentUser', ref(null))

const welcomeOpen = ref(false)

// THE STARTING CREDIT IS NOT EVERYONE'S. Only a Gmail address gets it, and only once the email is verified (owner,
// 2026-11-02); every other domain starts at $0. The wallet API says which applies to this person, so the welcome and
// the tour never promise $1 to someone who will not get it.
const credit = ref(null)
async function loadCredit() {
  if (credit.value) return
  try {
    const { data } = await api.billingWallet()
    credit.value = data?.starting_credit || { state: 'none' }
  } catch {
    credit.value = { state: 'none' }
  }
}
const creditAmount = computed(() => `$${Number(credit.value?.amount_usd || 0).toFixed(0)}`)
const creditNote = computed(() => {
  const state = credit.value?.state
  if (state === 'received') return `${creditAmount.value} to start`
  if (state === 'after_verification') return `${creditAmount.value} after you verify your email`
  return ''
})
const creditSentence = computed(() => {
  const state = credit.value?.state
  if (state === 'received') return ` Your account started with ${creditAmount.value}.`
  if (state === 'after_verification') return ` You get ${creditAmount.value} once you verify your email.`
  return ''
})

const firstName = computed(() => {
  const n = currentUser.value?.username || ''
  return n ? n.split(/[\s@]/)[0] : ''
})

// Tour steps. `target` is a CSS selector (resolved to the visible element); steps with a
// `route` navigate there first so the highlighted chrome is on screen.
//
// ORDER MATTERS — it mirrors the real setup dependency chain:
//   1. See your balance                            (everything paid runs on it; Gmail accounts start with $1)
//   2. Create an agent                             (needs an active model)
//   3. Chat with the agent                         (needs an agent)
// …then the power features (Connectors / Workflows / Let's Code / Activity).
const steps = [
  {
    title: 'Welcome aboard 👋',
    description: "Let's set you up in 3 steps — check your balance, create an agent, then start chatting. I'll show you exactly where to click. Skip anytime; replay later from the sidebar.",
  },
  {
    target: '[data-tour="balance"]', route: '/dashboard/billing',
    title: 'Step 1 — Your balance',
    // A getter, so the sentence about the starting credit follows the wallet API once it has answered.
    get description() {
      return 'Everything AADML does that costs money (AI models, images, video, search, sandboxes, training) is paid '
        + 'from this balance.' + creditSentence.value
    },
    howto: [
      'See what you have left at the top',
      'Top up with a preset or any amount; you pay on Stripe\'s secure page',
      'The history shows every top-up with its receipt and every charge with what it was for',
    ],
  },
  {
    target: '[data-tour="create-agent-hero"], [data-tour="create-agent-empty"]', route: '/dashboard/agents',
    title: 'Step 2 — Create an agent',
    description: 'An agent is your AI worker. It needs the model you just activated.',
    howto: [
      'Click <strong>Create Agent</strong>',
      'Give it a name and a short description of its job',
      'Choose the <strong>model</strong> you activated in Step 1',
      'Optionally add tools, a knowledge base and instructions',
      'Save — your agent is ready to chat',
    ],
  },
  {
    target: '[data-tour="agent-rail"]', route: '/dashboard/agents/new',
    title: 'Inside the agent builder',
    description: 'Creating an agent is a short guided wizard. Each step on this bar sets up one part:',
    howto: [
      '<strong>Agent Identity</strong> — name, purpose and workspace',
      '<strong>Define Brain</strong> — the model and the instructions that steer every reply',
      '<strong>Knowledge &amp; Tools</strong> — sources it can answer from and the tools it may use',
      '<strong>Team &amp; Sub-Agents</strong>, <strong>Skills</strong> and <strong>Credentials</strong> — other agents it can hand work to, playbooks, and the sign-ins it uses',
      '<strong>Autonomy &amp; Safety</strong> — what it may do on its own and its spending limits',
      '<strong>Test, Publish &amp; Monitor</strong> — try it, then publish it',
    ],
  },
  {
    target: '[data-tour="chat-controls"]', route: '/dashboard/chat/new',
    title: 'Step 3 — Pick an agent & mode',
    description: 'The bar under the message box is where you choose who answers and how.',
    howto: [
      'Use the <strong>agent selector</strong> to choose which agent answers (type to search)',
      'Next to it, the <strong>mode</strong> picker sets how it works — e.g. <strong>Chat</strong> for quick replies or <strong>Agent</strong> to run tools &amp; multi-step tasks',
      'The <strong>+</strong> button attaches an image or file to your message',
    ],
  },
  {
    target: '[data-tour="composer-input"]',
    title: 'Step 3 — Send your message',
    description: 'With an agent and mode chosen, just ask.',
    howto: [
      'Type your question or task in the <strong>message box</strong>',
      'Press <strong>Enter</strong> (or the send button) — replies stream live',
      'Use <strong>Shift+Enter</strong> for a new line in a longer message',
    ],
  },
  {
    target: '[data-tour="connectors"]', route: '/dashboard/connectors',
    title: 'Connectors',
    description: 'Give your agents real-world abilities by connecting external services.',
    howto: [
      'Connect <strong>services</strong> (GitHub, Slack…) and <strong>MCP servers</strong>',
      'Authorize with OAuth or an API key',
      'Assign the connector to an agent so it can use those tools',
    ],
  },
  {
    target: '[data-tour="workflow"]', route: '/dashboard/workflow-builder',
    title: 'Workflow Builder',
    description: 'Automate multi-step jobs by chaining agents and tools on a visual canvas.',
    howto: [
      'Drag nodes onto the canvas and connect them',
      'Add agents, tools, conditions, approvals and retries',
      'Run it on demand or on a schedule',
    ],
  },
  {
    target: '[data-tour="lets-code"]', route: '/dashboard/lets-code',
    title: "Let's Code",
    description: 'A coding agent that works on your repositories in a sandbox. It is also in VS Code and the terminal as AADML Code.',
    howto: [
      'Add or clone a repository',
      'Ask the agent to read, explain or change the code; it edits the files directly',
      'Review each change in Source control, then discard, commit, push or open a pull request',
    ],
  },
  {
    target: '[data-tour="activity"]', route: '/dashboard/activity',
    title: 'Activity',
    description: 'Keep an eye on usage and cost so nothing is a black box.',
    howto: [
      'See token usage and cost per request and per agent',
      'Review the history of every run',
    ],
  },
  {
    title: "You're all set! 🎉",
    description: "Time to create your first agent and start chatting. You can replay this tour anytime from the sidebar or Settings.",
    finishLabel: 'Create an agent',
  },
]

const currentStep = computed(() => steps[ob.state.step] || null)

// A tour replayed from the sidebar starts without the welcome, so it asks for the starting credit itself.
watch(() => ob.state.active, (active) => { if (active) loadCredit() })

// Navigate to the step's route (if any) before it's highlighted.
watch(() => ob.state.step, (i) => {
  if (!ob.state.active) return
  const s = steps[i]
  if (s?.route && route.path !== s.route) router.push(s.route)
}, { immediate: false })

// Reconcile with the authoritative backend flag the moment currentUser resolves.
watch(currentUser, (u) => { if (u) ob.hydrateFromUser(u) }, { immediate: true })

// First-run gate: once the backend flag is known, if onboarding isn't complete and the
// user is authenticated, show the welcome modal (the single entry point into the tour).
watch(
  () => [ob.state.hydrated, currentUser.value],
  () => {
    if (ob.state.hydrated && !ob.isTourCompleted() && currentUser.value && !ob.state.active) {
      loadCredit()
      welcomeOpen.value = true
    }
  },
  { immediate: true },
)

const onNext = () => {
  if (ob.state.step >= steps.length - 1) onFinish()
  else ob.nextStep()
}

const onStartFromWelcome = () => {
  loadCredit()
  welcomeOpen.value = false
  ob.startTour()
  // Kick off any route navigation for step 0 (no-op for the centered welcome step).
  const s = steps[0]
  if (s?.route && route.path !== s.route) router.push(s.route)
}

// "Create an agent" — the first thing a person does (models are the platform's; usage is paid from the balance).
const onCreateAgent = () => {
  welcomeOpen.value = false
  ob.endTour(true)
  router.push('/dashboard/agents')
}

const onLater = () => {
  // Dismissing counts as "seen" so it never auto-nags again; replay stays available.
  welcomeOpen.value = false
  ob.endTour(true)
}

const onSkip = () => ob.endTour(true)

const onFinish = () => {
  ob.endTour(true)
  router.push('/dashboard/agents')
}
</script>
