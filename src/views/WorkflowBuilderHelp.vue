<template>
  <!-- The Workflow Builder's Help (ADM-1570): the shared GuideHelp page with the builder's guides (section
       "workflow-builder" of the docs backend): getting started, one guide per node by category, and the apps. A guide
       is /dashboard/workflow-builder/help#guide/<slug>; the builder's Help button opens it, at the selected node's guide. -->
  <div class="wb-help">
    <GuideHelp
      :section="WORKFLOW_HELP_SECTION" :prefix="WORKFLOW_HELP_PREFIX" :app-path="WORKFLOW_HELP_PATH" :get-json="getJson"
      :open-path="openPath" :categories="CATEGORIES" eyebrow="WORKFLOW BUILDER · HELP" heading="How can we help?"
      lead="Every node of the Workflow Builder: what it does, each of its settings, what it gives the next steps, and an example."
      search-placeholder="Search guides, e.g. “line counter” or “send an e-mail”"
      ask-text="Open your workflows and build with the AI builder beside the canvas."
      ask-label="Open my workflows" data-test="workflow-builder-help" @ask="openWorkflows"
    />
  </div>
</template>

<script setup>
import { useRouter } from 'vue-router'
import {
  Bot, BrainCircuit, Cpu, Database, Eye, Film, Gauge, GitBranch, Plug, Rocket, ScanSearch, ShieldAlert, Shapes,
  Timer, Wrench, Zap,
} from 'lucide-vue-next'
import GuideHelp from '../components/help/GuideHelp.vue'
import api from '../services/api'
import { WORKFLOW_HELP_PATH, WORKFLOW_HELP_PREFIX, WORKFLOW_HELP_SECTION } from '../help/workflowHelp'

const router = useRouter()

// How each topic looks on the Help home (the backend's guide categories, agent/workflow_help).
const CATEGORIES = {
  'Get started': { icon: Rocket, blurb: 'The builder, adding and connecting nodes, values, testing, publishing.' },
  'Triggers': { icon: Zap, blurb: 'What starts a workflow: a click, a schedule, a webhook, an app, a camera.' },
  'AI': { icon: Bot, blurb: 'The AI Agent, its model, memory, tools and skills, and a single model call.' },
  'Actions: messages, web and code': { icon: Wrench, blurb: 'Send messages, call a URL, run a tool or a script, alert people.' },
  'Actions: devices and machines': { icon: Cpu, blurb: 'MQTT, Modbus, OPC UA, PTZ cameras, sirens and sensors.' },
  'Actions: releases and checks': { icon: Gauge, blurb: 'Smoke checks, visual checks and rolling a deploy back.' },
  'Logic and flow': { icon: GitBranch, blurb: 'Branches, loops, approvals, waits, limits and claims.' },
  'Logic for cameras': { icon: Timer, blurb: 'Hold for some seconds, only every, totals over time, schedule windows.' },
  'Data': { icon: Database, blurb: 'Data tables, variables, SQL, MongoDB, Redis and sensors.' },
  'Media': { icon: Film, blurb: 'Make an image, video or sound with a Studio model.' },
  'Vision: find and read': { icon: ScanSearch, blurb: 'Find, classify and read what is in a picture or a frame.' },
  'Vision: track, count and measure': { icon: Eye, blurb: 'Track objects, count lines and zones, speed, size and more.' },
  'Vision: alerts and safety': { icon: ShieldAlert, blurb: 'Safety gear, tampering, left behind, events and evidence.' },
  'Vision: draw and output': { icon: Shapes, blurb: 'Boxes, labels, lines, blur, and what the workflow answers.' },
  'Apps and services': { icon: Plug, blurb: 'Actions of GitHub, Google, Email and every app, MCP and your services.' },
  'More nodes': { icon: BrainCircuit, blurb: '' },
}

const getJson = async path => (await api.get(path)).data
const openPath = path => router.push(path)
function openWorkflows() { router.push('/dashboard/workflow-builder') }
</script>

<style scoped>
.wb-help { padding: 24px; max-width: 1360px; box-sizing: border-box; color: var(--vm-ink); }
@media (max-width: 700px) { .wb-help { padding: 16px; } }
</style>
