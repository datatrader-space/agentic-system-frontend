<template>
  <!-- The live part of Video Studio's Help (ADM-1444): which of the models THIS person can use now fits which goal
       (computed from their models, so it never goes stale), and recipes whose Try it opens the Dashboard ready to go.
       The written guides come from the docs backend (GuideHelp); only what depends on the person lives here. -->
  <section class="smg" aria-labelledby="smg-models" data-test="studio-model-guide">
    <h2 id="smg-models">Which model for which video</h2>
    <p>These are the models that fit common goals, from the {{ usableCount ? usableCount + ' models' : 'models' }} you can
      use right now, the ones that do the most first. Choose one in <strong>Video model</strong> in Manual mode, or let the
      agent choose.</p>
    <p v-if="autoName" class="smg-note"><strong>Auto</strong> uses {{ autoName }} unless a task needs another model.</p>
    <p v-if="loadingModels" class="smg-note" role="status">Loading your models…</p>
    <p v-else-if="modelsError" class="smg-note">{{ modelsError }}</p>
    <dl v-else class="goals">
      <div v-for="g in goals" :key="g.id" class="goal" :data-test="'help-goal-' + g.id">
        <dt><span class="goal-title">{{ g.title }}</span><span class="goal-needs">{{ g.needs }}</span></dt>
        <dd>
          <ul v-if="g.models.length" class="chips">
            <li v-for="m in (open[g.id] ? g.models : g.models.slice(0, 6))" :key="m.route_id" class="chip">
              <span>{{ label(m) }}<span v-if="g.note" class="chip-note">, {{ g.note(m) }}</span></span>
              <span v-if="ownKey(m)" class="chip-tag" title="Renders on your own key">Your key</span>
            </li>
            <li v-if="g.models.length > 6">
              <button type="button" class="chip more" :aria-expanded="open[g.id] ? 'true' : 'false'" :data-test="'help-more-' + g.id"
                      @click="open[g.id] = !open[g.id]">{{ open[g.id] ? 'Show fewer' : `Show ${g.models.length - 6} more` }}</button>
            </li>
          </ul>
          <p v-else class="goal-none">None of your models does this yet.</p>
          <p v-if="g.extra" class="goal-extra">{{ g.extra }}</p>
        </dd>
      </div>
    </dl>
    <p v-if="mixed" class="smg-note">Models marked <strong>Your key</strong> render on your own account; the others render
      on AADML's.</p>

    <h2 id="smg-recipes">Recipes</h2>
    <p>Step by step for the videos people make most. <strong>Try it</strong> opens the Dashboard in Manual mode with the
      kind of video chosen and the example prompt filled in; nothing is sent until you press a button.</p>
    <ul class="recipes">
      <li v-for="r in recipes" :key="r.id" class="recipe" :data-test="'help-recipe-' + r.id">
        <h3>{{ r.title }}</h3>
        <ol class="recipe-steps"><li v-for="(s, i) in r.steps" :key="i">{{ s }}</li></ol>
        <figure v-if="r.prompt" class="prompt-eg"><figcaption>Example prompt</figcaption><blockquote>{{ r.prompt }}</blockquote></figure>
        <button v-if="r.task" type="button" class="smg-btn" :data-test="'help-try-' + r.id" @click="tryIt(r)">Try it</button>
      </li>
    </ul>
  </section>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import api from '../../services/api'
import { canFor, useVideoStore } from '../../stores/useVideoStore'

const router = useRouter()
const video = useVideoStore()
const loadingModels = ref(false)
const modelsError = ref('')

