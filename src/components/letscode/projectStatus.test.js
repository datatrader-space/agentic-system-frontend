import { describe, it, expect } from 'vitest'
import { phaseLabel, phaseTone, isReady, failedStep, pipelineSteps, githubWebUrl, linkedProject, openQuery } from './projectStatus'
const SHOP = '00000000-0000-4000-8000-000000000004'
const SITE = '00000000-0000-4000-8000-000000000016'
const OTHER_REPO = '00000000-0000-4000-8000-000000000099'
const PROJECT = '00000000-0000-4000-8000-000000000073'
const CHAT_1 = '00000000-0000-4000-8000-000000000001'
const CHAT_2 = '00000000-0000-4000-8000-000000000002'
const CHAT_5 = '00000000-0000-4000-8000-000000000005'
const CHAT_1268 = '00000000-0000-4000-8000-000000001268'

describe('linkedProject', () => {
  const projects = [{ repo_id: SHOP, name: 'shop' }, { repo_id: SITE, name: 'site' }]
  it('names the linked project and its chat, and the rest of the query', () => {
    expect(linkedProject(projects, { project: SITE, tab: 'x' })).toEqual({ project: projects[1], chat: null, query: { tab: 'x' } })
    expect(linkedProject(projects, { project: SITE, chat: CHAT_1268 })).toEqual({ project: projects[1], chat: CHAT_1268, query: {} })
  })
  it('a project that is not the person’s is null; no link is nothing', () => {
    expect(linkedProject(projects, { project: OTHER_REPO })).toEqual({ project: null, chat: null, query: {} })
    expect(linkedProject(projects, {})).toBeNull()
    expect(linkedProject(projects, undefined)).toBeNull()
  })
})

const states = (p) => pipelineSteps(p).map(s => s.state)

describe('Let\'s Code project status', () => {
  it('labels and tones every phase the backend sends', () => {
    expect(phaseLabel({ phase: 'queued' })).toBe('Queued')
    expect(phaseLabel({ phase: 'switching' })).toBe('Switching branch')
    expect(phaseLabel({ phase: 'error' })).toBe('Failed')
    expect(phaseTone({ phase: 'ready' })).toBe('ok')
    expect(phaseTone({ phase: 'error' })).toBe('err')
    expect(phaseTone({ phase: 'indexing' })).toBe('run')
  })

  it('is ready only when the phase is ready AND the files exist', () => {
    expect(isReady({ phase: 'ready', clone_ready: true })).toBe(true)
    expect(isReady({ phase: 'ready', clone_ready: false })).toBe(false)
    expect(isReady({ phase: 'indexing', clone_ready: true })).toBe(false)
  })

  it('maps phases onto Clone → Ready (the code index is retired, ADM-1568)', () => {
    expect(pipelineSteps({ phase: 'cloning' }).map((s) => s.key)).toEqual(['clone', 'ready'])
    expect(states({ phase: 'queued' })).toEqual(['current', 'pending'])
    expect(states({ phase: 'cloning' })).toEqual(['current', 'pending'])
    expect(states({ phase: 'indexing' })).toEqual(['current', 'pending'])     // only a project an older release left
    expect(states({ phase: 'switching' })).toEqual(['current', 'pending'])
    expect(pipelineSteps({ phase: 'switching', branch: 'dev' })[0].detail).toBe('Checking out dev')
    expect(states({ phase: 'ready' })).toEqual(['done', 'done'])
  })

  it('marks the step that failed', () => {
    expect(states({ phase: 'error', failed_step: 'clone' })).toEqual(['failed', 'pending'])
    expect(states({ phase: 'error', failed_step: 'index' })).toEqual(['failed', 'pending'])  // an older release's failure
    expect(failedStep({ phase: 'error', clone_ready: true })).toBe('clone')
  })

  it('a new project starts instead of cloning, and a lost one fails on its first step (ADM-1183)', () => {
    const steps = pipelineSteps({ phase: 'cloning', is_new: true })
    expect(steps[0].label).toBe('Start')
    expect(steps[0].detail).toBe('Create an empty project in your workspace')
    expect(pipelineSteps({ phase: 'cloning' })[0].label).toBe('Clone')
    expect(phaseLabel({ phase: 'cloning', is_new: true })).toBe('Starting')
    expect(phaseLabel({ phase: 'cloning' })).toBe('Cloning')
    // A lost copy keeps clone_ready from before, and still fails on the first step.
    expect(states({ phase: 'error', failed_step: 'lost', clone_ready: true, is_new: true }))
      .toEqual(['failed', 'pending'])
    expect(failedStep({ phase: 'error', failed_step: 'lost' })).toBe('lost')
  })

  it('turns a clone URL into the repository page', () => {
    expect(githubWebUrl('https://github.com/o/r.git')).toBe('https://github.com/o/r')
  })
})

describe('openQuery', () => {
  it('keeps the open project and chat in the address, so a reload opens both again', () => {
    expect(openQuery({ tab: 'x' }, { project: PROJECT, chat: CHAT_1268 })).toEqual({ tab: 'x', project: PROJECT, chat: CHAT_1268 })
    expect(openQuery({ project: PROJECT, chat: CHAT_1 }, { project: PROJECT, chat: CHAT_2 })).toEqual({ project: PROJECT, chat: CHAT_2 })
  })
  it('a project with no chat yet names only the project; no project names neither', () => {
    expect(openQuery({ project: PROJECT, chat: CHAT_1 }, { project: PROJECT })).toEqual({ project: PROJECT })
    expect(openQuery({ project: PROJECT, chat: CHAT_1, tab: 'x' }, {})).toEqual({ tab: 'x' })
    expect(openQuery({}, { chat: CHAT_5 })).toEqual({})
  })
})
