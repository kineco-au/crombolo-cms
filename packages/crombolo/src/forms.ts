/**
 * `defineForm`, typed by the type a form is over (story 741): its markup's fields are the
 * type's, or the ones it names. `docs/forms.md`, "A form as a component".
 */
import {
  defineForm as define,
  type FormComponent,
  type FormDefined,
  type FormEntryAction,
  type FormMarkup,
} from '@crombolo/render'
import type { BlockType, FormType, MemberType, PageType } from './schema.ts'

/**
 * What a form over a type is sent to: an action `formAction` made for that type or for any, or
 * another of the site's actions, which is given the form's data checked.
 */
type ActionFor<Type> = ((...args: never[]) => unknown) & {
  readonly [Mark in keyof FormEntryAction<Type>]?: FormEntryAction<Type>[Mark]
}

/** What a member has beside the properties of their type. */
type AccountField = 'name' | 'email' | 'username' | 'password'

/** A property a visitor may fill, by its name, or with a visitor's words beside it. */
export type FormAskedField<Name extends string = string> =
  | Name
  | {
      readonly property: Name
      readonly caption?: string
      readonly help?: string
      readonly mandatoryMessage?: string
      readonly regexMessage?: string
    }

type NameOf<Field> = Field extends string
  ? Field
  : Field extends { readonly property: infer Name extends string }
    ? Name
    : never

type NamesIn<Properties> = Extract<keyof Properties, string>

interface FormSays<Type, Values extends string> {
  /** What people call it. */
  name: string
  key?: string
  type: Type
  /** What it is sent to; without one, its entries are kept. */
  action?: ActionFor<NoInfer<Type>>
  /** The names of the values a page may hand it. */
  values?: readonly Values[]
}

/** What a form over a type editors also use says: the properties a visitor may fill, too. */
export interface FormDefinitionOver<Type, Fields, Values extends string = string>
  extends FormSays<Type, Values> {
  fields: Fields
}

type SomeOf<Name extends string> = readonly [FormAskedField<Name>, ...FormAskedField<Name>[]]

/** A form over its own type, which asks all the type does. */
export function defineForm<Properties, const Values extends string = never>(
  definition: FormSays<FormType<Properties>, Values> & { fields?: never },
  markup?: FormMarkup<NamesIn<Properties>, NoInfer<Values>>,
): FormComponent<Values>
/** A form over a member type, which may ask for the account's own fields and a password. */
export function defineForm<
  Properties,
  const Fields extends SomeOf<NamesIn<Properties> | AccountField>,
  const Values extends string = never,
>(
  definition: FormDefinitionOver<MemberType<Properties>, Fields, Values>,
  markup?: FormMarkup<NameOf<Fields[number]>, NoInfer<Values>>,
): FormComponent<Values>
/** A form over a page or block type. */
export function defineForm<
  Properties,
  const Fields extends SomeOf<NamesIn<Properties>>,
  const Values extends string = never,
>(
  definition: FormDefinitionOver<PageType<Properties> | BlockType<Properties>, Fields, Values>,
  markup?: FormMarkup<NameOf<Fields[number]>, NoInfer<Values>>,
): FormComponent<Values>
export function defineForm(definition: FormDefined, markup?: FormMarkup): FormComponent {
  return define(definition, markup)
}
