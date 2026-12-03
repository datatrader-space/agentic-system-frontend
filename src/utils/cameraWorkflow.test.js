import { describe, it, expect } from 'vitest'
import { cameraStarter, cameraWorkflow, CAMERA_EVENT_NODE } from './cameraWorkflow'
import { WF_NODE_DEFS, WF_PALETTE_ORDER, wfDefaultData } from '../config/wfNodeDefinitions'
import { nodeIsConfigured, nodeConfigPreview } from './wfNodeView'

describe('a workflow started from a camera', () => {
  it('reads the camera from the link, and nothing else (the rule of an old link is ignored: rules are gone, ADM-1448)', () => {
    expect(cameraStarter({ trigger: 'training.stream_event', source: '12', camera: 'Gate camera', rule: '3', workspace: '7' }))
      .toEqual({ source: 12, camera: 'Gate camera', workspace: 7 })
    expect(cameraStarter({ trigger: 'training.stream_event', source: '12' }))
      .toEqual({ source: 12, camera: '', workspace: null })
    expect(cameraStarter({ trigger: 'training.stream_event', source: '12', workspace: '7 OR 1' }).workspace).toBeNull()
    for (const bad of [{}, { trigger: 'webhook', source: '12' }, { trigger: 'training.stream_event', source: 'x' },
      { trigger: 'training.stream_event', source: '0' }, { trigger: 'training.stream_event', source: '-4' }]) {
      expect(cameraStarter(bad)).toBeNull()
    }
  })

  it('opens a canvas with the camera-event trigger of that camera', () => {
    const made = cameraWorkflow({ source: 12, camera: 'Gate camera' })
    expect(made.name).toBe('Gate camera events')
    expect(made.graph.nodes).toHaveLength(1)
    expect(made.graph.nodes[0].type).toBe(CAMERA_EVENT_NODE)
    expect(made.graph.nodes[0].data).toEqual({ source: 12, source_name: 'Gate camera', event_name: '' })
    expect(cameraWorkflow({ source: 7 }).name).toBe('Camera 7 events')
    // Made in the camera's workspace: the server makes it there or refuses (never in another one).
    expect(cameraWorkflow({ source: 12, workspace: 7 }).workspace).toBe(7)
    expect('workspace' in cameraWorkflow({ source: 12 })).toBe(false)
  })

  it('is a trigger the builder offers; the camera and the event name are optional (blank = any, plan §10.4)', () => {
    expect(WF_NODE_DEFS[CAMERA_EVENT_NODE].category).toBe('trigger')
    expect(WF_PALETTE_ORDER).toContain(CAMERA_EVENT_NODE)
    expect(wfDefaultData(CAMERA_EVENT_NODE)).not.toHaveProperty('rule')
    expect(nodeIsConfigured(CAMERA_EVENT_NODE, wfDefaultData(CAMERA_EVENT_NODE))).toBe(true)
    expect(nodeConfigPreview(CAMERA_EVENT_NODE, { source: 12, source_name: 'Gate camera', event_name: 'intrusion' })).toBe('Gate camera · "intrusion"')
    expect(nodeConfigPreview(CAMERA_EVENT_NODE, {})).toBe('any camera · any event')
  })
})
