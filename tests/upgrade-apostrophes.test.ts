/** Story 1007: `crombolo upgrade` follows an import whose path has an apostrophe in it. */
import { afterEach, expect, test } from 'bun:test'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { CromboloConfig } from '@crombolo/server'
import { applyActionsMove, planActionsMove } from '../packages/cli/src/support/upgrade-actions.ts'
import { movedImports, typedTemplate } from '../packages/cli/src/support/upgrade-definitions.ts'
import { importsIn, movedText, targetsOf } from '../packages/cli/src/support/upgrade-forms/code.ts'
import { movedKey } from '../packages/cli/src/support/upgrade-layout.ts'
import { SiteCode } from '../packages/cli/src/support/upgrade-routes/site-code.ts'
import { localSite } from './support/local-site.ts'
import { writeFiles } from './support/schema-files.ts'

const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})
const site = (files: Record<string, string>) => {
  const local = localSite('upgrade-apostrophes')
  made.push(local.dir)
  writeFiles(local.dir, files)
  return local
}

test('of a server action moved, and in a view that uses one', () => {
  const local = site({
    'crombolo.config.ts':
      'import * as cart from "#actions/O\'Brien/cart.ts"\n\nexport default {\n  actions: { cart },\n}\n',
    'package.json': '{ "imports": { "#actions/*": "./actions/*" } }\n',
    "actions/O'Brien/cart.ts":
      "import { price } from '../price.ts'\n\nexport const add = () => ({ ok: price(1) > 0 })\n",
    'actions/price.ts': 'export const price = (qty: number) => qty * 12\n',
    "components/O'Hara/product.tsx":
      'import { add } from "#actions/O\'Brien/cart.ts"\n\nexport default () => <form action={add} />\n',
    'components/product.tsx':
      'import { add } from "../actions/O\'Brien/cart.ts"\n\nexport default () => <form action={add} />\n',
  })
  const config = { ...local.config, actions: { cart: {} } } as unknown as CromboloConfig
  const plan = planActionsMove(config)
  expect(plan.blocks).toEqual([])
  expect(applyActionsMove(config, plan)).toBe(true)
  const read = (path: string) => readFileSync(join(local.dir, path), 'utf8')
  expect(existsSync(join(local.dir, "components/actions/O'Brien/cart.ts"))).toBe(true)
  expect(read("components/O'Hara/product.tsx")).toContain('from "../actions/O\'Brien/cart.ts"')
  expect(read('components/product.tsx')).toContain('from "./actions/O\'Brien/cart.ts"')
  expect(read('crombolo.config.ts')).not.toContain('import')
})

test('of a template moved, written in quotes that hold it', () => {
  expect(
    movedImports(
      "import { a } from \"../O'Brien/a.tsx\"\nimport b from './b.tsx'\n",
      '/site/components/pages/home.tsx',
      '/site/components/content-types/home/home.tsx',
    ),
  ).toBe("import { a } from \"../../O'Brien/a.tsx\"\nimport b from '../../pages/b.tsx'\n")
  expect(
    movedImports(
      "import { a } from './a.tsx'\n",
      "/site/components/O'Brien/home.tsx",
      '/site/components/content-types/home.tsx',
    ),
  ).toBe('import { a } from "../O\'Brien/a.tsx"\n')
})

test('of a template typed, its import after the ones it has', () => {
  const typed = typedTemplate(
    "import type { PageProps } from '@crombolo/crombolo'\nimport { a } from \"../O'Brien/a.tsx\"\n\nexport default ({ model }: PageProps) => <p>{a}</p>\n",
    'home',
    'page',
  )
  expect(typed).toBe(
    "import type { PageProps } from '@crombolo/crombolo'\nimport { a } from \"../O'Brien/a.tsx\"\nimport type { home } from './home.type.ts'\n\nexport default ({ model }: PageProps<typeof home>) => <p>{a}</p>\n",
  )
})

test('of a form, by what imports it', () => {
  const file = 'components/page.tsx'
  const source = 'import { contact } from "./O\'Brien/contact.form.ts"\nimport "./it\'s.ts"\n'
  expect(importsIn(file, source).map(({ target }) => target)).toEqual([
    "components/O'Brien/contact.form.ts",
  ])
  expect(targetsOf(file, source)).toEqual([
    "components/O'Brien/contact.form.ts",
    "components/it's.ts",
  ])
  expect(
    movedText(file, source, (path) => path.replace("O'Brien/contact", "forms/O'Brien/contact")),
  ).toBe('import { contact } from "./forms/O\'Brien/contact.form.ts"\nimport "./it\'s.ts"\n')
  expect(
    movedText(file, "import { a } from './a.ts'\n", (path) =>
      path === 'components/a.ts' ? "components/O'Brien/a.ts" : path,
    ),
  ).toBe('import { a } from "./O\'Brien/a.ts"\n')
})

test('of a route moved, and of what is not read as a module', () => {
  const local = site({
    'server/hello.ts': "import { a } from './a.ts'\n\nexport const hello = () => a\n",
    'server/a.ts': 'export const a = 1\n',
    'server/broken.ts': 'import { a } from "./O\'Brien/a.ts"\nexport const b = (\n',
    "server/O'Brien/a.ts": 'export const a = 1\n',
  })
  const code = new SiteCode(local.config)
  const now = (path: string) => (path === 'server/a.ts' ? "components/O'Brien/a.ts" : path)
  expect(
    code.following('server/hello.ts', code.text('server/hello.ts'), 'server/hello.ts', now),
  ).toContain('from "../components/O\'Brien/a.ts"')
  expect(code.reached('server/broken.ts').map(({ target }) => target)).toEqual([
    "server/O'Brien/a.ts",
  ])
})

test('of a type whose folder an old definition names', () => {
  expect(movedKey('schema/data-types/stars.type.ts', '{\n  folder: "What\'s on",\n}\n')).toBe(
    "components/data-types/What's on/stars.type.ts",
  )
})
