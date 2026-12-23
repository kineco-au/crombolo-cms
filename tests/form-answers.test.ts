/**
 * Story 740: what a visitor answered, checked against what a form's type asks: which
 * fields apply, what is wrong with each answer, and what is kept.
 */
import { describe, expect, test } from 'bun:test'
import {
  ANSWER_OPERATORS,
  type AnswerOperator,
  type AskedField,
  answerCondition,
  checkAnswers,
  conditionApplies,
  evaluateRule,
  type FormConditionOperator,
  fieldWordNames,
  ruleHolds,
  type SubmittedValues,
  typedAnswers,
  type WrittenCondition,
  withFieldChoices,
  withFieldWords,
} from '@crombolo/core'

const asked = (alias: string, more: Partial<AskedField> = {}): AskedField => ({
  alias,
  input: 'text',
  kind: 'string',
  caption: alias[0]?.toUpperCase() + alias.slice(1),
  mandatory: false,
  sensitive: false,
  ...more,
})
const number = (alias: string, more: Partial<AskedField> = {}) =>
  asked(alias, { input: 'number', kind: 'number', ...more })
const box = (alias: string, more: Partial<AskedField> = {}) =>
  asked(alias, { input: 'checkbox', kind: 'boolean', ...more })
const listed = (values: string[]) => ({
  choices: values.map((value) => ({ value, label: value })),
})
const when = (condition: WrittenCondition) => ({ condition: answerCondition('show', condition) })
const unless = (condition: WrittenCondition) => ({ condition: answerCondition('hide', condition) })

const messages = (fields: AskedField[], posted: SubmittedValues) =>
  checkAnswers(fields, posted).errors.map((error) => error.message)

describe('conditions', () => {
  const CASES: Array<[AnswerOperator, string | true, SubmittedValues, boolean]> = [
    ['equals', 'Sales', { f: ['Sales'] }, true],
    ['equals', 'Sales', { f: ['Support'] }, false],
    ['equals', 'b', { f: ['a', 'b'] }, true],
    ['notEquals', 'Sales', { f: ['Support'] }, true],
    ['notEquals', 'Sales', {}, true],
    ['notEquals', 'Sales', { f: ['Sales'] }, false],
    ['contains', 'ale', { f: ['Sales'] }, true],
    ['contains', 'ale', { f: ['Support'] }, false],
    ['notContains', 'ale', { f: ['Support'] }, true],
    ['notContains', 'ale', { f: ['Sales'] }, false],
    ['startsWith', 'Sa', { f: ['Sales'] }, true],
    ['startsWith', 'al', { f: ['Sales'] }, false],
    ['endsWith', 'es', { f: ['Sales'] }, true],
    ['endsWith', 'Sa', { f: ['Sales'] }, false],
    ['greaterThan', '9', { f: ['10'] }, true],
    ['greaterThan', '10', { f: ['9'] }, false],
    ['greaterThan', '2026-01-01', { f: ['2026-02-01'] }, true],
    ['lessThan', '10', { f: ['9'] }, true],
    ['lessThan', '9', { f: ['10'] }, false],
    ['isEmpty', true, { f: [' '] }, true],
    ['isEmpty', true, { f: ['x'] }, false],
    ['isNotEmpty', true, { f: ['x'] }, true],
    ['isNotEmpty', true, {}, false],
  ]

  test('each of the ten operators', () => {
    for (const [operator, value, posted, holds] of CASES) {
      const written = { field: 'f', [operator]: value } as WrittenCondition
      expect(
        conditionApplies(answerCondition('show', written), posted),
        `${operator} ${value} of ${JSON.stringify(posted)}`,
      ).toBe(holds)
      expect(conditionApplies(answerCondition('hide', written), posted)).toBe(!holds)
    }
    expect(new Set(CASES.map(([operator]) => operator))).toEqual(new Set(ANSWER_OPERATORS))
  })

  test("a form's file's operators answer as they did, under the names a type has", () => {
    const NAMES: Partial<Record<AnswerOperator, FormConditionOperator>> = {
      equals: 'is',
      notEquals: 'isNot',
      notContains: 'doesNotContain',
    }
    for (const [operator, value, posted, holds] of CASES) {
      const before = NAMES[operator] ?? (operator as FormConditionOperator)
      const rule = { field: 'f', ...(value === true ? {} : { value }) }
      expect(evaluateRule({ ...rule, operator: before }, posted)).toBe(holds)
      expect(ruleHolds({ ...rule, operator }, posted)).toBe(holds)
    }
  })

  const business = { field: 'accountType', equals: 'Business' }
  const abroad = { field: 'country', notEquals: 'New Zealand' }

  test('`all` needs every rule, `any` one of them, and `hideWhen` turns either round', () => {
    const fields = (more: Partial<AskedField>) => [
      asked('accountType'),
      asked('country'),
      asked('vat', more),
    ]
    const applies = (more: Partial<AskedField>, accountType: string, country: string) =>
      checkAnswers(fields(more), {
        accountType: [accountType],
        country: [country],
      }).applies.includes('vat')
    const all = when({ all: [business, abroad] })
    expect(applies(all, 'Business', 'France')).toBe(true)
    expect(applies(all, 'Business', 'New Zealand')).toBe(false)
    const any = when({ any: [business, abroad] })
    expect(applies(any, 'Business', 'New Zealand')).toBe(true)
    expect(applies(any, 'Sole trader', 'New Zealand')).toBe(false)
    expect(applies(unless({ all: [business, abroad] }), 'Business', 'France')).toBe(false)
    expect(applies(unless({ any: [business, abroad] }), 'Sole trader', 'New Zealand')).toBe(true)
  })

  test('a box is compared with true or false, however it was posted', () => {
    const fields = (equals: boolean) => [
      box('gift'),
      asked('note', when({ field: 'gift', equals })),
    ]
    for (const ticked of ['true', 'on', '1']) {
      expect(checkAnswers(fields(true), { gift: [ticked] }).applies).toEqual(['gift', 'note'])
      expect(checkAnswers(fields(false), { gift: [ticked] }).applies).toEqual(['gift'])
    }
    expect(checkAnswers(fields(false), {}).applies).toEqual(['gift', 'note'])
    expect(checkAnswers(fields(true), {}).applies).toEqual(['gift'])
  })

  test('a number is compared as a number', () => {
    const fields = [number('guests'), asked('room', when({ field: 'guests', greaterThan: 9 }))]
    expect(checkAnswers(fields, { guests: ['10'] }).applies).toEqual(['guests', 'room'])
    expect(checkAnswers(fields, { guests: ['9'] }).applies).toEqual(['guests'])
  })

  test('a condition on a hidden field reads what was posted for it, as today', () => {
    const fields = [
      asked('topic'),
      asked('order', when({ field: 'topic', equals: 'Support' })),
      asked('detail', when({ field: 'order', isNotEmpty: true })),
    ]
    expect(checkAnswers(fields, { topic: ['Sales'] }).applies).toEqual(['topic'])
    const left = checkAnswers(fields, { topic: ['Sales'], order: ['A1'], detail: ['x'] })
    expect(left.applies).toEqual(['topic', 'detail'])
    expect(left.values.map((value) => value.fieldAlias)).toEqual(['topic', 'detail'])
  })
})

