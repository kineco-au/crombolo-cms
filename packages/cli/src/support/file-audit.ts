import type { AuditEntryInput } from '@crombolo/data'

const TYPES: Record<string, string> = { stylesheets: 'Stylesheet', scripts: 'Script' }

/** A file changed in a workspace as the audit log has it: `key` as in the site, null for no file. */
export function fileAudit(
  key: string,
  was: string | null,
  next: string | null,
  workspace: string,
): Pick<
  AuditEntryInput,
  'category' | 'action' | 'entityType' | 'entityKey' | 'entityName' | 'detail'
> {
  const [area = '', ...path] = key.split('/')
  return {
    category: 'schema',
    action: next === null ? 'Delete' : was === null ? 'Create' : 'Save',
    entityType: TYPES[area] ?? 'PartialView',
    entityKey: `/${path.join('/')}`,
    entityName: path.at(-1) ?? key,
    detail: `In the workspace "${workspace}"`,
  }
}
