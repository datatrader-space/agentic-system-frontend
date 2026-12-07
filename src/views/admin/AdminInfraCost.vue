<!-- Infrastructure (ADM-1457): how loaded the production server is, what AADML runs and stores on AWS, and what AWS
     charged. Three tabs: Live load (backend billing infra-monitor, sampled every 15 s and kept 72 h), AWS resources
     (infra-resources, the last read of the account) and Cost (infra-cost, Cost Explorer). Each tab loads its own
     data when opened. -->
<template>
  <div class="infra-page admin-page">
    <header class="infra-head admin-page-header">
      <div class="heading-main">
        <span class="page-icon" aria-hidden="true"><Server :size="22" /></span>
        <div>
          <h1 class="admin-page-title">Infrastructure</h1>
          <p>How busy the production server is, what AADML runs and stores on AWS, and what AWS charged for it.</p>
        </div>
      </div>
    </header>

    <div class="tabs" role="tablist" aria-label="Infrastructure sections" @keydown="onTabKey">
      <button v-for="t in TABS" :id="`tab-${t.key}`" :key="t.key" :ref="(el) => { if (el) tabEls[t.key] = el }"
              type="button" role="tab" class="tab" :class="{ active: tab === t.key }" :data-tab="t.key"
              :aria-selected="tab === t.key" :aria-controls="`panel-${t.key}`" :tabindex="tab === t.key ? 0 : -1"
              @click="tab = t.key">
        <component :is="t.icon" :size="15" aria-hidden="true" />{{ t.label }}
      </button>
    </div>

    <section :id="`panel-${tab}`" class="tab-panel" role="tabpanel" :aria-labelledby="`tab-${tab}`" tabindex="0">
      <InfraLiveLoad v-if="tab === 'live'" />
      <InfraResources v-else-if="tab === 'aws'" />
      <InfraCost v-else />
    </section>
  </div>
</template>

<script setup>
import { reactive, ref, watch } from 'vue'
import { Activity, Cloud, Receipt, Server } from 'lucide-vue-next'
import InfraLiveLoad from '../../components/admin/infra/InfraLiveLoad.vue'
import InfraResources from '../../components/admin/infra/InfraResources.vue'
import InfraCost from '../../components/admin/infra/InfraCost.vue'
import '../../components/admin/infra/infra.css'

const TABS = [
  { key: 'live', label: 'Live load', icon: Activity },
  { key: 'aws', label: 'AWS resources', icon: Cloud },
  { key: 'cost', label: 'Cost', icon: Receipt },
]
// The open tab is kept in the address (?tab=aws) so a link or a reload opens the same tab. The router's own
// history state is passed on unchanged.
const tabFromUrl = new URLSearchParams(window.location.search).get('tab')
const tab = ref(TABS.some((t) => t.key === tabFromUrl) ? tabFromUrl : 'live')
watch(tab, (key) => {
  const url = new URL(window.location.href)
  if (key === 'live') url.searchParams.delete('tab'); else url.searchParams.set('tab', key)
  window.history.replaceState(window.history.state, '', url)
})
const tabEls = reactive({})

// Arrow keys, Home and End move between tabs (WAI-ARIA tabs pattern, automatic activation).
function onTabKey (e) {
  const keys = TABS.map((t) => t.key)
  let i = keys.indexOf(tab.value)
  if (e.key === 'ArrowRight') i = (i + 1) % keys.length
  else if (e.key === 'ArrowLeft') i = (i - 1 + keys.length) % keys.length
  else if (e.key === 'Home') i = 0
  else if (e.key === 'End') i = keys.length - 1
  else return
  e.preventDefault()
  tab.value = keys[i]
  tabEls[keys[i]]?.focus()
}
</script>
