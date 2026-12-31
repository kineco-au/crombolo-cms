/** Which field of a type is which, across a change to its definition (story 1242). */
import { propertyKeyFor, shippedPropertyKeys, typeKeyFor } from './keys.ts'
import {
  allProperties,
  type SchemaContentType,
  type SchemaProperty,
  type SchemaTypeKind,
} from './model.ts'

/** A type's fields by their keys, a derived one where its file states none. */
function keyed(kind: SchemaTypeKind, type: SchemaContentType): Map<SchemaProperty, string> {
  const typeKey = type.key ?? typeKeyFor(kind, type.alias)
  const shipped = shippedPropertyKeys(kind, type.alias)
  return new Map(
    allProperties(type).map((p) => [
      p,
      (p.key ?? propertyKeyFor(typeKey, p.alias, shipped)).toLowerCase(),
    ]),
  )
}

/**
 * Each field of `after` with the one of `before` it is: by key, then, of those left, by alias, as a
 * sync takes one given another key under its name. Pure.
 */
export function fieldsPaired(
  kind: SchemaTypeKind,
  before: SchemaContentType,
  after: SchemaContentType,
): Map<SchemaProperty, SchemaProperty> {
  const was = keyed(kind, before)
  const now = keyed(kind, after)
  const byKey = new Map([...was].map(([p, key]) => [key, p]))
  const pairs = new Map<SchemaProperty, SchemaProperty>()
  for (const [p, key] of now) {
    const old = byKey.get(key)
    if (old) pairs.set(p, old)
  }
  const taken = new Set(pairs.values())
  const byAlias = new Map([...was.keys()].flatMap((p) => (taken.has(p) ? [] : [[p.alias, p]])))
  for (const p of now.keys()) {
    const old = pairs.has(p) ? undefined : byAlias.get(p.alias)
    if (old) pairs.set(p, old)
  }
  return pairs
}
