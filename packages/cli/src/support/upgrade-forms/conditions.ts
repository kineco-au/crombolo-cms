/**
 * A form's file's conditions as a form's type writes them (story 751). A condition on a page or
 * a group is on each of its fields, as a type has neither.
 */
import type {
  AnswerOperator,
  FormCondition,
  FormConditionOperator,
  FormConditionRule,
  SchemaFormField,
  WrittenCondition,
  WrittenRule,
} from '@crombolo/core'
import { FormLeft } from './left.ts'

const RENAMED: Partial<Record<FormConditionOperator, AnswerOperator>> = {
  is: 'equals',
  isNot: 'notEquals',
  doesNotContain: 'notContains',
}

const OPPOSITE: Partial<Record<AnswerOperator, AnswerOperator>> = {
  equals: 'notEquals',
  notEquals: 'equals',
  contains: 'notContains',
  notContains: 'contains',
  isEmpty: 'isNotEmpty',
  isNotEmpty: 'isEmpty',
}

const BOXES = ['checkbox', 'dataConsent']

/** What a rule compares, before it is written for its field's kind. */
interface Compared {
  field: string
  operator: AnswerOperator
  value?: string
}

const compared = ({ field, operator, value }: FormConditionRule): Compared => ({
  field,
  operator: RENAMED[operator] ?? (operator as AnswerOperator),
  ...(value === undefined ? {} : { value }),
})

const turned = (rule: Compared): Compared | undefined => {
  const operator = OPPOSITE[rule.operator]
  return operator && { ...rule, operator }
}

/** The rules turned round, or none where one has no opposite. */
const allTurned = (rules: readonly Compared[]): Compared[] | undefined => {
  const out = rules.flatMap((rule) => turned(rule) ?? [])
  return out.length === rules.length ? out : undefined
}

/** One rule as a type writes it: a box is ticked or not, and a number is a number. */
export function writtenRule(
  rule: FormConditionRule | Compared,
  fields: readonly SchemaFormField[],
): WrittenRule {
  const { field, operator, value } = compared(rule as FormConditionRule)
  const target = fields.find((one) => one.alias === field)
  if (target && BOXES.includes(target.type)) {
    const ticked =
      operator === 'isNotEmpty' || (operator === 'equals' && value === 'true')
        ? true
        : operator === 'isEmpty' || (operator === 'notEquals' && value === 'true')
          ? false
          : undefined
    if (ticked === undefined)
      throw new FormLeft(
        `a condition compares "${field}", a box, in a way that never holds or always does`,
        `say when it is ticked, \`{ field: '${field}', equals: true }\`, or is not, \`equals: false\``,
      )
    return { field, equals: ticked }
  }
  if (operator === 'isEmpty' || operator === 'isNotEmpty') return { field, [operator]: true }
  const number = target?.type === 'number' && value !== '' && String(Number(value)) === value
  return { field, [operator]: number ? Number(value) : (value ?? '') }
}

/** What a field's type says of when it applies. */
export type When = { showWhen: WrittenCondition } | { hideWhen: WrittenCondition }

const written = (
  action: 'show' | 'hide',
  match: 'all' | 'any',
  rules: readonly Compared[],
  fields: readonly SchemaFormField[],
): When => {
  const each = rules.map((rule) => writtenRule(rule, fields))
  const condition: WrittenCondition =
    each.length === 1 ? (each[0] as WrittenRule) : match === 'all' ? { all: each } : { any: each }
  return action === 'show' ? { showWhen: condition } : { hideWhen: condition }
}

const says = (condition: FormCondition) => JSON.stringify(condition)

/** One condition that holds when every one of these does; undefined for none. */
export function whenAll(
  conditions: ReadonlyArray<FormCondition | undefined>,
  fields: readonly SchemaFormField[],
): When | undefined {
  const given = conditions.filter((one): one is FormCondition => (one?.rules.length ?? 0) > 0)
  const distinct = given.filter((one, at) => given.findIndex((x) => says(x) === says(one)) === at)
  const [only] = distinct
  if (!only) return undefined
  const rulesOf = (one: FormCondition) => one.rules.map(compared)
  if (distinct.length === 1) return written(only.action, only.match, rulesOf(only), fields)

  // Shown when all of these hold.
  const holds = distinct.map((one) => {
    const single = one.rules.length === 1
    if (one.action === 'show') return single || one.match === 'all' ? rulesOf(one) : undefined
    return single || one.match === 'any' ? allTurned(rulesOf(one)) : undefined
  })
  if (holds.every((rules) => rules !== undefined))
    return written('show', 'all', holds.flat(), fields)
  // Else hidden when any of these does.
  const fails = distinct.map((one) => {
    const single = one.rules.length === 1
    if (one.action === 'hide') return single || one.match === 'any' ? rulesOf(one) : undefined
    return single || one.match === 'all' ? allTurned(rulesOf(one)) : undefined
  })
  if (fails.every((rules) => rules !== undefined))
    return written('hide', 'any', fails.flat(), fields)
  throw new FormLeft(
    'a field has a condition of its own inside a page or a group with another, and one condition cannot say both',
    'one `showWhen` or `hideWhen` for each field, with the rules of both',
  )
}

/** The expression that says, in a form's markup, whether a condition holds for the answers so far. */
export function shownExpression(
  condition: FormCondition,
  fields: readonly SchemaFormField[],
  quoted: (text: string) => string,
): string {
  const each = condition.rules.map((rule) => {
    const { field, operator, value = '' } = compared(rule)
    const values = `fields.${field}.values`
    const answer = `fields.${field}.answer`
    const target = fields.find((one) => one.alias === field)
    switch (operator) {
      case 'equals':
        return `${values}.includes(${quoted(value)})`
      case 'notEquals':
        return `!${values}.includes(${quoted(value)})`
      case 'contains':
        return `${values}.some((value) => value.includes(${quoted(value)}))`
      case 'notContains':
        return `!${values}.some((value) => value.includes(${quoted(value)}))`
      case 'startsWith':
        return `${answer}.startsWith(${quoted(value)})`
      case 'endsWith':
        return `${answer}.endsWith(${quoted(value)})`
      case 'isEmpty':
        return `!${values}.some(Boolean)`
      case 'isNotEmpty':
        return `${values}.some(Boolean)`
      default: {
        const mark = operator === 'greaterThan' ? '>' : '<'
        return target?.type === 'number' && Number.isFinite(Number(value))
          ? `Number(${answer}) ${mark} ${Number(value)}`
          : `${answer} ${mark} ${quoted(value)}`
      }
    }
  })
  const joined = each.join(condition.match === 'any' ? ' || ' : ' && ')
  const one = each.length > 1 ? `(${joined})` : joined
  if (condition.action === 'show') return one
  return each.length === 1 && one.startsWith('!') ? one.slice(1) : `!${one}`
}

/** The condition as the browser's script reads it from the markup. */
export const scriptCondition = ({ action, match, rules }: FormCondition) => ({
  action,
  match,
  rules: rules.map(compared),
})
