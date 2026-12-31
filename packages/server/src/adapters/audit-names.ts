/** What the site's own ports call an item, for the audit log to name it by. docs/audit-log.md. */
import type { ManagementApiDeps } from '@crombolo/api-management/domain'
import { currentWorkspace } from '../workspaces.ts'

type NamingPorts = Pick<
  ManagementApiDeps,
  | 'contentTypes'
  | 'mediaTypes'
  | 'memberTypes'
  | 'dataTypes'
  | 'templates'
  | 'dictionary'
  | 'blueprints'
> & { localization: Pick<ManagementApiDeps['localization'], 'language'> }

/** An item's name by its kind and key, or undefined where the log's own tables have it. */
export type ItemNames = (entityType: string, key: string) => Promise<string | undefined>

/**
 * Names what a workspace holds in place of Main, and templates, whose keys no table has. Asked
 * where the request is, so that in a workspace a name is the one it has there.
 */
export function itemNames(ports: NamingPorts): ItemNames {
  const byKind: Record<string, (key: string) => Promise<{ name: string } | undefined> | undefined> =
    {
      DocumentType: (key) => ports.contentTypes?.byKey(key),
      MediaType: (key) => ports.mediaTypes?.byKey(key),
      MemberType: (key) => ports.memberTypes?.byKey(key),
      DataType: (key) => ports.dataTypes?.byKey(key),
      Template: (key) => ports.templates?.byKey(key),
      DictionaryItem: (key) => ports.dictionary?.get(key),
      DocumentBlueprint: async (key) => (await ports.blueprints?.byKey(key))?.variants[0],
      Language: (isoCode) => ports.localization.language(isoCode),
    }
  return async (entityType, key) =>
    entityType === 'Template' || currentWorkspace()
      ? (await byKind[entityType]?.(key))?.name
      : undefined
}