// ── Which model for which video: computed from the models this person can use now ─────────────────────
const RES = ['480p', '540p', '720p', '768p', '1080p', '2K', '4K']
function bestRes(r) { return ((r.outputs && r.outputs.resolutions) || []).slice().sort((a, b) => RES.indexOf(a) - RES.indexOf(b)).pop() || '' }
function maxSeconds(r) { return Math.max(0, ...(((r.outputs && r.outputs.durations) || []).map(Number).filter((n) => n > 0))) }
function usable(r) { return r.state === 'active' && (r.offered || []).length > 0 }
// "MiniMax: H3" reads as "MiniMax H3": a short model name means little without its maker.
function label(r) {
  const s = String(r.name || ''); const i = s.indexOf(': ')
  if (i <= 0) return s
  const maker = s.slice(0, i); const model = s.slice(i + 2)
  return model.toLowerCase().startsWith(maker.toLowerCase()) ? model : `${maker} ${model}`
}
// The models that do the most come first: opening and closing shots, sound, references, resolution, length.
function score(r) {
  const c = canFor(r)
  return (c.endFrame ? 2 : 0) + (r.outputs && r.outputs.audio ? 1 : 0) + (c.references ? 1 : 0)
    + Math.max(0, RES.indexOf(bestRes(r))) / 3 + maxSeconds(r) / 15
}
const open = reactive({})
const mixed = computed(() => video.routes.some((r) => (r.connections || []).some((c) => c.connection === 'AADML')))
function ownKey(r) { return mixed.value && (r.connections || []).some((c) => c.connection && c.connection !== 'AADML') }
const GOALS = [
  { id: 'photo', title: 'From your photo of a product or a place', needs: 'Takes an image as the opening shot',
    test: (r) => canFor(r).startFrame, rank: (r) => (canFor(r).endFrame ? 1 : 0) },
  { id: 'frames', title: 'Starting and ending on exact pictures', needs: 'Takes an opening and a closing shot',
    test: (r) => canFor(r).endFrame },
  { id: 'sound', title: 'With sound', needs: 'Makes sound with the picture', test: (r) => !!(r.outputs && r.outputs.audio) },
  { id: 'vertical', title: 'Vertical, for social apps', needs: 'Renders 9:16',
    test: (r) => ((r.outputs && r.outputs.aspect_ratios) || []).includes('9:16'),
    extra: 'A story can also be exported in 9:16 from the clip editor, whichever model made its scenes.' },
  { id: 'long', title: 'Long single shots', needs: 'Clips of 15 seconds or more', test: (r) => maxSeconds(r) >= 15,
    rank: (r) => maxSeconds(r), note: (r) => `up to ${maxSeconds(r)} s` },
  { id: 'sharp', title: 'The sharpest picture', needs: '1080p or higher',
    test: (r) => RES.indexOf(bestRes(r)) >= RES.indexOf('1080p'), rank: (r) => RES.indexOf(bestRes(r)), note: (r) => `up to ${bestRes(r)}` },
  { id: 'draft', title: 'Quick drafts at a lower cost', needs: 'The Fast, Lite or Mini version of a model, usually quicker and cheaper',
    test: (r) => /\b(fast|lite|mini)\b/i.test(String(r.name || '')) },
  { id: 'refs', title: 'The same product or character in every shot', needs: 'Takes reference images',
    test: (r) => canFor(r).references, extra: 'Save the photos as an Element in the Library first.' },
  { id: 'edit', title: 'Changing footage you already have', needs: 'Edits video', test: (r) => canFor(r).edit,
    extra: 'Trims, speed, crops, text and music need no model at all: they are free in the clip editor.' },
]
const usableRoutes = computed(() => video.routes.filter(usable))
const usableCount = computed(() => usableRoutes.value.length)
const goals = computed(() => GOALS.map((g) => ({
  ...g,
  models: usableRoutes.value.filter(g.test).slice()
    .sort((a, b) => ((g.rank ? g.rank(b) - g.rank(a) : 0) || (score(b) - score(a)) || label(a).localeCompare(label(b)))),
})))
const autoName = computed(() => {
  const id = video.defaultRouteId
  const r = id ? video.routes.find((x) => String(x.route_id) === String(id) || (x.connections || []).some((c) => String(c.route_id) === String(id))) : null
  return r ? label(r) : ''
})

// The steps name the Manual controls the recipe uses: Try it opens the Dashboard in Manual mode.
const recipes = [
  { id: 'product', task: 'quick', title: 'A product shot from a photo',
    steps: ['Choose Quick clip.', 'Press + and upload a clear photo of the product, as the Opening shot.',
            'Say how the camera moves and what the light is like.', 'Press Get estimate, then Generate on its card.'],
    prompt: 'A slow orbit around my sneaker on a stone plinth, soft morning light, shallow depth of field' },
  { id: 'ad', task: 'story', title: 'A 30-second ad in scenes',
    steps: ['Choose Story video and set Final length to 30 s.', 'Describe the product, who it is for, and the moments you imagine.',
            'Press Plan the story. The scenes appear on the Storyboard tab; change any of them.',
            'Generate all scenes, then Edit the cut in the clip editor: captions, music, Export.'],
    prompt: 'A 30-second ad for my café: the espresso pour, a regular saying hello, the logo and the price at the end' },
  { id: 'photo', task: 'quick', title: 'Bring a photo to life',
    steps: ['Choose Quick clip and upload the photo with +.', 'Describe what moves and how the camera drifts. Keep it to one shot.',
            'Press Get estimate, then Generate.'],
    prompt: 'Animate my photo: wind moves through the trees as the camera drifts slowly to the right' },
  { id: 'social', task: 'quick', title: 'A vertical clip for social apps',
    steps: ['Choose Quick clip and set Shape to 9:16. Pick a model that offers it (see "Vertical, for social apps" above).',
            'Keep it short: 5 to 8 seconds.', 'Press Get estimate, then Generate.'],
    prompt: 'Iced coffee poured over ice in slow motion, bright summer light, vertical framing' },
  { id: 'character', task: 'story', title: 'The same character in every scene',
    steps: ['In the Library, select up to 8 photos of the person or mascot and save them as an Element of kind Character.',
            'Press + and choose the Element, or write its token in the prompt.',
            'Pick a model that takes reference images, then plan the story.'],
    prompt: 'Nova, our mascot, opens the shop at dawn, serves the first customer, and waves goodbye at closing time' },
  { id: 'edit', task: 'edit', title: 'Change a video you already have',
    steps: ['Choose Edit footage and press + to add the video, as Video to edit.', 'Describe the change: what to keep, what to change.',
            'For trims, speed, crops, text or music, use the clip editor instead: those edits are free.'],
    prompt: 'Make it warmer and slower, and remove the sign on the left' },
  { id: 'text', task: null, title: 'Exact words on screen: a price, a name, a slogan',
    steps: ['Do not ask the video model to draw words: it often gets letters wrong.',
            'Add them as text or a caption in the clip editor, or ask the agent to. They are placed exactly and cost nothing.'] },
]
// Try it: the Dashboard in Manual mode, the task chosen and the example prompt in the box. Nothing is sent.
function tryIt(r) {
  if (typeof video.setStudioMode === 'function') video.setStudioMode('manual')
  video.setTask(r.task)
  video.studioDraft = r.prompt
  router.push({ name: 'video-studio-dashboard', query: { new: '1' } })
}

