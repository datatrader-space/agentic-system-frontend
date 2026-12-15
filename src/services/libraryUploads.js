// Large uploads into the Asset Library (ADM-1556, backend agentic-docs/LARGE_VIDEO_UPLOAD_PLAN.md): one queue for the
// whole app, used by the Asset Library page and the workflow Run panel.
//
// A file goes up in parts straight to the media bucket: the server opens the upload and hands short-lived links, and
// this browser PUTs each part to its link (no AADML server carries the file, so a 20 GB video is fine). S3 keeps the
// parts it received, so a dropped connection loses only the part in flight, and a part that fails is sent again.
// One file uploads at a time, the others wait in the queue; each can be paused, resumed or cancelled.
//
// After a refresh the server lists the unfinished uploads; a browser cannot open a file by itself again, so the
// person picks the same file and only the parts S3 does not have are sent. An unfinished upload is kept 7 days.
import { reactive } from 'vue'
import api from './api'
import { getActiveWorkspaceId } from './activeWorkspace'

const IN_FLIGHT = 4          // parts sent at once
const TRIES = 6              // a part is tried this many times before the upload pauses with the reason
const LINKS_AT_ONCE = 20     // the server's most links per answer
const LINK_MS = 50 * 60 * 1000   // a link is used for at most 50 of its 60 minutes

export const ACCEPT = '.mp4,.mov,.webm,.jpg,.jpeg,.png,.webp,.gif,.mp3,.wav,.m4a,.ogg,.flac,.pdf'
export const VIDEO_ACCEPT = '.mp4,.mov,.webm,video/mp4,video/webm,video/quicktime'

/** The queue, newest last. Each item: { key, id, name, size, kind, workspace, file, state, sent, error, file_row }. */
export const queue = reactive({ items: [], restored: '' })

const doneListeners = new Set()
/** `fn(item)` is called when a file has arrived in the Asset Library. Returns the unsubscribe function. */
export function onUploaded(fn) { doneListeners.add(fn); return () => doneListeners.delete(fn) }

export function fingerprintOf(file) { return `${file.name}|${file.size}|${file.lastModified || 0}` }

function message(e, fallback) {
  const data = e?.response?.data
  return data?.error?.message || data?.error || (e?.response ? fallback : 'Check your connection, then resume.')
}

let nextKey = 1
function newItem(fields) {
  const item = reactive({ key: nextKey++, id: '', name: '', size: 0, kind: '', workspace: getActiveWorkspaceId() || '',
    file: null, state: 'waiting', sent: 0, error: '', file_row: null, parts: 0, part_bytes: 0, rate: 0, ...fields })
  item._running = null
  item._xhrs = new Set()
  return item
}

/** Put files in the queue. Each is opened on the server first: one it refuses shows in the queue with the reason. */
export async function addFiles(files) {
  const added = []
  for (const file of files) {
    const item = newItem({ name: file.name, size: file.size, file, state: 'starting' })
    queue.items.push(item)
    added.push(item)
    try {
      const { data } = await api.startLibraryUpload({ name: file.name, size: file.size, mime_type: file.type || '', fingerprint: fingerprintOf(file) })
      Object.assign(item, { id: data.id, kind: data.kind, parts: data.parts, part_bytes: data.part_bytes, state: 'waiting' })
    } catch (e) {
      Object.assign(item, { state: 'failed', error: message(e, 'This file could not be uploaded.') })
    }
  }
  pump()
  return added
}

/** The unfinished uploads of the active workspace, after a refresh: each waits for its file to be picked again. */
export async function restore() {
  const ws = getActiveWorkspaceId() || ''
  const { data } = await api.listLibraryUploads()
  for (const row of data.uploads || []) {
    if (queue.items.some((i) => i.id === row.id)) continue
    queue.items.push(newItem({ id: row.id, name: row.name, size: row.size_bytes, kind: row.kind, parts: row.parts,
      part_bytes: row.part_bytes, workspace: ws, state: 'needs_file', fingerprint: row.fingerprint, keep_until: row.keep_until }))
  }
  queue.restored = ws
  for (const item of queue.items.filter((i) => i.state === 'needs_file' && i.workspace === ws)) refreshSent(item)
}

async function refreshSent(item) {
  try {
    const { data } = await api.getLibraryUpload(item.id)
    item.sent = data.received_bytes || 0
  } catch { /* the bar starts at 0; the parts are read again when it resumes */ }
}

/** The same file picked again for a restored upload: it must have the same name and size. */
export function attachFile(item, file) {
  if (!file || file.name !== item.name || file.size !== item.size) {
    item.error = `Choose the same file: ${item.name}, ${formatBytes(item.size)}.`
    return false
  }
  Object.assign(item, { file, error: '', state: 'waiting' })
  pump()
  return true
}

export function pause(item) {
  if (!['waiting', 'uploading'].includes(item.state)) return
  item.state = 'paused'
  for (const xhr of item._xhrs) xhr.abort()
  pump()
}

export function resume(item) {
  if (item.state !== 'paused') return
  item.state = item.file ? 'waiting' : 'needs_file'
  item.error = ''
  pump()
}

export async function cancel(item) {
  const was = item.state
  item.state = 'cancelled'
  for (const xhr of item._xhrs) xhr.abort()
  if (item.id && !['done', 'failed', 'cancelled'].includes(was)) {
    try { await api.cancelLibraryUpload(item.id) } catch { /* the server cancels it after 7 days anyway */ }
  }
  remove(item)
  pump()
}

/** Take a finished, failed or cancelled file off the list. */
export function remove(item) {
  const at = queue.items.indexOf(item)
  if (at >= 0) queue.items.splice(at, 1)
}

