// A web app manifest for ONE route of the single-page app (AADML Code Remote Control, RC4): /dashboard/code can be
// added to a phone's home screen as "AADML Code" (public/code.webmanifest: start_url and scope /dashboard/code,
// standalone). index.html links no manifest, so the rest of the dashboard is not installable and is unaffected: the
// page adds the <link rel="manifest"> when it opens and takes it away when it closes. When a manifest link is already
// there (another page's), it is swapped for this one and put back on leave. No service worker.

export const CODE_MANIFEST_HREF = '/code.webmanifest'

/**
 * Links `href` as the document's manifest until the returned function is called, which restores what was there.
 * Safe to call more than once: each call restores only what it changed.
 */
export function useRouteManifest(href = CODE_MANIFEST_HREF, doc = typeof document !== 'undefined' ? document : null) {
  if (!doc || !doc.head) return () => {}
  let link = doc.head.querySelector('link[rel="manifest"]')
  const added = !link
  const previous = link ? link.getAttribute('href') : null
  if (added) {
    link = doc.createElement('link')
    link.setAttribute('rel', 'manifest')
    link.setAttribute('data-route-manifest', '')
    doc.head.appendChild(link)
  }
  link.setAttribute('href', href)
  let done = false
  return () => {
    if (done) return
    done = true
    if (added) link.remove()
    else if (previous == null) link.removeAttribute('href')
    else link.setAttribute('href', previous)
  }
}
