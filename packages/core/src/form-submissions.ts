/**
 * What a submission means, and whether it is acceptable.
 *
 * In core because the server is the only authority on it: the browser gets the
 * same rules for immediate feedback, but every submission is re-validated from
 * the definition before anything is stored — and so is every condition, because
 * "this field was hidden" is a client-side claim. A value for a field the
 * conditions hide is discarded rather than trusted (`docs/forms.md`).
 *
 * This is a deliberate divergence from Umbraco Forms, whose conditional logic
 * is a client-side concern tied to CSS classes.
 */
import {
  checkAnswer,
  type FormFieldError,
  type FormValueToStore,
  labelsOf,
} from './form-answers.ts'
import { type AnswerOperator, ruleHolds, type SubmittedValues } from './form-conditions.ts'
import {
  choiceOptions,
  type FormCondition,
  type FormConditionOperator,
  type FormConditionRule,
  type FormTypes,
  formFieldType,
  type SchemaForm,
  type SchemaFormField,
} from './forms.ts'

export interface SubmissionResult {
  ok: boolean
  errors: FormFieldError[]
  /** Visible, storing fields only — in definition order, normalised. */
  values: FormValueToStore[]
}

/**
 * The hidden inputs every rendered form carries.
 *
 * Named in core so the renderer and the endpoint cannot disagree about them,
 * which would make a form that always fails or a guard that never fires.
 */
export const FORM_FIELD_PREFIX = '_crombolo'
export const FORM_TOKEN_FIELD = `${FORM_FIELD_PREFIX}_token`
/** A field real visitors never see, let alone fill. */
export const FORM_HONEYPOT_FIELD = `${FORM_FIELD_PREFIX}_hp`
/** When the form was rendered, so an instant submission can be spotted. */
export const FORM_RENDERED_FIELD = `${FORM_FIELD_PREFIX}_at`
export const FORM_PAGE_FIELD = `${FORM_FIELD_PREFIX}_page`
/** The Library form it was shown through (story 239), signed into the token. */
export const FORM_LIBRARY_FIELD = `${FORM_FIELD_PREFIX}_library`

export const FORM_RESERVED_FIELDS: readonly string[] = [
  FORM_TOKEN_FIELD,
  FORM_HONEYPOT_FIELD,
  FORM_RENDERED_FIELD,
  FORM_PAGE_FIELD,
  FORM_LIBRARY_FIELD,
]

/**
 * What a form's token is signed over: its key, and the Library form it is
 * shown through, so a submission cannot claim another Library form's words.
 */
export const formTokenSubject = (formKey: string, libraryKey?: string): string =>
  libraryKey ? `${formKey}#${libraryKey}` : formKey

/**
 * What a page knows about a submission that just happened.
 *
 * Carried on `PageProps` and handed to `<Form>`, so a refused submission comes
 * back inside the page's own layout rather than on a bare error page. A form
 * only uses it when the key matches, so two forms on one page stay apart.
 */
export interface FormSubmissionState {
  formKey: string
  /** The Library form it came through, which tells two of one form apart on a page. */
  libraryKey?: string
  formAlias: string
  values: SubmittedValues
  errors: FormFieldError[]
  /** Present after a submission the server accepted; shown in place of the form. */
  message?: string
}

// ------------------------------------------------------------------ conditions

/** The three operators a form's type calls something else (story 740). */
const NOW_CALLED: Partial<Record<FormConditionOperator, AnswerOperator>> = {
  is: 'equals',
  isNot: 'notEquals',
  doesNotContain: 'notContains',
}

export const evaluateRule = (rule: FormConditionRule, submitted: SubmittedValues): boolean =>
  ruleHolds(
    { ...rule, operator: NOW_CALLED[rule.operator] ?? (rule.operator as AnswerOperator) },
    submitted,
  )

/** Whether a condition's rules are satisfied, before the action is applied. */
export function conditionMatches(condition: FormCondition, submitted: SubmittedValues): boolean {
  if (condition.rules.length === 0) return true
  return condition.match === 'any'
    ? condition.rules.some((rule) => evaluateRule(rule, submitted))
    : condition.rules.every((rule) => evaluateRule(rule, submitted))
}

