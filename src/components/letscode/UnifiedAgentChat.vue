<!--
  UnifiedAgentChat: the Let's Code coding chat. It is the SAME chat as the main agent chat, the Super Agent and
  Video Studio (owner, 2026-11-06): the shared chat store streams the turn. Since AADML Code phase W1 (plan 9.9) the
  conversation is drawn by the shared AADML Code chat components (@aadml/chat-ui's Transcript and Composer, the ones
  the VS Code extension draws), from the store's messages through lcChatAdapter.js (the
  timeline, the answer, tokens, approvals). What is Let's Code's own stays here: the chat history of this project, and the lines a project turn adds under
  its answer (the files it changed, linking to Source control; a permission ask; the running app's preview). The agent is the one shared Coding Agent; the socket is the project's
  (ws/chat/repository/<id>/, the store's `repoId`). No native dialogs: useNotify only.
-->
<template>
  <div class="uac">
    <div class="uac-head">
      <span class="uac-title"><Icon icon="lucide:sparkles" aria-hidden="true" /> {{ t('chat.title') }}</span>
      <!-- On a phone the background-tasks pill sits here, in the pane's top row, so the message box keeps the room. -->
      <span id="uac-head-slot" class="uac-head-slot"></span>
      <div class="uac-head-actions">
        <div class="uac-hwrap">
          <button type="button" class="uac-hbtn" :class="{ on: historyOpen }" :title="t('chat.history')" :aria-label="t('chat.history')" :aria-expanded="historyOpen ? 'true' : 'false'" @click="toggleHistory">
            <Icon icon="lucide:history" />
          </button>
          <div v-if="historyOpen" class="uac-hbackdrop" @click="historyOpen = false"></div>
          <div v-if="historyOpen" class="uac-hmenu">
            <div class="uac-hmenu-head">{{ t('chat.history') }}</div>
            <div v-if="loadingHistory" class="uac-hmenu-empty">{{ t('chat.loading') }}</div>
            <template v-else>
              <button
                v-for="c in conversations" :key="c.id"
                type="button" class="uac-hitem" :class="{ active: String(c.id) === String(chat.conversationId) }"
                @click="openConversation(c)"
              >
                <span class="uac-hitem-title">{{ convTitle(c) }}</span>
                <span class="uac-hitem-meta">{{ relTime(c.updated_at) }}, {{ tn('chat.messages', c.message_count || 0) }}</span>
              </button>
              <div v-if="!conversations.length" class="uac-hmenu-empty">{{ t('chat.noHistory') }}</div>
            </template>
          </div>
        </div>
      </div>
    </div>

    <!-- The chats are EDITOR tabs (ADM-1221, owner 2026-11-12): the editor's tab bar draws them beside the files
         (CodeBrowser, through useCodingChatTabs), and this panel is the chat of the tab in front. -->
    <!-- The conversation: chat-ui's Transcript (the shared AADML Code chat components, plan W1/W3), from the shared
         store's messages through the one adapter (lcChatAdapter.js). A virtual list: only the rows near the view are
         in the page, so a 5,000-message chat stays fast. The project's own lines hang under each entry. -->
    <div id="uac-panel" class="uac-stream aadml-root" data-test="uac-stream">
      <div v-if="!chat.messages.length" class="uac-empty">
        <Icon icon="lucide:sparkles" aria-hidden="true" />
        <p>{{ t('chat.empty') }}</p>
      </div>
      <Transcript v-else ref="transcriptEl" class="uac-tx" :state="tx.state" :loading-older="!!chat.loadingOlder"
                  :starting="chat.isBusy && !chat.isStreaming" :can-fork="true" @fork="onFork"
                  @open-link="openLink" @copy="copyText" @open-diff="emit('view-changes')" @open-file="(p) => emit('open-file', p)"
                  @load-result="loadResult" @action="onErrorAction" @rewind="onRewind" @load-older="chat.loadOlderMessages()">
        <template #after-entry="{ entry }">
          <template v-for="(message, mi) in [tx.messageOf.get(entry.id)]" :key="mi">
            <template v-if="message">
              <!-- A background task ended (ADM-1360): the server's note, one card per task. -->
              <div v-if="message.kind === 'system_event' && (message.backgroundTasks || []).length" class="uac-bgevent">
                <BackgroundEventCard v-for="bt in message.backgroundTasks" :key="bt.id" :task="bt" />
              </div>
              <!-- The person's voice note and files: a picture as its thumbnail (opens the lightbox), a file as a link,
                   as in the main chat. -->
              <div v-if="message.role === 'user' && userFiles(message).length" class="uac-ufiles">
                <template v-for="(a, i) in userFiles(message)" :key="i">
                  <VoiceNotePlayer v-if="a.isVoiceNote" :src="a.url" tone="brand" label="your voice note" />
                  <MediaThumb v-else-if="a.isImage" :item="a" :src="a.url" class="uac-uthumb" :alt="a.name" data-test="user-thumb"
                              title="Click to open preview" @click="lightboxEl?.open(a.url)" />
                  <a v-else class="uac-ufile" :href="a.url" target="_blank" rel="noopener" :download="a.name">
                    <Icon icon="lucide:paperclip" aria-hidden="true" />{{ a.name }}
                  </a>
                </template>
              </div>
              <!-- Edit the message and send it again (the main chat's editor and store call). -->
              <div v-if="message.role === 'user' && canEdit(message)" class="uac-uacts">
                <UserMessageEditor v-if="editingId === message.id" :initial="message.content || ''"
                                   @save="(text) => saveEdit(message, text)" @cancel="editingId = null" />
                <button v-else type="button" class="uac-act" :aria-label="t('chat.edit')" :title="t('chat.edit')"
                        :disabled="chat.isBusy" data-test="edit-message" @click="editingId = message.id">
                  <Icon icon="lucide:pencil" aria-hidden="true" />
                </button>
              </div>
              <!-- Undo per message: the project's files go back to the checkpoint taken before this message's turn
                   first changed one (AGENT_ENGINE_CAPABILITIES_PLAN.md section 9). -->
              <div v-if="message.role === 'user' && message.restoreCheckpointId && message.serverId" class="uac-restore">
                <button
                  type="button" class="uac-restore-btn" data-test="restore-message"
                  :disabled="chat.isBusy || restoringId !== null"
                  :title="chat.isBusy ? t('chat.restoreWait') : t('chat.restoreTitle')"
                  @click="restoreTo(message)"
                >
                  <Icon :icon="String(restoringId) === String(message.serverId) ? 'lucide:loader-2' : 'lucide:undo-2'"
                        :class="{ spin: String(restoringId) === String(message.serverId) }" aria-hidden="true" />
                  {{ String(restoringId) === String(message.serverId) ? t('chat.restoring') : t('chat.restore') }}
                </button>
                <!-- ADM-1314: the same review as the turn card's, kept after a reload (it hangs on the saved checkpoint). -->
                <button
                  type="button" class="uac-restore-btn" data-test="review-message"
                  :title="t('chat.reviewTitle')"
                  @click="emit('review-changes', { messageId: message.serverId, conversationId: chat.conversationId || null, count: null })"
                >
                  <Icon icon="lucide:list-checks" aria-hidden="true" />
                  {{ t('chat.review') }}
                </button>
              </div>
              <template v-if="message.role === 'assistant'">
                <!-- "Report a problem" from an error (ADM-1482): the card of the latest error that no retry can help has
                     the button itself; every other error answer has it here, under its card. -->
                <div v-if="message.status === 'error' && !cardReports(message) && chat.conversationId" class="uac-report">
                  <button type="button" class="uac-restore-btn" data-test="report-error" @click="reportError(message)">
                    <Icon icon="lucide:flag" aria-hidden="true" />{{ t('report.fromError') }}
                  </button>
                </div>
                <!-- The plan this answer gives for review (plan mode): its file, opened beside the chat, and the plan
                     card's answers (ADM-1481): Approve in the Manual or Autonomous mode, Ask for changes, Cancel. A typed
                     next message answers it too (PLAN_REVIEW_LIKE_CLAUDE_PLAN.md). -->
                <PlanReviewCard v-if="message.planFile && message.planFile.path" :plan-file="message.planFile"
                                :status="planStatus(message)" :subtitle="planSubtitle(message)" :busy="chat.isBusy"
                                @open="openPlan(message)" @respond="(r) => onPlanRespond(message, r)" />
                <VoiceReply v-if="message.voiceReply" :reply="message.voiceReply" />
                <!-- "Show full answer": the history keeps a long answer as a bounded stub; the whole text replaces it. -->
                <div v-if="hasFullAnswer(message) && !fullText[message.id]" class="uac-full">
                  <button type="button" class="uac-restore-btn" :disabled="!!loadingFull[message.id]" data-test="show-full"
                          @click="showFullAnswer(message)">
                    <Icon icon="lucide:chevron-down" aria-hidden="true" />
                    {{ loadingFull[message.id] ? t('chat.fullLoading') : t('chat.fullShow') }}
                  </button>
                  <span v-if="fullError[message.id]" class="ai-preview-err" role="alert">{{ fullError[message.id] }}</span>
                </div>
                <!-- Why the run ended, where the answer came from, its sources and its tokens: the main chat's own parts. -->
                <div v-if="message.status !== 'streaming'" class="uac-meta">
                  <StopReasonBadge :stop-reason="message.stopReason" :confidence="message.confidence" />
                  <ProvenanceFooter v-if="message.answerBasis" :basis="message.answerBasis" />
                  <SourcesList v-if="panelCitations(message).length" :citations="panelCitations(message)" />
                  <TokenUsage :usage="message.usage" />
                </div>
                <MemoryChips v-if="message.status !== 'streaming' && message.memories && message.memories.length" :message="message" />
                <MemoryChips v-if="message.memoriesSaved && message.memoriesSaved.length" :message="message"
                             field="memoriesSaved" label="Saved to memory" />
                <ChatActionButtons v-if="message.status !== 'streaming' && message.chatActions && message.chatActions.length"
                                   :message="message" />
                <!-- THE RUN PAUSED FOR MONEY (backend budget_pause.py), on the latest reply only: Top up and Continue. -->
                <div v-if="budgetPaused(message)" class="uac-pause" data-test="budget-pause-row">
                  <router-link v-if="message.stopReason === 'balance_empty'" to="/dashboard/billing" class="uac-restore-btn"
                               data-test="pause-topup">{{ t('chat.pauseTopup') }}</router-link>
                  <button type="button" class="uac-restore-btn" data-test="pause-continue" :disabled="chat.isStreaming"
                          @click="continuePausedRun">
                    <Icon icon="lucide:play" aria-hidden="true" />{{ t('chat.pauseContinue') }}
                  </button>
                </div>
                <!-- A background task this turn started (ADM-1360 release): its live card, as Claude Code's chat shows
                     one. It follows the task's frames and opens it when pressed. -->
                <div v-if="bgStartCards[message.id]" class="uac-bgstart" data-test="uac-bg-started">
                  <BackgroundTaskCard v-for="bt in bgStartCards[message.id]" :key="bt.id" :task="bt" variant="chat" />
                </div>
                <div v-if="message.lcCard" class="uac-cards">
                  <div v-if="message.lcCard.changes" class="ai-changes">
                    <Icon icon="lucide:file-diff" aria-hidden="true" />
                    <span class="ai-changes-text">{{ changesText(message.lcCard.changes) }}</span>
                    <button type="button" class="ai-changes-open" @click="emit('view-changes')">{{ t('chat.viewChanges') }}</button>
                    <!-- ADM-1314: the changes since the message that started this turn, one at a time, in a Review tab. -->
                    <button v-if="message.lcCard.changes.files && message.lcCard.changes.files.length" type="button"
                            class="ai-changes-open ai-changes-review" data-test="review-changes" @click="reviewChanges(message)">
                      {{ t('chat.review') }}
                    </button>
                  </div>
                  <div v-if="message.lcCard.preview" class="ai-preview">
                    <Icon icon="lucide:monitor-play" aria-hidden="true" />
                    <span class="ai-preview-text">{{ t('chat.appRunning', { port: message.lcCard.preview.port }) }}</span>
                    <button type="button" class="ai-preview-open" @click="openPreview(message.lcCard)">{{ t('chat.openPreview') }}</button>
                    <span v-if="message.lcCard.preview.error" class="ai-preview-err" role="alert">{{ message.lcCard.preview.error }}</span>
                  </div>
                </div>
                <!-- Feedback and regenerate on a finished answer: the same store calls as the main chat. -->
                <div v-if="message.content && message.status !== 'streaming' && message.status !== 'error'" class="uac-acts">
                  <button type="button" class="uac-act" :class="{ on: message.feedback === 'up' }" :aria-pressed="message.feedback === 'up' ? 'true' : 'false'"
                          :aria-label="t('chat.good')" :title="t('chat.good')" data-test="fb-up" @click="onThumb(message, 'up')">
                    <Icon icon="lucide:thumbs-up" aria-hidden="true" />
                  </button>
                  <button type="button" class="uac-act" :class="{ on: message.feedback === 'down' }" :aria-pressed="message.feedback === 'down' ? 'true' : 'false'"
                          :aria-label="t('chat.bad')" :title="t('chat.bad')" data-test="fb-down" @click="onThumb(message, 'down')">
                    <Icon icon="lucide:thumbs-down" aria-hidden="true" />
                  </button>
                  <button type="button" class="uac-act" :aria-label="t('chat.share')" :title="t('chat.share')" data-test="share"
                          @click="chat.openShare(message.serverId || null)">
                    <Icon icon="lucide:share" aria-hidden="true" />
                  </button>
                  <button v-if="isLatestAnswer(message)" type="button" class="uac-act" :aria-label="t('chat.regenerate')" :title="t('chat.regenerate')"
                          :disabled="chat.isBusy" data-test="regenerate" @click="chat.regenerate(message.id)">
                    <Icon icon="lucide:refresh-cw" aria-hidden="true" />
                  </button>
                </div>
                <FeedbackReasons v-if="reasonsFor === message.id" class="uac-reasons"
                                 @submit="(r) => submitReasons(message, r)" @skip="reasonsFor = null" />
              </template>
            </template>
          </template>
        </template>
        <!-- Approvals, questions (ASK_USER) and permission asks: the shared approval card and the project's permission
             card, after the newest turn (where the run waits). -->
        <template #bottom>
          <div v-if="chat.hitlRequests.length || permissionRequests.length" class="uac-pending" data-test="uac-pending">
            <HITLModal v-if="chat.hitlRequests.length" inline :requests="chat.hitlRequests" show-stop
                       @respond="onHitlRespond" @dismiss="chat.dismissHitl" @skip="chat.skipHitl" @stop="chat.stop" />
            <PermissionCard :requests="permissionRequests" @respond="onPermissionRespond" />
          </div>
        </template>
      </Transcript>
    </div>
    <!-- With no message yet, an approval or permission ask still shows. -->
    <div v-if="!chat.messages.length && (chat.hitlRequests.length || permissionRequests.length)" class="uac-pending">
      <HITLModal v-if="chat.hitlRequests.length" inline :requests="chat.hitlRequests" show-stop
                 @respond="onHitlRespond" @dismiss="chat.dismissHitl" @skip="chat.skipHitl" @stop="chat.stop" />
      <PermissionCard :requests="permissionRequests" @respond="onPermissionRespond" />
    </div>

    <!-- The agent's task list for this chat, the same list the main chat shows (the shared store's `todos`). -->
    <div v-if="chat.todos && chat.todos.length" class="uac-tasks"><ChatTaskList :todos="chat.todos" :running="chat.isStreaming" compact :start-closed="narrow" /></div>

    <!-- ADM-1327: the branch this chat works on (its own copy), its pull request and its Vercel preview. -->
    <ChatBranchBar v-if="chat.conversationId && tabsStore.branches[String(chat.conversationId)]"
                   :system-id="systemId" :repo-id="repoId" :chat-id="chat.conversationId" :refresh-key="branchRefresh"
                   @branch="(b) => tabsStore.setBranch(b.chatId, b.branch)" />

    <!-- Escape closes a command's panel unless something in the box used it first (the / menu, Stop while it runs). -->
    <div class="uac-composer" @keydown.esc="onComposerEscape">
      <!-- The chat's background work (ADM-1360 release), like Claude Code's footer: "2 background tasks running". Shown
           ONLY while something runs or waits for its time (owner, 2026-11-25): when the last one ends it fades out; the
           finished ones stay in the bottom panel's Background tab. Opens the list: a popover here, a bottom sheet on a
           phone. -->
      <Teleport defer :to="pillTo || 'body'" :disabled="!narrow || !pillTo">
      <Transition name="uac-bg-fade">
      <div v-if="bgShown" class="uac-bg">
        <button ref="bgPillEl" type="button" class="uac-bg-pill" :class="{ on: bg.sheetOpen, live: bgCounts.running, needs: bgCounts.needsYou }"
                aria-haspopup="dialog" :aria-expanded="bg.sheetOpen ? 'true' : 'false'" :title="t('chat.bgOpen')" :data-count="bgActive"
                data-test="uac-bg-pill" @click="toggleBgSheet">
          <Icon :icon="bgCounts.running ? 'lucide:loader-2' : 'lucide:alarm-clock'" :class="{ spin: bgCounts.running }" aria-hidden="true" />
          <span>{{ bgPillText }}</span>
        </button>
        <!-- ADM-1483: the chat's running subagents, like AADML Code's "N agents" chip; opens the agent map. -->
        <button v-if="agentsRunning" ref="agentsChipEl" type="button" class="uac-bg-pill uac-agents-chip live"
                :class="{ on: agentMapOpen }" aria-haspopup="dialog" :aria-expanded="agentMapOpen ? 'true' : 'false'"
                :title="t('chat.agentsChipTitle')" :data-count="agentsRunning" data-test="uac-agents-chip" @click="toggleAgentMap">
          <Icon icon="lucide:network" aria-hidden="true" />
          <span>{{ tn('chat.agentsChip', agentsRunning) }}</span>
        </button>
      </div>
      </Transition>
      </Teleport>
      <BackgroundTasksSheet v-if="bg.sheetOpen" @close="closeBgSheet" />
      <!-- ADM-1483: the project's plugins (/plugin) and the chat's agent map (/agent-map, the agents chip). -->
      <LcPluginsPanel v-if="pluginsOpen" :repo-id="repoId" @close="closePlugins" @changed="loadExtensions" />
      <LcAgentMap v-if="agentMapOpen && chat.conversationId" :conversation-id="chat.conversationId"
                  :refresh-key="subagentKey" @close="closeAgentMap" @open-task="openSubagentTask" />
      <!-- What a / command answered (ADM-1485): a side question, the recap, a goal's progress, /status, /help. Never
           part of the conversation. -->
      <LcCommandPanel v-if="slashPanel" :panel="slashPanel" @close="closeSlashPanel" />
      <!-- The message box: chat-ui's Composer (plan W2), with its `/` menu of this page's commands and its `@` menu of the
           project's files (Go to file's own search, useFileSearch). The page's own controls sit in its slots: the
           files, the editor selection, the mic, "Work on a new branch", the model, Chat / Work / Plan, the context ring.
           Pasted and dropped files go to the main chat's upload (useComposerAttachments), as before. -->
      <div class="uac-box aadml-root" :class="{ focused, dragging }" data-test="uac-box"
           @paste.capture="onPasteCapture" @drop.capture="onDropCapture"
           @dragenter="onDragEnter" @dragover="onDragOver" @dragleave="onDragLeave"
           @focusin="onFocusBox" @focusout="focused = false">
        <input ref="fileEl" type="file" multiple class="sr-only" tabindex="-1" aria-hidden="true" @change="onFiles" />
        <Composer ref="composerEl" class="uac-cp" :text="input" mode="default" :running="chat.isBusy"
                  :disabled-reason="crsReady ? null : t('chat.preparing')" :placeholder-text="t('chat.placeholder')"
                  :commands="slashList" :mention-items="mentionSuggestions" :has-content="chat.pendingAttachments.length > 0"
                  raw-files :suggestion="nextSuggestionText"
                  @accept-suggestion="chat.dismissNextSuggestion()" @dismiss-suggestion="chat.dismissNextSuggestion()"
                  @update:text="onText" @send="onComposerSend" @stop="chat.stop()" @mention-query="onMentionQuery"
                  @pick-files="pickFiles" @files="(f) => chat.addAttachments(f)">
          <template #above>
            <!-- Files and images for the next message: the main chat's own upload (ADM-1205 phase E). -->
            <AttachmentStrip class="uac-attach" :attachments="chat.pendingAttachments" @remove="chat.removeAttachment($event)" />
            <!-- Code selected in the editor ("Ask the Coding Agent about this", Ctrl+L), sent with the next message. -->
            <div v-if="selection" class="uac-sel" data-test="uac-selection">
              <Icon icon="lucide:text-select" aria-hidden="true" />
              <span class="uac-sel-t" translate="no" :title="selection.path">{{ selectionLabel }}</span>
              <button type="button" class="uac-sel-x" :aria-label="t('chat.removeNamed', { name: selectionLabel })" :title="t('chat.remove')" @click="selection = null">×</button>
            </div>
            <!-- What the editor shares with every message (owner 2026-12-16, all on): the file worked in, the selection
                 or cursor, the open tabs and which are unsaved (Editor settings choose; the workspace policy can turn an
                 item off). × leaves it all out of this message only. -->
            <div v-if="editorChip" class="uac-sel" data-test="uac-editor-file">
              <Icon icon="lucide:file-code" aria-hidden="true" />
              <span class="uac-sel-t" translate="no" :title="t('chat.editorFileTitle', { path: editorFile })">{{ editorChip }}</span>
              <button type="button" class="uac-sel-x" data-test="uac-editor-file-x" :aria-label="t('chat.leaveOutNamed', { name: editorChip })" :title="t('chat.leaveOut')" @click="editorOff = true">×</button>
            </div>
            <p v-if="mentionOpen && mentionNote" class="uac-mention-status" role="status" aria-live="polite" data-test="uac-mention">{{ mentionNote }}</p>
          </template>
          <template #input-end>
            <!-- Mic: records a voice note (VOICE_NOTES_PLAN.md); off and explains why without a transcription model. -->
            <VoiceNoteMic :agent-id="agentId || null" data-test="uac-mic" @voice-note="sendVoiceNote" />
          </template>
          <template #controls>
            <!-- ADM-1327 "Work on a new branch": only while the chat is new (off by default). The chat then works on its
                 own branch lets-code/<chat>, in its own copy of the project, and ends in a pull request. -->
            <button v-if="!chat.conversationId" type="button" class="uac-attach-btn uac-branch-btn" :class="{ on: ownBranch }"
                    :aria-pressed="ownBranch ? 'true' : 'false'" aria-label="Work on a new branch"
                    :title="ownBranch ? 'This chat will work on its own new branch and end in a pull request. Press to work in the shared copy.'
                      : 'Work on a new branch: this chat gets its own copy of the project and ends in a pull request'"
                    :disabled="!crsReady" data-test="uac-own-branch" @click="ownBranch = !ownBranch">
              <Icon icon="lucide:git-branch-plus" />
            </button>
            <!-- The same pick as the main chat for a shared agent: the person's own model for the Coding Agent. -->
            <AgentModelPicker v-if="agentId" ref="modelPickerEl" :agent-id="agentId" />
            <!-- Chat / Work / Plan: the main chat's own switch (one control, the shared chat store). -->
            <TurnModeSwitch compact class="uac-turnmode" />
          </template>
          <template #status>
            <ContextUsageRing />
            <!-- The prompt cache's minutes left (ADM-1565): the web chat's own clock, from the same store. -->
            <CacheClock :expires-at="chat.cacheExpiresAt" />
          </template>
        </Composer>
      </div>
      <!-- A background task's state changes, said to a screen reader (the list itself may be closed). -->
      <p class="sr-only" role="status" aria-live="polite" data-test="uac-bg-live">{{ bg.announcement }}</p>
      <!-- What a / command answered, said to a screen reader (the panel above is not a live region of its own). -->
      <p class="sr-only" role="status" aria-live="polite" data-test="uac-cmd-live">{{ slashAnnouncement }}</p>
      <!-- The connection (ADM-1484): the browser offline says so plainly (the chat reconnects by itself when it is back);
           online but the socket still failing: "Reconnecting" and, after a few failed tries, the main chat's own
           "Reconnect now". -->
      <div class="uac-hint" :class="{ quiet: !conn.showNote.value }">
        <span class="uac-conn" :class="{ on: !conn.showNote.value }" role="status" aria-live="polite"
              data-test="uac-conn"><span class="uac-conn-dot" aria-hidden="true"></span>{{ conn.offline.value ? t('chat.offline')
                : (chat.connectionLost ? t('chat.reconnecting') : t('chat.connected')) }}</span>
        <ReconnectNowButton v-if="conn.canReconnect.value" data-test="uac-reconnect" />
        <span>{{ t('chat.keys') }}</span>
      </div>
    </div>
    <!-- Open on a background task: its output, a subagent's transcript or a schedule, in a side drawer. -->
    <BackgroundTaskDrawer v-if="bg.opened" @open-chat="openChat" />
    <!-- Pictures open full size here (a person's attachment, or an image link in an answer). -->
    <ImageLightbox ref="lightboxEl" />
    <!-- /bug, /feedback and an error's "Report a problem" (ADM-1482): what is sent is shown before Send. -->
    <LcReportDialog v-model:open="report.open" :kind="report.kind" :args="report.args" :error="report.error"
                    :model="report.model" :conversation-id="report.conversationId" :title="report.title" />
    <!-- Share a snapshot of this chat up to a message: the main chat's share sheet. -->
    <ShareModal v-if="chat.shareOpen" :open="chat.shareOpen" :conversation-id="chat.conversationId" :title="shareTitle"
                :up-to-message-id="chat.shareAnchorId" @close="chat.closeShare()" />
  </div>
</template>

<script setup>
import { ref, reactive, computed, watch, onMounted, onBeforeUnmount, nextTick, inject } from 'vue'
import { useRouter } from 'vue-router'
import { Icon } from '@iconify/vue'
import VoiceNoteMic from '@/components/chat/VoiceNoteMic.vue'
import api from '@/services/api'
import { prefetchWake, CHAT_WARM_EVERY_MS } from '@/utils/projectOpenTiming'
import { notify } from '@/composables/useNotify'
import { confirm } from '@/composables/useConfirm'
import { usePermission } from '@/composables/usePermission'
import { useChatStore } from '@/stores/useChatStore'
import ContextUsageRing from '@/components/chat/ContextUsageRing.vue'
import CacheClock from '@/components/chat/CacheClock.vue'
import { CODING_CHAT_TABS, createCodingChatTabs } from '@/stores/useCodingChatTabs'
import { Transcript, Composer } from '@aadml/chat-ui'
import '@aadml/chat-ui/style.css'
import './lcChatTokens.css'
import { buildLcChatState, callsWithoutDiffs } from './lcChatAdapter'
import { slashCommands, runSlash } from './lcSlashCommands'
import { createSlashActions } from './lcSlashActions'
import LcCommandPanel from './LcCommandPanel.vue'
import LcReportDialog from './LcReportDialog.vue'
import BackgroundEventCard from '@/components/chat/BackgroundEventCard.vue'
import VoiceNotePlayer from '@/components/chat/VoiceNotePlayer.vue'
import VoiceReply from '@/components/chat/VoiceReply.vue'
import MemoryChips from '@/components/chat/MemoryChips.vue'
import ChatActionButtons from '@/components/chat/ChatActionButtons.vue'
import FeedbackReasons from '@/components/chat/FeedbackReasons.vue'
import UserMessageEditor from '@/components/chat/UserMessageEditor.vue'
import StopReasonBadge from '@/components/chat/StopReasonBadge.vue'
import ProvenanceFooter from '@/components/chat/ProvenanceFooter.vue'
import SourcesList from '@/components/chat/SourcesList.vue'
import TokenUsage from '@/components/activity/TokenUsage.vue'
import ImageLightbox from '@/components/chat/ImageLightbox.vue'
import MediaThumb from '@/components/common/MediaThumb.vue'
import { panelCitations, hasFullAnswer, loadFullAnswer } from '@/components/chat/answerMeta'
import { usePlanReviewStore } from '@/stores/usePlanReviewStore'
import ChatTaskList from '@/components/chat/ChatTaskList.vue'
import HITLModal from '@/components/HITLModal.vue'
import PermissionCard from '@/components/letscode/PermissionCard.vue'
import PlanReviewCard from '@/components/letscode/PlanReviewCard.vue'
import ReconnectNowButton from '@/components/chat/ReconnectNowButton.vue'
import { planCardStatus } from '@/utils/planAnswers'
import { useChatConnectionState } from '@/composables/useChatConnectionState'
import AgentModelPicker from '@/components/agent/AgentModelPicker.vue'
import TurnModeSwitch from '@/components/chat/TurnModeSwitch.vue'
import AttachmentStrip from '@/components/chat/AttachmentStrip.vue'
import ChatBranchBar from '@/components/letscode/ChatBranchBar.vue'
import { useComposerAttachments } from '@/composables/useComposerAttachments'
import { useFileSearch } from '@/composables/useFileSearch'
import { mentionedPaths, editorChipLabel } from '@/utils/codeMentions'
import { t, tn } from './messages'
import { lazyComponent } from '@/utils/lazyComponent'
import { isPublicId } from '@/utils/publicId'
import { BACKGROUND_TASKS, createBackgroundTasks, counts as bgCountsOf, startCardsByMessage } from '@/stores/useBackgroundTasks'
// The share sheet is its own chunk, fetched when a share is first opened.
const ShareModal = lazyComponent(() => import('@/components/chat/ShareModal.vue'), { showLoading: false })
// The background-tasks popover / sheet and drawer are their own chunks, fetched when first opened.
const BackgroundTasksSheet = lazyComponent(() => import('./BackgroundTasksSheet.vue'), { showLoading: false })
const BackgroundTaskDrawer = lazyComponent(() => import('./BackgroundTaskDrawer.vue'), { showLoading: false })
const BackgroundTaskCard = lazyComponent(() => import('./BackgroundTaskCard.vue'), { showLoading: false })
// ADM-1483: the Plugins panel and the agent map are their own chunks, fetched when first opened.
const LcPluginsPanel = lazyComponent(() => import('./LcPluginsPanel.vue'), { showLoading: false })
const LcAgentMap = lazyComponent(() => import('./LcAgentMap.vue'), { showLoading: false })

const props = defineProps({
  systemId: { type: [String, Number], required: true },
  repoId: { type: [String, Number], required: true },
  crsReady: { type: Boolean, default: false },
  // The chat the page's address names (`?chat=<id>`): opened first, so a reload comes back to it.
  chatId: { type: [String, Number], default: null },
  // On a phone the background-tasks pill goes to a header row: by default the chat's own top row; the editor gives its
  // one header row (`#lc-phone-pill`); '' keeps it above the message box (the light phone view, which hides that row).
  pillTo: { type: String, default: '#uac-head-slot' },
  // The editor beside the chat (ADM-1568): the file worked in last, for the chip, and a function that reads the editor
  // context when a message is sent ({ active, selection } or null). Without an editor (the phone view) none.
  editorFile: { type: String, default: '' },
  editorContext: { type: Function, default: null },
  // Owner 2026-12-16 (all on): what the editor shares now, for the chip (codeMentions.editorContextOf, or null); the
  // editor's answer to the server's `editor_buffer_request` (path, want) -> { open, dirty, buffer_version, content };
  // the agent saved a file over the person's unsaved text (path); and the person's answer on the "file not saved"
  // card (path, choice) -> Promise<boolean>, done before the answer goes. Without an editor none.
  editorShared: { type: Object, default: null },
  editorBuffer: { type: Function, default: null },
  editorReplaced: { type: Function, default: null },
  editorAct: { type: Function, default: null },
})
// `chat-opened`: the chat on screen changed (opened, or a new one given its id), for the page's address.
const emit = defineEmits(['changes', 'activity', 'view-changes', 'review-changes', 'open-preview', 'chat-opened', 'open-file',
  'open-permissions'])

const chat = useChatStore()
// The connection under the message box (ADM-1484), the piece every chat shares: offline said plainly instead of
// "Reconnecting", and "Reconnect now" only while online with the socket still failing.
const conn = useChatConnectionState(chat)
const input = ref('')
const agentId = ref('')           // the shared Coding Agent (from unified-config)
const transcriptEl = ref(null)
const composerEl = ref(null)
// The Composer's text box, for the paste helper (it puts pasted text at the caret).
const inputEl = ref(null)
watch(composerEl, (c) => { inputEl.value = c?.$el?.querySelector?.('textarea') || null }, { flush: 'post' })
const focused = ref(false)
const fileEl = ref(null)
// The file picker, a pasted image or long text, and files dropped on the box: the same code as the main chat's
// composers (useComposerAttachments), into the same store (`chat.addAttachments`, uploaded when the message is sent).
const { dragging, onFiles, onPaste, onDragEnter, onDragOver, onDragLeave, onDrop } = useComposerAttachments({
  attach: (files) => chat.addAttachments(files),
  inputEl,
  text: input,
  afterInsert: () => {},
  disabled: () => !props.crsReady || chat.isBusy,
})
const historyOpen = ref(false)
// ADM-1327: "Work on a new branch" for the chat not sent yet (off by default); sent with its first message only.
const ownBranch = ref(false)
let pendingOwnBranch = false
const branchRefresh = ref(0)              // bumped when this chat's turn ends, so its branch bar reads the branch again
const loadingHistory = ref(false)
const conversations = ref([])
// Let's Code's card for an answer ({ task, busy, exporting, resolved, error, preview }) is kept ON that message
// (`lcCard`), never in a map by its id: the chat store swaps a message's id for its saved row's id when
// `message_saved` arrives, and a card filed under the old id vanished (production 2026-11-06, proposal 23).
const activity = []
const lastUserPrompt = ref('')

// What the main chat held before this page took the shared chat over; given back when the page closes.
let previous = null

const { permissionRequests, handlePermissionEvent, respondPermission, expirePermissions } =
  usePermission((obj) => chat.sendRaw(obj))

// ── The transcript (AADML Code W1/W3): chat-core state from the store's messages, one cached entry list per message ──
const txCache = new WeakMap()
const loadedIo = reactive({})          // a tool call's full IN/OUT, loaded on "Show the full result", by its ref
const fullText = reactive({})          // a long answer's whole text, by message id ("Show full answer")
const loadingFull = reactive({})
const fullError = reactive({})
// ADM-1478: each file edit's diffs, by call id, from the server (which keeps them whole with the conversation's steps):
// a saved answer's edits are drawn with their diffs after a reload, however large the turn was.
const diffsByCall = reactive({})
let diffsAsked = new Set()
let diffsConv = null
const DIFF_CALLS_PER_REQUEST = 100        // ids per request, so the address stays short; every id is asked for
async function loadDiffs() {
  const cid = chat.conversationId
  if (cid !== diffsConv) {
    diffsConv = cid
    diffsAsked = new Set()
    for (const k of Object.keys(diffsByCall)) delete diffsByCall[k]
  }
  if (!cid) return
  const ids = callsWithoutDiffs(chat.messages, diffsAsked)
  for (const id of ids) diffsAsked.add(id)
  for (let i = 0; i < ids.length; i += DIFF_CALLS_PER_REQUEST) {
    const calls = ids.slice(i, i + DIFF_CALLS_PER_REQUEST)
    try {
      const res = await api.get(`/conversations/${cid}/file-diffs/`, { params: { calls: calls.join(',') } })
      if (chat.conversationId !== cid) return
      Object.assign(diffsByCall, (res && res.data && res.data.diffs) || {})
    } catch {
      for (const id of calls) diffsAsked.delete(id)       // asked again on the next change
    }
  }
}
watch(() => [chat.conversationId, chat.messages.length, chat.isStreaming], loadDiffs, { immediate: true })
// ADM-1434: the line under a SEND_MESSAGE row follows the subagent it reached, from the chat's background tasks. Its
// code is a lazy chunk (this panel is in the page's first load), loaded once the panel is up.
const messageFollow = ref(null)
onMounted(() => {
  import('./lcMessageFollow').then((m) => { messageFollow.value = m }).catch(() => { /* no line: the row stays */ })
})
const tx = computed(() => buildLcChatState(chat.messages, {
  liveSteps: chat.liveSteps, loaded: loadedIo, fullText, diffs: diffsByCall, streaming: !!chat.isStreaming,
  hasMore: !!chat.messagesHasMore, cache: txCache,
  followLine: messageFollow.value ? messageFollow.value.followLines(bg.listFor(bg.conversationId)) : null,
}))
const lightboxEl = ref(null)
// An answer's picture is shown as a link (chat-ui never loads a remote image by itself); it opens in the lightbox.
const IMAGE_URL = /\.(png|jpe?g|gif|webp|avif|bmp|svg)(\?|#|$)/i
function openLink(url) {
  if (IMAGE_URL.test(String(url || '')) && lightboxEl.value) { lightboxEl.value.open(url); return }
  try { window.open(url, '_blank', 'noopener,noreferrer') } catch { /* blocked: nothing to do */ }
}
async function showFullAnswer(m) {
  if (loadingFull[m.id]) return
  loadingFull[m.id] = true
  fullError[m.id] = ''
  try { fullText[m.id] = await loadFullAnswer(m, chat.conversationId) }
  catch (e) { fullError[m.id] = e.message }
  finally { loadingFull[m.id] = false }
}
// Thumbs up posts straight through; thumbs down records the thumb and opens the reasons sheet (as the main chat).
const reasonsFor = ref(null)
function onThumb(m, value) {
  if (value === 'down' && m.feedback !== 'down') {
    chat.setFeedback(m.id, 'down')
    reasonsFor.value = m.id
    return
  }
  reasonsFor.value = null
  chat.setFeedback(m.id, value)
}
function submitReasons(m, detail) {
  chat.setFeedback(m.id, 'down', detail)
  reasonsFor.value = null
}
// Edit a message and send it again: the main chat's editor and its store call (editAndResend).
const editingId = ref(null)
function canEdit(m) {
  return !!(m.content && m.content.trim()) && !(m.attachments || []).some((a) => a && a.isVoiceNote) && !m.queued
    && m.kind !== 'plan_approval' && m.kind !== 'system_event'
}
function saveEdit(m, text) {
  editingId.value = null
  chat.editAndResend(m.id, text)
}
const shareTitle = computed(() => { const tab = activeTab(); return tab ? tabTitle(tab) : '' })
async function copyText(text) {
  try { await navigator.clipboard.writeText(String(text || '')); notify.success(t('chat.copied')) }
  catch { notify.error(t('chat.copyFailed')) }
}
async function loadResult(ref) {
  const cid = chat.conversationId
  if (!ref || !cid || loadedIo[ref]) return
  try {
    const res = await api.get(`/conversations/${cid}/tool-result/`, { params: { ref } })
    const d = (res && res.data) || {}
    loadedIo[ref] = { input: d.input, output: d.output }
  } catch (e) {
    notify.error(e?.response?.status === 404 ? t('chat.fullTextGone') : t('chat.fullTextFailed'))
  }
}
const router = useRouter()
function onErrorAction(req) {
  if (req?.action === 'topup') router.push('/dashboard/billing')
  else if (req?.action === 'retry') chat.retryLast()
  else if (req?.action === 'report') {
    // Only the latest answer's error card has buttons: the report is about that answer's error.
    const m = lastAssistant()
    if (m && m.status === 'error') reportError(m)
    else openReport('bug', '', req.code ? { code: req.code, message: '', requestId: '' } : null)
  }
}
// ── "Report a problem" (ADM-1482): /bug, /feedback, and an error answer's button ──
const report = reactive({ open: false, kind: 'bug', args: '', error: null, model: '', conversationId: null, title: '' })
function openReport(kind, args = '', error = null) {
  if (!chat.conversationId) return
  Object.assign(report, { kind: kind === 'feedback' ? 'feedback' : 'bug', args, error, model: '',
                          conversationId: chat.conversationId, title: shareTitle.value, open: true })
  // The model the picker shows goes with it, as AADML Code sends its model id; the server checks it is plain text.
  if (agentId.value) {
    const asked = report.conversationId
    api.getAgentModelOptions(agentId.value).then(({ data }) => {
      const c = data && data.current
      if (report.open && report.conversationId === asked && c) report.model = String(c.model_id || c.name || '')
    }).catch(() => { /* sent without it; the server reads the chat's own model when it has one */ })
  }
}
// The card of the LATEST error that no retry can help shows "Report a problem" itself (lcChatAdapter's `report`).
function cardReports(m) { return m.errorCode !== 'wallet_empty' && m.retryable === false && isLatestAnswer(m) }
function reportError(m) {
  openReport('bug', '', { code: m.errorCode || 'turn_failed', message: String(m.error || m.content || ''), requestId: m.requestId || '' })
}
// "Fork from here" on the person's message (ADM-1482): /fork cut at that message, opened in a new tab.
function onFork(recordId) { return slash.ctx.fork('', { messageId: recordId }) }
// Every saved message now carries its id (the fork target): only one the server kept a restore point for rewinds.
function onRewind(recordId) {
  const m = chat.messages.find((x) => x.role === 'user' && x.restoreCheckpointId && String(x.serverId ?? '') === String(recordId))
  if (m) restoreTo(m)
}
function userFiles(m) {
  return (Array.isArray(m.attachments) ? m.attachments : []).filter((a) => a && a.url)
}
function planSubtitle(m) {
  const path = String(m.planFile?.path || '')
  const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''
  return dir ? `${t('chat.planFile')} · ${dir}` : t('chat.planFile')
}
// What the plan's card shows (utils/planAnswers): its recorded answer, or waiting when it is the chat's newest plan.
function planStatus(m) { return planCardStatus(m, chat.messages, { busy: chat.isBusy }) }
// The card's answer (ADM-1481), the same answer as a typed one (the store's answerPlan). Cancel ends the task, so it is
// asked first in the app's own dialog.
async function onPlanRespond(m, r) {
  if (!r || chat.isBusy) return
  if (r.decision === 'cancel') {
    const ok = await confirm({
      title: t('plan.cancelAskTitle'),
      message: t('plan.cancelAskMessage'),
      confirmText: t('plan.cancelConfirm'),
      cancelText: t('plan.cancelKeep'),
      danger: true,
    })
    if (!ok) return
  }
  const sent = await chat.answerPlan(m, r)
  if (!sent) notify.error(t('plan.notSent'))
}
function openPlan(m) {
  const plans = usePlanReviewStore()
  plans.show(m.planFile, m.conversationId || chat.conversationId)
  plans.openPanel()
}
function isLatestAnswer(m) { return lastAssistant() === m }
// Paused because the balance ran out or a budget was reached, on the latest reply only (an older one was continued).
const BUDGET_PAUSES = ['balance_empty', 'cost_budget_reached']
function budgetPaused(m) {
  return m.role === 'assistant' && m.status !== 'streaming' && BUDGET_PAUSES.includes(m.stopReason) && isLatestAnswer(m)
}
function continuePausedRun() { if (!chat.isStreaming) chat.sendMessage('Continue') }

function lastAssistant() {
  for (let i = chat.messages.length - 1; i >= 0; i--) if (chat.messages[i].role === 'assistant') return chat.messages[i]
  return null
}
function cardFor(message) {
  if (!message) return null
  if (!message.lcCard) message.lcCard = { changes: null, preview: null }
  return message.lcCard
}
// Frames only a project turn sends. Everything else (the stream, the steps, approvals) is the shared chat's.
function onProjectFrame(d) {
  const t = d?.type
  // A background task started, wrote a line, moved on or ended (ADM-1360 release): the panel's list, never a chat row.
  // One that started in the chat on screen gets its live card under the message it started from.
  if (t === 'background_task' && d.event === 'started') anchorStarted(d)
  if (bg.handleFrame(d, chat.conversationId)) return true
  // A new turn of this chat began (here, in another tab, or a turn the server started): a card the last turn asked
  // is no longer waiting. The shared chat still handles the frame.
  if (t === 'turn_started' || t === 'followup_turn_started') expirePermissions()
  if (handlePermissionEvent(d)) { scrollDown(); return true }
  if (t === 'editor_buffer_request' || t === 'editor_buffer_replaced') { onEditorFrame(d); return true }
  if (t === 'tool_result') {
    // The Activity tab beside the editor lists the turn's steps in words; the chat still draws the frame.
    if (d.label) { activity.push(d.label); emit('activity', activity.slice()) }
    return false
  }
  if (t === 'lets_code_preview') {
    const c = cardFor(lastAssistant())
    if (c) c.preview = { port: d.port, error: '' }
    scrollDown(); return true
  }
  if (t === 'lets_code_notice') {
    // A line for the person about this chat that is not part of it (ADM-1485): a goal's check and what it decided.
    if (String(d.conversation_id ?? '') === String(chat.conversationId || '')) {
      slash.show({ title: '/goal', text: String(d.text || ''), level: d.level === 'warning' ? 'warning' : 'info' })
    }
    return true
  }
  if (t === 'lets_code_branch') {
    // A turn of a chat in its own copy ended (ADM-1327): its tab names the branch and its branch bar reads it again.
    noteBranch(d)
    return true
  }
  if (t === 'lets_code_changes') {
    // What this turn changed: paths and status only. The person reviews, commits and pushes in Source control.
    const c = cardFor(lastAssistant())
    if (c) c.changes = { files: d.files || [], total: d.total || 0 }
    noteWorktree(d)
    emit('changes')
    scrollDown(); return true
  }
  return false
}

async function send(text) {
  const msg = (text != null ? text : input.value).trim()
  // A message can be files alone (the store uploads them with it), as in the main chat.
  if ((!msg && !chat.pendingAttachments.length) || !props.crsReady || !agentId.value) return
  const codeContext = codeContextFor(msg)
  lastUserPrompt.value = msg
  lastCodeContext = codeContext
  activity.length = 0
  input.value = ''
  mentionText.value = null
  const startsOwnBranch = ownBranch.value && !chat.conversationId
  const opts = { ...(codeContext ? { codeContext } : {}), ...(startsOwnBranch ? { ownBranch: true } : {}) }
  if (startsOwnBranch) pendingOwnBranch = true
  if (!(await (Object.keys(opts).length ? chat.sendMessage(msg, opts) : chat.sendMessage(msg)))) {
    pendingOwnBranch = false
    input.value = msg                                        // not sent: the words stay in the box
    return
  }
  expirePermissions()                                        // the last turn's card is not waiting any more
  picked = []
  selection.value = null
  editorOff.value = false                                    // the open-file chip is back for the next message
  scrollDown()
}

// A voice note can be a new chat's first message too: it starts on its own branch when the option is on.
function sendVoiceNote(n) {
  const startsOwnBranch = ownBranch.value && !chat.conversationId
  if (startsOwnBranch) pendingOwnBranch = true
  return chat.sendMessage('', { voiceNote: n, ...(startsOwnBranch ? { ownBranch: true } : {}) })
}

// ── @ mentions and the editor's selection (ADM-1205 phase E): sent as `code_context`, read on the server ──
// The Composer's `@` menu asks for suggestions as the word is typed (`mention-query`); Go to file's own search answers.
const mentionText = ref(null)            // the @word being typed, '' right after @, null when none
let picked = []                          // paths picked from the @ list, in order
let lastCodeContext = null
const mentionQuery = computed(() => mentionText.value || '')
const {
  items: mentionItems, found: mentionFound, busy: mentionBusy, error: mentionError, reset: resetMentionSearch,
} = useFileSearch({ systemId: () => String(props.systemId), repoId: () => String(props.repoId), text: mentionQuery })
const mentionOpen = computed(() => mentionText.value !== null)
const mentionSuggestions = computed(() => mentionItems.value.map((f) => {
  const dir = f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : ''
  return { kind: 'file', value: f.path, label: f.name || f.path.split('/').pop(), detail: dir, path: f.path }
}))
// Said while the menu has nothing to show yet: searching, no such file, or why the search failed.
const mentionNote = computed(() => {
  if (mentionError.value) return mentionError.value
  if (!mentionQuery.value) return mentionItems.value.length ? '' : t('chat.typeFileName')
  if (mentionBusy.value && !mentionFound.value.length) return t('chat.searching')
  return mentionItems.value.length ? '' : t('chat.noSuchFile')
})
function onMentionQuery(q) {
  if (!props.crsReady) return
  if (mentionText.value === null) resetMentionSearch()
  mentionText.value = q
}
function onText(v) {
  input.value = v
  // The @word is gone (sent, deleted, or a space typed after it): the menu's search stops.
  if (mentionText.value !== null && !/(?:^|\s)@[^\s@]*$/.test(v)) mentionText.value = null
  warmProject()                          // at most once a minute (the helper)
}
function pickFiles() { if (props.crsReady && !chat.isBusy) fileEl.value?.click() }
// A file pasted or dropped goes to the store's upload, and long pasted text becomes a text file, as before. Handled
// here first (capture), so the Composer does not read the same paste again.
function onPasteCapture(e) { onPaste(e); if (e.defaultPrevented) e.stopPropagation() }
function onDropCapture(e) { onDrop(e); e.stopPropagation() }

// The / menu (AADML Code W2, ADM-1485): AADML Code's commands, grouped. A command is carried out by this page or the
// server (lcSlashActions.js); one that asks the agent is sent as typed. What a command answers shows in the command
// panel above the message box, never in the conversation.
// The project's own commands and its plugins' (`.aadml/commands`, `.claude/commands`, `<plugin>:<name>`, ADM-1483) join
// the menu in their own group; read from the project's extensions when the chat opens and after a plugin changes.
const projectCommands = ref([])
const slashList = computed(() => slashCommands(projectCommands.value))
let extSeq = 0
async function loadExtensions() {
  if (!props.crsReady || !props.repoId) return
  const mine = ++extSeq
  try {
    const client = (await import('@/services/lcExtensionsApi')).default
    const { data } = await client.extensions(props.repoId, chat.conversationId || null)
    if (mine === extSeq) projectCommands.value = Array.isArray(data?.commands) ? data.commands : []
  } catch { /* the menu keeps the built-in commands */ }
}
watch(() => [props.repoId, props.crsReady], () => loadExtensions(), { immediate: true })
const modelPickerEl = ref(null)
const slash = createSlashActions({
  chat, api,
  agentId: () => agentId.value || null,
  conversationId: () => chat.conversationId || null,
  project: () => ({ branch: chat.conversationId ? tabsStore.branches[String(chat.conversationId)] || '' : '' }),
  title: () => { const tab = activeTab(); return tab ? tabTitle(tab) : '' },
  openTasks: () => bg.openSheet(),
  repoId: () => props.repoId || null,
  openPlugins: () => { pluginsOpen.value = true },
  openAgentMap: () => { agentMapOpen.value = true },
  onExtensions: (data) => { projectCommands.value = Array.isArray(data?.commands) ? data.commands : [] },
  openPicker: () => modelPickerEl.value?.openModels(),
  reloadPicker: () => modelPickerEl.value?.reload(),
  sendLine: (text) => send(text),
  newChat: () => newChat(),
  openHistory: () => { historyOpen.value = true; loadHistory() },
  rewindLast: () => {
    const m = [...chat.messages].reverse().find((x) => x.role === 'user' && x.restoreCheckpointId && x.serverId)
    if (m) restoreTo(m)
    else notify.info(t('chat.nothingToRewind'))
  },
  // ADM-1484: the project's permission rules and hooks (the editor's Permissions panel).
  openPermissions: () => emit('open-permissions', 'rules'),
  openHooks: () => emit('open-permissions', 'hooks'),
  newBranch: () => {
    if (chat.conversationId) { notify.info(t('chat.branchOnlyNew')); return }
    ownBranch.value = true
    notify.info(t('chat.branchOn'))
  },
  viewChanges: () => emit('view-changes'),
  openFile: (path) => emit('open-file', path),
  go: (path) => router.push(path),
  onRenamed: (title) => {
    const id = String(chat.conversationId || '')
    const tab = activeTab()
    if (tab) { tab.label = title; tab.named = true }
    if (id) titles.value = { ...titles.value, [id]: title }
    saveTabs()
  },
  openReport: ({ kind, args }) => openReport(kind, args),
  openForked: (fork, prompt) => openForked(fork, prompt),
  clipboard: (text) => navigator.clipboard.writeText(String(text || '')),
  download: (name, text) => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  },
})
const slashPanel = slash.panel
function closeSlashPanel() { slash.close(); nextTick(() => composerEl.value?.focus()) }
function onComposerEscape(e) {
  if (!slashPanel.value || e.defaultPrevented) return
  e.preventDefault()
  closeSlashPanel()
}
const slashAnnouncement = computed(() => {
  const p = slashPanel.value
  if (!p || p.loading) return ''
  const rows = (p.rows || []).map((r) => (r.detail ? `${r.label}: ${r.detail}` : r.label))
  return [p.title, p.text, ...rows].filter(Boolean).join('. ')
})
// A panel about one chat goes when another chat comes on screen.
watch(() => chat.conversationId, () => slash.close())
function onComposerSend(req) {
  const text = String(req?.text || '')
  if (runSlash(text, slash.ctx)) { input.value = ''; mentionText.value = null; return }
  for (const m of req?.mentions || []) if (m?.value && !picked.includes(m.value)) picked.push(m.value)
  send(text)
}

// The suggested next message (ADM-1565), the same one the web chat shows: only for the chat on screen and while no
// reply is being written. chat-ui's Composer shows it only while the box is empty; Tab puts it in the box.
const nextSuggestionText = computed(() => {
  const s = chat.nextSuggestion
  if (!s || !s.text || chat.isBusy) return null
  if (chat.conversationId == null || String(s.conversationId) !== String(chat.conversationId)) return null
  return s.text
})

// The editor's "Ask the Coding Agent about this": shown above the box until sent or removed.
const selection = ref(null)
const selectionLabel = computed(() => {
  const s = selection.value
  if (!s) return ''
  const name = s.path.split('/').pop()
  return s.start_line === s.end_line ? `${name}:${s.start_line}` : `${name}:${s.start_line}-${s.end_line}`
})
function addSelection(sel) {
  if (!sel || !sel.path || !sel.text) return
  selection.value = { path: sel.path, start_line: sel.start_line, end_line: sel.end_line, text: sel.text }
  nextTick(() => composerEl.value?.focus())
}

// The editor context goes with every message (ADM-1568) unless its chip was removed for this one. It names the project
// it was read in, so the server can refuse an editor that is not this chat's project.
const editorOff = ref(false)
// The chip says what goes: "app.py:3-5 · +2 tabs · 1 unsaved" (editorChipLabel); without that summary, the file's name.
const editorChip = computed(() => {
  if (editorOff.value) return ''
  if (props.editorShared) return editorChipLabel(props.editorShared)
  return props.editorFile ? props.editorFile.split('/').pop() : ''
})
function codeContextFor(msg) {
  const files = mentionedPaths(msg, picked)
  const ed = props.editorContext && !editorOff.value ? props.editorContext() : null
  const editor = ed ? { repo_id: String(props.repoId), ...ed } : null
  if (!files.length && !selection.value && !editor) return null
  return { files, selection: selection.value || undefined, ...(editor ? { editor } : {}) }
}

// THIS PAGE HAS THE EDITOR (owner 2026-12-16): it says so on the chat's socket (`editor_presence`) for the chat it
// shows, again every 20 s (the server forgets a page after 60 s) and when the socket comes back, and takes it back when
// it leaves the chat or closes. The server asks exactly these pages about unsaved files and stops waiting as soon as all
// of them answered. A page with no editor (the phone view) never says it.
const EDITOR_PRESENCE_MS = 20000
let editorPresenceCid = null
let editorPresenceTimer = null
function sayEditorPresence(cid, editor) {
  if (cid) chat.sendRaw({ type: 'editor_presence', conversation_id: cid, editor })
}
function updateEditorPresence() {
  const cid = props.editorBuffer && chat.conversationId != null && chat.conversationId !== ''
    ? String(chat.conversationId) : null
  if (editorPresenceCid && editorPresenceCid !== cid) sayEditorPresence(editorPresenceCid, false)
  editorPresenceCid = cid
  sayEditorPresence(cid, true)
}
watch(() => [chat.conversationId, !!props.editorBuffer], updateEditorPresence, { immediate: true })
watch(() => !!chat.connectionLost, (lost, was) => { if (was && !lost) sayEditorPresence(editorPresenceCid, true) })
onMounted(() => {
  editorPresenceTimer = setInterval(() => sayEditorPresence(editorPresenceCid, true), EDITOR_PRESENCE_MS)
})
onBeforeUnmount(() => {
  clearInterval(editorPresenceTimer)
  sayEditorPresence(editorPresenceCid, false)
  editorPresenceCid = null
})

// THE EDITOR'S PART OF A TURN (owner 2026-12-16). The agent reads a file open here with unsaved changes: the server
// asks this page for that text, and this page answers at once from the editor (only the text of that file, only when it
// is unsaved and the person shares unsaved changes). The agent saved a file over the person's unsaved text (their
// "Apply on top"): the tab reads the file again. Only this chat's frames.
function onEditorFrame(d) {
  const cid = String(d.conversation_id ?? '')
  if (!cid || cid !== String(chat.conversationId ?? '')) return
  if (d.type === 'editor_buffer_replaced') {
    if (d.path && props.editorReplaced) {
      props.editorReplaced(String(d.path), d.buffer_version ? String(d.buffer_version) : null, { deleted: d.deleted === true })
    }
    return
  }
  // EVERY PAGE WITH THE EDITOR ANSWERS; a page with no editor (the phone view) says nothing. The server waits for every
  // editor page's answer: "not open" never settles it (another page may hold the file), and no answer at all means no
  // editor is reachable, so the agent's change is refused instead of overwriting unseen text.
  if (!d.request_id || !d.path || !props.editorBuffer) return
  const want = d.want === 'content' ? 'content' : 'state'
  const ans = props.editorBuffer(String(d.path), want) || { open: false, dirty: false, buffer_version: null, content: null }
  chat.sendRaw({ type: 'editor_buffer_response', conversation_id: d.conversation_id, request_id: d.request_id,
                 path: d.path, ...ans })
}

// An approval card's answer. The "file not saved" card (capability `editor_unsaved`): the editor first does what the
// person chose (saves or discards their text; "apply on top" changes nothing here), and only then the answer goes, so
// the agent's change finds the file as chosen. A save that failed keeps the card (the editor said why).
const editorActing = ref(false)
async function onHitlRespond(answer) {
  const v = answer && answer.response_value
  const req = chat.hitlRequests.find((r) => r.request_id === answer?.request_id)
  const coding = req?.payload?.coding
  if (v && typeof v === 'object' && v.scope === 'editor' && coding?.capability === 'editor_unsaved') {
    if (editorActing.value) return
    editorActing.value = true
    try {
      const done = props.editorAct ? await props.editorAct(String(coding.path || ''), v.choice) : v.choice === 'apply_on_top'
      if (!done) return
    } catch {
      notify.error('That could not be done in the editor. Try again, or decline the change.')
      return
    } finally {
      editorActing.value = false
    }
  }
  chat.respondHitl(answer)
}

function onPermissionRespond({ card, choice }) {
  const decided = respondPermission(card, choice)
  // Only a protected file's card (`access_secret`) comes at the END of a turn: the turn went on without the values,
  // so on Allow the request runs again and can read them. Every action the agent is about to take (a risky command,
  // a protected-file change, a commit or push) pauses on the shared approval card instead, and the SAME run goes on
  // when allowed: never re-sent (ADM-1185, ADM-1200).
  if (card?.capability !== 'access_secret') return
  if (String(decided).startsWith('allow') && lastUserPrompt.value) {
    if (lastCodeContext) chat.sendMessage(lastUserPrompt.value, { codeContext: lastCodeContext })
    else chat.sendMessage(lastUserPrompt.value)
  }
}

// "Restore to before this message": asked first in the app's own dialog, then the server puts the files back. The file
// tree, the open tabs and Source control reload through the page's `changes` handler, as after a turn's edits.
const restoringId = ref(null)
async function restoreTo(message) {
  if (!message?.serverId || restoringId.value !== null || chat.isBusy) return
  const ok = await confirm({
    title: t('chat.restoreAskTitle'),
    message: t('chat.restoreAskMessage'),
    confirmText: t('chat.restoreConfirm'),
    danger: true,
  })
  if (!ok) return
  restoringId.value = message.serverId
  try {
    await api.restoreLetsCodeMessage(props.repoId, message.serverId)
    notify.success(t('chat.restored'))
    emit('changes')
  } catch (e) {
    const err = e?.response?.data?.error
    notify.error((typeof err === 'string' ? err : err?.message) || t('chat.restoreFailed'))
  } finally {
    restoringId.value = null
  }
}

// The transcript follows the end by itself while the person is there (chat-ui's VirtualList); a card or a sent
// message brings it back.
function scrollDown() { nextTick(() => transcriptEl.value?.scrollToBottom()) }
// A turn that ended may have saved a restore point on its message: show its button now, not on the next load.
watch(() => chat.isBusy, (busy, was) => { if (was && !busy) chat.refreshRestorePoints() })

// ── Background tasks (ADM-1360 release): the page's controller (the bottom panel's Tasks tab reads it too), or one of
// its own when nothing provides it. The chat on screen's list is read on opening it and after the socket comes back;
// frames bring every change in between. ──
const bg = inject(BACKGROUND_TASKS, null) || createBackgroundTasks()
const bgCounts = computed(() => bgCountsOf(bg))
// Each task's start card, under the answer of the run that started it (`started_in`, kept after a reload), else under
// the message its live `started` frame found; each task once.
const bgStartCards = computed(() => startCardsByMessage(bg, chat.messages))
// The pill: what still runs (a subagent waiting for an approval is running) and what waits for its time. Finished
// tasks are not counted: the pill goes when nothing is left running.
const bgActive = computed(() => bgCounts.value.running + bgCounts.value.scheduled)
const bgShown = computed(() => bgActive.value > 0)
const bgPillText = computed(() => {
  const { running, scheduled, needsYou } = bgCounts.value
  let text
  if (running && scheduled) text = t('chat.bgRunningScheduled', { running, scheduled })
  else if (running) text = tn('chat.bgRunningTasks', running)
  else text = tn('chat.bgScheduledTasks', scheduled)
  return needsYou ? `${text} · ${t('chat.bgNeedsYou', { n: needsYou })}` : text
})
const bgPillEl = ref(null)
// PRE-WARM (turn-start work, 2026-11-25): the project's sandbox is asked to wake when a chat opens here and at the
// person's first focus or key in the message box, so their turn does not wait for it. The card hover's own helper, at
// most once a minute per project; errors are ignored (the turn starts the sandbox anyway).
function warmProject() {
  if (props.crsReady && props.repoId) prefetchWake({ repo_id: props.repoId }, api, Date.now(), CHAT_WARM_EVERY_MS)
}
function onFocusBox() { focused.value = true; warmProject() }
// A chat opened here (on mounting, from a tab, history or a task), or the project turning ready: warm it.
watch(() => [chat.conversationId, props.crsReady], () => warmProject())
onMounted(warmProject)
// A phone (640 px and less, ADM-1330): the pill moves to the pane's top row (above, the Teleport).
const narrowQuery = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(max-width: 640px)') : null
const narrow = ref(!!narrowQuery?.matches)
function onNarrowChange(e) { narrow.value = !!e.matches }
narrowQuery?.addEventListener?.('change', onNarrowChange)
onBeforeUnmount(() => narrowQuery?.removeEventListener?.('change', onNarrowChange))
// The message a task that just started belongs to: the turn's answer on screen, else the newest message.
function anchorStarted(d) {
  const task = d.task || d
  const cid = d.conversation_id != null && d.conversation_id !== '' ? String(d.conversation_id) : String(chat.conversationId || '')
  if (!task || task.id == null || !cid || cid !== String(chat.conversationId || '')) return
  const anchorMsg = lastAssistant() || chat.messages[chat.messages.length - 1]
  if (anchorMsg) bg.anchor(cid, anchorMsg.id, task.id)
}
function toggleBgSheet() { if (bg.sheetOpen) closeBgSheet(); else bg.openSheet() }
// ── ADM-1483: the agents chip, the agent map and the Plugins panel ──
// The chip counts the chat's running background subagents (a subagent waiting for an approval still runs), from the same
// task list the pill reads, so it changes with every `background_task` frame.
const subagentTasks = computed(() => bg.listFor(bg.conversationId).filter((x) => x && x.kind === 'subagent'))
const agentsRunning = computed(() => subagentTasks.value.filter((x) => x.state === 'running').length)
// The map is read again whenever a subagent's state changes.
const subagentKey = computed(() => subagentTasks.value.map((x) => `${x.id}:${x.state}:${x.status}`).join('|'))
const pluginsOpen = ref(false)
const agentMapOpen = ref(false)
const agentsChipEl = ref(null)
function toggleAgentMap() { if (agentMapOpen.value) closeAgentMap(); else agentMapOpen.value = true }
function closeAgentMap() {
  agentMapOpen.value = false
  nextTick(() => (agentsChipEl.value ? agentsChipEl.value.focus() : composerEl.value?.focus()))
}
function closePlugins() { pluginsOpen.value = false; nextTick(() => composerEl.value?.focus()) }
function openSubagentTask(taskId) {
  const task = bg.listFor(bg.conversationId).find((x) => String(x.id) === String(taskId))
  if (task) { bg.open(task); agentMapOpen.value = false }
}
function closeBgSheet() {
  bg.closeSheet()
  // The pill is gone when the last task ended while the list was open: the message box takes the focus then.
  nextTick(() => (bgPillEl.value ? bgPillEl.value.focus() : composerEl.value?.focus()))
}
watch(() => chat.conversationId, (id) => bg.setConversation(id || ''))
watch(() => chat.connectionLost, (lost, was) => { if (was && !lost && bg.conversationId) bg.load() })

// ── Chat tabs (ADM-1221): the editor's tabs. One per chat; a tab without an id is a new chat not sent yet, and its
// first message gives it one. The list lives in useCodingChatTabs, which the editor's tab bar draws; this panel binds
// what a tab does (tabHandlers). The key never changes: the editor names its front tab by it. ──
// The page's controller (the editor draws its tabs); one of its own when nothing provides it.
const tabsStore = inject(CODING_CHAT_TABS, null) || createCodingChatTabs()
let tabSeq = 0
const TABS_KEY = () => `aadml.lc.tabs.${props.repoId}`
const titles = ref({})                    // conversation id -> its title, from Chat history

function newTab(id = null) { return { key: `t${++tabSeq}`, id: id ? String(id) : null, label: '' } }
function isActiveTab(t) { return t.id ? String(t.id) === String(chat.conversationId || '') : !chat.conversationId }
function activeTab() { return tabsStore.tabs.find(isActiveTab) || null }
function firstAsk() {
  const first = chat.messages.find((m) => m.role === 'user' && (m.content || '').trim())
  return first ? first.content.trim().slice(0, 60) : ''
}
// A tab keeps the words it was opened with: its first message, seen while it was on screen (live test 2026-11-12: a
// tab left running showed "Chat", and a restored one the server's "New Conversation").
function labelActiveTab() {
  const t = activeTab()
  const ask = firstAsk()
  if (t && ask && !t.named) t.label = ask
}
watch(firstAsk, labelActiveTab)
function tabTitle(tab) {
  // A name the chat was given (/rename, a fork's "<title> (fork)") wins over its first message.
  if (tab.named && tab.label) return tab.label
  if (isActiveTab(tab) && firstAsk()) return firstAsk()
  if (tab.label) return tab.label
  if (tab.id && titles.value[tab.id]) return titles.value[tab.id]
  return tab.id ? t('chat.tabChat') : t('chat.tabNew')
}
function tabState(t) {
  if (isActiveTab(t)) {
    if (chat.hitlRequests.length || permissionRequests.value.length) return 'needs_input'
    return chat.isBusy ? 'working' : 'idle'
  }
  return (t.id && (chat.parkedRuns || {})[t.id]) || 'idle'
}
const TAB_STATES = new Set(['working', 'needs_input', 'done', 'failed', 'idle'])
function tabStateLabel(tab) { const s = tabState(tab); return t(`chat.state.${TAB_STATES.has(s) ? s : 'idle'}`) }
// Each tab's words are kept with it: a reload or a second browser tab showed the server's "Chat with Coding Agent" for
// every chat but the one on screen (phase 8 run 5, 2026-11-20).
function saveTabs() {
  try {
    const open = tabsStore.tabs.filter((t) => t.id)
    localStorage.setItem(TABS_KEY(), JSON.stringify({ ids: open.map((t) => t.id),
                                                       labels: Object.fromEntries(open.filter((t) => t.label).map((t) => [t.id, t.label])),
                                                       named: open.filter((t) => t.named).map((t) => t.id),
                                                       active: chat.conversationId || null }))
  } catch { /* private window: the tabs are not remembered */ }
}
// A chat kept from before ADM-1452 is named by a number, which names nothing now: it is dropped, never opened.
function readSavedTabs() {
  let saved = null
  try { saved = JSON.parse(localStorage.getItem(TABS_KEY()) || 'null') } catch { return null }
  if (!saved || typeof saved !== 'object') return null
  return { ...saved, ids: (Array.isArray(saved.ids) ? saved.ids : []).filter(isPublicId),
           active: isPublicId(saved.active) ? saved.active : null }
}
// The first message of a new tab gives it its conversation id.
watch(() => chat.conversationId, (id) => {
  if (!id) return
  const sid = String(id)
  if (!tabsStore.tabs.some((t) => t.id === sid)) {
    const fresh = tabsStore.tabs.find((t) => !t.id)
    if (fresh) fresh.id = sid
    else tabsStore.tabs.push(newTab(sid))
  }
  labelActiveTab()                         // after the id is on its tab, so the first message names THIS tab
  // A chat started with "Work on a new branch" (ADM-1327) is on lets-code/<its id> from its first turn: the server
  // names it so, from the id alone. Its tab and branch bar show it now; the turn's own frames confirm it.
  if (pendingOwnBranch) { pendingOwnBranch = false; ownBranch.value = false; tabsStore.setBranch(sid, `lets-code/${sid}`) }
  saveTabs()
})
// The page's address names the chat on screen. Only a chat with an id is named: the store is cleared while the panel
// opens (`onMounted`), and that must not take the chat out of the address before it is opened again. A new chat not
// sent yet takes it out (`newChat`).
watch(() => chat.conversationId, (id) => { if (id) emit('chat-opened', String(id)) })

async function selectTab(t) {
  if (isActiveTab(t)) return
  resumeCancelled = true
  historyOpen.value = false
  if (t.id) await openConversation({ id: t.id })
  else chat.reset()                       // a running chat is never stopped: it keeps its socket (the store parks it)
  saveTabs()
}
function newChat() {
  resumeCancelled = true                 // a New chat pressed while the last one loads is not overridden
  ownBranch.value = false                // off by default for every new chat (owner decision D4)
  let t = tabsStore.tabs.find((x) => !x.id)
  if (!t) { t = newTab(); tabsStore.tabs.push(t) }
  chat.reset()                            // never stops the chat on screen: a running one keeps going in its tab
  historyOpen.value = false
  saveTabs()
  emit('chat-opened', null)
  nextTick(() => composerEl.value?.focus())
}
// Closing a chat tab never stops its chat (it stays in Chat history). With none left, the editor shows its files.
async function closeTab(t) {
  const i = tabsStore.tabs.indexOf(t)
  if (i < 0) return
  const wasActive = isActiveTab(t)
  tabsStore.tabs.splice(i, 1)
  if (!tabsStore.tabs.length) {
    chat.reset()
    emit('chat-opened', null)
    tabsStore.showFiles()
  } else if (wasActive) {
    await selectTab(tabsStore.tabs[Math.min(i, tabsStore.tabs.length - 1)])
  }
  saveTabs()
}
const tabHandlers = { select: selectTab, newChat, close: closeTab, title: tabTitle, state: tabState,
                      stateLabel: tabStateLabel, isActive: isActiveTab }
// A chat left running reports the files its turn changed, so the tree and Source control reload as for this one.
function onParkedFrame(_id, d) {
  if (bg.handleFrame(d, _id)) return
  if (d && d.type === 'lets_code_changes') { noteWorktree(d); emit('changes') }
  if (d && d.type === 'lets_code_branch') noteBranch(d)
}
function noteBranch(d) {
  if (d && d.chat_id != null && d.branch) tabsStore.setBranch(d.chat_id, d.branch)
  if (d && String(d.chat_id) === String(chat.conversationId || '')) branchRefresh.value += 1
}
// A chat the Coding Agent moved into its own copy (backend phase 7b): the frame names the chat and its branch, and
// that chat's tab shows the branch.
function noteWorktree(d) {
  const w = d && d.worktree
  if (w && w.chat_id != null && w.branch) tabsStore.setBranch(w.chat_id, w.branch)
}
// On opening the project: which chats already work in their own copy, so their tabs show it at once.
async function loadChatBranches() {
  try {
    const { data } = await api.getChatWorktrees(props.systemId, props.repoId)
    if (!resumeCancelledByUnmount) tabsStore.setBranches(data?.worktrees || [])
  } catch { /* the tabs show no branch until a turn or Source control names one */ }
}
let resumeCancelledByUnmount = false
function rememberTitles(list) {
  const next = { ...titles.value }
  for (const c of list || []) next[String(c.id)] = convTitle(c)
  titles.value = next
}
async function loadHistory() {
  loadingHistory.value = true
  try {
    const { data } = await api.getConversations({ repository: props.repoId })
    conversations.value = data?.results || data || []
    rememberTitles(conversations.value)
  } catch (e) { conversations.value = [] }
  finally { loadingHistory.value = false }
}
function toggleHistory() {
  historyOpen.value = !historyOpen.value
  if (historyOpen.value) loadHistory()
}
async function openConversation(c) {
  historyOpen.value = false
  // A chat opened from Chat history gets a tab of its own (or its open tab is shown), in front.
  if (!tabsStore.tabs.some((t) => t.id === String(c.id))) tabsStore.tabs.push(newTab(c.id))
  tabsStore.front = true
  if (c.title || c.last_message) rememberTitles([c])
  if (String(c.id) === String(chat.conversationId)) return
  await chat.openConversation(c.id)
  chat.repoId = String(props.repoId)                     // a chat of this project stays on this project's socket
  if (agentId.value) chat.selectedAgentId = String(agentId.value)
  scrollDown()
}
// /fork (ADM-1482): the copy the server made opens in a tab of its own, in front, named "<title> (fork)"; a fork on its
// own branch shows that branch on its tab. The prompt typed after /fork is its first message there. The original keeps
// its tab and goes on as it was.
async function openForked(fork, prompt = '') {
  const id = String(fork.id)
  rememberTitles([{ id, title: fork.title }])
  if (!tabsStore.tabs.some((x) => x.id === id)) tabsStore.tabs.push({ ...newTab(id), label: fork.title, named: true })
  await openConversation({ id, title: fork.title })
  if (fork.working_copy === 'own_branch' && fork.branch) tabsStore.setBranch(id, fork.branch)
  saveTabs()
  notify.success(fork.working_copy === 'own_branch'
    ? t('slash.fork.ownBranch', { title: fork.title, branch: fork.branch, start: fork.start })
    : t('slash.fork.done', { title: fork.title }))
  if (prompt) await send(prompt)
}
// The server names a chat it has no title for "New Conversation": that is no title, so its last message names it.
const GENERIC_TITLES = new Set(['new conversation', 'new chat', 'untitled chat'])
// A chat made before 2026-11-20 may still be titled "Chat with <agent>"; it says nothing about the chat. (The server
// now titles every chat from its first message: agent/services/conversation_title.py.)
const DEFAULT_TITLE = /^chat with /i
function convTitle(c) {
  const title = (c.title || '').trim()
  if (title && !GENERIC_TITLES.has(title.toLowerCase()) && !DEFAULT_TITLE.test(title)) return title
  const lm = c.last_message && c.last_message.content
  return lm ? lm.slice(0, 60) : t('chat.untitled')
}
function relTime(ts) {
  if (!ts) return ''
  const d = (Date.now() - new Date(ts).getTime()) / 1000
  if (d < 60) return t('chat.justNow')
  if (d < 3600) return t('chat.minutesAgo', { n: Math.floor(d / 60) })
  if (d < 86400) return t('chat.hoursAgo', { n: Math.floor(d / 3600) })
  if (d < 604800) return t('chat.daysAgo', { n: Math.floor(d / 86400) })
  return new Date(ts).toLocaleDateString()
}

// "Changed 2 files: page.tsx, layout.tsx", "and 3 more changes not committed" when earlier work is waiting too.
function changesText(ch) {
  const files = ch.files || []
  const names = files.map((f) => f.path.split('/').pop())
  const shown = names.slice(0, 3).join(', ') + (names.length > 3 ? t('chat.changedMore', { n: names.length - 3 }) : '')
  const head = files.length
    ? t('chat.changed', { n: files.length, files: t(files.length === 1 ? 'chat.word.file' : 'chat.word.files'), names: shown })
    : t('chat.noFilesChanged')
  const others = (ch.total || 0) - files.length
  return others > 0 ? tn('chat.moreChanges', others, { head }) : head
}

// "Review changes" (ADM-1314): the review is of the person's message that started this answer's turn: the first of
// the person's messages after the answer before it (a message sent while the agent worked steers the same turn). A
// message sent here has its saved id once the turn has ended (refreshRestorePoints); it is read again if not yet.
function turnMessageOf(answer) {
  const list = chat.messages
  const at = list.indexOf(answer)
  if (at < 0) return null
  let found = null
  for (let i = at - 1; i >= 0; i--) {
    const m = list[i]
    if (m.role === 'assistant') break
    if (m.role === 'user' && m.authoredBy !== 'system') found = m
  }
  return found
}
async function reviewChanges(answer) {
  let msg = turnMessageOf(answer)
  if (msg && msg.serverId == null) {
    try { await chat.refreshRestorePoints() } catch { /* said below */ }
    msg = turnMessageOf(answer)
  }
  if (!msg || msg.serverId == null) {
    notify.error(t('chat.notSavedYet'))
    return
  }
  emit('review-changes', { messageId: msg.serverId, conversationId: chat.conversationId || null,
                           count: (answer.lcCard?.changes?.files || []).length })
}

// The Review tab's comments (ADM-1329): ONE message to the chat that made the change, the way the editor's "Ask the
// Coding Agent about this" reaches it. That chat's tab is opened (or brought in front); a chat that cannot be opened
// leaves the one in front to take it. The words in the box and its files stay for the person's own next message.
// `files`: pictures sent with THIS message only (the Preview tab's "Ask the agent" sends the preview's, ADM-1318).
async function sendReview({ conversationId = null, text = '', files = [] } = {}) {
  const msg = String(text || '').trim()
  if (!msg || !props.crsReady || !agentId.value) return false
  const cid = conversationId != null && conversationId !== '' ? String(conversationId) : ''
  if (cid && cid !== String(chat.conversationId || '')) {
    resumeCancelled = true
    try { await openConversation({ id: cid }) } catch { /* the chat in front takes it */ }
  }
  tabsStore.front = true
  const held = chat.pendingAttachments.slice()
  chat.pendingAttachments = []
  const own = Array.isArray(files) ? files : []
  let ok = false
  try {
    if (own.length) chat.addAttachments(own)
    ok = !!(await chat.sendMessage(msg))
  } finally {
    // A message the chat did not take leaves no picture of its own behind in the box.
    if (!ok && own.length) chat.pendingAttachments = chat.pendingAttachments.filter((a) => !own.includes(a.file))
    if (held.length) chat.pendingAttachments = [...held, ...chat.pendingAttachments]
  }
  if (ok) {
    lastUserPrompt.value = msg
    lastCodeContext = null
    activity.length = 0
    scrollDown()
  }
  return ok
}

function openPreview(c) {
  // The IDE's Preview tab on that port (ADM-1205 phase D): it asks AADML for a fresh signed link, after AADML has woken
  // the sandbox and started the app again when it had stopped. "Open in a new tab" is there too.
  c.preview.error = ''
  emit('open-preview', c.preview.port)
}

// Reopening a project continues its last Coding Agent chat (ADM-1209). The panel used to start blank on every
// open, so each page load made a new conversation and an earlier chat looked lost. The newest of this project's
// chats (the server lists only the person's own, newest first) is opened, never over a chat already begun here:
// nothing typed, nothing sent, no conversation open. New chat and the history menu work as before.
let resumeCancelled = false
// Read once, as the panel opens: the address can change while the project's chats load.
const addressedChat = props.chatId != null && props.chatId !== '' ? String(props.chatId) : null
// With tabs: the tabs this project had open are opened again (those still in its history), on the one that was
// active; with none remembered, the newest chat, as before.
async function resumeLastChat() {
  try {
    const { data } = await api.getConversations({ repository: props.repoId })
    const list = data?.results || data || []
    rememberTitles(list)
    if (resumeCancelled) return
    if (chat.conversationId || chat.isBusy || chat.messages.length || input.value.trim()) return
    const known = new Set(list.map((c) => String(c.id)))
    const saved = readSavedTabs()
    const ids = ((saved && saved.ids) || []).map(String).filter((id) => known.has(id))
    // The chat the address named when the panel opened comes first (a reload), when it is one of this project's chats.
    const named = addressedChat != null && known.has(addressedChat) ? addressedChat : null
    if (named && !ids.includes(named)) ids.push(named)
    if (ids.length) {
      const labels = (saved && saved.labels && typeof saved.labels === 'object') ? saved.labels : {}
      const namedTabs = new Set(Array.isArray(saved && saved.named) ? saved.named.map(String) : [])
      tabsStore.tabs = ids.map((id) => ({ ...newTab(id), label: String(labels[id] || ''), named: namedTabs.has(id) }))
      const active = named || (saved && saved.active && ids.includes(String(saved.active)) ? String(saved.active)
        : ids[ids.length - 1])
      await openConversation({ id: active })
      return
    }
    const latest = list[0]
    if (!latest) return
    tabsStore.tabs = [newTab(latest.id)]
    await openConversation(latest)
  } catch { /* the blank chat stays: nothing was lost */ }
}

async function loadAgent() {
  try {
    const { data } = await api.unifiedConfig(props.systemId)
    if (data?.agent_id) {
      agentId.value = String(data.agent_id)
      chat.setAgent(agentId.value)          // also warms the agent on the project's socket
    }
  } catch (e) { /* Send stays disabled until the agent is known */ }
}

onMounted(() => {
  previous = { repoId: chat.repoId, agentId: chat.selectedAgentId }
  chat.reset()
  chat.repoId = String(props.repoId)
  chat.newChatRepoId = String(props.repoId)

  chat.setTurnMode('work')                 // the Coding Agent's project chats work by default; the person may pick Chat
  chat.surfaceHandler = onProjectFrame
  chat.parkedFrameHandler = onParkedFrame
  chat.keepRunsOnLeave = true
  tabsStore.bind(tabHandlers)
  tabsStore.tabs = [newTab()]
  tabsStore.front = true                   // the project opens on its chat, as Claude Code's does in VS Code
  loadAgent()
  resumeLastChat()
  loadChatBranches()
})
onBeforeUnmount(() => {
  resumeCancelled = true
  resumeCancelledByUnmount = true
  if (chat.surfaceHandler === onProjectFrame) chat.surfaceHandler = null
  if (chat.parkedFrameHandler === onParkedFrame) chat.parkedFrameHandler = null
  chat.newChatRepoId = null
  chat.reset()                             // a Coding Agent chat still running keeps going on its own socket
  chat.keepRunsOnLeave = false
  tabsStore.unbind(tabHandlers)
  bg.reset()
  // Give the main chat back what it had: its own socket endpoint and agent.
  if (previous) { chat.repoId = previous.repoId || 0; if (previous.agentId) chat.selectedAgentId = previous.agentId }
})

// A chat of this project opened from elsewhere on the page (a background task's chat, ADM-1328): its tab, in front.
async function openChat(id) {
  if (id == null || id === '') return false
  resumeCancelled = true
  await openConversation({ id: String(id) })
  return true
}

// The editor's phone header lists the project's chats in its Chats menu (ADM-1330): the same list as Chat history.
defineExpose({ send, addSelection, sendReview, openChat, loadHistory, openConversation, convTitle,
  history: conversations, historyLoading: loadingHistory })
</script>

<style scoped>
.uac {
  --uac-on-solid: white;   /* text on a solid primary/danger fill: the same in both themes */
  display: flex; flex-direction: column; height: 100%; min-height: 0; background: var(--vm-surface); color: var(--vm-ink);
}
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }

/* ── Top bar ── */
.uac-head { flex: 0 0 auto; display: flex; align-items: center; gap: 8px; padding: 7px 10px; border-bottom: 1px solid var(--vm-line); background: var(--vm-surface); }
.uac-title { display: inline-flex; align-items: center; gap: 7px; font: 700 13px var(--vm-font-sans); color: var(--vm-ink); white-space: nowrap; }
.uac-title :deep(svg) { width: 15px; height: 15px; color: var(--vm-violet); }
.uac-head-actions { margin-left: auto; display: flex; align-items: center; gap: 4px; }
.uac-hbtn:focus-visible, .uac-circle:focus-visible { outline: 2px solid var(--vm-violet); outline-offset: 2px; }
.uac-hwrap { position: relative; }
.uac-hbtn { display: grid; place-items: center; width: 32px; height: 32px; border: none; background: transparent; color: var(--vm-ink-soft); border-radius: 8px; cursor: pointer; transition: color .15s, background-color .15s; }
.uac-hbtn:hover { background: var(--vm-surface-soft); color: var(--vm-ink); }
.uac-hbtn.on { background: var(--vm-violet-soft); color: var(--vm-violet); }
.uac-hbtn :deep(svg) { width: 16px; height: 16px; }
.uac-hbackdrop { position: fixed; inset: 0; z-index: 40; }
.uac-hmenu {
  position: absolute; top: calc(100% + 6px); right: 0; z-index: 41; width: min(300px, calc(100vw - 32px)); max-height: 360px; overflow-y: auto;
  background: var(--vm-surface); border: 1px solid var(--vm-line); border-radius: 12px;
  box-shadow: var(--vm-shadow-l); padding: 6px;
}
.uac-hmenu-head { font: 600 12.5px var(--vm-font-sans); color: var(--vm-ink-soft); padding: 6px 8px 8px; }
.uac-hmenu-empty { font-size: 13px; color: var(--vm-ink-faint); padding: 12px 8px; text-align: center; }
.uac-hitem { display: flex; flex-direction: column; gap: 2px; width: 100%; text-align: left; border: none; background: transparent; padding: 8px 9px; border-radius: 9px; cursor: pointer; transition: background-color .12s; }
.uac-hitem:hover { background: var(--vm-surface-soft); }
.uac-hitem.active { background: var(--vm-violet-soft); }
.uac-hitem-title { font: 600 13px var(--vm-font-sans); color: var(--vm-ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.uac-hitem-meta { font-size: 11.5px; color: var(--vm-ink-faint); }

/* ── The conversation: the shared transcript, fitted to this narrow side panel (as Video Studio does) ── */
.uac-stream { flex: 1; min-height: 0; overflow: hidden; display: flex; flex-direction: column; overflow-wrap: anywhere; }
/* chat-ui's Transcript is the scroller (a virtual list); the page's own lines under an entry line up with its rows. */
.uac-tx { flex: 1 1 auto; min-height: 0; }
.uac-tx :deep(.vl-scroll) { padding: 8px 4px 12px; }
.uac-stream .uac-empty { padding: 12px; }
.uac-pending { display: flex; flex-direction: column; gap: 8px; padding: 4px 12px 8px; }
.uac-pending :deep(.hitl-modal) { width: 100%; min-width: 0; max-height: none; }
.uac-ufiles, .uac-bgevent { display: flex; flex-wrap: wrap; gap: 6px; padding: 2px 12px 6px; justify-content: flex-end; }
.uac-bgevent { justify-content: flex-start; }
.uac-ufile { display: inline-flex; align-items: center; gap: 5px; max-width: 100%; padding: 4px 9px; border: 1px solid var(--vm-line); border-radius: 8px; font-size: 12px; color: var(--vm-ink-soft); text-decoration: none; }
.uac-ufile:hover { background: var(--vm-surface-soft); color: var(--vm-ink); }
.uac-ufile :deep(svg) { width: 13px; height: 13px; }
.uac-pause { display: flex; gap: 6px; padding: 0 12px 6px 30px; }
.uac-acts { display: flex; gap: 2px; padding: 0 12px 8px 26px; }
.uac-uacts { display: flex; justify-content: flex-end; padding: 0 12px 6px; }
.uac-uthumb { max-width: 160px; max-height: 160px; border-radius: 8px; border: 1px solid var(--vm-line-2); cursor: zoom-in; }
.uac-full, .uac-meta { padding: 0 12px 6px 30px; }
.uac-full { display: flex; align-items: center; gap: 8px; }
.uac-reasons { margin: 0 12px 8px 30px; }
.uac-act { display: grid; place-items: center; width: 28px; height: 28px; border: none; border-radius: 8px; background: transparent; color: var(--vm-ink-faint); cursor: pointer; transition: background-color .15s, color .15s; }
.uac-act:hover:not(:disabled), .uac-act.on { background: var(--vm-surface-soft); color: var(--vm-ink); }
.uac-act.on { color: var(--vm-violet); }
.uac-act:disabled { opacity: .45; cursor: not-allowed; }
.uac-act:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.uac-act :deep(svg) { width: 14px; height: 14px; }
.uac-empty { margin: auto; text-align: center; color: var(--vm-ink-soft); max-width: 320px; font-size: 13.5px; line-height: 1.5; }
.uac-empty :deep(svg) { width: 24px; height: 24px; margin-bottom: 8px; color: var(--vm-violet); }

.uac-cards { display: flex; flex-direction: column; gap: 8px; margin: -6px 0 14px 30px; }
.ai-changes { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 10px; border: 1px solid var(--vm-line); border-radius: 10px; background: var(--vm-surface); font-size: 12.5px; color: var(--vm-ink-soft); }
.ai-changes :deep(svg) { width: 15px; height: 15px; color: var(--vm-violet); flex: 0 0 auto; }
.ai-changes-text { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; }
.ai-changes-open { min-height: 32px; padding: 0 12px; border: 1px solid var(--vm-line-2); border-radius: 8px; background: var(--vm-surface); color: var(--vm-ink); font: 600 12.5px var(--vm-font-sans); cursor: pointer; transition: background-color .15s; }
.ai-changes-open:hover { background: var(--vm-surface-soft); }
.ai-changes-open:focus-visible { outline: 2px solid var(--vm-violet); outline-offset: 2px; }
.ai-preview { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 10px; border: 1px solid var(--vm-line); border-radius: 10px; background: var(--vm-surface); font-size: 12.5px; color: var(--vm-ink-soft); }
.ai-preview :deep(svg) { width: 15px; height: 15px; color: var(--vm-violet); flex: 0 0 auto; }
.ai-preview-text { flex: 1 1 auto; min-width: 0; }
.ai-preview-open { min-height: 32px; padding: 0 12px; border: none; border-radius: 8px; background: var(--vm-violet); color: var(--uac-on-solid); font: 600 12.5px var(--vm-font-sans); cursor: pointer; transition: filter .15s; }
.ai-preview-open:hover { filter: brightness(1.08); }
.ai-preview-open:focus-visible { outline: 2px solid var(--vm-violet); outline-offset: 2px; }
.ai-preview-err { flex-basis: 100%; color: var(--vm-red-ink); }

.uac-tasks { flex: 0 0 auto; padding: 8px 10px 0; border-top: 1px solid var(--vm-line); }
.uac-tasks :deep(.ctl) { margin: 0; }
.uac-tasks + .uac-composer { border-top: none; }

/* ── The background-tasks pill (ADM-1360 release), above the composer's box ── */
.uac-bg { display: flex; flex-wrap: wrap; gap: 6px; }
.uac-bg-pill { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; min-height: 28px; padding: 0 10px; border: 1px solid var(--vm-line-2); border-radius: 999px; background: var(--vm-surface); color: var(--vm-ink-soft); font: 600 12px var(--vm-font-sans); font-variant-numeric: tabular-nums; cursor: pointer; transition: background-color .15s, border-color .15s, color .15s; touch-action: manipulation; }
.uac-bg-pill span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.uac-bg-pill :deep(svg) { width: 14px; height: 14px; flex: 0 0 auto; }
.uac-bg-pill.live :deep(svg) { color: var(--vm-violet); }
.uac-bg-pill:hover, .uac-bg-pill.on { border-color: var(--vm-violet); background: var(--vm-violet-soft); color: var(--vm-ink); }
.uac-bg-pill:focus-visible { outline: 2px solid var(--vm-focus, var(--vm-violet)); outline-offset: 2px; }
.uac-bg-pill .spin { animation: uacspin 1s linear infinite; }
.uac-bg-pill.needs { border-color: var(--vm-amber); }
/* The pill fades out when the last task ends (and in when one starts). */
.uac-bg-fade-enter-active, .uac-bg-fade-leave-active { transition: opacity .2s ease; }
.uac-bg-fade-enter-from, .uac-bg-fade-leave-to { opacity: 0; }

/* The live card of a background task this turn started. */
.uac-bgstart { display: flex; flex-direction: column; gap: 8px; margin: -6px 0 14px 30px; }

/* ── Restore to before a message: a quiet action under the person's own bubble ── */
.uac-report { display: flex; margin: 2px 0 6px; }
.uac-restore { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 4px; margin: -8px 0 14px; }
.uac-restore-btn { display: inline-flex; align-items: center; gap: 6px; min-height: 30px; padding: 0 10px; border: 1px solid transparent; border-radius: 8px; background: transparent; color: var(--vm-ink-soft); font: 600 12px var(--vm-font-sans); cursor: pointer; transition: color .15s, background-color .15s, border-color .15s; }
.uac-restore-btn :deep(svg) { width: 14px; height: 14px; }
.uac-restore-btn:hover:not(:disabled) { color: var(--vm-ink); background: var(--vm-surface-soft); border-color: var(--vm-line); }
.uac-restore-btn:disabled { opacity: .5; cursor: not-allowed; }
.uac-restore-btn:focus-visible { outline: 2px solid var(--vm-violet); outline-offset: 2px; }
.uac-restore-btn .spin { animation: uacspin 1s linear infinite; }
@keyframes uacspin { to { transform: rotate(360deg); } }

/* ── @ mentions and the selection (ADM-1205 phase E) ── */
.uac-composer { position: relative; }
.uac-mention-status { margin: 0; padding: 4px 4px 0; font-size: 12px; color: var(--vm-ink-faint); }
.uac-sel { display: inline-flex; align-items: center; gap: 6px; max-width: calc(100% - 16px); margin: 8px 8px 0; padding: 4px 6px 4px 8px; border: 1px solid var(--vm-line); border-radius: 8px; background: var(--vm-bg); font: 12px var(--vm-font-mono); color: var(--vm-ink-soft); }
.uac-sel :deep(svg) { width: 14px; height: 14px; flex: 0 0 auto; color: var(--vm-violet); }
.uac-sel-t { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.uac-sel-x { flex: 0 0 auto; width: 18px; height: 18px; line-height: 1; border: none; border-radius: 9999px; background: var(--vm-line-2); color: var(--vm-ink-soft); font-size: 14px; cursor: pointer; touch-action: manipulation; }
.uac-sel-x:hover { color: var(--vm-ink); }
.uac-sel-x:focus-visible { outline: 2px solid var(--vm-focus, var(--vm-violet)); outline-offset: 1px; }
@media (pointer: coarse) { .uac-sel-x { width: 32px; height: 32px; } }

/* ── Attachments (ADM-1205 phase E) ── */
.uac-attach { padding: 8px 8px 0; }
.uac-box.dragging { outline: 2px dashed var(--vm-violet); outline-offset: 2px; }
.uac-attach-btn { display: grid; place-items: center; width: 30px; height: 30px; flex: 0 0 auto; border: none; border-radius: 8px; background: transparent; color: var(--vm-ink-soft); cursor: pointer; transition: background-color .15s, color .15s; touch-action: manipulation; }
.uac-attach-btn:hover:not(:disabled) { background: var(--vm-surface-soft); color: var(--vm-ink); }
.uac-attach-btn:disabled { opacity: .45; cursor: not-allowed; }
.uac-attach-btn:focus-visible { outline: 2px solid var(--vm-focus, var(--vm-violet)); outline-offset: 1px; }
.uac-attach-btn :deep(svg) { width: 16px; height: 16px; }
@media (pointer: coarse) { .uac-attach-btn { width: 44px; height: 44px; } }
.uac-branch-btn.on { background: var(--vm-violet-soft); color: var(--vm-violet-ink); }

/* ── Composer ── */
.uac-composer { border-top: 1px solid var(--vm-line); padding: 10px; display: flex; flex-direction: column; gap: 6px; }
.uac-box { display: flex; flex-direction: column; gap: 6px; padding: 8px 10px; background: var(--vm-surface); border: 1.5px solid var(--vm-line-2); border-radius: 16px; transition: border-color .18s var(--vm-ease2), box-shadow .18s; }
.uac-box.focused { border-color: var(--vm-focus); box-shadow: 0 0 0 4px color-mix(in srgb, var(--vm-focus) 18%, transparent); }
/* chat-ui's Composer inside the page's box: the box is the page's (its radius and focus ring); the Composer brings the
   input, the / and @ menus and the bar. Send and Stop keep the page's round buttons. */
.uac-cp { padding: 0; gap: 4px; }
.uac-cp :deep(.cp-box) { border: none; background: transparent; border-radius: 0; }
.uac-cp :deep(.cp-input) { font-size: 14px; line-height: 1.5; min-height: 40px; max-height: 200px; padding: 5px 2px; color: var(--vm-ink); }
.uac-cp :deep(.cp-input-wrap) { display: flex; align-items: flex-start; gap: 6px; }
.uac-cp :deep(.cp-input) { flex: 1 1 auto; min-width: 0; }
.uac-cp :deep(.cp-bar) { gap: 6px; padding: 2px 0 0; }
.uac-cp :deep(.cp-send), .uac-cp :deep(.cp-stop) { width: 34px; height: 34px; border-radius: 50%; border: none; }
.uac-cp :deep(.cp-send) { background: var(--vm-violet); color: var(--uac-on-solid, #fff); }
.uac-cp :deep(.cp-send:hover:not(:disabled)) { background: var(--vm-violet-d); }
.uac-cp :deep(.cp-stop) { background: var(--vm-danger); color: var(--uac-on-solid, #fff); }
.uac-cp :deep(.cp-menu) { box-shadow: var(--vm-shadow-l); border-radius: 12px; }
.uac-sel, .uac-attach { margin: 0 2px 2px; }
.uac-hint { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 0 4px; font-size: 11.5px; color: var(--vm-ink-faint); }
.uac-conn { display: inline-flex; align-items: center; gap: 5px; color: var(--vm-ink-faint); }
.uac-conn-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--vm-amber); }
.uac-conn.on .uac-conn-dot { background: var(--vm-green); }
.uac-hint > span:last-child { margin-left: auto; text-align: right; }

@media (max-width: 640px) {
  .uac-hbtn { width: 44px; height: 44px; }
  .uac-cp :deep(.cp-send), .uac-cp :deep(.cp-stop) { width: 44px; height: 44px; }
  .uac-act { width: 44px; height: 44px; }
  .uac-attach-btn { width: 44px; height: 44px; }
  .uac-hint > span:last-child { display: none; }
  .ai-changes-open, .ai-preview-open, .uac-restore-btn, .uac-bg-pill { min-height: 44px; }
  .uac-cp :deep(.cp-input) { font-size: 16px; }
  /* WRAP, never overlap (ADM-1330, live at 375 px 2026-11-23): the attach button, the model picker and the Chat/Work
     switch at their 44 px size do not fit one row beside Send/Stop, which then covered the switch. Send/Stop stays at
     the bottom right, as in ChatComposer (the two rows are set below). */
  /* THE MESSAGE BOX IS ALWAYS IN VIEW (live at 375 px, 2026-11-25: the task list and the background-tasks pill pushed
     the whole box, or its bottom row, out of the pane). The box never shrinks; the conversation scrolls, and the task
     list, a permission card and the branch bar shrink and scroll on their own before the box would move. */
  .uac-composer { flex: 0 0 auto; }
  .uac-head { padding: 2px 6px 2px 10px; }   /* its 44 px History button sets the height: 48 px, not 58 */
  .uac-tasks { flex: 0 1 auto; min-height: 0; max-height: 25%; overflow-y: auto; overscroll-behavior: contain; }
  /* The task list starts closed on a phone (ChatTaskList `start-closed`): closed, it is its one-line summary. */
  .uac-tasks :deep(.ctl:not(.open) .ctl-rail) { display: none; }
  .uac > .uac-pending, .uac > :deep(.cbb) { flex-shrink: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
  /* A long message grows the box only so far; it scrolls inside after that. */
  .uac-cp :deep(.cp-input) { max-height: min(200px, 15dvh); }
  /* The pill took 40 px above the box: here it is in the pane's top row, beside History (its list opens as a bottom
     sheet), and the connection line under the box shows only while the chat is reconnecting. */
  .uac-head-slot { flex: 1 1 auto; min-width: 0; display: flex; justify-content: flex-end; }
  .uac-head-slot .uac-bg { min-width: 0; }
  .uac-composer { padding: 8px 10px; }
  .uac-hint.quiet { display: none; }
  /* The box's controls in TWO rows, never three, and never overlapping (ADM-1330): attach, a new branch and the model
     on the first, the model's name shortened to fit; Chat/Work and Send/Stop on the second. The zero-height item is
     the break between them. */
  .uac-cp :deep(.cp-bar) { flex-wrap: wrap; align-items: center; gap: 6px; }
  .uac-cp :deep(.cp-bar::before) { content: ''; order: 2; flex: 0 0 100%; height: 0; }
  .uac-cp :deep(.cp-bar > *) { order: 1; }
  .uac-cp :deep(.cp-bar > .a-icon-btn:not(.cp-stop)) { width: 44px; height: 44px; }
  .uac-cp :deep(.cp-spacer) { display: none; }
  .uac-cp :deep(.cp-bar > .amp) { flex: 1 1 0; min-width: 0; }
  .uac-cp :deep(.amp-btn) { min-height: 44px; max-width: 100%; }
  .uac-cp :deep(.amp-label) { min-width: 0; }
  .uac-cp :deep(.cp-bar > .uac-turnmode) { order: 3; margin-right: auto; }
  .uac-cp :deep([role="radiogroup"] > button) { min-height: 44px; }
  .uac-cp :deep(.cp-bar > .cur), .uac-cp :deep(.cp-bar > .cp-stop), .uac-cp :deep(.cp-bar > .cp-send) { order: 3; }
}
@media (prefers-reduced-motion: reduce) {
  .uac-restore-btn .spin, .uac-bg-pill .spin { animation: none; }
  .uac-bg-fade-enter-active, .uac-bg-fade-leave-active { transition: none; }
}
</style>
