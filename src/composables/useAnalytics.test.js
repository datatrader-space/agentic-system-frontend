// @vitest-environment jsdom
// ADM-1459: the visit beacon carries the csrftoken cookie as X-CSRFToken, so a signed-in visitor's visit is
// not refused with 403; and nothing is sent without cookie consent.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { trackPageview, track, setConsent } from './useAnalytics'

function clearCookies() {
  document.cookie.split(';').forEach((c) => {
    const name = c.split('=')[0].trim()
    if (name) document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`
  })
}

describe('useAnalytics beacon', () => {
  let fetchMock
  beforeEach(() => {
    localStorage.clear()
    clearCookies()
    fetchMock = vi.fn(() => Promise.resolve({ ok: true }))
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    clearCookies()
  })

  it('sends nothing without consent', () => {
    trackPageview({ path: '/pricing' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('sends the CSRF token with a pageview when the cookie is set', () => {
    setConsent(true)
    document.cookie = 'csrftoken=tok-1459; path=/'
    trackPageview({ path: '/pricing' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, opts] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/analytics/collect/')
    expect(opts.headers['X-CSRFToken']).toBe('tok-1459')
    expect(opts.credentials).toBe('include')
    expect(JSON.parse(opts.body).path).toBe('/pricing')
  })

  it('sends an event without a token header when there is no cookie', () => {
    setConsent(true)
    track('signup_started')
    const [, opts] = fetchMock.mock.calls[0]
    expect(opts.headers['X-CSRFToken']).toBeUndefined()
    expect(JSON.parse(opts.body).event).toBe('signup_started')
  })
})
