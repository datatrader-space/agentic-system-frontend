// The Workflow Builder's Help address (ADM-1570): a node's guide slug follows the backend's rule
// (agent/workflow_help/builder.py node_slug), so the Help button lands on the guide the seed wrote.
import { describe, expect, it } from 'vitest'
import { nodeGuideSlug, workflowHelpUrl } from './workflowHelp'

describe('workflowHelp', () => {
  it('names a node guide wf- + its type with dots and underscores as dashes', () => {
    expect(nodeGuideSlug('vision.line_counter')).toBe('wf-vision-line-counter')
    expect(nodeGuideSlug('trigger.training.stream_event')).toBe('wf-trigger-training-stream-event')
    expect(nodeGuideSlug('')).toBe('')
  })
  it('opens the Help home, or a node guide', () => {
    expect(workflowHelpUrl()).toBe('/dashboard/workflow-builder/help#guide')
    expect(workflowHelpUrl('vision.draw_labels')).toBe('/dashboard/workflow-builder/help#guide/wf-vision-draw-labels')
  })
})
