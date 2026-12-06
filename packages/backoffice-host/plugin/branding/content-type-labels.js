/**
 * "Content Types" where Umbraco hard-codes "Document Types".
 *
 * Every other mention of the term is a dictionary string, rewritten per language
 * by `scripts/build-localizations.ts`. The search provider carries a literal
 * English label instead, so it is re-registered pointing at the dictionary key
 * the global search already uses, and follows the user's language like the rest.
 */
const LABEL = '#treeHeaders_documentTypes'

export const RELABELLED = ['Umb.SearchProvider.DocumentType']

/** Umbraco's tree of document types: Structure lists them by kind in a tree of its own (story 500). */
export const REPLACED = 'Umb.MenuItem.DocumentTypes'

/** Umbraco's trees of media types, member types and data types: rows of Components now (story 525). */
export const REPLACED_ROWS = [
  'Umb.MenuItem.MediaTypes',
  'Umb.MenuItem.MemberTypes',
  'Umb.MenuItem.DataTypes',
]

/** Re-register `alias` with `label`, leaving the rest of its manifest as Umbraco wrote it. */
export function relabel(extensionRegistry, alias, label) {
  const manifest = extensionRegistry.getByAlias(alias)
  if (!manifest) return
  extensionRegistry.unregister(alias)
  extensionRegistry.register({ ...manifest, meta: { ...manifest.meta, label } })
}

export const onInit = (_host, extensionRegistry) => {
  for (const alias of RELABELLED) relabel(extensionRegistry, alias, LABEL)
  extensionRegistry.unregister(REPLACED)
  for (const alias of REPLACED_ROWS) extensionRegistry.unregister(alias)
}