/** Whether something carrying this condition is shown. No condition means shown. */
export function isShown(condition: FormCondition | undefined, submitted: SubmittedValues): boolean {
  if (!condition) return true
  const matched = conditionMatches(condition, submitted)
  return condition.action === 'hide' ? !matched : matched
}

export interface VisibleField {
  field: SchemaFormField
  /** Which page it is on, zero-based, for a multi-page form. */
  page: number
}

/**
 * The fields a visitor can actually see, given what they have answered.
 *
 * A field is shown only when its group and its page are shown too: hiding a
 * group hides what is in it, which is the whole point of putting it there.
 */
export function visibleFields(form: SchemaForm, submitted: SubmittedValues): VisibleField[] {
  const out: VisibleField[] = []
  for (const [index, page] of form.pages.entries()) {
    if (!isShown(page.condition, submitted)) continue
    for (const group of page.groups) {
      if (!isShown(group.condition, submitted)) continue
      for (const field of group.fields)
        if (isShown(field.condition, submitted)) out.push({ field, page: index })
    }
  }
  return out
}

// ------------------------------------------------------------------ validation

export interface ValidateSubmissionOptions {
  /**
   * Only validate the fields on this page, for a multi-page form moving
   * forward. Values for other pages are still carried through.
   */
  page?: number
  /** The field types in play: the built-ins, and the wired bundles'. */
  types?: FormTypes
}

export function validateSubmission(
  form: SchemaForm,
  submitted: SubmittedValues,
  options: ValidateSubmissionOptions = {},
): SubmissionResult {
  const errors: FormFieldError[] = []
  const values: FormValueToStore[] = []
  const fail = (field: SchemaFormField, message: string) =>
    errors.push({ field: field.alias, message })

  for (const { field, page } of visibleFields(form, submitted)) {
    const info = formFieldType(field.type, options.types)
    // A presentational field collects nothing, so there is nothing to check and
    // nothing to store — and a value posted for one is ignored, not kept.
    if (!info || info.presentational) continue

    const posted = submitted[field.alias] ?? []
    const present = posted.map((value) => value.trim()).filter((value) => value !== '')
    const onThisPage = options.page === undefined || options.page === page
    const label = field.caption || field.alias
    if (!onThisPage && info.stores !== 'boolean') {
      values.push({ fieldAlias: field.alias, values: present, sensitive: field.sensitive })
      continue
    }

    const choices = choiceOptions(field)
    const { values: accepted, problems } = checkAnswer(
      {
        ...field,
        label,
        kind: info.stores === 'none' ? 'string' : info.stores,
        step: undefined,
        maxSizeKb: undefined,
        email: field.type === 'email',
        date: field.type === 'date',
        choices: info.choices ? choices : undefined,
      },
      posted,
    )
    if (onThisPage) for (const message of problems) fail(field, message)
    // A bundle's own check, once the kind's have passed: a broken one refuses
    // the value rather than the whole submission.
    if (info.validate && info.stores !== 'boolean' && present.length > 0 && problems.length === 0) {
      let message: string | undefined
      try {
        message = info.validate(accepted, field.settings ?? {})
      } catch {
        message = `${label} could not be checked`
      }
      if (message) fail(field, message)
    }
    values.push({
      fieldAlias: field.alias,
      values: accepted,
      ...(field.source && accepted.length > 0 ? { labels: labelsOf(accepted, choices) } : {}),
      sensitive: field.sensitive,
    })
  }

  return { ok: errors.length === 0, errors, values }
}

/**
 * The value a field starts with on a freshly rendered form.
 *
 * A default is a string in the file whatever the field stores, so this is where
 * it becomes the shape the renderer needs.
 */
export function defaultValuesFor(form: SchemaForm): SubmittedValues {
  const out: SubmittedValues = {}
  for (const field of form.pages.flatMap((page) => page.groups.flatMap((group) => group.fields))) {
    if (field.defaultValue === undefined) continue
    out[field.alias] = [field.defaultValue]
  }
  return out
}
