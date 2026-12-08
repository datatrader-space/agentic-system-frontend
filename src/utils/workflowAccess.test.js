// Who may do what with a workflow, as the server says (ADM-1339). These helpers only choose which controls show.
import { describe, it, expect } from 'vitest'
import { approvalDecider, personName, readApprovers, serverSentence, workflowAbilities, workflowCan, workflowRole } from './workflowAccess'

// People are named by their user UUIDs (ADM-1452).
const ANN = '00000000-0000-4000-8000-000000000001'
const BEA = '00000000-0000-4000-8000-000000000002'
const CAL = '00000000-0000-4000-8000-000000000003'
const DAN = '00000000-0000-4000-8000-000000000004'

describe('workflow roles', () => {
  it('each role has the abilities of the contract, and nothing more', () => {
    expect(workflowAbilities('viewer')).toEqual({ read: true, run: false, edit: false, share: false, archive: false })
    expect(workflowAbilities('runner')).toEqual({ read: true, run: true, edit: false, share: false, archive: false })
    expect(workflowAbilities('editor')).toEqual({ read: true, run: true, edit: true, share: false, archive: false })
    expect(workflowAbilities('owner')).toEqual({ read: true, run: true, edit: true, share: true, archive: true })
  })

  it('a missing or unknown role is a viewer, and an unknown ability is never allowed', () => {
    expect(workflowRole(undefined)).toBe('viewer')
    expect(workflowRole('admin')).toBe('viewer')
    expect(workflowCan('admin', 'edit')).toBe(false)
    expect(workflowCan('owner', 'transfer_everything')).toBe(false)
  })
})

describe('approvalDecider', () => {
  it('offers the decision only on can_decide === true', () => {
    expect(approvalDecider({ can_decide: true }).canDecide).toBe(true)
    for (const output of [null, {}, { can_decide: 'true' }, { can_decide: 1 }, { can_decide: false }]) {
      expect(approvalDecider(output).canDecide).toBe(false)
    }
  })

  it('names the approvers, else the owner', () => {
    const two = { can_decide: false, approvers: [{ user_id: ANN, name: 'Ann', email: 'a@x' }, { user_id: BEA, name: '', email: 'b@x' }] }
    expect(approvalDecider(two).text).toBe('Waiting for Ann or b@x to decide.')
    const three = { approvers: [{ name: 'A' }, { name: 'B' }, { name: 'C' }] }
    expect(approvalDecider(three).text).toBe('Waiting for A, B or C to decide.')
    expect(approvalDecider({ approvers: [] }, { name: 'Olga' }).text).toBe('Waiting for the owner, Olga, to decide.')
    expect(approvalDecider({ approvers: [] }).text).toBe('Waiting for the owner to decide.')
  })
})

describe('readApprovers', () => {
  it('reads user ids, and the old free text as legacy', () => {
    expect(readApprovers([CAL, ` ${DAN.toUpperCase()} `, CAL, 'x', 2.5, null])).toEqual({ ids: [CAL, DAN], legacy: '' })
    expect(readApprovers(' a@x, b@x ')).toEqual({ ids: [], legacy: 'a@x, b@x' })
    expect(readApprovers(undefined)).toEqual({ ids: [], legacy: '' })
    expect(readApprovers('')).toEqual({ ids: [], legacy: '' })
  })

  it('drops a person saved by a number (from before ADM-1452): it names nobody and reads as unset', () => {
    expect(readApprovers([3, '4', ' 5 '])).toEqual({ ids: [], legacy: '' })
    expect(readApprovers([3, CAL, '4'])).toEqual({ ids: [CAL], legacy: '' })
  })
})

describe('personName', () => {
  it('shows the name, else the e-mail, else a generic word (never the id)', () => {
    expect(personName({ user_id: ANN, name: ' Ann ', email: 'a@x' })).toBe('Ann')
    expect(personName({ user_id: ANN, name: '', email: 'a@x' })).toBe('a@x')
    expect(personName({ user_id: ANN, name: '', email: '' })).toBe('Unnamed person')
    expect(personName({ name: '', email: '' })).toBe('')
    expect(personName(null)).toBe('')
  })
})

describe('serverSentence', () => {
  it('prefers the server sentence, then a plain one for the code, then the status', () => {
    expect(serverSentence({ response: { status: 400, data: { error: 'Not a member.', code: 'not_workspace_member' } } }, 'X')).toBe('Not a member.')
    expect(serverSentence({ response: { status: 400, data: { code: 'already_shared' } } }, 'X')).toContain('already shared')
    expect(serverSentence({ response: { status: 500, data: {} } }, 'Not shared')).toBe('Not shared (error 500).')
    expect(serverSentence(new Error('net'), 'Not shared')).toBe('Not shared. Check your connection and try again.')
  })
})
