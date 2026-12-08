import { describe, it, expect } from 'vitest'
import { uniqueModels } from './uniqueModels'

// A model row is named by its UUID (ADM-1452); the old number is kept as the last digits.
const ROW_1 = '00000000-0000-4000-8000-000000000001'
const ROW_2 = '00000000-0000-4000-8000-000000000002'
const ROW_3 = '00000000-0000-4000-8000-000000000003'

describe('uniqueModels: one list, each model once (owner, 2026-10-29)', () => {
  const rows = [
    { id: ROW_1, model_id: 'openai/gpt-6' },
    { id: ROW_2, model_id: 'anthropic/claude' },
    { id: ROW_3, model_id: 'OpenAI/GPT-6' },          // the same model on a second connection
  ]

  it('keeps the first row of a model in the order the list came in', () => {
    expect(uniqueModels(rows).map((m) => m.id)).toEqual([ROW_1, ROW_2])
  })

  it('keeps the row already chosen when its model is on two connections', () => {
    expect(uniqueModels(rows, [ROW_3]).map((m) => m.id)).toEqual([ROW_3, ROW_2])
    expect(uniqueModels(rows, [ROW_3, null]).map((m) => m.id)).toEqual([ROW_3, ROW_2])
  })

  it('is safe on nothing', () => {
    expect(uniqueModels(null)).toEqual([])
    expect(uniqueModels(undefined, undefined)).toEqual([])
  })
})
