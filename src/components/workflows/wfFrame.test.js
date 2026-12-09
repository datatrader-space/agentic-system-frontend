// A frame workflow (ADM-1351 phase 2): it starts with "Each camera frame"; a stream runs it, never a Run; its Test takes
// a photo for {{trigger.image}}; only the registry's frame-mode steps can follow it.
import { beforeEach, describe, expect, it } from 'vitest'
import fixture from '@/config/__fixtures__/wfStepTypes.json'
import { setStepRegistry } from '@/config/wfNodeDefinitions'
import {
  FRAME_RUN_NOTE, FRAME_TRIGGER, emptyRequiredInputs, frameRefusal, frameStepLabels, inputsNeedAsking, isFrameWorkflow, isRequiredInput,
  runInputs,
} from './wfFrame'

beforeEach(() => { setStepRegistry(JSON.parse(JSON.stringify(fixture))) })

const frame = { id: 'frame', type: FRAME_TRIGGER, data: {} }
const manual = { id: 'start', type: 'trigger.manual', data: { inputs: [{ key: 'city', default: 'Oslo' }, { key: '', default: 'x' }, { key: 'photo', type: 'image' }] } }

describe('required inputs (ADM-1466)', () => {
  const task = { key: 'task', type: 'text', default: '', required: true }
  const repo = { key: 'repo', type: 'text', default: 'shop-api', required: true }
  const note = { key: 'note', type: 'text', default: '' }

  it('an input is required only when its box is ticked', () => {
    expect(isRequiredInput(task)).toBe(true)
    expect(isRequiredInput(note)).toBe(false)
    expect(isRequiredInput({ key: 'x', required: 'yes' })).toBe(false)
  })

  it('a run asks first for a photo, or for a required input with no default', () => {
    expect(inputsNeedAsking([note, repo])).toBe(false)
    expect(inputsNeedAsking([note, task])).toBe(true)
    expect(inputsNeedAsking([{ key: 'p', type: 'image' }])).toBe(true)
    expect(inputsNeedAsking([{ ...task, default: '   ' }])).toBe(true)
  })

  it('names the required text inputs still empty, in order; a photo is checked on its own', () => {
    const inputs = [task, note, repo, { key: 'photo', type: 'image', required: true }]
    expect(emptyRequiredInputs(inputs, { task: '', note: '', repo: '' })).toEqual(['task', 'repo'])
    expect(emptyRequiredInputs(inputs, { task: '  ', repo: 'x' })).toEqual(['task'])
    expect(emptyRequiredInputs(inputs, { task: 'fix it', repo: 'x' })).toEqual([])
  })
})

describe('a frame workflow', () => {
  it('is one with an "Each camera frame" trigger', () => {
    expect(isFrameWorkflow([frame, { id: 'a', type: 'vision.model', data: {} }])).toBe(true)
    expect(isFrameWorkflow([manual])).toBe(false)
    expect(isFrameWorkflow([])).toBe(false)
    expect(isFrameWorkflow(null)).toBe(false)
    expect(FRAME_RUN_NOTE).toBe('Runs on each frame of a camera stream in Training Data. Test it here: Run opens the Run panel.')
  })

  it('asks for one photo under `image` before a test; any other workflow asks for its manual inputs', () => {
    expect(runInputs([frame])).toEqual([{ key: 'image', type: 'image', default: '' }])
    expect(runInputs([manual])).toEqual([{ key: 'city', default: 'Oslo' }, { key: 'photo', type: 'image' }])
    expect(runInputs([{ id: 'w', type: 'trigger.webhook', data: {} }])).toEqual([])
    expect(runInputs(undefined)).toEqual([])
  })

  it('refuses every step the server does not mark frame_mode, and a second trigger', () => {
    for (const type of ['vision.model', 'vision.filter', 'vision.crop', 'vision.draw', 'logic.condition', 'logic.foreach']) {
      expect(frameRefusal(type), type).toBe('')
    }
    for (const type of ['agent.run', 'llm.call', 'action.http', 'action.tool', 'action.mcp_tool', 'action.channel', 'logic.approval', 'logic.delay', 'media.generate']) {
      expect(frameRefusal(type), type).toBe('A stream cannot run this step on a camera frame.')
    }
    expect(frameRefusal('trigger.manual')).toBe('This workflow already starts on each camera frame.')
    expect(frameRefusal(FRAME_TRIGGER)).toBe('This workflow already starts on each camera frame.')
    expect(frameRefusal('no.such_step')).toBe('')
  })

  it('names the steps that may follow the frame, in the registry order, by their labels', () => {
    const labels = frameStepLabels()
    // The four vision steps, Data table and SQL database (ADM-1363), and Router, Iterator, the two aggregators and Set
    // variable (ADM-1413), and a camera's program (ADM-1448: Track objects, In zone, Time in zone, Line counter, Count,
    // Stays / absent, Only every, Schedule window, Raise event, Outputs, Motion). Condition and For-each are retired: they still
    // run on a frame but are never offered. Alert people and Camera device run only in an event workflow.
    // ADM-1448 Phase 2 adds 15: Classify, Ask a vision model, Read text, Read codes, Recognise people, Sounds heard, Find
    // keypoints, the five drawings, Blur, Object removed and Left behind (Record clip is an event workflow's).
    // ADM-1448 Phase 3 adds Custom code (frame). ADM-1490 adds 5: Action recognition, Speed and direction, Heatmap and
    // paths, Steady detections, Aggregate over time.
    // ADM-1491..1493 add 29 more (Phases 2 to 4 of CAMERA_WORKFLOW_STEPS_PLAN.md). ADM-843 adds Find objects like this
    // (vision.find_like), which runs on a frame: the registry fixture regenerated for ADM-1520 carries it.
    expect(labels).toHaveLength(73)
    expect(labels).toEqual(expect.arrayContaining(['Action recognition', 'Speed and direction', 'Heatmap and paths', 'Steady detections', 'Aggregate over time']))
    expect(labels).toEqual(expect.arrayContaining(['Custom code (frame)', 'Classify', 'Ask a vision model', 'Sounds heard', 'Blur', 'Object removed', 'Left behind']))
    expect(labels).not.toContain('Record clip')
    expect(labels).toEqual(expect.arrayContaining(['Motion', 'Track objects', 'In zone', 'Time in zone', 'Line counter', 'Count', 'Stays / absent',
      'Only every', 'Schedule window', 'Raise event', 'Outputs']))
    expect(labels).not.toContain('Alert people')
    expect(labels).not.toContain('Camera device')
    expect(labels).toContain('Data table')
    expect(labels).toEqual(expect.arrayContaining(['Router', 'Iterator', 'Array aggregator', 'Text aggregator', 'Set variable']))
    expect(labels).not.toContain('Condition')
    expect(labels).not.toContain('For-each')
    expect(labels).not.toContain('Each camera frame')
    const json = JSON.parse(JSON.stringify(fixture))
    json.steps.find((s) => s.type === 'logic.delay').frame_mode = true
    setStepRegistry(json)
    expect(frameStepLabels()).toHaveLength(74)   // the 73 above, plus Delay marked as a frame step
  })
})
