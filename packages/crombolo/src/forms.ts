/**
 * `defineForm`, typed by the type a form is over (story 741): its markup's fields are the
 * type's, or the ones it names. `docs/forms.md`, "A form as a component".
 */
import {
  defineForm as define,
  type FormComponent,
  type FormDefined,
  type FormMarkup,
} from '@crombolo/render'
import type { BlockType, FormType, MemberType, PageType } from './schema.ts'

/** One of the site's actions, as `<form action={…}>` takes it. */
type Action = (...args: never[]) => unknown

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

interface FormSays<Type> {
  /** What people call it. */
  name: string
  key?: string
  type: Type
  /** What it is sent to; without one, its entries are kept. */
  action?: Action
}

/** What a form over a type editors also use says: the properties a visitor may fill, too. */
export interface FormDefinitionOver<Type, Fields> extends FormSays<Type> {
  fields: Fields
}

type SomeOf<Name extends string> = readonly [FormAskedField<Name>, ...FormAskedField<Name>[]]

/** A form over its own type, which asks all the type does. */
export function defineForm<Properties>(
  definition: FormSays<FormType<Properties>> & { fields?: never },
  markup?: FormMarkup<NamesIn<Properties>>,
): FormComponent
/** A form over a member type, which may ask for the account's own fields and a password. */
export function defineForm<
  Properties,
  const Fields extends SomeOf<NamesIn<Properties> | AccountField>,
>(
  definition: FormDefinitionOver<MemberType<Properties>, Fields>,
  markup?: FormMarkup<NameOf<Fields[number]>>,
): FormComponent
/** A form over a page or block type. */
export function defineForm<Properties, const Fields extends SomeOf<NamesIn<Properties>>>(
  definition: FormDefinitionOver<PageType<Properties> | BlockType<Properties>, Fields>,
  markup?: FormMarkup<NameOf<Fields[number]>>,
): FormComponent
export function defineForm(definition: FormDefined, markup?: FormMarkup): FormComponent {
  return define(definition, markup)
}