onMounted(async () => {
  if (video.routes.length) return
  loadingModels.value = true
  try {
    const { data } = await api.getVideoStudioAgent()
    await video.loadCapabilities(data.id)
  } catch {
    modelsError.value = 'Your models could not be loaded. The Video model picker in Manual mode lists them too.'
  } finally { loadingModels.value = false }
})
</script>

<style scoped>
.smg { margin-top: 36px; padding-top: 28px; border-top: 1px solid var(--vm-line-2); color: var(--vm-ink); }
.smg h2 { margin: 0 0 10px; font-size: 18px; font-weight: 600; letter-spacing: -.015em; }
.smg h2 + p, .smg > p { margin: 0 0 12px; font-size: 14px; line-height: 1.6; color: var(--vm-ink-soft); }
.smg #smg-recipes { margin-top: 32px; }
.smg-note { font-size: 13.5px; color: var(--vm-ink-soft); }
.goals { margin: 0 0 14px; display: grid; }
.goal { display: grid; grid-template-columns: 240px minmax(0, 1fr); gap: 18px; padding: 14px 0; border-top: 1px solid var(--vm-line-2); }
.goal:last-child { border-bottom: 1px solid var(--vm-line-2); }
.goal dt { display: grid; gap: 2px; align-content: start; }
.goal-title { font-weight: 600; font-size: 14.5px; line-height: 1.4; }
.goal-needs { font-size: 13px; line-height: 1.45; color: var(--vm-ink-soft); }
.goal dd { margin: 0; min-width: 0; }
.chips { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; }
.chip { display: inline-flex; align-items: center; gap: 6px; min-height: 30px; padding: 2px 10px; box-sizing: border-box; border: 1px solid var(--vm-line); border-radius: 999px; font-size: 13px; }
.chip-note { color: var(--vm-ink-soft); }
.chip-tag { padding: 0 5px; border: 1px solid var(--vm-line); border-radius: 4px; font-size: 11px; color: var(--vm-ink-soft); }
.chip.more { border-style: dashed; background: transparent; color: var(--vm-ink-soft); font: inherit; font-size: 13px; cursor: pointer; }
.chip.more:hover { color: var(--vm-ink); }
.goal-none { margin: 0; font-size: 13.5px; color: var(--vm-ink-faint); }
.goal-extra { margin: 6px 0 0; font-size: 13px; line-height: 1.5; color: var(--vm-ink-soft); }
.recipes { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 16px; }
.recipe { padding: 16px; border: 1px solid var(--vm-line-2); border-radius: 12px; background: var(--vm-surface); }
.recipe h3 { margin: 0 0 6px; font-size: 15px; font-weight: 600; }
.recipe-steps { margin: 6px 0 12px; padding-left: 20px; display: grid; gap: 4px; font-size: 13.5px; color: var(--vm-ink-soft); }
.prompt-eg { margin: 0 0 12px; }
.prompt-eg figcaption { font-size: 12.5px; color: var(--vm-ink-soft); margin-bottom: 4px; }
.prompt-eg blockquote { margin: 0; padding: 8px 12px; border-left: 2px solid var(--vm-violet); background: var(--vm-surface-soft); border-radius: 0 6px 6px 0; font-size: 13.5px; }
.smg-btn { display: inline-flex; align-items: center; min-height: 40px; padding: 0 16px; border: 1px solid var(--vm-line); border-radius: 8px; background: transparent; color: var(--vm-ink); font: inherit; font-size: 13.5px; cursor: pointer; }
.smg-btn:hover { background: var(--vm-surface-soft); }
.chip.more:focus-visible, .smg-btn:focus-visible { outline: 2px solid var(--vm-violet); outline-offset: 2px; }
@media (max-width: 700px) { .goal { grid-template-columns: 1fr; gap: 8px; } }
@media (pointer: coarse) { .smg-btn { min-height: 44px; } }
</style>
