import type { AuditEntryInput } from '@crombolo/data'
import { dataTypeKeyFor, type SchemaTypeKind, typeKeyFor } from '@crombolo/schema'

const TYPES: Record<string, string> = { stylesheets: 'Stylesheet', scripts: 'Script' }

const DEFINITIONS: Record<string, { type: string; kind?: SchemaTypeKind }> = {
  'content-types': { type: 'DocumentType', kind: 'document' },
  'media-types': { type: 'MediaType', kind: 'media' },
  'member-types': { type: 'MemberType', kind: 'member' },
  'data-types': { type: 'DataType' },
}

type Item = Pick<AuditEntryInput, 'entityType' | 'entityKey' | 'entityName'>

/** A type as the back office records it: its key, and its name rather than its file's. */
function typeItem(key: string, text: string): Item | undefined {
  const [, folder, alias] = /^components\/([^/]+)\/(?:.+\/)?([^/]+)\.type\.ts$/.exec(key) ?? []
  const found = folder === undefined ? undefined : DEFINITIONS[folder]
  if (!found || alias === undefined) return undefined
  return {
    entityType: found.type,
    entityKey:
      /^ {2}key: ['"]([0-9a-f-]{36})['"]/im.exec(text)?.[1]?.toLowerCase() ??
      (found.kind ? typeKeyFor(found.kind, alias) : dataTypeKeyFor(alias)),
    entityName:
      /^ {2}name: (?:'([^'\n]+)'|"([^"\n]+)")/m.exec(text)?.slice(1).find(Boolean) ?? alias,
  }
}

/** A file changed in a workspace as the audit log has it: `key` as in the site, null for no file. */
export function fileAudit(
  key: string,
  was: string | null,
  next: string | null,
  workspace: string,
): Item & Pick<AuditEntryInput, 'category' | 'action' | 'detail'> {
  const [area = '', ...path] = key.split('/')
  return {
    category: 'schema',
    action: next === null ? 'Delete' : was === null ? 'Create' : 'Save',
    ...(typeItem(key, next ?? was ?? '') ?? {
      entityType: TYPES[area] ?? 'PartialView',
      entityKey: `/${path.join('/')}`,
      entityName: path.at(-1) ?? key,
    }),
    detail: `In the workspace "${workspace}"`,
  }
}
