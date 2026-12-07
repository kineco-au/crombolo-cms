/**
 * Story 521: where releases before 0.94 kept definitions, by their path in a site or a
 * bundle, and the folder each holds now (stories 520, 527).
 */
export const OLD_LAYOUT_FOLDERS: Readonly<Record<string, string>> = {
  'components/pages': 'components/content-types',
  'components/blocks': 'components/content-types',
  'components/compositions': 'components/content-types',
  'schema/data-types': 'components/data-types',
  'schema/media-types': 'components/media-types',
  'schema/member-types': 'components/member-types',
  'schema/forms': 'components/forms',
  'schema/workflows': 'components/workflows',
}

/** The old folder a path is under, or undefined. */
export function oldLayoutFolder(path: string): string | undefined {
  return Object.keys(OLD_LAYOUT_FOLDERS).find((folder) => path.startsWith(`${folder}/`))
}

/** What a definition was written in before 0.93: a file ending so under `schema/`. */
export const OLD_DEFINITION_EXTENSION = '.toml'

/**
 * A path a workspace copied before 0.94 that this release no longer reads: a definition
 * in the format before 0.93, or a file in a folder of the old layout (story 529).
 */
export function isOldLayoutKey(path: string): boolean {
  return (
    (path.startsWith('schema/') && path.endsWith(OLD_DEFINITION_EXTENSION)) ||
    oldLayoutFolder(path) !== undefined
  )
}

/** What a site with a folder of the old layout is told. */
export const OLD_LAYOUT_MESSAGE =
  'is where releases before 0.94 kept definitions, and is no longer read: run `crombolo upgrade definitions` to move the site'

/** What a bundle, change or extension carrying the old layout is told, before its paths. */
export const OLD_LAYOUT_BUNDLE_MESSAGE =
  'it was made before 0.94 and keeps definitions where this release no longer reads them; it needs making again with 0.94'
