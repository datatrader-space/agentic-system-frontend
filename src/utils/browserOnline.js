// Whether the browser itself is offline (ADM-1484): `navigator.onLine` and the window's `online` / `offline` events.
// One shared piece for every chat that shows its connection, and for the chat store, which must not give up on a
// running turn while the person has no internet (the turn keeps running on the server).
import { ref, onMounted, onBeforeUnmount } from 'vue'

//: What every chat says under its message box while the browser is offline (ADM-1484), as Claude Code says it.
export const OFFLINE_MESSAGE = "You're offline. Check your internet connection; the chat reconnects by itself when you're back."
//: What the main chat and the embedded chats say while the browser is online but the socket still fails.
export const CONNECTION_LOST_MESSAGE = 'Connection lost. Trying again…'

// True only when the browser says it is offline; a browser that does not say counts as online.
export function isBrowserOffline() {
  return typeof navigator !== 'undefined' && navigator.onLine === false
}

// Resolves when the browser is online again (at once when it already is).
export function waitUntilOnline() {
  if (!isBrowserOffline() || typeof window === 'undefined') return Promise.resolve()
  return new Promise((resolve) => {
    const done = () => { window.removeEventListener('online', done); resolve() }
    window.addEventListener('online', done)
  })
}

// A component's reactive "the browser is offline", kept by the window's events while it is mounted.
export function useBrowserOffline() {
  const offline = ref(isBrowserOffline())
  const update = () => { offline.value = isBrowserOffline() }
  const goOffline = () => { offline.value = true }
  onMounted(() => {
    update()
    window.addEventListener('online', update)
    window.addEventListener('offline', goOffline)
  })
  onBeforeUnmount(() => {
    window.removeEventListener('online', update)
    window.removeEventListener('offline', goOffline)
  })
  return offline
}
