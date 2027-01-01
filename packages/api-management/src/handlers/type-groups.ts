/** The group or tab each field of a type is put in, as a save sends them. */
import type { ContentTypeAggregate } from '@crombolo/core'

type Groups = ReadonlyArray<Pick<ContentTypeAggregate['containers'][number], 'key'>>
type Fields = ReadonlyArray<
  Pick<ContentTypeAggregate['properties'][number], 'alias' | 'name' | 'containerKey'>
>

/**
 * Why a save is refused for a field in a group that neither it nor the type as it is has. One the
 * type has and the save leaves out is taken, as the type screen may send while a group is dragged.
 */
export function fieldInNoGroup(
  { properties, containers }: { properties: Fields; containers: Groups },
  had: Groups = [],
): string | undefined {
  const known = new Set([...containers, ...had].map(({ key }) => key))
  const lost = properties.find(({ containerKey }) => containerKey && !known.has(containerKey))
  return (
    lost &&
    `The field "${lost.name || lost.alias}" is in a group or tab this type doesn't have: ${lost.containerKey}. Read the type again and use an id it has, or send the group with the field.`
  )
}
