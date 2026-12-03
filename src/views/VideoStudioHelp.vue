<template>
  <!-- Video Studio's Help (ADM-1444): the shared GuideHelp page with this product's guides (section "video-studio" of the
       docs backend), its topics and words, and on its home the live part only the Studio can show: which of the
       person's models fits which goal, and recipes with Try it. A guide is /dashboard/video-studio/help#guide/<slug>. -->
  <div class="vs-help">
    <GuideHelp
      section="video-studio" prefix="guide" :app-path="helpPath" :get-json="getJson" :open-path="openPath"
      :categories="CATEGORIES" eyebrow="VIDEO STUDIO · HELP" heading="How can we help?"
      lead="Guides for every part of Video Studio, from your first clip to a story you cut, caption and publish."
      search-placeholder="Search guides, e.g. “captions” or “publish to TikTok”"
      ask-text="The Studio agent knows your project and can make the next step with you."
      ask-label="Ask the Studio agent" data-test="video-studio-help" @ask="askAgent"
    >
      <template #home><StudioModelGuide /></template>
    </GuideHelp>
  </div>
</template>

<script setup>
import { useRouter } from 'vue-router'
import {
  Clapperboard, Code, CreditCard, FolderOpen, ImagePlay, Images, Scissors, Send, ShieldCheck, Sparkles, Wand2,
  Wrench,
} from 'lucide-vue-next'
import GuideHelp from '../components/help/GuideHelp.vue'
import StudioModelGuide from '../components/video/StudioModelGuide.vue'
import api from '../services/api'
import { studioPath } from '../services/studioPaths'

const router = useRouter()
const helpPath = studioPath('help')

// How each topic looks on the Help home.
const CATEGORIES = {
  'Get started': { icon: FolderOpen, blurb: 'What you can make, your first video, and how projects keep work together.' },
  'The Studio agent': { icon: Sparkles, blurb: 'Agent or Manual, briefing the agent, and approving every price.' },
  'Make images and video': { icon: ImagePlay, blurb: 'Videos, images, the creative tools, and ready-made looks.' },
  'Stories and versions': { icon: Clapperboard, blurb: 'Plan a story scene by scene, and keep every take.' },
  'The clip editor': { icon: Scissors, blurb: 'Cut, colour, caption and export on the timeline, free.' },
  'Enhance': { icon: Wand2, blurb: 'Quick fixes, upscaling and extending a video.' },
  'Library and Elements': { icon: Images, blurb: 'Your files, and the characters, products and styles you reuse.' },
  'Publish and share': { icon: Send, blurb: 'Post to social platforms, share with your team, review together.' },
  'Costs and spending': { icon: CreditCard, blurb: 'Estimates, holds, what is free, and member limits.' },
  'Consent and safety': { icon: ShieldCheck, blurb: 'Using a real face or voice, and the safety check on your files.' },
  'For developers': { icon: Code, blurb: 'Use the Studio from Claude, ChatGPT or your own client.' },
  'Troubleshooting': { icon: Wrench, blurb: 'What a message means and what to do about it.' },
}

const getJson = async path => (await api.get(path)).data
const openPath = path => router.push(path)
function askAgent() { router.push(studioPath('dashboard')) }
</script>

<style scoped>
.vs-help { padding: 24px; max-width: 1360px; box-sizing: border-box; color: var(--vm-ink); }
@media (max-width: 700px) { .vs-help { padding: 16px; } }
</style>
