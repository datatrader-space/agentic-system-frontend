<template>
  <!-- The Remote chats page (AADML Code Remote Control, RC4): the person's PCs and their AADML Code chats, opened and
       continued from here. Wide: the list beside the open chat. Narrow (a phone): the list, then the chat full screen
       with a back button. Nothing of a chat is kept on the server (RC-D1): it comes live from the PC. -->
  <div class="crm" :class="{ narrow, 'has-session': !!sessionId }" data-test="code-remote">
    <aside v-show="!narrow || !sessionId" class="crm-list" aria-label="Your PCs and chats">
      <div v-if="(!sessionId || narrow) && (remote.status.value === 'stopped' || remote.closeCode.value === 1013)" class="crm-conn" role="status" data-test="conn-banner">
        <span>{{ remote.closeReason.value || 'Not connected to your PCs.' }}</span>
        <button v-if="remote.status.value === 'stopped'" type="button" class="crm-link" @click="remote.retry()">Try again</button>
      </div>
      <RemoteDeviceList :remote="remote" :current-session-id="sessionId" @new-chat="newChat" />
    </aside>
    <main v-if="sessionId && deviceId" class="crm-pane">
      <RemoteSessionView ref="viewEl" :remote="remote" :device-id="deviceId" :session-id="sessionId" :show-back="narrow" @back="back" />
    </main>
    <div v-else-if="!narrow" class="crm-pane crm-pick" data-test="pick">
      <MessagesSquare :size="30" :stroke-width="1.5" aria-hidden="true" />
      <p>Pick a chat to open it here, or start a new one on a PC that is online.</p>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { MessagesSquare } from 'lucide-vue-next'
import RemoteDeviceList from '@/components/coderemote/RemoteDeviceList.vue'
import RemoteSessionView from '@/components/coderemote/RemoteSessionView.vue'
import { createCodeRemote } from '@/composables/useCodeRemote'
import { useRouteManifest } from '@/utils/routeManifest'

const route = useRoute()
const router = useRouter()

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const deviceId = computed(() => (UUID.test(String(route.params.deviceId || '')) ? String(route.params.deviceId).toLowerCase() : null))
const sessionId = computed(() => (deviceId.value && UUID.test(String(route.params.sessionId || '')) ? String(route.params.sessionId).toLowerCase() : null))

const remote = createCodeRemote({
  onSessionCreated: (d, s) => router.push(`/dashboard/code/${d}/${s}`),
})

// Narrow = one pane at a time (phones and small tablets).
const NARROW_QUERY = '(max-width: 899px)'
const mq = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(NARROW_QUERY) : null
const narrow = ref(mq ? mq.matches : false)
const onMq = (e) => { narrow.value = e.matches }

const viewEl = ref(null)
function back() { router.push('/dashboard/code') }
function newChat(d, folderId) { remote.newChat(d, folderId) }

// Opening a chat on a phone puts the keyboard focus in its message box, so the page is usable by keyboard alone.
watch(sessionId, async (id) => {
  if (!id || !narrow.value) return
  await nextTick()
  viewEl.value?.focus()
})

// This page can be added to a phone's home screen as "AADML Code" (RC4): its manifest is linked only while it is open.
let unlinkManifest = () => {}
onMounted(() => {
  mq?.addEventListener?.('change', onMq)
  unlinkManifest = useRouteManifest()
  remote.connect()
})
onBeforeUnmount(() => {
  mq?.removeEventListener?.('change', onMq)
  unlinkManifest()
  remote.close()
})
</script>

<style scoped>
.crm { display: grid; grid-template-columns: minmax(300px, 380px) minmax(0, 1fr); height: 100%; min-height: 0; overflow: hidden;
  background: var(--vm-bg); color: var(--vm-ink); font-family: var(--vm-font-sans); }
.crm-list { min-width: 0; min-height: 0; overflow-y: auto; padding: 24px 16px 40px 24px; border-right: 1px solid var(--vm-line); }
.crm-pane { min-width: 0; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.crm-pick { align-items: center; justify-content: center; gap: 10px; padding: 24px; text-align: center; color: var(--vm-ink-faint); }
.crm-pick p { margin: 0; max-width: 360px; font-size: 14px; line-height: 1.5; color: var(--vm-ink-soft); }
.crm-conn { display: flex; align-items: center; gap: 8px; margin-bottom: 12px; padding: 9px 12px; border-radius: var(--vm-r);
  background: var(--vm-amber-soft); color: var(--vm-amber-ink); font-size: 13.5px; line-height: 1.45; }
.crm-link { margin-left: auto; min-height: 32px; border: 0; background: none; color: inherit; font: 600 13px var(--vm-font-sans); text-decoration: underline; cursor: pointer; }
.crm-link:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }

.crm.narrow { grid-template-columns: minmax(0, 1fr); }
.crm.narrow .crm-list { border-right: 0; padding: 18px 16px 40px; }
</style>