describe('the check', () => {
  test('a field that does not apply asks nothing and keeps nothing', () => {
    const fields = [
      asked('topic'),
      asked('company', { mandatory: true, ...when({ field: 'topic', equals: 'Trade' }) }),
    ]
    expect(checkAnswers(fields, { topic: ['Other'], company: ['Forged'] })).toEqual({
      ok: true,
      errors: [],
      applies: ['topic'],
      values: [{ fieldAlias: 'topic', values: ['Other'], sensitive: false }],
    })
    expect(messages(fields, { topic: ['Trade'] })).toEqual(['Company is required'])
  })

  test('anything posted that the type does not ask is left out', () => {
    const { values } = checkAnswers([asked('name')], { name: ['Ada'], role: ['admin'] })
    expect(values).toEqual([{ fieldAlias: 'name', values: ['Ada'], sensitive: false }])
  })

  test('mandatory, with the message of the type where it has one', () => {
    expect(messages([asked('name', { mandatory: true })], { name: [' '] })).toEqual([
      'Name is required',
    ])
    expect(
      messages([box('consent', { mandatory: true, mandatoryMessage: 'Please agree' })], {}),
    ).toEqual(['Please agree'])
  })

  test('text: its length, its pattern, an address', () => {
    expect(messages([asked('code', { maxlength: 3 })], { code: ['abcd'] })).toEqual([
      'Code cannot be longer than 3 characters',
    ])
    const patterned = asked('code', { regex: '^[A-Z]+$', regexMessage: 'Capitals only' })
    expect(messages([patterned], { code: ['ab'] })).toEqual(['Capitals only'])
    expect(messages([patterned], { code: ['AB'] })).toEqual([])
    const address = asked('email', { input: 'email' })
    expect(messages([address], { email: ['nobody'] })).toEqual(['Email must be an email address'])
    expect(messages([address], { email: ['a@b.nz'] })).toEqual([])
  })

  test('a number: its limits, whole ones, and its steps', () => {
    const guests = number('guests', { min: 1, max: 12, whole: true })
    expect(messages([guests], { guests: ['0'] })).toEqual(['Guests cannot be less than 1'])
    expect(messages([guests], { guests: ['13'] })).toEqual(['Guests cannot be more than 12'])
    expect(messages([guests], { guests: ['two'] })).toEqual(['Guests must be a number'])
    expect(messages([guests], { guests: ['2.5'] })).toEqual(['Guests must be a whole number'])
    expect(messages([guests], { guests: ['2'] })).toEqual([])
    const spend = number('spend', { min: 0.5, step: 0.1 })
    expect(messages([spend], { spend: ['0.8'] })).toEqual([])
    expect(messages([spend], { spend: ['0.85'] })).toEqual([
      'Spend must go up in steps of 0.1 from 0.5',
    ])
  })

  test('a date: its limits, the last day whole', () => {
    const day = asked('day', { input: 'date', min: '2026-01-01', max: '2026-12-31' })
    expect(messages([day], { day: ['2025-12-31'] })).toEqual(['Day cannot be before 2026-01-01'])
    expect(messages([day], { day: ['2027-01-01'] })).toEqual(['Day cannot be after 2026-12-31'])
    expect(messages([day], { day: ['2026-12-31T18:30'] })).toEqual([])
    expect(messages([day], { day: ['soon'] })).toEqual(['Day must be a date'])
  })

  test('a choice is one of the choices, a list several of them', () => {
    const topic = asked('topic', { input: 'dropdown', ...listed(['Sales']) })
    expect(messages([topic], { topic: ['Forged'] })).toEqual(['Topic is not one of the choices'])
    const days = asked('days', { input: 'checkboxes', kind: 'strings', ...listed(['Mon', 'Tue']) })
    const both = checkAnswers([days], { days: ['Mon', 'Tue'] })
    expect(both.values).toEqual([{ fieldAlias: 'days', values: ['Mon', 'Tue'], sensitive: false }])
    expect(messages([days], { days: ['Mon', 'Forged'] })).toEqual([
      'Days is not one of the choices',
    ])
  })

  test('a source’s choices keep what the visitor saw', () => {
    const office = asked('office', {
      input: 'dropdown',
      choices: [],
      source: { kind: 'dictionary', parent: 'offices' },
    })
    expect(messages([office], { office: ['akl'] })).toEqual(['Office is not one of the choices'])
    const fields = withFieldChoices([office], (source) => {
      expect(source.parent).toBe('offices')
      return [{ value: 'akl', label: 'Auckland' }]
    })
    expect(checkAnswers(fields, { office: ['akl'] })).toMatchObject({
      ok: true,
      values: [{ fieldAlias: 'office', values: ['akl'], labels: ['Auckland'] }],
    })
  })

  test('an upload: one file, of its types, no larger than it may be', () => {
    const proof = asked('proof', {
      input: 'upload',
      kind: 'files',
      accept: ['.pdf'],
      maxSizeKb: 1,
    })
    expect(messages([proof], { proof: ['a.pdf', 'b.pdf'] })).toEqual(['Proof takes one file'])
    expect(messages([proof], { proof: ['a.exe'] })).toEqual(['Proof must be .pdf'])
    const sized = (size: number) =>
      checkAnswers([proof], { proof: ['A.PDF'] }, { sizes: { proof: [size] } }).ok
    expect(sized(1024)).toBe(true)
    expect(sized(1025)).toBe(false)
  })

  test('a step is told of its own fields alone', () => {
    const fields = [asked('name', { mandatory: true }), asked('email', { mandatory: true })]
    const step = checkAnswers(fields, {}, { only: ['name'] })
    expect(step.errors).toEqual([{ field: 'name', message: 'Name is required' }])
    expect(step.applies).toEqual(['name', 'email'])
  })

  test('each answer kept is typed by its kind, and an empty one is absent', () => {
    const fields = [
      asked('name'),
      asked('nickname'),
      number('guests'),
      box('gift'),
      asked('days', { input: 'checkboxes', kind: 'strings', ...listed(['Mon']) }),
      asked('proof', { input: 'upload', kind: 'files' }),
      asked('photos', { input: 'upload', kind: 'files', multiple: true }),
    ]
    const { values } = checkAnswers(fields, {
      name: ['Ada'],
      guests: ['4'],
      proof: ['a.pdf'],
      photos: ['b.png'],
    })
    expect(typedAnswers(fields, values)).toEqual({
      name: 'Ada',
      guests: 4,
      gift: false,
      days: [],
      proof: 'a.pdf',
      photos: ['b.png'],
    })
  })
})

test('a field’s words come from the dictionary', () => {
  const fields = [
    asked('name', {
      caption: '{#contact.name}',
      help: 'As on your {#passport}',
      mandatoryMessage: '{#contact.required}',
      regexMessage: 'Plain',
    }),
  ]
  expect(fieldWordNames(fields)).toEqual(['contact.name', 'passport', 'contact.required'])
  const [field] = withFieldWords(fields, (text) => text.replaceAll(/\{#[^}]+\}/g, 'mot'))
  expect(field).toMatchObject({ caption: 'mot', help: 'As on your mot', mandatoryMessage: 'mot' })
  expect(messages([{ ...(field as AskedField), mandatory: true }], {})).toEqual(['mot'])
})
