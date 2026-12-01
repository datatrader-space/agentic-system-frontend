// ADM-1408: a reopened chat shows the same Sources panel as the live answer. The server keeps the answer's citations on
// its model_info; the store reads them back with savedCitations (both places a message is rebuilt from its saved row).
import { describe, it, expect, vi } from 'vitest'

vi.mock('../../services/api', () => ({ default: {} }))

import { savedCitations, panelCitations } from './answerMeta'

const CITES = [
  { n: 1, title: 'Find Real Estate Projects', url: 'https://www.zameen.com/new-projects' },
  { n: 2, title: 'Houses for Sale in Samanabad', url: 'https://www.zameen.com/Houses_Property/x.html', section: 'Locations' },
]

describe('savedCitations', () => {
  it('reads the citations the server kept on the answer', () => {
    expect(savedCitations({ citations: CITES })).toEqual(CITES)
  })

  it('prefers the answer_basis set when there is one', () => {
    const ab = [{ n: 2, title: 'Only cited', url: '/b' }]
    expect(savedCitations({ answer_basis: { citations: ab }, citations: CITES })).toEqual(ab)
  })

  it('falls back to the kept citations when answer_basis has none', () => {
    expect(savedCitations({ answer_basis: { citations: [] }, citations: CITES })).toEqual(CITES)
  })

  it('an answer saved without sources has none', () => {
    expect(savedCitations({})).toEqual([])
    expect(savedCitations(null)).toEqual([])
    expect(savedCitations({ citations: 'not a list' })).toEqual([])
  })

  it('a message rebuilt from them shows them in the Sources panel', () => {
    expect(panelCitations({ answerBasis: null, citations: savedCitations({ citations: CITES }) })).toEqual(CITES)
  })
})
