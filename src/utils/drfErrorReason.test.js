import { describe, expect, it } from 'vitest'
import { drfErrorReason } from './drfErrorReason'

const refused = (data) => ({ response: { status: 400, data } })

describe('drfErrorReason', () => {
  it("names the server's reason, the name field first", () => {
    expect(drfErrorReason(refused({ name: ['An agent with this name already exists.'], default_model: ['Bad'] })))
      .toBe('An agent with this name already exists.')
    expect(drfErrorReason(refused({ detail: 'You do not have permission.' }))).toBe('You do not have permission.')
    expect(drfErrorReason(refused({ error: 'No such workspace.', code: 'not_found' }))).toBe('No such workspace.')
    expect(drfErrorReason(refused({ default_model: ['Invalid pk "9".'] }))).toBe('default_model: Invalid pk "9".')
    expect(drfErrorReason(refused({ non_field_errors: ['Pick a model.'] }))).toBe('Pick a model.')
  })

  it('is empty when the answer carries no text', () => {
    expect(drfErrorReason(new Error('Network Error'))).toBe('')
    expect(drfErrorReason(refused('<html>'))).toBe('')
    expect(drfErrorReason(refused({}))).toBe('')
  })
})
