/**
 * When a field of a form applies, by what a visitor has answered: `showWhen` and
 * `hideWhen` on a form's type (story 740). `docs/forms.md`, "Conditions on a form's type".
 */

/** Field alias to the values posted for it, as a form body arrives. */
export type SubmittedValues = Record<string, string[]>

export const ANSWER_OPERATORS = [
  'equals',
  'notEquals',
  'contains',
  'notContains',
  'startsWith',
  'endsWith',
  'greaterThan',
  'lessThan',
  'isEmpty',
  'isNotEmpty',
] as const

export type AnswerOperator = (typeof ANSWER_OPERATORS)[number]

/** The two that take `true` alone, because what they compare with is emptiness. */
export const EMPTINESS_OPERATORS: readonly AnswerOperator[] = ['isEmpty', 'isNotEmpty']

/** One rule, ready to be compared: another field's answer against text. */
export interface AnswerRule {
  field: string
  operator: AnswerOperator
  value?: string
}

export interface AnswerCondition {
  action: 'show' | 'hide'
  match: 'all' | 'any'
  rules: AnswerRule[]
}

const first = (values: readonly string[]): string => values[0] ?? ''

const difference = (left: string, right: string): number | undefined => {
  const a = Number(left)
  const b = Number(right)
  return Number.isFinite(a) && Number.isFinite(b) ? a - b : undefined
}

/** Whether one rule holds against what was posted. */
export function ruleHolds(rule: AnswerRule, submitted: SubmittedValues): boolean {
  const present = (submitted[rule.field] ?? [])
    .map((value) => value.trim())
    .filter((value) => value !== '')
  const target = rule.value ?? ''
  switch (rule.operator) {
    case 'equals':
      return present.includes(target)
    case 'notEquals':
      return !present.includes(target)
    case 'contains':
      return present.some((value) => value.includes(target))
    case 'notContains':
      return !present.some((value) => value.includes(target))
    case 'startsWith':
      return first(present).startsWith(target)
    case 'endsWith':
      return first(present).endsWith(target)
    // Numbers when both sides are numbers, text otherwise: a date compares as
    // its ISO string, which sorts correctly anyway.
    case 'greaterThan': {
      const by = difference(first(present), target)
      return by === undefined ? first(present) > target : by > 0
    }
    case 'lessThan': {
      const by = difference(first(present), target)
      return by === undefined ? first(present) < target : by < 0
    }
    case 'isEmpty':
      return present.length === 0
    case 'isNotEmpty':
      return present.length > 0
  }
}

/** Whether something carrying this condition applies. No condition means it does. */
export function conditionApplies(
  condition: AnswerCondition | undefined,
  submitted: SubmittedValues,
): boolean {
  if (!condition || condition.rules.length === 0) return true
  const holds = (rule: AnswerRule) => ruleHolds(rule, submitted)
  const matched =
    condition.match === 'any' ? condition.rules.some(holds) : condition.rules.every(holds)
  return condition.action === 'hide' ? !matched : matched
}

// ------------------------------------------------------------------ as written

/** What a rule compares an answer with, in a type's file. */
export type RuleValue = string | number | boolean

/** A rule as a type's file writes it: `{ field: 'topic', equals: 'Sales' }`. */
export type WrittenRule = { field: string } & { [K in AnswerOperator]?: RuleValue }

/** A rule, or several under `all` or `any`. */
export type WrittenCondition =
  | WrittenRule
  | { all: readonly WrittenRule[] }
  | { any: readonly WrittenRule[] }

/** A written condition's rules, and whether all must hold or any. */
export function writtenRules(condition: WrittenCondition): {
  match: 'all' | 'any'
  rules: readonly WrittenRule[]
} {
  if ('all' in condition) return { match: 'all', rules: condition.all as readonly WrittenRule[] }
  if ('any' in condition) return { match: 'any', rules: condition.any as readonly WrittenRule[] }
  return { match: 'all', rules: [condition] }
}

/** The operator a written rule names; undefined for none. */
export const operatorOf = (rule: WrittenRule): AnswerOperator | undefined =>
  ANSWER_OPERATORS.find((operator) => rule[operator] !== undefined)

const OPPOSITE: Partial<Record<AnswerOperator, AnswerOperator>> = {
  equals: 'notEquals',
  notEquals: 'equals',
}

/**
 * A written condition as it is compared. An unticked box posts nothing, so a
 * comparison with `false` is one with `true`, turned round.
 */
export function answerCondition(
  action: 'show' | 'hide',
  condition: WrittenCondition,
): AnswerCondition {
  const { match, rules } = writtenRules(condition)
  return {
    action,
    match,
    rules: rules.flatMap((rule): AnswerRule[] => {
      const operator = operatorOf(rule)
      if (!operator) return []
      if (EMPTINESS_OPERATORS.includes(operator)) return [{ field: rule.field, operator }]
      const value = rule[operator]
      const turned = value === false ? OPPOSITE[operator] : undefined
      return [
        turned
          ? { field: rule.field, operator: turned, value: 'true' }
          : { field: rule.field, operator, value: String(value) },
      ]
    }),
  }
}
