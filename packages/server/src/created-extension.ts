/**
 * A Bundle Editor definition built as an extension for other sites (story 312):
 * the templates and partial views it picks are its code, under `src/server/components/`
 * with a factory that declares them, and render in its own process where it is
 * installed. A page type's template is offered under the type's name (story 498).
 * The rest is its payload, as data. docs/bundles.md, "The Bundle Editor".
 */
import { CONTENT_TYPES_DIR } from '@crombolo/schema'
import type { BundleFile, BundlePackageInfo, ContentSet } from '@crombolo/transfer'
import { isDefinitionKey } from './definition-tree.ts'

const COMPONENTS = 'components/'

/** The factory the generated entry exports, which `crombolo.server` names. */
export const CREATED_EXTENSION_FACTORY = 'extension'

/** A component file's alias: its path under `components/`. */
const aliasOf = (path: string) => path.slice(COMPONENTS.length).replace(/\.tsx$/, '')

/**
 * The name the extension offers a component under. A type's template is found by
 * the type's name (stories 498, 520), so one under `content-types/` is offered by
 * its file's name alone.
 */
const offeredAs = (path: string) => {
  const alias = aliasOf(path)
  return alias.startsWith(`${CONTENT_TYPES_DIR}/`) ? (alias.split('/').at(-1) as string) : alias
}

/**
 * The payload without its components, and the code that carries them; no code
 * when nothing is picked.
 */
export function createdExtension(
  id: string,
  sections: readonly BundleFile[],
  set: ContentSet,
): { payload: BundleFile[]; set: ContentSet; code?: BundlePackageInfo['code'] } {
  // A definition under components/ is data, and stays in the payload (stories 509, 527).
  const isCode = (path: string) => path.startsWith(COMPONENTS) && !isDefinitionKey(path)
  const components = sections.filter((file) => isCode(file.path))
  if (components.length === 0) return { payload: [...sections], set }
  const payload = sections.filter((file) => !isCode(file.path))
  const declared = components.filter((file) => file.path.endsWith('.tsx'))
  const entry = [
    '// Written by the Bundle Editor (story 312): the components this extension brings.',
    ...declared.map((file, index) => `import * as c${index} from './${file.path}'`),
    '',
    `export function ${CREATED_EXTENSION_FACTORY}() {`,
    '  return {',
    `    id: ${JSON.stringify(id)},`,
    "    section: 'content',",
    '    capabilities: [],',
    '    components: {',
    ...declared.map((file, index) => `      ${JSON.stringify(offeredAs(file.path))}: c${index},`),
    '    },',
    '  }',
    '}',
    '',
  ].join('\n')
  return {
    payload,
    set,
    code: {
      entry: 'src/server/index.ts',
      server: CREATED_EXTENSION_FACTORY,
      permissions: {
        templates: 'Renders the templates and partial views it brings in your pages',
      },
      files: [
        { path: 'src/server/index.ts', text: entry },
        ...components.map((file) => ({ ...file, path: `src/server/${file.path}` })),
      ],
    },
  }
}
