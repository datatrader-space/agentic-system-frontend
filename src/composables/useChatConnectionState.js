// The chat's connection as every chat shows it under its message box (ADM-1484): ONE piece for the main chat, Let's Code
// and the embedded chats. The browser offline says so plainly (the socket reconnects by itself the moment the browser
// is back: chatService's `online` listener); online with the socket still failing after a few tries, "Reconnecting" /
// "Connection lost" and the shared "Reconnect now" (ReconnectNowButton). Offline, Reconnect now is not offered: there
// is nothing to reach.
import { computed } from 'vue'
import { useBrowserOffline, OFFLINE_MESSAGE, CONNECTION_LOST_MESSAGE } from '@/utils/browserOnline'

export function useChatConnectionState(chat) {
  const offline = useBrowserOffline()
  // Show the note at all: offline, or the socket lost after a few failed tries.
  const showNote = computed(() => offline.value || !!chat.connectionLost)
  // Offer "Reconnect now": online, and the socket still failing.
  const canReconnect = computed(() => !offline.value && !!chat.connectionLost)
  return { offline, showNote, canReconnect, OFFLINE_MESSAGE, CONNECTION_LOST_MESSAGE }
}
