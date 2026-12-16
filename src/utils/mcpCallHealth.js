// The last real call through a person's MCP connection (ADM-1573). The backend records each call's outcome on the
// connection and gives it with the connector's row (`/connectors/bundle/`) and `mcp/oauth/status/`:
//   call_health          'degraded' | 'ok' | null   degraded: the last call failed after the last success
//   last_call_error      a short reason, already scrubbed by the server (never the remote server's own text)
//   last_call_error_at   ISO time of that failure
//   last_call_ok_at      ISO time of the last success
// An older backend sends none of them: nothing is shown.

/**
 * The failure to show for a connector row or connection status, or null. Reads the fields on the object itself, or
 * on its `oauth_connection` when the row nests the connection.
 * @returns {{ reason: string, at: string|null } | null}
 */
export function lastCallFailure(item) {
  if (!item || typeof item !== 'object') return null
  const src = item.call_health != null ? item : (item.oauth_connection && typeof item.oauth_connection === 'object' ? item.oauth_connection : null)
  if (!src || src.call_health !== 'degraded') return null
  const reason = typeof src.last_call_error === 'string' ? src.last_call_error.trim() : ''
  const at = typeof src.last_call_error_at === 'string' && src.last_call_error_at ? src.last_call_error_at : null
  return { reason, at }
}
