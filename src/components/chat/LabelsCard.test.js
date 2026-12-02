// @vitest-environment jsdom
// The Training Assistant's labels card in the shared chat (ADM-1419): each label over its photo, its first fault, and
// "Open in Review" for the assignment; any other chat action is not a labels card.
import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import LabelsCard from './LabelsCard.vue'
import { isLabelsAction, labelsCard } from '../../utils/trainingLabelsCard'

const ACTION = {
  kind: 'training_labels', target_id: 't1', project: 'p 1', assignment: 12, title: 'Labels drawn',
  labels: [{ label: 'L1', file: 'cat.jpg', faults: ['A box is outside the photo'] }, { label: 'L2', file: 'dog.jpg' }, { file: 'no-id.jpg' }],
}

describe('LabelsCard', () => {
  it('draws each label over its photo with its fault, and opens the assignment in Review', () => {
    const w = mount(LabelsCard, { props: { action: ACTION }, global: { stubs: { Icon: true } } })
    expect(w.get('.lc-head').text()).toContain('Assignment 12 · 2 photos')
    const imgs = w.findAll('img')
    expect(imgs.map((i) => i.attributes('src'))).toEqual([
      '/api/training-data/app/projects/p%201/labels/L1/preview/', '/api/training-data/app/projects/p%201/labels/L2/preview/'])
    expect(w.get('.lc-fault').text()).toContain('A box is outside the photo')
    expect(w.get('.lc-open').attributes('href')).toBe('/dashboard/training-data/#project/p%201/annotate/12')
  })

  it('is only the Training labels kind; a connector card is not one', () => {
    expect(isLabelsAction(ACTION)).toBe(true)
    expect(isLabelsAction({ kind: 'connect', service: 'Gmail' })).toBe(false)
    expect(labelsCard({ kind: 'training_labels' })).toBeNull()          // no project: nothing to show
  })
})
