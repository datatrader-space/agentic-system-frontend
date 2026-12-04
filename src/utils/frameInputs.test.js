// ADM-1448 Phase 4: the frame trigger's Inputs (backend frame_inputs.py), one copy for the builder and Training Data.
import { describe, expect, it } from 'vitest'
import {
  cleanInputs, editableRow, frameInputRows, inputFormValues, inputRowProblems, inputsPayload, typedInput,
} from './frameInputs'

describe('frameInputRows', () => {
  it('reads the frame trigger\'s rows, and nothing for another workflow', () => {
    const rows = [{ name: 'classes', type: 'list', default: 'person' }]
    expect(frameInputRows([{ id: 'f', type: 'trigger.frame', data: { inputs: rows } }])).toBe(rows)
    expect(frameInputRows([{ id: 'm', type: 'trigger.manual', data: { inputs: rows } }])).toEqual([])
    expect(frameInputRows(null)).toEqual([])
  })
})

describe('typedInput', () => {
  it('types each kind as the server does', () => {
    expect(typedInput('number', '0.5')).toEqual({ value: 0.5 })
    expect(typedInput('number', '')).toEqual({ value: null })
    expect(typedInput('number', 'abc', 'min').error).toBe('min is a number.')
    expect(typedInput('boolean', 'yes')).toEqual({ value: true })
    expect(typedInput('boolean', false)).toEqual({ value: false })
    expect(typedInput('boolean', 'maybe', 'on').error).toBe('on is yes or no.')
    expect(typedInput('list', ' person, car ,, ')).toEqual({ value: ['person', 'car'] })
    expect(typedInput('list', ['a', ' b '])).toEqual({ value: ['a', 'b'] })
    expect(typedInput('text', 42)).toEqual({ value: '42' })
    expect(typedInput('text', 'x'.repeat(2001), 'p').error).toMatch(/at most 2000/)
  })
})

describe('cleanInputs', () => {
  it('keeps the valid rows only, once each, typed', () => {
    expect(cleanInputs([
      { name: 'classes', type: 'list', default: 'person, car' },
      { name: '1bad', type: 'text' },
      { name: 'classes', type: 'text', default: 'twice' },
      { name: 'min', type: 'number', default: 'x' },
      { name: 'loud', type: 'boolean', default: 'true' },
      { name: 'note' },
    ])).toEqual([
      { name: 'classes', type: 'list', default: ['person', 'car'] },
      { name: 'loud', type: 'boolean', default: true },
      { name: 'note', type: 'text', default: '' },
    ])
  })
})

describe('inputRowProblems', () => {
  it('names a bad name, a repeated name and a default of the wrong type', () => {
    const p = inputRowProblems([
      { name: 'ok', type: 'number', default: '2' },
      { name: 'bad name', type: 'text' },
      { name: 'ok', type: 'text' },
      { name: 'n', type: 'number', default: 'two' },
    ])
    expect(p.list).toBe('')
    expect(p.rows[0]).toBeUndefined()
    expect(p.rows[1].name).toMatch(/letter or _/)
    expect(p.rows[2].name).toBe('The input ok is named twice.')
    expect(p.rows[3].default).toBe('The default is a number.')
  })
  it('says when there are more than 20', () => {
    expect(inputRowProblems(Array.from({ length: 21 }, (_, i) => ({ name: `a${i}` }))).list).toMatch(/at most 20/)
  })
})

describe('the form', () => {
  const inputs = cleanInputs([
    { name: 'classes', type: 'list', default: ['person', 'car'] },
    { name: 'min', type: 'number', default: 0.4 },
    { name: 'loud', type: 'boolean', default: false },
    { name: 'prompt', type: 'text', default: 'what is here?' },
  ])
  it('starts from each default as a field holds it', () => {
    expect(inputFormValues(inputs)).toEqual({ classes: 'person, car', min: '0.4', loud: false, prompt: 'what is here?' })
    expect(editableRow({ name: 'x', type: 'odd', default: 3 })).toEqual({ name: 'x', type: 'text', default: '3' })
  })
  it('sends each input typed, and names the ones that are not', () => {
    expect(inputsPayload(inputs, { classes: 'dog', min: '0.7', loud: true, prompt: 'hi' }))
      .toEqual({ ok: true, inputs: { classes: ['dog'], min: 0.7, loud: true, prompt: 'hi' } })
    expect(inputsPayload(inputs, {})).toEqual({ ok: true, inputs: { classes: ['person', 'car'], min: 0.4, loud: false, prompt: 'what is here?' } })
    expect(inputsPayload(inputs, { min: 'lots' })).toEqual({ ok: false, errors: { min: 'min is a number.' } })
  })
})
