// The page's ACTIVE workspace id ('' when none is chosen): the one every request names. The HTTP client sends it as the
// X-Workspace-ID header (services/api.js) and the chat socket as its `?workspace_id=` (services/chatService.js, through
// the store's `workspaceId` handler), the two ways the server reads it (ADM-1418, ADM-1467). Set by useWorkspace.
export function activeWorkspaceId(store = globalThis.localStorage) {
  try { return String(store?.getItem('activeWorkspaceId') || '') } catch { return '' }
}