/** Whether a file is still going up (the page warns before it is closed). */
export function busy() { return queue.items.some((i) => ['starting', 'waiting', 'uploading', 'finishing'].includes(i.state)) }

// One file at a time: the oldest waiting one of the active workspace. Nothing starts while a sender still winds down
// (a pause then a quick resume): its end calls this again, so a file never has two senders.
function pump() {
  if (queue.items.some((i) => i._running || i.state === 'uploading' || i.state === 'finishing')) return
  const ws = getActiveWorkspaceId() || ''
  const next = queue.items.find((i) => i.state === 'waiting' && i.file && i.id && i.workspace === ws)
  if (next) next._running = send(next).finally(() => { next._running = null; pump() })
}

async function send(item) {
  item.state = 'uploading'
  item.error = ''
  let have
  try {
    const { data } = await api.getLibraryUpload(item.id)
    if (data.state !== 'uploading') {
      Object.assign(item, { state: data.state === 'done' ? 'done' : 'failed', error: data.error || '', file_row: data.file })
      return
    }
    have = new Set((data.received || []).map((p) => p.number))
    item.sent = data.received_bytes || 0
  } catch (e) {
    Object.assign(item, { state: 'paused', error: message(e, 'The upload could not be read.') })
    return
  }
  const todo = []
  for (let n = 1; n <= item.parts; n++) if (!have.has(n)) todo.push(n)
  const links = new Map()
  let failure = ''
  const started = Date.now()
  const startedSent = item.sent

  async function linkFor(n) {
    const known = links.get(n)
    if (known && known.until > Date.now()) return known.url
    const ask = todo.filter((m) => m >= n && !(links.get(m)?.until > Date.now())).slice(0, LINKS_AT_ONCE)
    if (!ask.includes(n)) ask.unshift(n)
    const { data } = await api.libraryUploadLinks(item.id, ask.slice(0, LINKS_AT_ONCE))
    for (const l of data.links) links.set(l.number, { url: l.url, until: Date.now() + LINK_MS })
    return links.get(n).url
  }

  async function worker() {
    while (todo.length && item.state === 'uploading' && !failure) {
      const n = todo.shift()
      let tries = 0
      for (;;) {
        if (item.state !== 'uploading') { todo.unshift(n); return }
        try {
          const url = await linkFor(n)
          const from = (n - 1) * item.part_bytes
          await putPart(item, url, item.file.slice(from, Math.min(item.size, from + item.part_bytes)), started, startedSent)
          break
        } catch (e) {
          if (item.state !== 'uploading') { todo.unshift(n); return }
          tries += 1
          links.delete(n)
          if (e?.response && e.response.status < 500 && e.response.status !== 429) { failure = message(e, 'The upload was refused.'); return }
          if (tries >= TRIES) { failure = 'A part could not be sent. Check your connection, then resume.'; return }
          await new Promise((r) => setTimeout(r, Math.min(30000, 1000 * 2 ** (tries - 1))))
        }
      }
    }
  }
  await Promise.all(Array.from({ length: IN_FLIGHT }, worker))
  if (item.state !== 'uploading') return               // paused or cancelled
  if (failure || todo.length) { Object.assign(item, { state: 'paused', error: failure || 'Not every part was sent. Resume to send the rest.' }); return }
  item.state = 'finishing'
  try {
    const { data } = await api.completeLibraryUpload(item.id)
    Object.assign(item, { state: 'done', sent: item.size, file_row: data.file, file: null })
    for (const fn of doneListeners) { try { fn(item) } catch { /* a listener's error is its own */ } }
  } catch (e) {
    const status = e?.response?.status
    if (status === 409 && e.response.data?.code === 'incomplete') { item.state = 'waiting'; return }
    Object.assign(item, { state: status === 422 ? 'failed' : 'paused', error: message(e, 'The file could not be finished.') })
  }
}

// One part, PUT to its link. XMLHttpRequest, not fetch: it reports the bytes sent as they go.
function putPart(item, url, blob, started, startedSent) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    item._xhrs.add(xhr)
    let counted = 0
    xhr.upload.onprogress = (ev) => {
      item.sent += ev.loaded - counted
      counted = ev.loaded
      const seconds = (Date.now() - started) / 1000
      if (seconds > 1) item.rate = (item.sent - startedSent) / seconds
    }
    const done = (ok, error) => {
      item._xhrs.delete(xhr)
      if (ok) { item.sent += blob.size - counted; resolve() } else { item.sent -= counted; reject(error) }
    }
    // Any answer of S3 but 2xx (an expired link, a slow-down, a lost connection) is tried again with a fresh link.
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? done(true) : done(false, new Error(`part answered ${xhr.status}`)))
    xhr.onerror = () => done(false, new Error('network'))
    xhr.onabort = () => done(false, new Error('aborted'))
    xhr.open('PUT', url)
    xhr.send(blob)
  })
}

export function formatBytes(bytes) {
  if (!bytes) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let i = 0
  let v = bytes
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++ }
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`
}

/** "About 4 minutes left", from the rate measured since it started or resumed. */
export function timeLeft(item) {
  if (!item.rate || item.state !== 'uploading') return ''
  const s = (item.size - item.sent) / item.rate
  if (s < 60) return 'Less than a minute left'
  if (s < 3600) return `About ${Math.round(s / 60)} minutes left`
  return `About ${(s / 3600).toFixed(1)} hours left`
}

if (typeof window !== 'undefined') {
  // Closing the tab stops the upload; the parts sent are kept and it resumes once the file is picked again.
  window.addEventListener('beforeunload', (e) => { if (busy()) { e.preventDefault(); e.returnValue = '' } })
}
