/**
 * How a type's definition names its properties to a template (story 499).
 * `@crombolo/crombolo/schema` makes the definitions; a model takes one, or a
 * plain interface of properties, and reads the properties from either.
 */

declare const PROPERTIES: unique symbol

/** A page type, block type, composition, form's type, media type or member type, as a template names it. */
export interface TypeDefinition<
  Kind extends 'page' | 'block' | 'composition' | 'form' | 'media' | 'member',
  Properties = unknown,
> {
  readonly kind: Kind
  readonly [PROPERTIES]?: Properties
}

/** The properties a definition has; anything else is taken as the properties themselves. */
export type PropertiesFor<T> = T extends TypeDefinition<infer _Kind, infer P> ? P : T
