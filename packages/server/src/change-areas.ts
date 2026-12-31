/**
 * What area each file a workspace carries belongs to (story 650): the same area a direct
 * change to it asks for, as `CHANGE_NEEDS` lists. See docs/permissions.md.
 */
import type { ChangeArea } from '@crombolo/api-management/domain'
import {
  isSettingsFile,
  isTableRowsFile,
  SETTINGS_MEDIA_ACCESS_FILE,
  SITE_DICTIONARY_FILE,
} from '@crombolo/data'
import { FORMS_DIR } from '@crombolo/schema'
import {
  COMPONENTS_PREFIX,
  componentDefinitionKind,
  isComponentSetupKey,
  isMemberTypeKey,
  SCHEMA_PREFIX,
} from './definition-tree.ts'

/** The kinds of file a merge writes whose area is not their folder's. */
export type FileArea = ChangeArea | 'tableRows'

/** The area of a file by its key in a workspace; `tableRows` follow decision 4 of story 650. Pure. */
export function areaOfFile(key: string): FileArea {
  if (isTableRowsFile(key)) return 'tableRows'
  if (key === SITE_DICTIONARY_FILE) return 'dictionary'
  if (key === SETTINGS_MEDIA_ACCESS_FILE) return 'mediaAccess'
  if (isSettingsFile(key)) return 'settings'
  if (key.startsWith(SCHEMA_PREFIX)) {
    const rel = key.slice(SCHEMA_PREFIX.length)
    if (rel === 'languages.ts') return 'language'
    if (rel === 'schema.ts' || rel.toLowerCase().startsWith('user-groups/')) return 'admin'
    if (rel.startsWith('webhooks/')) return 'webhook'
    if (isMemberTypeKey(key)) return 'memberType'
    return 'type'
  }
  if (componentDefinitionKind(key) !== undefined) return 'type'
  if (isComponentSetupKey(key))
    return key.slice(COMPONENTS_PREFIX.length).startsWith(`${FORMS_DIR}/`) ? 'form' : 'workflow'
  if (/^(components|stylesheets|scripts|public)\//.test(key)) return 'code'
  if (key.startsWith('site/')) return 'siteCode'
  return 'admin'
}
